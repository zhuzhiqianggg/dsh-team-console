/**
 * t147/T1：用量账本（`$TC/usage.jsonl`，追加式）。
 *
 * 每条：`{at, runId, teamId, memberId, projectKey, provider, model, tokens{input,output,cacheRead,cacheWrite}, costCny?, source}`
 * `source ∈ 'result.usage' | 'derived' | 'unknown'`：
 *   - 有 `result.usage` → 记真数（`result.usage`）；
 *   - 从已有数据推导（如按 chars 估算）→ `derived`（当前不估算，保留枚举）；
 *   - **没有 usage 就不估算**：记一条 `source:'unknown'`（tokens 全 0），只用于统计 `unknownCount`。
 *
 * 成本：只有 `settings/pricing.json` 配置了对应模型单价才计算 `costCny`；否则为 `null`，
 * 聚合结果里标 `costUnavailable:true`（**不假算**）。
 */
import { join } from 'node:path'
import { appendJsonl, readRawLines, parseLines } from './jsonl.js'
import { readJsonFile } from './fsx.js'
import { TcError } from './errors.js'

const TOKEN_KEYS = ['input', 'output', 'cacheRead', 'cacheWrite']
const nowIso = () => new Date().toISOString()

export function usageFile(dataDir) {
  return join(dataDir, 'usage.jsonl')
}

/** 读单价（settings/pricing.json）。 */
export async function readPricing(dataDir) {
  const result = await readJsonFile(join(dataDir, 'settings', 'pricing.json'))
  if (!result.ok || result.value === null || typeof result.value !== 'object') return null
  return result.value
}

/** 按模型单价算一条成本（元）；无单价 → null。 */
export function costOf(pricing, model, tokens) {
  if (pricing === null || typeof model !== 'string') return null
  const unit = pricing.models?.[model]
  if (unit === undefined) return null
  let cny = 0
  for (const key of TOKEN_KEYS) {
    if (typeof unit[key] === 'number') cny += (Number(tokens?.[key] ?? 0) / 1_000_000) * unit[key]
  }
  return Number(cny.toFixed(6))
}

/** 追加一条账本（写盘失败不抛给调用方，记账不应阻塞运行）。 */
export async function appendUsage(dataDir, entry) {
  const tokens = entry?.tokens ?? null
  const hasUsage = tokens !== null && typeof tokens === 'object'
  const normalized = {
    at: entry?.at ?? nowIso(),
    runId: entry?.runId ?? null,
    teamId: entry?.teamId ?? null,
    memberId: entry?.memberId ?? null,
    projectKey: entry?.projectKey ?? null,
    provider: entry?.provider ?? null,
    model: entry?.model ?? null,
    tokens: hasUsage
      ? Object.fromEntries(TOKEN_KEYS.map((key) => [key, Number(tokens[key] ?? 0)]))
      : { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    costCny: typeof entry?.costCny === 'number' ? entry.costCny : null,
    source: hasUsage ? (entry?.source === 'derived' ? 'derived' : 'result.usage') : 'unknown',
  }
  await appendJsonl(usageFile(dataDir), normalized)
  return normalized
}

/** 读账本（按写入顺序）。 */
export async function readUsage(dataDir) {
  const { lines } = await readRawLines(usageFile(dataDir)).catch(() => ({ lines: [] }))
  return parseLines(lines ?? [])
    .values.map((entry) => ({
      ...entry,
      tokens: Object.fromEntries(TOKEN_KEYS.map((key) => [key, Number(entry?.tokens?.[key] ?? 0)])),
    }))
}

function inRange(at, from, to) {
  if (typeof at !== 'string') return false
  const time = Date.parse(at)
  if (Number.isNaN(time)) return false
  if (typeof from === 'string' && from !== '' && time < Date.parse(from)) return false
  if (typeof to === 'string' && to !== '' && time > Date.parse(to)) return false
  return true
}

function dayKey(at) {
  return typeof at === 'string' && at.length >= 10 ? at.slice(0, 10) : 'unknown'
}

/**
 * 聚合：`groupBy ∈ day|bot|task|model`。
 * @returns {{groupBy, from, to, groups, totalTokens, totalCostCny, costUnavailable, unknownCount, entries}}
 */
export async function aggregateUsage(dataDir, { from = null, to = null, groupBy = 'day', runId = null, projectKey = null } = {}) {
  if (!['day', 'bot', 'task', 'model'].includes(groupBy)) {
    throw new TcError('tc/validation', 'groupBy 必须是 day|bot|task|model', { groupBy })
  }
  const pricing = await readPricing(dataDir)
  const entries = (await readUsage(dataDir)).filter((entry) => {
    if (!inRange(entry.at, from, to)) return false
    if (runId !== null && entry.runId !== runId) return false
    if (projectKey !== null && entry.projectKey !== projectKey) return false
    return true
  })
  const buckets = new Map()
  for (const entry of entries) {
    const key =
      groupBy === 'day'
        ? dayKey(entry.at)
        : groupBy === 'bot'
          ? String(entry.memberId ?? entry.teamId ?? 'unknown')
          : groupBy === 'task'
            ? String(entry.runId ?? 'no-run')
            : String(entry.model ?? 'unknown')
    if (!buckets.has(key)) buckets.set(key, { key, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, totalTokens: 0, costCny: null, entries: 0, unknown: 0, models: new Set() })
    const bucket = buckets.get(key)
    for (const tokenKey of TOKEN_KEYS) bucket.tokens[tokenKey] += entry.tokens[tokenKey]
    bucket.totalTokens += TOKEN_KEYS.reduce((sum, tokenKey) => sum + entry.tokens[tokenKey], 0)
    bucket.entries += 1
    if (entry.source === 'unknown') bucket.unknown += 1
    if (typeof entry.model === 'string') bucket.models.add(entry.model)
    const cost = entry.costCny ?? costOf(pricing, entry.model, entry.tokens)
    if (cost !== null) bucket.costCny = Number(((bucket.costCny ?? 0) + cost).toFixed(6))
  }
  const groups = [...buckets.values()]
    .map((bucket) => ({ ...bucket, models: [...bucket.models] }))
    .sort((a, b) => String(a.key).localeCompare(String(b.key)))
  const totalTokens = groups.reduce((sum, group) => sum + group.totalTokens, 0)
  // 顶层 token 四桶 + 缓存命中率：UI 指标卡直接读，不必再遍历 groups（t167 复测发现 [object Object]）
  const tokens = TOKEN_KEYS.reduce((acc, tokenKey) => {
    acc[tokenKey] = groups.reduce((sum, group) => sum + Number(group.tokens?.[tokenKey] ?? 0), 0)
    return acc
  }, {})
  const cacheBase = tokens.input + tokens.cacheRead
  const cacheHit = cacheBase > 0 ? Number(((tokens.cacheRead / cacheBase) * 100).toFixed(1)) : null
  const priced = groups.filter((group) => group.costCny !== null)
  // 部分模型有单价：已知部分求和并标 costPartial；一个都没有 → null + costUnavailable
  const totalCostCny = priced.length > 0 ? Number(priced.reduce((sum, group) => sum + group.costCny, 0).toFixed(6)) : null
  return {
    groupBy,
    from,
    to,
    groups,
    totalTokens,
    tokens,
    cacheHit,
    totalCostCny,
    costUnavailable: totalCostCny === null,
    costPartial: totalCostCny !== null && priced.length < groups.length,
    unknownCount: entries.filter((entry) => entry.source === 'unknown').length,
    entries: entries.length,
  }
}

/** 按天时序（供图表）：`[{date, tokens, totalTokens, costCny, entries, unknown}]`。 */
export async function usageTimeseries(dataDir, { from = null, to = null } = {}) {
  const aggregated = await aggregateUsage(dataDir, { from, to, groupBy: 'day' })
  return {
    from,
    to,
    points: aggregated.groups.map((group) => ({
      date: group.key,
      tokens: group.tokens,
      totalTokens: group.totalTokens,
      costCny: group.costCny,
      entries: group.entries,
      unknown: group.unknown,
    })),
    totalTokens: aggregated.totalTokens,
    totalCostCny: aggregated.totalCostCny,
    costUnavailable: aggregated.costUnavailable,
  }
}
