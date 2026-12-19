/**
 * t124：成员写入规则（在 `store.upsertMember` 之前做**跨表校验**，store 本身不知道角色表）。
 *
 * 规则：
 *   - `skills` 必须在角色 `skills` 允许集内；角色 `skills` 为空 = 不限制（放行）；
 *   - `fallbacks`/`limits`/`notes` 的结构与范围在 `lib/validate.js` 校验；
 *   - 失败统一 `tc/validation`，`details.field` 指明字段，便于成员页就地报错。
 */
import { TcError } from './errors.js'
import { getRole } from './roles-store.js'

/**
 * @param {import('./store.js').TeamConsoleStore} store
 * @param {{teamId: string, member: object, expectedRevision?: number, actor?: string, projectKey?: string}} input
 */
export async function upsertMemberWithRules(store, input = {}) {
  const member = input.member
  if (member !== null && typeof member === 'object' && Array.isArray(member.skills) && member.skills.length > 0) {
    let role = null
    try {
      role = await getRole(store.dataDir, String(member.roleId ?? ''))
    } catch {
      role = null
    }
    const allowed = Array.isArray(role?.skills) ? role.skills : []
    if (allowed.length > 0) {
      const outside = member.skills.filter((skill) => !allowed.includes(skill))
      if (outside.length > 0) {
        throw new TcError('tc/validation', `成员技能不在角色 ${member.roleId} 的允许集内：${outside.join(', ')}`, {
          field: 'skills',
          outside,
          allowed,
        })
      }
    }
  }
  return store.upsertMember(input)
}
