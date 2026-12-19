/**
 * t150：Agent 实时状态聚合（`agents.live` / `agents.summary`）。
 *
 * 活跃度来源：
 *   - 优先 `ctx.subagents.listDescendants(parentSessionId)` 的 `activity`（`activitySource:'catalog'`）；
 *   - 拿不到 catalog（无 session / 不支持 / 报错）→ 用 `lastEventAt` 推断（`activitySource:'inferred'`），**绝不冒充 running**。
 *
 * 状态机（state）：
 *   failed            ← run 成员 status='failed'，或最近 result stopReason ∈ {error,aborted,refusal}
 *   awaiting-approval ← 该成员有未 resolved 的 `kind:'question'`（含 inbox 里对应的 approval）
 *   awaiting-answer   ← inbox 有该成员的 approval 但 messages 里找不到对应 question（只收到件箱场景）
 *   queued            ← run 成员 status='queued'
 *   running           ← catalog activity='running'；或 inferred 且 lastEventAt 在 10 分钟窗口内
 *   ended             ← home.status='ended' 或 run 成员 status='stopped'
 *   idle              ← 其余（有会话但不活跃）
 *
 * needsAttention：awaiting-* / failed / running 但 lastEventAt 超过 10 分钟（`stale-10m`）。
 */
import { TcError } from './errors.js'
import { readHome, readChat } from './member-chat.js'
import { listInbox } from './inbox.js'

const STALE_MS = 10 * 60 * 1000
const ACTIVE_WINDOW_MS = 10 * 60 * 1000

function maxIso(values) {
  let best = null
  for (const value of values) {
    if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) continue
    if (best === null || Date.parse(value) > Date.parse(best)) best = value
  }
  return best
}

/** 从 run 的 messages 里提取最近 result/问题状态。 */
function analyzeMessages(messages) {
  const resolved = new Set(
    messages.filter((entry) => entry?.kind === 'question-resolved').map((entry) => entry?.refs?.questionId).filter(Boolean),
  )
  const questions = messages.filter((entry) => entry?.kind === 'question' && !resolved.has(entry.id))
  const results = messages.filter((entry) => entry?.kind === 'result')
  const lastResult = results.at(-1) ?? null
  return {
    pendingQuestions: questions,
    lastResult,
    lastEventAt: maxIso(messages.map((entry) => entry?.at)),
  }
}

/**
 * @param {{store: object, runs: object, host: object, dataDir: string}} deps
 * @param {{teamId?: string, projectKey?: string, nowMs?: number, staleMs?: number}} input
 */
export async function agentsLive(deps, input = {}) {
  const nowMs = Number.isFinite(input.nowMs) ? input.nowMs : Date.now()
  const staleMs = Number.isFinite(input.staleMs) ? input.staleMs : STALE_MS
  const { store, dataDir } = deps
  if (deps.runs === null || deps.runs === undefined) {
    throw new TcError('tc/unsupported', '拉起链路未就绪，无法读取 agent 实时状态')
  }
  const { teams } = await store.list()
  const locations = await deps.runs.scanRuns(input.projectKey === undefined ? {} : { projectKey: input.projectKey })
  const runByTeamMember = new Map()
  for (const location of locations) {
    const run = location.run
    if (!['running', 'paused', 'staged', 'failed'].includes(run?.state)) continue
    for (const member of Array.isArray(run.members) ? run.members : []) {
      const key = `${run.teamId}|${member.memberId}`
      const previous = runByTeamMember.get(key)
      if (previous === undefined || Date.parse(run.updatedAt ?? run.createdAt ?? 0) > Date.parse(previous.run.updatedAt ?? previous.run.createdAt ?? 0)) {
        runByTeamMember.set(key, { run, member, projectKey: location.projectKey })
      }
    }
  }

  // catalog：对去重后的 parentSessionId 各查一次
  const parents = new Set()
  const homes = new Map()
  for (const summary of teams) {
    if (input.teamId !== undefined && input.teamId !== null && summary.id !== input.teamId) continue
    let team
    try {
      team = (await store.get(summary.id)).team
    } catch {
      continue
    }
    for (const member of Array.isArray(team.members) ? team.members : []) {
      const home = await readHome(dataDir, team.id, member.id)
      homes.set(`${team.id}|${member.id}`, home)
      if (typeof home?.parentSessionId === 'string' && home.parentSessionId !== '') parents.add(home.parentSessionId)
    }
  }
  for (const entry of runByTeamMember.values()) {
    if (typeof entry.run.parentSessionId === 'string' && entry.run.parentSessionId !== '') parents.add(entry.run.parentSessionId)
  }
  const catalog = new Map()
  let catalogAvailable = false
  if (deps.host !== null && deps.host !== undefined && typeof deps.host.listDescendants === 'function') {
    for (const parentId of parents) {
      try {
        const descendants = await deps.host.listDescendants(parentId)
        if (!Array.isArray(descendants)) continue
        catalogAvailable = true
        for (const child of descendants) {
          if (typeof child?.id === 'string') catalog.set(child.id, child)
        }
      } catch {
        /* 单个 parent 失败不影响其它 */
      }
    }
  }

  const inboxByRun = new Map()
  const agents = []
  for (const summary of teams) {
    if (input.teamId !== undefined && input.teamId !== null && summary.id !== input.teamId) continue
    let team
    try {
      team = (await store.get(summary.id)).team
    } catch {
      continue
    }
    for (const member of Array.isArray(team.members) ? team.members : []) {
      const home = homes.get(`${team.id}|${member.id}`) ?? null
      const located = runByTeamMember.get(`${team.id}|${member.id}`)
      let messages = []
      if (located !== undefined) {
        try {
          messages = await deps.runs.readMessages(located.projectKey, located.run.id)
        } catch {
          messages = []
        }
      }
      if (located !== undefined && !inboxByRun.has(`${located.projectKey}|${located.run.id}`)) {
        inboxByRun.set(`${located.projectKey}|${located.run.id}`, await listInbox(dataDir, { runId: located.run.id }).catch(() => ({ items: [] })))
      }
      const analysis = analyzeMessages(messages)
      const chat = await readChat(dataDir, team.id, member.id).catch(() => [])
      const chatLast = maxIso(chat.map((entry) => entry?.at))
      const runEventLast = analysis.lastEventAt
      const lastEventAt = maxIso([chatLast, runEventLast, member.updatedAt ?? null, home?.lastActiveAt ?? null])
      const sessionId = located?.member?.sessionId ?? home?.sessionId ?? null
      const catalogEntry = sessionId !== null ? catalog.get(sessionId) : undefined
      const catalogActivity = catalogEntry?.activity ?? null
      const inferredActive = lastEventAt !== null && nowMs - Date.parse(lastEventAt) <= ACTIVE_WINDOW_MS
      const activitySource = catalogActivity !== null ? 'catalog' : 'inferred'
      const isActive = catalogActivity === 'running' || (catalogActivity === null && inferredActive)

      const stopReason = String(analysis.lastResult?.stopReason ?? '').toLowerCase()
      const failedResult = ['error', 'aborted', 'refusal'].includes(stopReason)
      const memberStatus = located?.member?.status ?? null
      const inboxItems = located !== undefined ? (inboxByRun.get(`${located.projectKey}|${located.run.id}`)?.items ?? []) : []
      const pendingInbox = inboxItems.filter(
        (item) => item?.refs?.type === 'question' && item?.refs?.memberId === member.id && !item.readAt,
      )
      let state
      if (memberStatus === 'failed' || failedResult) state = 'failed'
      else if (analysis.pendingQuestions.length > 0) state = 'awaiting-approval'
      else if (pendingInbox.length > 0) state = 'awaiting-answer'
      else if (memberStatus === 'queued') state = 'queued'
      else if (isActive) state = 'running'
      else if (home?.status === 'ended' || memberStatus === 'stopped') state = 'ended'
      else state = 'idle'

      let attentionReason = null
      if (state === 'awaiting-approval' || state === 'awaiting-answer') attentionReason = 'awaiting-user'
      else if (state === 'failed') attentionReason = 'failed'
      else if (state === 'running' && lastEventAt !== null && nowMs - Date.parse(lastEventAt) > staleMs) attentionReason = 'stale-10m'
      else if (state === 'running' && lastEventAt === null) attentionReason = 'stale-10m'

      const currentTask = located?.member?.currentTask ?? null
      agents.push({
        teamId: team.id,
        teamName: team.displayName,
        memberId: member.id,
        displayName: member.displayName,
        roleName: member.roleName ?? member.roleId ?? null,
        avatarSeed: member.id,
        sessionId,
        state,
        activity: catalogActivity ?? (inferredActive ? 'inferred-active' : 'inferred-idle'),
        activitySource,
        since: located?.member?.startedAt ?? home?.createdAt ?? null,
        lastEventAt,
        currentTask,
        runId: located?.run?.id ?? null,
        projectKey: located?.projectKey ?? null,
        needsAttention: attentionReason !== null,
        attentionReason,
      })
    }
  }

  const counts = { running: 0, waiting: 0, idle: 0, ended: 0, failed: 0, queued: 0 }
  for (const agent of agents) {
    if (agent.state === 'running') counts.running += 1
    else if (agent.state === 'awaiting-approval' || agent.state === 'awaiting-answer') counts.waiting += 1
    else if (agent.state === 'queued') counts.queued += 1
    else if (agent.state === 'failed') counts.failed += 1
    else if (agent.state === 'ended') counts.ended += 1
    else counts.idle += 1
  }
  return { checkedAt: new Date(nowMs).toISOString(), catalogAvailable, counts, agents }
}

/** 首页状态条用的汇总。 */
export async function agentsSummary(deps, input = {}) {
  const live = await agentsLive(deps, input)
  const byTeam = new Map()
  for (const agent of live.agents) {
    if (!byTeam.has(agent.teamId)) {
      byTeam.set(agent.teamId, { teamId: agent.teamId, teamName: agent.teamName, counts: { running: 0, waiting: 0, idle: 0, ended: 0, failed: 0, queued: 0 } })
    }
    const row = byTeam.get(agent.teamId)
    if (agent.state === 'running') row.counts.running += 1
    else if (agent.state === 'awaiting-approval' || agent.state === 'awaiting-answer') row.counts.waiting += 1
    else if (agent.state === 'queued') row.counts.queued += 1
    else if (agent.state === 'failed') row.counts.failed += 1
    else if (agent.state === 'ended') row.counts.ended += 1
    else row.counts.idle += 1
  }
  const capacity = deps.host !== null && deps.host !== undefined && typeof deps.host.capacity === 'function' ? await deps.host.capacity().catch(() => null) : null
  const topAttention = live.agents
    .filter((agent) => agent.needsAttention)
    .sort((a, b) => (a.attentionReason === 'failed' ? -1 : 0) - (b.attentionReason === 'failed' ? -1 : 0))
    .slice(0, 5)
    .map((agent) => ({ teamId: agent.teamId, memberId: agent.memberId, displayName: agent.displayName, state: agent.state, attentionReason: agent.attentionReason }))
  return { checkedAt: live.checkedAt, counts: live.counts, byTeam: [...byTeam.values()], capacity, topAttention, catalogAvailable: live.catalogAvailable }
}
