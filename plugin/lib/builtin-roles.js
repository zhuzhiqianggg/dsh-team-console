/**
 * t145：内置角色目录（`plugin/builtin/roles/<category>/*.json`）的加载、校验与安装。
 *
 * 目录约定：`<category>/<roleId>.json`，也支持扁平目录（category 取文件内的 `category` 字段）。
 * 校验（任一条不满足 → 隔离到 `builtin/roles/.invalid/` 并记日志，不阻塞启动）：
 *   1) `id` 合法且**全局唯一**（`[a-z0-9][a-z0-9-]{0,47}`）
 *   2) `category` 必须是 6 个已知分类之一，且与所在目录一致
 *   3) `tools` 必须是字符串数组且 ⊆ 11 个真实工具白名单
 *   4) `skills` 必须是字符串数组且 ⊆ 本机真实 10 个 skill
 *   5) `prompt` 的**中日韩字符数 ≥ 200**
 *   6) `provider` / `model` 非空；`fallbacks` 若存在则每项都有 provider/model
 *   7) 量化/交易类角色（category=quant 或 tags 命中交易）**不得含任何下单类工具**
 *
 * 与镜像（`roles.mirrorApply`）的关系：内置目录是**只读目录来源**，
 * `roles.install` 把它们复制成 store 里的**用户角色**（`mirror:false`），之后可自由编辑/删除；
 * 镜像同步永远不会覆盖用户角色，两者互不干扰。
 */
import { join } from 'node:path'
import { readdir, readFile, mkdir, copyFile } from 'node:fs/promises'
import { atomicWriteJson, readJsonFile } from './fsx.js'
import { TcError } from './errors.js'

/** 6 个分类（id → 展示名）。 */
export const BUILTIN_CATEGORIES = [
  { id: 'software', name: '软件研发' },
  { id: 'solo-company', name: '一人公司' },
  { id: 'media', name: '自媒体' },
  { id: 'quant', name: '量化炒股' },
  { id: 'ops', name: '运维' },
  { id: 'general', name: '通用' },
]

/** 本环境真实存在的 11 个工具（与 43-role-catalog.md §1.3 一致）。 */
export const TOOL_WHITELIST = ['read', 'glob', 'grep', 'write', 'edit', 'pwsh', 'job_output', 'job_kill', 'web_search', 'web_fetch', 'skill']

/** 本机真实 10 个 skill（43-role-catalog.md §1.2）。 */
export const SKILL_WHITELIST = [
  'change-plan',
  'container-k8s-ops',
  'dashboard-ux',
  'db-ops',
  'frontend-design',
  'ops-report',
  'qts-trade',
  'quant-a-share',
  'quant-platform-features',
  'server-triage',
]

/** 下单/交易动作类工具名（一律禁止出现在角色 tools 里）。 */
export const FORBIDDEN_ORDER_TOOLS = ['order', 'place_order', 'cancel_order', 'buy', 'sell', 'trade', 'withdraw', 'qts_trade']

const ROLE_ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/
const TRADE_TAG_RE = /(trade|trading|quant|stock|交易|下单)/i

/** 中日韩字符计数。 */
export function cjkCount(text) {
  return (String(text ?? '').match(/[\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) ?? []).length
}

function isOrderTool(name) {
  const tool = String(name ?? '').toLowerCase()
  return FORBIDDEN_ORDER_TOOLS.some((forbidden) => tool === forbidden || tool.includes(forbidden))
}

/** 交易/量化角色判定。 */
export function isTradingRole(role) {
  if (String(role?.category ?? '') === 'quant') return true
  const tags = Array.isArray(role?.tags) ? role.tags.join(' ') : ''
  return TRADE_TAG_RE.test(tags)
}

/**
 * 校验单个内置角色。
 * @returns {{ok:true} | {ok:false, reasons:string[]}}
 */
export function validateBuiltinRole(role, { expectedCategory = null, seenIds = null, knownSkills = null } = {}) {
  const reasons = []
  if (role === null || typeof role !== 'object' || Array.isArray(role)) return { ok: false, reasons: ['不是对象'] }
  const id = String(role.id ?? '')
  if (!ROLE_ID_RE.test(id)) reasons.push(`id 非法：${id || '(空)'}`)
  if (seenIds !== null) {
    if (seenIds.has(id)) reasons.push(`id 重复：${id}`)
    else seenIds.add(id)
  }
  const category = String(role.category ?? expectedCategory ?? '')
  if (!BUILTIN_CATEGORIES.some((item) => item.id === category)) reasons.push(`category 非法：${category || '(空)'}`)
  if (expectedCategory !== null && category !== expectedCategory) reasons.push(`category 与目录不一致：${category} ≠ ${expectedCategory}`)
  if (!Array.isArray(role.tools)) reasons.push('tools 必须是字符串数组')
  else {
    for (const tool of role.tools) {
      if (typeof tool !== 'string' || !TOOL_WHITELIST.includes(tool)) reasons.push(`tools 越界：${String(tool)}`)
    }
  }
  if (role.skills !== undefined && !Array.isArray(role.skills)) reasons.push('skills 必须是字符串数组')
  else {
    // 技能存在性：调用方给出 knownSkills 时严格校验；加载内置目录默认放行
    // （插件技能如 archify/design-md 由运行时 catalog 提供）。
    const allowed = knownSkills === null ? null : [...new Set([...SKILL_WHITELIST, ...knownSkills])]
    for (const skill of role.skills ?? []) {
      if (typeof skill !== 'string' || skill.trim() === '') reasons.push(`skills 含非法值：${String(skill)}`)
      else if (allowed !== null && !allowed.includes(skill)) reasons.push(`skills 不存在：${skill}`)
    }
  }
  const cjk = cjkCount(role.prompt)
  if (cjk < 200) reasons.push(`prompt 过短：${cjk} 个中日韩字符（要求 ≥200）`)
  if (typeof role.provider !== 'string' || role.provider.trim() === '') reasons.push('provider 必填')
  if (typeof role.model !== 'string' || role.model.trim() === '') reasons.push('model 必填')
  if (role.fallbacks !== undefined) {
    if (!Array.isArray(role.fallbacks)) reasons.push('fallbacks 必须是数组')
    else {
      for (const [index, item] of role.fallbacks.entries()) {
        if (item === null || typeof item !== 'object') reasons.push(`fallbacks[${index}] 必须是对象`)
        else if (typeof item.provider !== 'string' || typeof item.model !== 'string') reasons.push(`fallbacks[${index}] 缺 provider/model`)
      }
    }
  }
  if (isTradingRole({ ...role, category }) && Array.isArray(role.tools)) {
    const orders = role.tools.filter((tool) => isOrderTool(tool))
    if (orders.length > 0) reasons.push(`交易类角色不得含下单工具：${orders.join(', ')}`)
  }
  return reasons.length === 0 ? { ok: true } : { ok: false, reasons }
}

/** 递归列出目录里的 json（支持两层）。 */
async function listJsonFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  const files = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      const inner = await readdir(path, { withFileTypes: true }).catch(() => [])
      for (const file of inner) if (file.isFile() && file.name.endsWith('.json')) files.push({ path: join(path, file.name), category: entry.name })
    } else if (entry.isFile() && entry.name.endsWith('.json')) {
      files.push({ path, category: null })
    }
  }
  return files
}

/** 隔离坏文件（复制到 .invalid，不删原文件——arch 可能还要修）。 */
async function isolate(builtinDir, file, reasons, logger) {
  try {
    const dir = join(builtinDir, '.invalid')
    await mkdir(dir, { recursive: true })
    const base = String(file).split(/[\\/]/).pop() ?? 'role.json'
    const name = `${Date.now()}-${base.replace(/[^A-Za-z0-9._-]/g, '_')}`
    await copyFile(file, join(dir, name))
    logger?.(`[team-console] 内置角色已隔离：${file}（${reasons.join('；')}）→ .invalid/${name}`)
  } catch (error) {
    logger?.(`[team-console] 内置角色隔离失败：${file}（${error?.message ?? error}）`)
  }
}

/**
 * 加载并校验内置目录。
 * @returns {Promise<{roles: Map<string, object>, categories: object[], invalid: object[]}>}
 */
export async function loadBuiltinRoles(builtinDir, { logger = () => {}, knownSkills = null } = {}) {
  const files = await listJsonFiles(builtinDir)
  const roles = new Map()
  const invalid = []
  const seen = new Set()
  for (const file of files.sort((a, b) => a.path.localeCompare(b.path))) {
    let parsed = null
    try {
      parsed = JSON.parse(await readFile(file.path, 'utf8'))
    } catch (error) {
      const reasons = [`JSON 解析失败：${error?.message ?? error}`]
      invalid.push({ file: file.path, reasons })
      await isolate(builtinDir, file.path, reasons, logger)
      continue
    }
    const result = validateBuiltinRole(parsed, { expectedCategory: file.category, seenIds: seen, knownSkills })
    if (!result.ok) {
      invalid.push({ file: file.path, id: parsed?.id ?? null, reasons: result.reasons })
      await isolate(builtinDir, file.path, result.reasons, logger)
      continue
    }
    roles.set(parsed.id, { ...parsed, category: parsed.category ?? file.category })
  }
  const categories = BUILTIN_CATEGORIES.map((category) => ({
    id: category.id,
    name: category.name,
    roles: [...roles.values()]
      .filter((role) => role.category === category.id)
      .map((role) => ({
        id: role.id,
        displayName: role.displayName ?? role.name ?? role.id,
        description: role.description ?? '',
        tags: Array.isArray(role.tags) ? role.tags : [],
        recommendedFor: Array.isArray(role.recommendedFor) ? role.recommendedFor : [],
        tools: role.tools ?? [],
        skills: role.skills ?? [],
        persona: role.persona ?? null,
      })),
  })).filter((category) => category.roles.length > 0)
  return { roles, categories, invalid }
}

/** 目录视图（补 installed 标记；`installedIds` 由调用方从 store 读）。 */
/**
 * 内置角色 ↔ 镜像角色的等价映射（同一个"技术角色"在两处 id 不同）。
 * 只用于展示"已存在（镜像）"，不改变 install 语义。
 */
const MIRROR_EQUIVALENTS = {
  'software-architect': 'architect',
  'software-backend': 'backend-engineer',
  'software-code-reviewer': 'code-reviewer',
  'software-data-engineer': 'data-engineer',
  'software-frontend': 'frontend-engineer',
  'software-qa': 'qa-engineer',
  'software-requirements': 'requirements',
  'quant-research': 'quant-researcher',
}

export function catalogView(loaded, installedIds) {
  const categories = loaded.categories.map((category) => ({
    ...category,
    roles: category.roles.map((role) => {
      const installed = installedIds.has(role.id)
      const mapped = MIRROR_EQUIVALENTS[role.id]
      const equivalentId = !installed && mapped !== undefined && installedIds.has(mapped) ? mapped : null
      return { ...role, installed, ...(equivalentId === null ? {} : { equivalentId }) }
    }),
  }))
  const total = categories.reduce((sum, category) => sum + category.roles.length, 0)
  return { categories, total, invalid: loaded.invalid.length }
}

/** 安装内置角色为用户角色（幂等；已存在 → skipped）。 */
export async function installBuiltinRoles({ builtinDir, dataDir, roleIds, logger = () => {}, knownSkills = null }) {
  const requested = Array.isArray(roleIds) ? [...new Set(roleIds.map((id) => String(id)))] : []
  if (requested.length === 0) throw new TcError('tc/validation', 'roleIds 至少 1 个')
  const loaded = await loadBuiltinRoles(builtinDir, { logger, knownSkills })
  const installed = []
  const skipped = []
  const missing = []
  for (const id of requested) {
    const role = loaded.roles.get(id)
    if (role === undefined) {
      missing.push(id)
      continue
    }
    const existing = await readJsonFile(join(dataDir, 'roles', `${id}.json`))
    if (existing.ok) {
      skipped.push({ id, reason: '已存在（镜像或用户角色）' })
      continue
    }
    // 安装时二次校验（目录可能被外部改过）
    const check = validateBuiltinRole(role, { expectedCategory: role.category })
    if (!check.ok) {
      skipped.push({ id, reason: `校验失败：${check.reasons.join('；')}` })
      continue
    }
    const at = new Date().toISOString()
    const userRole = {
      schemaVersion: 1,
      id: role.id,
      roleName: role.name ?? role.id,
      displayName: role.displayName ?? role.id,
      description: role.description ?? '',
      prompt: role.prompt,
      promptSha256: (await import('./roles.js')).sha256(role.prompt),
      provider: role.provider,
      model: role.model,
      reasoningEffort: role.reasoningEffort ?? null,
      fast: role.fast === true,
      tools: role.tools ?? [],
      skills: role.skills ?? [],
      fallbacks: Array.isArray(role.fallbacks) ? role.fallbacks : [],
      enabled: true,
      revision: 1,
      source: 'builtin',
      category: role.category,
      tags: Array.isArray(role.tags) ? role.tags : [],
      installedAt: at,
      updatedAt: at,
    }
    await atomicWriteJson(join(dataDir, 'roles', `${role.id}.json`), userRole)
    installed.push({ id: role.id, displayName: userRole.displayName, category: role.category })
    logger?.(`[team-console] 内置角色已安装：${role.id}`)
  }
  return { installed, skipped, missing, total: installed.length }
}
