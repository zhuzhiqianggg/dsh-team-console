/**
 * t159：团队/成员兼容操作（UI 已在调用、Host 缺实现的那批）。
 *
 * 只做"组合现有 store 能力"，不新增存储：
 *   - duplicateTeam：读定义 → 复制为新团队（成员重新生成 id，ext 标记来源）
 *   - renameMember / setMemberEnabled：读成员 → 合并 → upsertMember（走校验/CAS/审计）
 *   - memberSummary：成员状态计数（active/disabled/roles）
 */
import { randomBytes } from 'node:crypto'
import { TcError } from './errors.js'
import { getRole, listRoles } from './roles-store.js'
import { loadBuiltinRoles } from './builtin-roles.js'

// 与 validate.js 的 MEMBER_ID_RE（m_ + 8 hex）保持一致
const newMemberId = () => `m_${randomBytes(4).toString('hex')}`

/** 复制团队（成员 id 重生成，团队 id 由 store 生成）。 */
export async function duplicateTeam(store, input = {}) {
  const teamId = String(input.teamId ?? '')
  if (teamId === '') throw new TcError('tc/validation', 'teamId 必填')
  const { team } = await store.get(teamId)
  const suffix = input.newName === undefined ? `（副本 ${team.displayName}）` : String(input.newName)
  const members = (Array.isArray(team.members) ? team.members : []).map((member) => ({
    id: newMemberId(),
    displayName: member.displayName,
    roleId: member.roleId,
    roleName: member.roleName,
    enabled: member.enabled !== false,
    // t159 加固：复制成员扩展（writeScopes/notes 等都在 ext 里，丢了会让 G7 并发保护失效）
    ...(member.ext === undefined ? {} : { ext: { ...member.ext } }),
    ...(member.overrides === undefined ? {} : { overrides: member.overrides }),
    ...(member.skills === undefined ? {} : { skills: member.skills }),
    ...(member.fallbacks === undefined ? {} : { fallbacks: member.fallbacks }),
    ...(member.limits === undefined ? {} : { limits: member.limits }),
    ...(member.notes === undefined ? {} : { notes: member.notes }),
    // 写范围等 G7 字段挂在 member.ext（t158 复核：漏复制会让副本失去并发保护）
    ...(member.ext === undefined ? {} : { ext: member.ext }),
  }))
  const created = await store.create({
    displayName: suffix.length > 60 ? suffix.slice(0, 60) : suffix,
    description: team.description ?? '',
    goal: team.goal ?? '',
    tags: Array.isArray(team.tags) ? team.tags : [],
    members,
    ext: { ...(team.ext ?? {}), copiedFrom: team.id, copiedAt: new Date().toISOString() },
  })
  return { teamId: created.team.id, team: created.team, sourceTeamId: team.id }
}

/** 读成员并构造 upsertMember 需要的完整对象。 */
async function memberContext(store, teamId, memberId) {
  if (typeof teamId !== 'string' || teamId === '') throw new TcError('tc/validation', 'teamId 必填')
  if (typeof memberId !== 'string' || memberId === '') throw new TcError('tc/validation', 'memberId 必填')
  const { team, revision } = await store.get(teamId)
  const member = (Array.isArray(team.members) ? team.members : []).find((item) => item.id === memberId)
  if (member === undefined) throw new TcError('tc/not-found', `成员 ${memberId} 不在团队 ${teamId}`, { teamId, memberId })
  return { team, revision, member }
}

/** 成员改名（只改 displayName，其余字段原样保留）。 */
export async function renameMember(store, input = {}) {
  const { teamId, memberId } = input
  const { revision, member } = await memberContext(store, String(teamId ?? ''), String(memberId ?? ''))
  const displayName = String(input.displayName ?? input.name ?? '').trim()
  if (displayName === '') throw new TcError('tc/validation', '成员名必填', { field: 'displayName' })
  const next = { ...member, displayName }
  const result = await store.upsertMember({ teamId, member: next, expectedRevision: revision })
  return { member: result.member, revision: result.revision }
}

/** 启用/停用成员。 */
export async function setMemberEnabled(store, input = {}) {
  const { teamId, memberId } = input
  const { revision, member } = await memberContext(store, String(teamId ?? ''), String(memberId ?? ''))
  const enabled = input.enabled === undefined ? true : Boolean(input.enabled)
  const next = { ...member, enabled }
  const result = await store.upsertMember({ teamId, member: next, expectedRevision: revision })
  return { member: result.member, revision: result.revision, enabled }
}

/** 成员状态摘要（供列表/看板快速计数）。 */
export async function memberSummary(store, input = {}) {
  const teamId = String(input.teamId ?? '')
  if (teamId === '') throw new TcError('tc/validation', 'teamId 必填')
  const { team } = await store.get(teamId)
  const members = Array.isArray(team.members) ? team.members : []
  const byRole = {}
  for (const member of members) byRole[member.roleId] = (byRole[member.roleId] ?? 0) + 1
  return {
    teamId,
    total: members.length,
    active: members.filter((member) => member.enabled !== false).length,
    disabled: members.filter((member) => member.enabled === false).length,
    byRole,
  }
}

/** t200：从模板团队复制（成员 id 重生成；profile/sharedPrompt/leader 一并复制）。 */
export async function createTeamFromTemplate(store, input = {}) {
  const templateId = String(input.fromTemplate ?? '')
  if (templateId === '') throw new TcError('tc/validation', 'fromTemplate 必填')
  const { team } = await store.get(templateId)
  const idMap = new Map()
  const members = (Array.isArray(team.members) ? team.members : []).map((member) => {
    const nextId = newMemberId()
    idMap.set(member.id, nextId)
    return {
      id: nextId,
      displayName: member.displayName,
      ...(member.roleId === undefined || member.roleId === null ? {} : { roleId: member.roleId, roleName: member.roleName ?? member.roleId }),
      enabled: member.enabled !== false,
      ...(member.profile === undefined ? {} : { profile: member.profile }),
      ...(member.ext === undefined ? {} : { ext: { ...member.ext } }),
      ...(member.overrides === undefined ? {} : { overrides: member.overrides }),
      ...(member.skills === undefined ? {} : { skills: member.skills }),
      ...(member.fallbacks === undefined ? {} : { fallbacks: member.fallbacks }),
      ...(member.limits === undefined ? {} : { limits: member.limits }),
      ...(member.notes === undefined ? {} : { notes: member.notes }),
    }
  })
  const sourceLeader = team.leaderId ?? (Array.isArray(team.members) ? team.members[0]?.id : null)
  const leaderId = input.leaderId !== undefined ? String(input.leaderId) : idMap.get(sourceLeader) ?? members[0]?.id ?? null
  const created = await store.create({
    displayName: String(input.displayName ?? `${team.displayName}（副本）`),
    description: team.description ?? '',
    goal: team.goal ?? '',
    tags: Array.isArray(team.tags) ? team.tags : [],
    sharedPrompt: input.sharedPrompt ?? team.sharedPrompt ?? '',
    sharedNotes: input.sharedNotes ?? team.sharedNotes ?? '',
    leaderId,
    ext: { ...(team.ext ?? {}), copiedFrom: team.id, copiedAt: new Date().toISOString() },
    members,
  })
  return { teamId: created.team.id, team: created.team, sourceTeamId: team.id }
}

/**
 * t202：角色 → 团队（把角色当模板一键生成团队）。
 * 角色可以是用户/镜像（roles-store）或内置模板（plugin/builtin/roles）。
 */
export async function createTeamFromRole(store, { roleId, displayName = null, projectKey = null, builtinDir = null } = {}) {
  const id = String(roleId ?? '')
  if (id === '') throw new TcError('tc/validation', 'fromRole 必填')
  let role = await getRole(store.dataDir, id).catch(() => null)
  if (role === null && builtinDir !== null) {
    const loaded = await loadBuiltinRoles(builtinDir, { logger: () => {} })
    role = loaded.roles.get(id) ?? null
  }
  if (role === null) throw new TcError('tc/role-not-found', `角色 ${id} 不存在（用户/镜像/内置都没有）`, { roleId: id })
  const profile = {
    prompt: role.prompt,
    model: role.provider || role.model ? { provider: role.provider ?? null, model: role.model ?? null, reasoningEffort: role.reasoningEffort ?? null, fast: role.fast === true } : null,
    tools: Array.isArray(role.tools) ? [...role.tools] : [],
    skills: Array.isArray(role.skills) ? [...role.skills] : [],
    persona: role.persona ?? null,
  }
  const member = {
    displayName: role.displayName ?? role.roleName ?? id,
    roleId: id,
    roleName: role.roleName ?? id,
    enabled: true,
    profile,
    ...(projectKey === null ? {} : { ext: { projectHint: projectKey } }),
  }
  const created = await store.create({
    displayName: displayName ?? role.displayName ?? id,
    description: role.description ?? '',
    sharedPrompt: role.description ?? '',
    sharedNotes: '',
    leaderId: null,
    members: [member],
    ext: { fromRole: id, source: role.source ?? 'builtin' },
  })
  const team = created.team
  const leaderId = team.members[0].id
  const updated = await store.update(team.id, { leaderId })
  return { team: { ...updated.team }, member: updated.team.members[0], fromRole: id }
}

/** t202：可用模板列表（内置 + 已安装镜像/用户角色；不含 prompt 正文）。 */
export async function listTeamTemplates({ dataDir, builtinDir }) {
  const items = new Map()
  const builtin = builtinDir === null ? { roles: new Map() } : await loadBuiltinRoles(builtinDir, { logger: () => {} }).catch(() => ({ roles: new Map() }))
  const categoryNames = new Map((builtin.categories ?? []).map((category) => [category.id, category.name ?? category.id]))
  for (const role of builtin.roles.values()) {
    items.set(role.id, {
      roleId: role.id,
      displayName: role.displayName ?? role.name ?? role.id,
      category: categoryNames.get(role.category) ?? role.category ?? '通用',
      description: role.description ?? '',
      toolCount: Array.isArray(role.tools) ? role.tools.length : 0,
      skillCount: Array.isArray(role.skills) ? role.skills.length : 0,
      source: 'builtin',
    })
  }
  const { roles } = await listRoles(dataDir).catch(() => ({ roles: [] }))
  for (const role of roles) {
    // 镜像角色已由内置模板覆盖，不再重复；编辑生成的 -copy 副本不当模板
    if (role.source === 'agent-roles') continue
    if (/-copy\d*$/.test(String(role.id))) continue
    const full = await getRole(dataDir, role.id).catch(() => null)
    if (full === null) continue
    items.set(role.id, {
      roleId: role.id,
      displayName: role.displayName ?? role.id,
      category: full.category ?? '自定义',
      description: full.description ?? '',
      toolCount: Array.isArray(full.tools) ? full.tools.length : 0,
      skillCount: Array.isArray(full.skills) ? full.skills.length : 0,
      source: role.source === 'agent-roles' ? 'mirror' : 'user',
    })
  }
  const list = [...items.values()].sort((a, b) => String(a.category ?? '').localeCompare(String(b.category ?? '')) || a.displayName.localeCompare(b.displayName))
  return { items: list, total: list.length }
}
