/**
 * t99：成员契约规范化（配合 t98 前端）。
 *
 * 原型 `preflight` 直接读 `member.model.provider`，但 `team.json` 里的成员只有 `overrides.model`（可选），
 * 未覆盖时就是 `undefined` → 崩。Host 在**读取/写入返回**时统一补成对象：
 *
 *   - 成员覆盖了模型 → `{ provider, model, reasoningEffort, source:'member' }`
 *   - 未覆盖 → 回填角色模型 → `source:'role'`
 *   - 角色也没有 → `{ provider:null, model:null, reasoningEffort:null, source:'unset' }`（**不留 null**）
 *
 * 同时 `tools` / `writeScopes` / `skills` 恒为数组（缺失 → `[]`）。
 */
import { listRoles, getRole } from './roles-store.js'
import { profileFromRole } from './member-profile.js'

const asArray = (value) => (Array.isArray(value) ? value : [])

/**
 * 规范化单个成员。
 * @param {object} member team.json 里的成员
 * @param {object|null} role 该成员的角色（roles-store 的 summary 或原文）
 * @returns {object} 新成员对象（不改入参）
 */
export function normalizeMember(member, role = null) {
  if (member === null || typeof member !== 'object') return member
  const overrides = member.overrides !== null && typeof member.overrides === 'object' ? member.overrides : {}
  const ext = member.ext !== null && typeof member.ext === 'object' ? member.ext : {}
  const overrideModel = overrides.model !== null && typeof overrides.model === 'object' ? overrides.model : null

  let model
  if (overrideModel !== null && (overrideModel.provider || overrideModel.model)) {
    model = {
      provider: overrideModel.provider ?? null,
      model: overrideModel.model ?? null,
      reasoningEffort: overrideModel.reasoningEffort ?? null,
      source: 'member',
    }
  } else if (role !== null && typeof role === 'object' && (role.provider || role.model)) {
    model = {
      provider: role.provider ?? null,
      model: role.model ?? null,
      reasoningEffort: role.reasoningEffort ?? null,
      source: 'role',
    }
  } else {
    model = { provider: null, model: null, reasoningEffort: null, source: 'unset' }
  }

  // 工具优先级：成员 ext.tools（builder 收窄后的实际集合）> overrides.tools.allow > 角色 tools
  const extTools = asArray(ext.tools)
  const overrideTools = asArray(overrides.tools?.allow)
  const tools = extTools.length > 0 ? extTools : overrideTools.length > 0 ? overrideTools : asArray(role?.tools)
  const writeScopes = asArray(ext.writeScopes).length > 0 ? asArray(ext.writeScopes) : asArray(overrides.writeScopes ?? role?.overrides?.writeScopes)
  // t124：成员级 skills/fallbacks（显式配置）优先于 ext/角色；limits/notes 原样透出
  const skills =
    asArray(member.skills).length > 0
      ? asArray(member.skills)
      : asArray(ext.skills).length > 0
        ? asArray(ext.skills)
        : asArray(overrides.skills ?? role?.skills)
  const fallbacks = asArray(member.fallbacks).length > 0 ? asArray(member.fallbacks) : asArray(role?.fallbacks)
  const limits = member.limits !== null && typeof member.limits === 'object' ? member.limits : null
  const notes = typeof member.notes === 'string' ? member.notes : ''
  // t198：成员 profile（自带优先；旧成员由角色生成只读 profile，不写盘）
  const profile = member.profile !== null && typeof member.profile === 'object' ? member.profile : profileFromRole(role)

  return {
    ...member,
    model,
    tools,
    writeScopes,
    skills,
    fallbacks,
    limits,
    notes,
    profile,
  }
}

/** 团队（含 members）整体规范化；roles 通过 `loadRoleMap` 预先取好。 */
export function normalizeTeamMembers(team, roleMap) {
  if (team === null || typeof team !== 'object') return team
  if (!Array.isArray(team.members)) return team
  return {
    ...team,
    members: team.members.map((member) => normalizeMember(member, roleMap?.get?.(member.roleId) ?? null)),
  }
}

/**
 * 读 dataDir 里的角色摘要（id → {provider, model, reasoningEffort, tools, skills}）。
 * 读失败/无角色目录时返回空 Map（成员 model 落到 `source:'unset'`，不抛）。
 * @param {string} dataDir
 */
export async function loadRoleMap(dataDir) {
  const map = new Map()
  try {
    const { roles } = await listRoles(dataDir)
    for (const role of roles) {
      // t198：只读回退 profile 需要完整 prompt（listRoles 是轻量字段）
      const full = await getRole(dataDir, role.id).catch(() => null)
      map.set(role.id, full ?? role)
    }
  } catch {
    /* 角色目录不可读 → 空 Map */
  }
  return map
}

/** 一步到位：读角色表 + 规范化团队（teams.get / teams.list 用）。 */
export async function withMemberContracts(dataDir, team) {
  if (team === null || typeof team !== 'object') return team
  if (!Array.isArray(team.members) || team.members.length === 0) return normalizeTeamMembers(team, new Map())
  const roleMap = await loadRoleMap(dataDir)
  return normalizeTeamMembers(team, roleMap)
}
