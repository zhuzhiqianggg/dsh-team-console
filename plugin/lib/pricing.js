/**
 * t169：单价配置（`$TC/settings/pricing.json`），让成本不再永远 N/A。
 *
 * 口径：**元 / 百万 token**；与 `lib/usage-ledger.js#readPricing/costOf` 完全一致。
 *   get → `{configured, models, updatedAt}`
 *   set → 校验（非负数、≤50 个模型、只允许 input/output/cacheRead/cacheWrite 四个键）→ 原子写 → 审计 `pricing.update`
 */
import { join } from 'node:path'
import { atomicWriteJson, readJsonFile, ensureDir } from './fsx.js'
import { TcError } from './errors.js'

const TOKEN_KEYS = ['input', 'output', 'cacheRead', 'cacheWrite']
const MAX_MODELS = 50
const nowIso = () => new Date().toISOString()

export function pricingFile(dataDir) {
  return join(dataDir, 'settings', 'pricing.json')
}

/** 读配置（缺文件 → `{configured:false, models:{}, updatedAt:null}`）。 */
export async function getPricingConfig(dataDir) {
  const result = await readJsonFile(pricingFile(dataDir))
  if (!result.ok || result.value === null || typeof result.value !== 'object' || Array.isArray(result.value)) {
    return { configured: false, currency: 'CNY', unit: 'CNY/1M tokens', models: {}, updatedAt: null }
  }
  const models = result.value.models !== null && typeof result.value.models === 'object' ? result.value.models : {}
  return {
    configured: Object.keys(models).length > 0,
    currency: result.value.currency ?? 'CNY',
    unit: 'CNY/1M tokens',
    models,
    updatedAt: result.value.updatedAt ?? null,
  }
}

/** 校验并写配置。 */
export async function setPricingConfig(dataDir, input = {}) {
  // UI 兼容：{models} 或 {pricing} 两种键名
  const raw = input?.models ?? input?.pricing
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TcError('tc/validation', 'models 必须是以模型名为键的对象', { field: 'models' })
  }
  const names = Object.keys(raw)
  if (names.length > MAX_MODELS) {
    throw new TcError('tc/validation', `最多配置 ${MAX_MODELS} 个模型（当前 ${names.length}）`, { field: 'models', max: MAX_MODELS })
  }
  const models = {}
  for (const name of names) {
    if (name.trim() === '') throw new TcError('tc/validation', '模型名不能为空', { field: 'models' })
    const price = raw[name]
    if (price === null || typeof price !== 'object' || Array.isArray(price)) {
      throw new TcError('tc/validation', `模型 ${name} 的单价必须是对象`, { field: `models.${name}` })
    }
    const entry = {}
    for (const key of TOKEN_KEYS) {
      const value = price[key]
      if (value === undefined) continue
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        throw new TcError('tc/validation', `模型 ${name} 的 ${key} 必须是非负数`, { field: `models.${name}.${key}` })
      }
      entry[key] = value
    }
    if (Object.keys(entry).length === 0) {
      throw new TcError('tc/validation', `模型 ${name} 至少要配置一个单价字段`, { field: `models.${name}` })
    }
    models[name] = entry
  }
  const config = {
    schemaVersion: 1,
    currency: 'CNY',
    unit: 'CNY/1M tokens',
    models,
    updatedAt: nowIso(),
  }
  await ensureDir(join(dataDir, 'settings'))
  await atomicWriteJson(pricingFile(dataDir), config)
  return config
}

/**
 * 审计（价格变更是 profile 级操作；有团队就记到第一条团队审计，没有则返回 audited:false）。
 * @returns {Promise<{audited: boolean, teamId: string|null}>}
 */
export async function auditPricingChange(store, { updatedAt, count, actor = null } = {}) {
  try {
    const { teams } = await store.list()
    const teamId = Array.isArray(teams) && teams.length > 0 ? teams[0].id : null
    if (teamId === null) return { audited: false, teamId: null }
    await store.appendAudit({
      teamId,
      ...(actor === null ? {} : { actor }),
      entry: { action: 'pricing.update', summary: `更新单价配置：${count} 个模型（${updatedAt}）` },
    })
    return { audited: true, teamId }
  } catch {
    return { audited: false, teamId: null }
  }
}
