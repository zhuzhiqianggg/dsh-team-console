/**
 * t187：`console.attention` —— 聚合「需要你处理」的决策（只读，不编造）。
 *
 * 四类：blocked（run.blocked）、approvals（approvals.list pending）、questions（inbox severity high 且未读的 question）、
 * failed（run.state=failed 且有 error）。每类最多 20 条、按时间倒序；字段缺失给 null。
 * 任一来源不可用 → 该类 []、`reasons[]` 记原因、`stale:true`（**不抛错、不补假数据**）。
 */
import { listInbox } from './inbox.js'
import { listApprovals } from './approvals.js'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { readJsonFile } from './fsx.js'

const LIMIT = 20
const timeOf = (value) => (typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? Date.parse(value) : 0)
const sortDesc = (items, getter) => items.sort((a, b) => timeOf(getter(b)) - timeOf(getter(a))).slice(0, LIMIT)

async function loadProjects(dataDir) {
  const map = new Map()
  const entries = await readdir(join(dataDir, 'projects'), { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    const result = await readJsonFile(join(dataDir, 'projects', entry.name, 'project.json'))
    if (result.ok && result.value !== null) map.set(entry.name, result.value)
  }
  return map
}

async function loadTeams(store) {
  const map = new Map()
  const { teams } = await store.list()
  for (const summary of teams) {
    try {
      const { team } = await store.get(summary.id)
      map.set(team.id, team)
    } catch {
      map.set(summary.id, { id: summary.id, displayName: summary.displayName ?? summary.id, members: [] })
    }
  }
  return map
}

/**
 * @param {{store: object, runs: object, dataDir: string}} deps
 */
export async function consoleAttention(deps) {
  const reasons = []
  let stale = false
  const result = { total: 0, blocked: [], approvals: [], questions: [], failed: [], stale: false, reasons }

  let projects = new Map()
  let teams = new Map()
  try {
    projects = await loadProjects(deps.dataDir)
  } catch (error) {
    reasons.push(`projects 不可读：${error?.message ?? error}`)
  }
  try {
    teams = await loadTeams(deps.store)
  } catch (error) {
    reasons.push(`teams 不可读：${error?.message ?? error}`)
  }
  const projectName = (projectKey) => {
    if (typeof projectKey !== 'string' || projectKey === '') return null
    return projects.get(projectKey)?.displayName ?? null
  }
  const teamNameOf = (teamId) => {
    if (typeof teamId !== 'string' || teamId === '') return null
    return teams.get(teamId)?.displayName ?? teamId
  }
  const memberNameOf = (teamId, memberId) => {
    const team = teams.get(teamId)
    const member = (team?.members ?? []).find((item) => item.id === memberId)
    return member?.displayName ?? null
  }

  // ① blocked
  try {
    if (deps.runs === null || deps.runs === undefined) throw new Error('拉起链路不可用')
    const locations = await deps.runs.scanRuns({})
    const rows = []
    for (const location of locations) {
      const run = location.run
      if (run?.blocked === null || run?.blocked === undefined) continue
      rows.push({
        runId: run.id,
        projectKey: location.projectKey ?? run.projectKey ?? null,
        projectName: projectName(location.projectKey ?? run.projectKey),
        teamName: teamNameOf(run.teamId),
        reason: run.blocked.reason ?? null,
        at: run.blocked.at ?? null,
        taskId: run.blocked.taskId ?? null,
      })
    }
    result.blocked = sortDesc(rows, (row) => row.at)
  } catch (error) {
    reasons.push(`blocked 来源不可用：${error?.message ?? error}`)
  }

  // ② approvals（pending）
  try {
    if (deps.runs === null || deps.runs === undefined) throw new Error('拉起链路不可用')
    const listed = await listApprovals(
      {
        dataDir: deps.dataDir,
        scanRuns: (filter) => deps.runs.scanRuns(filter ?? {}),
        readMessages: (projectKey, runId) => deps.runs.readMessages(projectKey, runId),
        appendMessage: (projectKey, runId, entry) => deps.runs.appendMessage(projectKey, runId, entry),
        boardPending: null,
      },
      { pending: true },
    )
    const approvalsRunTeams = new Map()
    for (const location of await deps.runs.scanRuns({}).catch(() => [])) {
      if (typeof location.run?.teamId === 'string') approvalsRunTeams.set(location.run.id, location.run.teamId)
    }
    const rows = (listed.items ?? []).map((item) => ({
      id: item.id,
      runId: item.runId ?? null,
      projectKey: item.projectKey ?? null,
      teamName: teamNameOf(item.teamId ?? approvalsRunTeams.get(item.runId) ?? null),
      kind: item.kind ?? 'approval',
      title: item.title ?? item.question ?? null,
      at: item.at ?? null,
    }))
    result.approvals = sortDesc(rows, (row) => row.at)
  } catch (error) {
    reasons.push(`approvals 来源不可用：${error?.message ?? error}`)
  }

  // ③ questions（inbox severity high + kind=question + 未读）
  try {
    const box = await listInbox(deps.dataDir, { unreadOnly: true, limit: 200 })
    // runId → teamId 映射（inbox refs 里没有 teamId，用 run 反查；查不到就 null）
    const runTeams = new Map()
    if (deps.runs !== null && deps.runs !== undefined) {
      for (const location of await deps.runs.scanRuns({}).catch(() => [])) {
        if (typeof location.run?.teamId === 'string') runTeams.set(location.run.id, location.run.teamId)
      }
    }
    const rows = (box.items ?? [])
      .filter((item) => item?.severity === 'high' && item?.readAt === null && (item?.kind === 'question' || item?.refs?.type === 'question'))
      .map((item) => {
        const teamId = item.refs?.teamId ?? runTeams.get(item.runId) ?? null
        return {
          id: item.id,
          teamId,
          memberName: memberNameOf(teamId, item.refs?.memberId),
          question: item.body ?? item.title ?? null,
          at: item.at ?? null,
          runId: item.runId ?? null,
        }
      })
    result.questions = sortDesc(rows, (row) => row.at)
  } catch (error) {
    reasons.push(`questions 来源不可用：${error?.message ?? error}`)
  }

  // ④ failed
  try {
    if (deps.runs === null || deps.runs === undefined) throw new Error('拉起链路不可用')
    const locations = await deps.runs.scanRuns({})
    const rows = []
    for (const location of locations) {
      const run = location.run
      if (run?.state !== 'failed') continue
      if (run.error === null || run.error === undefined) continue
      rows.push({
        runId: run.id,
        projectKey: location.projectKey ?? run.projectKey ?? null,
        projectName: projectName(location.projectKey ?? run.projectKey),
        teamName: teamNameOf(run.teamId),
        error: run.error.message ?? run.error.code ?? null,
        at: run.updatedAt ?? run.createdAt ?? null,
      })
    }
    result.failed = sortDesc(rows, (row) => row.at)
  } catch (error) {
    reasons.push(`failed 来源不可用：${error?.message ?? error}`)
  }

  result.stale = reasons.length > 0
  result.total = result.blocked.length + result.approvals.length + result.questions.length + result.failed.length
  return result
}