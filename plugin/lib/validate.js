/**
 * 实体校验：只做 02 §3 / §9 里能静态判断的部分（不做跨文件引用检查）。
 * 所有函数返回**规范化后的副本**，绝不原地修改入参。
 */
import { randomBytes } from 'node:crypto'
import { TcError } from './errors.js'

export const TEAM_ID_RE = /^t_[0-9a-f]{8}$/
export const MEMBER_ID_RE = /^m_[0-9a-f]{8,16}$/
export const ROLE_ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/

export const NAME_MAX = 64
export const DESCRIPTION_MAX = 2000
export const GOAL_MAX = 4000
export const TAG_MAX_COUNT = 16
export const TAG_MAX_LEN = 32
export const PROMPT_APPEND_MAX = 20_000

/** 生成 `t_xxxxxxxx`。 */
export const newTeamId = () => `t_${randomBytes(4).toString('hex')}`
/** 生成 `m_xxxxxxxx`。 */
export const newMemberId = () => `m_${randomBytes(4).toString('hex')}`
/** 生成审计条目 id（时间前缀便于排序）。 */
export const newAuditId = () => `a_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`

const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const fail = (message, details) => {
  throw new TcError('tc/validation', message, details)
}

/** 单行文本：去首尾空白 + 长度 + 禁止控制字符。 */
export function validateText(value, label, max, { required = false } = {}) {
  if (value === undefined || value === null) {
    if (required) fail(`${label}必填`)
    return ''
  }
  if (typeof value !== 'string') fail(`${label}必须是字符串`)
  const text = value.trim()
  if (required && text === '') fail(`${label}不能为空`)
  if (text.length > max) fail(`${label}超长（${text.length} > ${max}）`)
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) fail(`${label}包含控制字符`)
  return text
}

/** 团队显示名（1–64）。 */
export const validateDisplayName = (value, label = '团队名') =>
  validateText(value, label, NAME_MAX, { required: true })

/** 标签数组：≤16 项、每项 ≤32、去重保序。 */
export function validateTags(value) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) fail('tags 必须是字符串数组')
  if (value.length > TAG_MAX_COUNT) fail(`tags 最多 ${TAG_MAX_COUNT} 项`)
  const seen = new Set()
  const tags = []
  for (const item of value) {
    const tag = validateText(item, 'tags 项', TAG_MAX_LEN)
    if (tag === '') continue
    if (seen.has(tag)) continue
    seen.add(tag)
    tags.push(tag)
  }
  return tags
}

/** 角色 id：小写 kebab。 */
export function validateRoleId(value) {
  const text = validateText(value, 'roleId', 48, { required: true })
  if (!ROLE_ID_RE.test(text)) fail(`roleId 非法：${text}`)
  return text
}

/** 成员覆盖项（只能收窄工具，不能扩权——扩权判断需要角色白名单，留给 Host 的权限层）。 */
export function validateOverrides(value) {
  if (value === undefined || value === null) return undefined
  if (!isPlainObject(value)) fail('overrides 必须是对象')
  const out = {}
  // t67/F5：空字符串 / null / 缺省都表示「未覆盖（跟随角色）」，不再报 tc/validation。
  const blank = (item) => item === undefined || item === null || (typeof item === 'string' && item.trim() === '')
  if (!blank(value.promptAppend)) {
    out.promptAppend = validateText(value.promptAppend, 'promptAppend', PROMPT_APPEND_MAX)
  }
  if (!blank(value.model)) {
    if (!isPlainObject(value.model)) fail('overrides.model 必须是对象（或用空表示跟随角色）')
    const provider = value.model.provider
    const model = value.model.model
    // 部分字段为空 → 视为「未覆盖」整体模型路由（避免半截路由）。
    if (!blank(provider) || !blank(model)) {
      out.model = {
        provider: validateText(provider, 'provider', 64, { required: true }),
        model: validateText(model, 'model', 128, { required: true }),
        ...(blank(value.model.reasoningEffort)
          ? {}
          : { reasoningEffort: validateText(value.model.reasoningEffort, 'reasoningEffort', 32) }),
      }
    }
  }
  if (value.tools !== undefined) {
    if (!isPlainObject(value.tools)) fail('overrides.tools 必须是对象')
    const pick = (list, label) => {
      if (list === undefined || list === null) return undefined
      if (!Array.isArray(list)) fail(`overrides.tools.${label} 必须是字符串数组`)
      return [...new Set(list.map((item) => validateText(item, `tools.${label}`, 64, { required: true })))]
    }
    const allow = pick(value.tools.allow, 'allow')
    const deny = pick(value.tools.deny, 'deny')
    out.tools = { ...(allow ? { allow } : {}), ...(deny ? { deny } : {}) }
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/**
 * 成员校验：id 可缺省（自动生成）；displayName 必填且 1–64。
 * @param {unknown} value
 * @param {{ existingIds?: string[] }} [options]
 */
/** 字符串数组（去重、限长、可选上限）。 */
function validateStringList(value, label, { maxItems = 32, maxLength = 64 } = {}) {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value)) fail(`${label} 必须是字符串数组`)
  if (value.length > maxItems) fail(`${label} 最多 ${maxItems} 项`)
  const out = []
  for (const item of value) {
    const text = validateText(item, label, maxLength)
    if (text !== '' && !out.includes(text)) out.push(text)
  }
  return out
}

/** t124：模型降级链 `[{provider, model, reasoningEffort?}]`。 */
function validateFallbacks(value) {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value)) fail('fallbacks 必须是数组')
  if (value.length > 5) fail('fallbacks 最多 5 项')
  return value.map((item, index) => {
    if (!isPlainObject(item)) fail(`fallbacks[${index}] 必须是对象`)
    return {
      provider: validateText(item.provider, `fallbacks[${index}].provider`, 64, { required: true }),
      model: validateText(item.model, `fallbacks[${index}].model`, 128, { required: true }),
      ...(item.reasoningEffort === undefined || item.reasoningEffort === null
        ? {}
        : { reasoningEffort: validateText(item.reasoningEffort, `fallbacks[${index}].reasoningEffort`, 32) }),
    }
  })
}

/** t124：成员限额 `{maxConcurrent?, retry?, timeoutSec?}`，非负整数且各有上限。 */
function validateLimits(value) {
  if (value === undefined || value === null) return undefined
  if (!isPlainObject(value)) fail('limits 必须是对象')
    // t124 新口径（maxConcurrent/retry/timeoutSec）+ 旧口径（maxTurns/maxTokens/timeoutMs）都接受，便于兼容
  const bounds = { maxConcurrent: 32, retry: 10, timeoutSec: 86400, maxTurns: 200, maxTokens: 2000000, timeoutMs: 86400000 }
  const out = {}
  for (const [key, max] of Object.entries(bounds)) {
    if (value[key] === undefined || value[key] === null) continue
    const number = Number(value[key])
    if (!Number.isInteger(number) || number < 0) fail(`limits.${key} 必须是非负整数`)
    if (number > max) fail(`limits.${key} 不能超过 ${max}`)
    out[key] = number
  }
  return Object.keys(out).length > 0 ? out : undefined
}
export function validateMember(value) {
  if (!isPlainObject(value)) fail('member 必须是对象')
  let id = value.id
  if (id === undefined || id === null || id === '') id = newMemberId()
  else {
    id = validateText(id, 'member.id', 32, { required: true })
    if (!MEMBER_ID_RE.test(id)) fail(`member.id 非法：${id}`)
  }
  const displayName = validateDisplayName(value.displayName, '成员名')
  const hasProfile = value.profile !== null && typeof value.profile === 'object' && !Array.isArray(value.profile)
  // t198：有 profile 时 roleId 可省略（仅作来源记录）
  const roleId = hasProfile && (value.roleId === undefined || value.roleId === null || value.roleId === '') ? null : validateRoleId(value.roleId)
  const roleName =
    value.roleName === undefined || value.roleName === null
      ? roleId ?? '自定义'
      : validateText(value.roleName, 'roleName', NAME_MAX, { required: true })
  const enabled = value.enabled === undefined ? true : Boolean(value.enabled)
  const overrides = validateOverrides(value.overrides)
  // t124：成员页 10 组配置需要的字段（全部可选，缺省不写）
  const skills = validateStringList(value.skills, 'skills')
  const fallbacks = validateFallbacks(value.fallbacks)
  const limits = validateLimits(value.limits)
  const notes = value.notes === undefined || value.notes === null ? undefined : validateText(value.notes, 'notes', 500)
  return {
    id,
    displayName,
    roleId,
    roleName,
    enabled,
    ...(overrides ? { overrides } : {}),
    ...(skills !== undefined ? { skills } : {}),
    ...(fallbacks !== undefined ? { fallbacks } : {}),
    ...(limits !== undefined ? { limits } : {}),
    ...(notes !== undefined ? { notes } : {}),
    // t198：成员 profile（能力自带；由 service 归一/校验）
    ...(value.profile !== undefined && value.profile !== null ? { profile: value.profile } : {}),
    ...(value.ext === undefined ? {} : { ext: value.ext }),
  }
}
/**
 * 团队创建/更新的入参校验。
 * @param {unknown} value
 * @param {{ partial?: boolean }} [options]
 */
export function validateTeamPatch(value, options = {}) {
  if (!isPlainObject(value)) fail('team 入参必须是对象')
  const { partial = false } = options
  const out = {}
  if (!partial || value.displayName !== undefined) {
    out.displayName = validateDisplayName(value.displayName)
  }
  if (!partial || value.description !== undefined) {
    out.description = validateText(value.description, '团队描述', DESCRIPTION_MAX)
  }
  if (!partial || value.goal !== undefined) {
    out.goal = validateText(value.goal, '团队目标', GOAL_MAX)
  }
  if (!partial || value.tags !== undefined) {
    out.tags = validateTags(value.tags)
  }
  if (value.ext !== undefined) {
    if (!isPlainObject(value.ext)) fail('ext 必须是对象')
    out.ext = value.ext
  }
  // t200：团队级公共配置（leader / 共享上下文 / 共享备注）
  if (value.leaderId !== undefined) {
    out.leaderId = value.leaderId === null ? null : validateText(value.leaderId, 'leaderId', 32)
  }
  if (value.sharedPrompt !== undefined) out.sharedPrompt = validateText(value.sharedPrompt, 'sharedPrompt', 4000)
  if (value.sharedNotes !== undefined) out.sharedNotes = validateText(value.sharedNotes, 'sharedNotes', 2000)
  return out
}

/**
 * 创建时整队校验：团队字段 + 初始成员（成员 id/名字互不重复）。
 * @param {unknown} value
 */
export function validateTeamDraft(value) {
  const team = validateTeamPatch(value, { partial: false })
  const raw = value.members
  if (raw === undefined || raw === null) return { ...team, members: [] }
  if (!Array.isArray(raw)) fail('members 必须是数组')
  const seenIds = new Set()
  const seenNames = new Set()
  const members = raw.map((item) => {
    const member = validateMember(item)
    if (seenIds.has(member.id)) fail(`成员 id 重复：${member.id}`)
    const key = member.displayName.toLowerCase()
    if (seenNames.has(key)) fail(`成员名重复：${member.displayName}`)
    seenIds.add(member.id)
    seenNames.add(key)
    return member
  })
  // t200：leader 必须是本团队成员；缺省取第一个成员；共享字段补默认
  const leaderId = team.leaderId === undefined || team.leaderId === null ? members[0]?.id ?? null : team.leaderId
  if (leaderId !== null && !members.some((member) => member.id === leaderId)) {
    fail(`leaderId 不在团队成员中：${leaderId}`)
  }
  return {
    ...team,
    leaderId,
    sharedPrompt: typeof team.sharedPrompt === 'string' ? team.sharedPrompt : '',
    sharedNotes: typeof team.sharedNotes === 'string' ? team.sharedNotes : '',
    members,
  }
}
