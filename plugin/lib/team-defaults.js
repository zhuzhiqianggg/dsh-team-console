/**
 * t88：团队 `defaults` 的读取层补齐。
 *
 * 02 模型里 `defaults` 是团队定义的一部分（`maxMembers`/`requireApproval`/`projectHint`/`model`/
 * `reviewPolicy`），但早期自检/演示团队落盘时没有写这个字段；原型 `views-teams.js`
 * 直接读 `team.defaults.maxMembers` → 旧团队会抛 TypeError（页面崩）。
 *
 * 这里统一在**读取层**补齐（不写盘、不改历史文件），并对旧字段 `defaults.workspaceHint`
 * 做兼容读（映射到 `projectHint`）。
 */

/** 默认值（与 02 §4 一致）。 */
export const TEAM_DEFAULTS = Object.freeze({
  maxMembers: 8,
  requireApproval: true,
  projectHint: null,
})

/** 把任意值收敛成 1–32 的整数。 */
function clampMaxMembers(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return TEAM_DEFAULTS.maxMembers
  const int = Math.trunc(number)
  if (int < 1) return 1
  if (int > 32) return 32
  return int
}

/**
 * 返回带 `defaults` 的团队视图（纯函数，不修改入参）。
 * @param {object} team 从 team.json 读出的对象
 * @returns {object} 新对象（浅拷贝 team + 合并后的 defaults）
 */
export function withTeamDefaults(team) {
  if (team === null || typeof team !== 'object') return team
  const current = team.defaults !== null && typeof team.defaults === 'object' ? team.defaults : {}
  const projectHint =
    current.projectHint !== undefined
      ? current.projectHint
      : current.workspaceHint !== undefined
        ? current.workspaceHint
        : TEAM_DEFAULTS.projectHint
  const defaults = {
    ...current,
    maxMembers: clampMaxMembers(current.maxMembers),
    requireApproval: current.requireApproval === undefined ? TEAM_DEFAULTS.requireApproval : current.requireApproval !== false,
    projectHint: projectHint ?? null,
  }
  return { ...team, defaults }
}

/** 批量补齐（list / snapshot 用）。 */
export function withTeamDefaultsAll(teams) {
  return Array.isArray(teams) ? teams.map((team) => withTeamDefaults(team)) : teams
}
