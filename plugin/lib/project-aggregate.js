/**
 * t190：projects.get/list 聚合（成员 / 任务 / blocked / nextAction / sessionsCount）。
 *
 * 原则：scanRuns 只做一次；单项目失败 → 字段 null + reasons[]，不拖垮其他项目；字段取不到就给 null，不编。
 */
import { join } from 'node:path'
import { stat } from 'node:fs/promises'
import { readJsonFile } from './fsx.js'
import { listInbox } from './inbox.js'
import { ACTIVE_RUN_STATES, isActiveRunState } from './run-states.js'

const ACTIVE_STATES = new Set(ACTIVE_RUN_STATES)

/** run.state → UI 主按钮动作。 */
export function nextActionFor(run) {
  if (run === null || run === undefined) return 'none'
  if (run.state === 'staged') return 'approve'
  if (run.state === 'paused') return 'resume'
  if (run.state === 'running') return 'open-board'
  return 'none'
}

function taskRows(run) {
  const tasks = Array.isArray(run?.tasks) ? run.tasks : []
  return tasks.map((task) => ({
    id: task?.id ?? null,
    title: task?.title ?? task?.subject ?? null,
    state: task?.state ?? task?.status ?? null,
    // t195：任务板绑定（projects.get 合并优先用它匹配）
    boardTaskId: task?.boardTaskId ?? null,
    boardError: task?.boardError ?? null,
  }))
}

/**
 * 聚合单个项目。
 * @returns {Promise<object>}
 */
export async function enrichProject({ store, runs, dataDir }, project, locations, { withMembers = true } = {}) {
  const projectKey = project.projectKey
  const reasons = []
  let team = null
  try {
    team = (await store.get(project.teamId)).team
  } catch (error) {
    reasons.push(`团队不可读：${error?.message ?? error}`)
    team = null
  }
  // 项目下 run 摘要（locations 已按 projectKey 过滤；再兜底一次）
  const projectLocations = locations.filter((location) => location.projectKey === projectKey || location.run?.projectKey === projectKey)
  const runSummaries = []
  for (const location of projectLocations) {
    const run = location.run
    let unreadByMember = new Map()
    if (withMembers) {
      const box = await listInbox(dataDir, { runId: run.id, unreadOnly: true, limit: 200 }).catch(() => ({ items: [] }))
      for (const item of box.items ?? []) {
        const memberId = item.refs?.memberId ?? null
        if (memberId === null) continue
        unreadByMember.set(memberId, (unreadByMember.get(memberId) ?? 0) + 1)
      }
    }
    runSummaries.push({
      runId: run.id,
      state: run.state,
      createdAt: run.createdAt ?? null,
      updatedAt: run.updatedAt ?? null,
      members: (run.members ?? []).length,
      activeMembers: (run.members ?? []).filter((member) => member.status === 'running').length,
      tasks: taskRows(run),
      tasksCount: taskRows(run).length,
      blocked: run.blocked ?? null,
      teamSharedPrompt: run.teamSharedPrompt ?? null,
      _unreadByMember: unreadByMember,
    })
  }

  // 选「当前 run」：优先项目记录的 runId，否则最新一条
  const current = runSummaries.find((item) => item.runId === project.runId) ?? runSummaries.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))[0] ?? null
  const currentRun = current === null ? null : projectLocations.find((location) => location.run.id === current.runId)?.run ?? null

  const members = []
  if (withMembers) {
    const teamMembers = Array.isArray(team?.members) ? team.members : []
    const runMembers = new Map((currentRun?.members ?? []).map((member) => [member.memberId, member]))
    for (const member of teamMembers) {
      const runMember = runMembers.get(member.id) ?? null
      const unread = current?._unreadByMember?.get(member.id) ?? 0
      // 本项目记忆目录是否存在（sessionsCount 口径）
      const memoryDir = join(dataDir, 'members', member.id, projectKey)
      const hasSession = (await stat(memoryDir).then(() => true).catch(() => false))
      let lastMessageAt = null
      if (currentRun !== null && runs !== null && runs !== undefined) {
        const messages = await runs.readMessages(projectKey, currentRun.id).catch(() => [])
        const timestamps = messages.filter((message) => message.from === member.id && typeof message.at === 'string').map((message) => message.at)
        lastMessageAt = timestamps.sort().at(-1) ?? null
      }
      members.push({
        id: member.id,
        displayName: member.displayName ?? null,
        roleId: member.roleId ?? null,
        roleName: member.roleName ?? member.roleId ?? null,
        status: runMember?.status ?? null,
        sessionId: runMember?.sessionId ?? null,
        lastMessageAt,
        unread,
        hasProjectSession: hasSession,
      })
    }
  }
  const sessionsCount = withMembers ? members.filter((member) => member.hasProjectSession === true).length : null
  const publicRuns = runSummaries.map(({ _unreadByMember, ...rest }) => rest)

  return {
    reasons,
    runs: publicRuns.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''))),
    currentRunId: current?.runId ?? null,
    // 顶层给当前 run 的任务（qa 契约：projects.get 必须自带 tasks/tasksCount/blocked）
    tasks: currentRun ? taskRows(currentRun) : [],
    tasksCount: currentRun ? taskRows(currentRun).length : null,
    blocked: current?.blocked ?? publicRuns.find((run) => run.blocked !== null)?.blocked ?? null,
    teamSharedPrompt: currentRun?.teamSharedPrompt ?? null,
    nextAction: nextActionFor(currentRun),
    // 团队不可读时返回 null（不是空数组），并已在 reasons 记原因
    members: withMembers ? (team === null ? null : members) : null,
    sessionsCount,
  }
}

export { ACTIVE_STATES }
