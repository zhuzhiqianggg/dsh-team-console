/**
 * builder.apply（t53）：把「对话式建团队」的草案**原子**落库。
 *
 * 约束：
 *   - 先校验、后写入：所有成员一次性校验通过才调用 `store.create`（单次 team.json 写 + 索引写穿透），
 *     任一成员非法 → 整体不落库（返回错误，store 里没有半成品团队）。
 *   - 校验口径沿用 07/13：角色必须存在且 enabled；成员 tools ⊆ 角色 tools（只能收窄）；
 *     保留名拒绝；`promptAppend` 做 **project-leak** 检查（项目文本不进 promptAppend）。
 *   - 审计由 `store.create` 写 `team.create`；草案来源记在团队 `ext.builder`。
 */
import { randomBytes } from 'node:crypto'
import { TcError } from './errors.js'
import { listRoles, getRole } from './roles-store.js'

/** 保留名（与原型 t23 一致）：这些名字不允许作为成员显示名。 */
export const RESERVED_MEMBER_NAMES = new Set([
  'user',
  'system',
  'captain',
  'human',
  'human-user',
  'operator',
  'owner',
  '队长',
  '我',
  '本人',
])

const nowIso = () => new Date().toISOString()
const newMemberId = () => `m_${randomBytes(4).toString('hex')}`

/** project-leak：promptAppend 里出现项目路径/项目键/工作区字样 → 拒绝。 */
const PROJECT_LEAK_PATTERNS = [
  { re: /[A-Za-z]:[\\/][^\s，。；;]*/, label: 'Windows 绝对路径' },
  { re: /\/(Users|home|mnt|opt|srv|var)\/[^\s，。；;]*/, label: 'POSIX 绝对路径' },
  { re: /\bws1_[0-9a-f]{12}\b/, label: 'projectKey' },
  { re: /\bprojectKey\b/i, label: 'projectKey 字段' },
  { re: /D:[\\/]_?Projects?[\\/]|_planning[\\/]|\.dsh[\\/]|agent-roles[\\/]/i, label: '本机项目/DSH 路径' },
]

/** 返回命中的 project-leak 描述，或 null。 */
export function findProjectLeak(text) {
  if (typeof text !== 'string' || text === '') return null
  for (const { re, label } of PROJECT_LEAK_PATTERNS) {
    const match = text.match(re)
    if (match) return { label, snippet: match[0].slice(0, 80) }
  }
  return null
}

/** 归一化草案成员名（name / displayName 两种写法都收）。 */
const memberName = (member) => String(member?.name ?? member?.displayName ?? '').trim()

/**
 * 校验草案并返回可交给 store.create 的入参（**不写盘**）。
 * @param {import('./store.js').TeamConsoleStore} store
 * @param {object} draft
 */
export async function validateDraft(store, draft) {
  if (draft === null || typeof draft !== 'object' || Array.isArray(draft)) {
    throw new TcError('tc/validation', 'draft 必须是对象')
  }
  const teamName = String(draft.teamName ?? draft.displayName ?? '').trim()
  if (teamName === '') throw new TcError('tc/validation', '团队名必填')
  if (teamName.length > 64) throw new TcError('tc/validation', '团队名超长（>64）')

  const rawMembers = Array.isArray(draft.members) ? draft.members : []
  if (rawMembers.length === 0) throw new TcError('tc/validation', '至少需要 1 名成员')

  const { roles } = await listRoles(store.dataDir)
  const roleIndex = new Map(roles.map((role) => [role.id, role]))

  const members = []
  const seenNames = new Set()
  const seenIds = new Set()

  for (const [index, raw] of rawMembers.entries()) {
    const name = memberName(raw)
    if (name === '') throw new TcError('tc/validation', `members[${index}].name 必填`)
    const lower = name.toLowerCase()
    if (RESERVED_MEMBER_NAMES.has(lower)) {
      throw new TcError('tc/reserved-name', `成员名「${name}」是系统/人类保留名，请换一个`, {
        index,
        name,
        reserved: [...RESERVED_MEMBER_NAMES],
      })
    }
    if (seenNames.has(lower)) throw new TcError('tc/validation', `成员名重复：${name}`, { index })
    seenNames.add(lower)

    const roleId = String(raw?.roleId ?? '').trim()
    if (roleId === '') throw new TcError('tc/validation', `members[${index}].roleId 必填`)
    const roleSummary = roleIndex.get(roleId)
    if (roleSummary === undefined) {
      throw new TcError('tc/role-not-found', `角色 ${roleId} 不存在（先建角色或改用镜像角色）`, {
        index,
        roleId,
        known: roles.map((role) => role.id),
      })
    }
    const role = await getRole(store.dataDir, roleId)
    if (role.enabled !== true) {
      throw new TcError('tc/role-disabled', `角色 ${roleId} 未启用，不能派给成员`, { index, roleId })
    }

    const roleTools = new Set(role.tools ?? [])
    const requestedTools = Array.isArray(raw?.tools) ? raw.tools.map((tool) => String(tool)) : []
    const outside = requestedTools.filter((tool) => !roleTools.has(tool))
    if (outside.length > 0) {
      throw new TcError('tc/tool-not-allowed', `成员 ${name} 请求的工具不在角色 ${roleId} 的白名单里：${outside.join(', ')}`, {
        index,
        member: name,
        roleId,
        outside,
        allowed: [...roleTools],
      })
    }

    const promptAppend = raw?.promptAppend === undefined || raw?.promptAppend === null ? '' : String(raw.promptAppend)
    const leak = findProjectLeak(promptAppend)
    if (leak !== null) {
      throw new TcError('tc/project-leak', `成员 ${name} 的 promptAppend 含项目文本（${leak.label}：${leak.snippet}）；项目上下文不应写进成员提示词`, {
        index,
        member: name,
        leak,
      })
    }

    const memberId = raw?.id === undefined ? newMemberId() : String(raw.id)
    if (seenIds.has(memberId)) throw new TcError('tc/validation', `成员 id 重复：${memberId}`, { index })
    seenIds.add(memberId)

    const writeScopes = Array.isArray(raw?.writeScopes)
      ? [...new Set(raw.writeScopes.map((scope) => String(scope)).filter(Boolean))]
      : []

    /** overrides：模型覆盖 + 提示词追加（都在角色定义之上，只能收窄/追加）。 */
    const overrides = {}
    const model = raw?.model
    if (model !== undefined && model !== null && typeof model === 'object') {
      overrides.model = { provider: String(model.provider ?? ''), model: String(model.model ?? '') }
      if (model.reasoningEffort !== undefined) overrides.model.reasoningEffort = String(model.reasoningEffort)
    }
    if (promptAppend !== '') overrides.promptAppend = promptAppend

    /** ext：写范围与收窄后的工具（UI/审计可读）。 */
    const ext = {}
    if (writeScopes.length > 0) ext.writeScopes = writeScopes
    if (requestedTools.length > 0) ext.tools = requestedTools

    members.push({
      id: memberId,
      displayName: name,
      roleId,
      roleName: role.roleName ?? role.name ?? roleId,
      enabled: raw?.enabled === undefined ? true : raw.enabled === true,
      ...(Object.keys(overrides).length > 0 ? { overrides } : {}),
      ...(Object.keys(ext).length > 0 ? { ext } : {}),
    })
  }

  return {
    teamInput: {
      displayName: teamName,
      description: String(draft.description ?? ''),
      goal: String(draft.goal ?? ''),
      tags: ['builder'],
      members,
      ext: {
        builder: {
          appliedAt: nowIso(),
          projectHint: String(draft.projectHint ?? ''),
          source: 'builder.apply',
        },
      },
    },
    projectHint: String(draft.projectHint ?? ''),
  }
}

/**
 * 原子应用草案：校验全部通过后一次 `store.create`（含成员），失败整体不落库。
 * @returns {{teamId, members: {memberId,name,roleId}[], revision, projectHint}}
 */
export async function applyDraft(store, draft) {
  const { teamInput, projectHint } = await validateDraft(store, draft)
  let created
  try {
    created = await store.create(teamInput)
  } catch (error) {
    if (error instanceof TcError) throw error
    throw new TcError('tc/build-failed', `建团队失败（未落库）：${error?.message ?? error}`, { code: error?.code ?? null })
  }
  return {
    teamId: created.team.id,
    members: created.team.members.map((member) => ({
      memberId: member.id,
      name: member.displayName,
      roleId: member.roleId,
    })),
    revision: created.revision,
    projectHint,
  }
}
