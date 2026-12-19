/**
 * G5 成员换角色（t115）。
 *
 * 换角色 = 更新团队成员的 `roleId/roleName`，并按新角色重新解析默认 `tools/skills`（写进 `ext`），
 * 同时记录 `ext.roleChangedAt` 与 `ext.roleSnapshot`（**团队定义层**的历史锚点）。
 *
 * 重要边界：
 *   - **不触碰任何 run.json**：已启动的运行保留启动时的成员角色快照（历史不可变）；
 *   - 已显式覆盖的 `overrides.model` 保留（那是用户意图），不因换角色被清掉；
 *   - 换角色走 `store.upsertMember`（CAS + 审计），角色必须存在且 enabled。
 */
import { TcError } from './errors.js'
import { getRole } from './roles-store.js'
import { withMemberContracts } from './member-contract.js'

/**
 * @param {import('./store.js').TeamConsoleStore} store
 * @param {{teamId:string, memberId:string, roleId:string, expectedRevision?:number, actor?:string}} input
 */
export async function setMemberRole(store, input = {}) {
  const teamId = String(input.teamId ?? '')
  const memberId = String(input.memberId ?? '')
  const roleId = String(input.roleId ?? '')
  if (teamId === '') throw new TcError('tc/validation', 'teamId 必填')
  if (memberId === '') throw new TcError('tc/validation', 'memberId 必填')
  if (roleId === '') throw new TcError('tc/validation', 'roleId 必填')

  const { team } = await store.get(teamId)
  const member = team.members.find((item) => item.id === memberId)
  if (member === undefined) throw new TcError('tc/not-found', `成员 ${memberId} 不在团队 ${teamId}`, { teamId, memberId })

  let role
  try {
    role = await getRole(store.dataDir, roleId)
  } catch (error) {
    if (error instanceof TcError && error.code === 'tc/not-found') {
      throw new TcError('tc/role-not-found', `角色 ${roleId} 不存在`, { roleId })
    }
    throw error
  }
  if (role.enabled !== true) throw new TcError('tc/role-disabled', `角色 ${roleId} 未启用，不能派给成员`, { roleId })

  if (member.roleId === roleId) {
    return { team: (await store.get(teamId)).team, member, revision: team.revision, unchanged: true }
  }

  const ext = member.ext !== null && typeof member.ext === 'object' ? { ...member.ext } : {}
  const roleSnapshot = {
    from: member.roleId ?? null,
    to: roleId,
    roleName: role.roleName ?? role.name ?? roleId,
    provider: role.provider ?? null,
    model: role.model ?? null,
    tools: Array.isArray(role.tools) ? role.tools : [],
    skills: Array.isArray(role.skills) ? role.skills : [],
    at: new Date().toISOString(),
  }
  ext.tools = Array.isArray(role.tools) ? role.tools : []
  ext.skills = Array.isArray(role.skills) ? role.skills : []
  ext.roleChangedAt = roleSnapshot.at
  ext.roleHistory = [...(Array.isArray(ext.roleHistory) ? ext.roleHistory : []).slice(-9), roleSnapshot]

  const result = await store.upsertMember({
    teamId,
    member: {
      ...member,
      roleId,
      roleName: role.roleName ?? role.name ?? roleId,
      ext,
    },
    ...(Number.isInteger(input.expectedRevision) ? { expectedRevision: input.expectedRevision } : {}),
    ...(typeof input.actor === 'string' ? { actor: input.actor } : {}),
  })

  const withContracts = await withMemberContracts(store.dataDir, { members: [result.member] })
  return {
    team: result.team ?? (await store.get(teamId)).team,
    member: withContracts.members[0],
    revision: result.revision,
    unchanged: false,
    roleSnapshot,
  }
}
