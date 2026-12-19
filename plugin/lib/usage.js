/**
 * G3 成本 / 预算（t104）。
 *
 * - `usage.summary({projectKey?, runId?})`：token 四桶 + 缓存命中，全部 **derived**：
 *   Host 目前不记录 provider 的 usage 字段，所以从 `messages.jsonl` 的 result 条目里读
 *   `usage`（若成员/宿主将来写入就自动生效）；没有就返回 `available:false` + 原因，**不估算、不伪造**。
 * - 成本 **默认 N/A**；只有用户写了 `settings/pricing.json`（单价）才算，并在返回里标 `configured:true`。
 * - `budget.get/set` 存 `settings/budget.json`；超限只告警（`alert:true`），**从不阻断**执行。
 */
import { join } from 'node:path'
import { readJsonFile, atomicWriteJson, ensureDir } from './fsx.js'
import { TcError } from './errors.js'

const TOKEN_KEYS = ['input', 'output', 'cacheRead', 'cacheWrite']

function pricingFile(dataDir) {
  return join(dataDir, 'settings', 'pricing.json')
}

function budgetFile(dataDir) {
  return join(dataDir, 'settings', 'budget.json')
}

/** 读单价配置（可选）：`{ currency:'CNY', models: { 'provider/model': { input, output, cacheRead, cacheWrite } } }`，单位 元/百万 token。 */
export async function readPricing(dataDir) {
  const result = await readJsonFile(pricingFile(dataDir))
  if (!result.ok) return null
  const value = result.value
  if (value === null || typeof value !== 'object' || typeof value.models !== 'object' || value.models === null) return null
  return value
}

/**
 * 汇总 token 用量。
 * @param {string} dataDir
 * @param {{ runs: Array<{projectKey:string, runId:string}>, readMessages: Function }} deps
 */
export async function usageSummary(dataDir, deps, { projectKey = null, runId = null } = {}) {
  const pricing = await readPricing(dataDir)
  const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
  const runs = []
  let sawUsage = false
  const samples = []

  for (const location of deps.runs) {
    let messages = []
    try {
      messages = await deps.readMessages(location.projectKey, location.runId)
    } catch {
      continue
    }
    const runUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
    let runSaw = false
    for (const message of messages) {
      if (message?.kind !== 'result') continue
      const usage = message.usage ?? message.tokens ?? null
      if (usage === null || typeof usage !== 'object') continue
      runSaw = true
      for (const key of TOKEN_KEYS) {
        const amount = Number(usage[key] ?? usage[`${key}Tokens`] ?? 0)
        if (Number.isFinite(amount) && amount > 0) {
          runUsage[key] += amount
          tokens[key] += amount
        }
      }
      if (samples.length < 3 && typeof message.model === 'string') samples.push({ model: message.model, usage })
    }
    runs.push({ projectKey: location.projectKey, runId: location.runId, tokens: runUsage, hasUsage: runSaw })
    if (runSaw) sawUsage = true
  }

  const totalTokens = TOKEN_KEYS.reduce((sum, key) => sum + tokens[key], 0)
  const cacheHit = tokens.input + tokens.cacheRead === 0 ? null : tokens.cacheRead / (tokens.input + tokens.cacheRead)

  let cost = { cny: null, configured: false, note: '未配置单价（settings/pricing.json），成本 N/A' }
  if (pricing !== null && sawUsage) {
    let cny = 0
    let priced = 0
    for (const sample of samples) {
      const unit = pricing.models[sample.model]
      if (unit === undefined) continue
      priced += 1
      for (const key of TOKEN_KEYS) {
        if (typeof unit[key] === 'number') cny += (Number(sample.usage[key] ?? 0) / 1_000_000) * unit[key]
      }
    }
    cost =
      priced > 0
        ? { cny: Number(cny.toFixed(6)), configured: true, currency: pricing.currency ?? 'CNY', note: '按 settings/pricing.json 单价估算' }
        : { cny: null, configured: true, currency: pricing.currency ?? 'CNY', note: '已配置单价，但没有匹配模型的用量样本' }
  }

  const budget = await getBudget(dataDir)
  const alert = budget.monthCny !== null && cost.cny !== null && cost.cny >= budget.monthCny * (1 - (budget.alertAt ?? 0.8))
  return {
    projectKey,
    runId,
    tokens,
    totalTokens,
    cacheHit: cacheHit === null ? null : Number(cacheHit.toFixed(4)),
    available: sawUsage,
    derived: true,
    reason: sawUsage ? 'from messages.jsonl result.usage' : 'Host 未记录 usage 字段（成员结果未带 token 桶），暂无数据',
    runs,
    cost,
    budget: { ...budget, alert },
  }
}

/** 读预算（缺省 = 未配置：monthCny null，alertAt 0.8）。 */
export async function getBudget(dataDir) {
  const result = await readJsonFile(budgetFile(dataDir))
  if (!result.ok || result.value === null || typeof result.value !== 'object') {
    return { monthCny: null, alertAt: 0.8, updatedAt: null, configured: false }
  }
  const monthCny = Number(result.value.monthCny)
  const alertAt = Number(result.value.alertAt)
  return {
    monthCny: Number.isFinite(monthCny) && monthCny >= 0 ? monthCny : null,
    alertAt: Number.isFinite(alertAt) && alertAt > 0 && alertAt <= 1 ? alertAt : 0.8,
    updatedAt: result.value.updatedAt ?? null,
    configured: true,
  }
}

/** 写预算（只校验，不阻断运行）。 */
export async function setBudget(dataDir, { monthCny = null, alertAt = 0.8 } = {}) {
  if (monthCny !== null && (!Number.isFinite(Number(monthCny)) || Number(monthCny) < 0)) {
    throw new TcError('tc/validation', 'monthCny 必须是非负数或 null')
  }
  if (alertAt !== undefined && (!Number.isFinite(Number(alertAt)) || Number(alertAt) <= 0 || Number(alertAt) > 1)) {
    throw new TcError('tc/validation', 'alertAt 必须是 (0,1] 的小数')
  }
  await ensureDir(join(dataDir, 'settings'))
  const next = {
    schemaVersion: 1,
    monthCny: monthCny === null ? null : Number(monthCny),
    alertAt: alertAt === undefined ? 0.8 : Number(alertAt),
    updatedAt: new Date().toISOString(),
  }
  await atomicWriteJson(budgetFile(dataDir), next)
  return { ...next, configured: true }
}
