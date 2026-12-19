/**
 * G2 审批 / 提问卡（t104）——**能力边界优先，不伪造**。
 *
 * 数据来源只接得到的两类：
 *   1. Run 的 `messages.jsonl` 里 `kind:'question'` 的条目（成员通过既有通道回问时写入；目前 Host 不主动写）；
 *   2. 官方任务板上处于 `pending` 的审核类任务（`agentTeams.listTasks`）。
 * 拿不到官方板（无活跃父会话 / 会话未启用 Agent Teams）时，返回 `unsupported:true` + `reason`，**绝不编造条目**。
 *
 * 前置条件（写进 03）：成员 `approvalPolicy === 'never'` 时无法回问，`approvals.answer` 只能作用于
 * 已存在的 question 条目；要支持"answerer 接管"，需宿主为成员配置可提问策略或注入 userQuestions answerer。
 */
import { TcError } from './errors.js'
import { listInbox, ackInbox } from './inbox.js'

/**
 * 列出待处理审批/提问卡。
 * @param {object} deps
 * @param {string} deps.dataDir
 * @param {(runId?: string) => Promise<Array<{projectKey: string, runId: string}>>} deps.scanRuns
 * @param {(runId?: string) => Promise<Array<object>>} [deps.boardPending] 官方任务板 pending 审核任务（拿不到返回抛错）
 */
export async function listApprovals(deps, { projectKey = null, runId = null, pending = true } = {}) {
  const items = []
  const reasons = []

  let locations = []
  try {
    locations = await deps.scanRuns({ projectKey, runId })
  } catch (error) {
    reasons.push(`无法枚举运行：${error?.message ?? error}`)
  }

  for (const location of locations) {
    let messages = []
    try {
      messages = await deps.readMessages(location.projectKey, location.runId)
    } catch {
      continue
    }
    const resolvedIds = new Set(
      messages
        .filter((message) => message?.kind === 'question-resolved')
        .map((message) => message?.refs?.questionId)
        .filter((id) => typeof id === 'string'),
    )
    for (const message of messages) {
      if (message?.kind !== 'question') continue
      if (resolvedIds.has(message?.id)) continue
      if (pending && message.answeredAt) continue
      items.push({
        id: `ap_${message.id ?? `${location.runId}:${message.at}`}`,
        at: message.at ?? null,
        projectKey: location.projectKey,
        runId: location.runId,
        memberId: message.from ?? null,
        sessionId: message.sessionId ?? null,
        question: String(message.content ?? message.text ?? '').slice(0, 2000),
        pending: !message.answeredAt,
        answeredAt: message.answeredAt ?? null,
        source: 'message',
      })
    }
  }

  // 官方任务板：只取审核类 pending 任务；拿不到就标 unsupported，不伪造
  let boardUnsupported = null
  if (typeof deps.boardPending === 'function') {
    try {
      const tasks = await deps.boardPending(runId)
      for (const task of Array.isArray(tasks) ? tasks : []) {
        items.push({
          id: `ap_task_${task.id}`,
          at: task.updatedAt ?? task.createdAt ?? null,
          projectKey: null,
          runId: runId ?? null,
          memberId: task.owner ?? null,
          sessionId: null,
          question: String(task.subject ?? task.title ?? task.id),
          pending: task.status !== 'completed',
          answeredAt: null,
          source: 'taskboard',
        })
      }
    } catch (error) {
      boardUnsupported = `官方任务板不可用：${error?.message ?? error}`
      reasons.push(boardUnsupported)
    }
  } else {
    boardUnsupported = '官方任务板未接入（无活跃父会话或未启用 Agent Teams）'
    reasons.push(boardUnsupported)
  }

  const filtered = pending ? items.filter((item) => item.pending) : items
  return {
    total: filtered.length,
    pending: filtered.filter((item) => item.pending).length,
    items: filtered,
    unsupported: filtered.length === 0 && reasons.length > 0,
    reason: reasons.length > 0 ? reasons.join('；') : '',
    sources: { messages: 'messages.jsonl kind=question', taskBoard: boardUnsupported === null ? 'agentTeams.listTasks' : 'unsupported' },
  }
}

/** 回答一张卡：把答案写回该 run 的 messages.jsonl（kind:'answer'）。 */
export async function answerApproval(deps, { id, answer } = {}) {
  if (typeof id !== 'string' || id === '') throw new TcError('tc/validation', 'id 必填')
  if (typeof answer !== 'string' || answer.trim() === '') throw new TcError('tc/validation', 'answer 必填')
  const located = await locateQuestion(deps, id)
  if (located === null) {
    throw new TcError('tc/not-found', `审批/提问 ${id} 不存在或已失效（可能来自官方任务板，请用 tasks.gate/任务板处理）`, { id })
  }
  await deps.appendMessage(located.projectKey, located.runId, {
    from: 'user',
    kind: 'answer',
    content: answer,
    sessionId: located.sessionId,
    refs: { questionId: id },
  })
  // t147/T2：标记 question resolved（approvals.list 不再展示）+ 清掉对应 inbox 未读
  // 卡片 id 是 p_<messageId>，落盘/收件箱引用用的是原始 messageId
  const rawQuestionId = id.startsWith('ap_') ? id.slice(3) : id
  const settled = await settleQuestion(deps, located, rawQuestionId)
  return { id, answered: true, runId: located.runId, projectKey: located.projectKey, resolved: true, inboxMarked: settled.inboxMarked }
}

/** 标记 question 已解决，并把引用它的 inbox 条目置为已读。 */
async function settleQuestion(deps, located, questionId) {
  await deps.appendMessage(located.projectKey, located.runId, {
    from: 'user',
    kind: 'question-resolved',
    content: '',
    sessionId: located.sessionId,
    refs: { questionId },
  })
  let inboxMarked = 0
  try {
    const box = await listInbox(deps.dataDir, { runId: located.runId, unreadOnly: true })
    for (const item of box.items) {
      if (item?.refs?.type !== 'question' || item?.refs?.questionId !== questionId) continue
      await ackInbox(deps.dataDir, { id: item.id })
      inboxMarked += 1
    }
  } catch {
    inboxMarked = 0
  }
  return { inboxMarked }
}

/** 拒绝一张卡：写一条 `kind:'answer'` + `rejected:true` 的条目。 */
export async function rejectApproval(deps, { id, reason = '' } = {}) {
  if (typeof id !== 'string' || id === '') throw new TcError('tc/validation', 'id 必填')
  const located = await locateQuestion(deps, id)
  if (located === null) {
    throw new TcError('tc/not-found', `审批/提问 ${id} 不存在或已失效（可能来自官方任务板，请用任务板处理）`, { id })
  }
  await deps.appendMessage(located.projectKey, located.runId, {
    from: 'user',
    kind: 'answer',
    content: reason,
    rejected: true,
    sessionId: located.sessionId,
    refs: { questionId: id },
  })
  return { id, rejected: true, runId: located.runId, projectKey: located.projectKey }
}

/** 按 id 找回 question 所在 run（id 形如 `ap_<messageId>` 或 `ap_<runId>:<at>`）。 */
async function locateQuestion(deps, id) {
  const locations = await deps.scanRuns({})
  for (const location of locations) {
    let messages = []
    try {
      messages = await deps.readMessages(location.projectKey, location.runId)
    } catch {
      continue
    }
    for (const message of messages) {
      if (message?.kind !== 'question') continue
      const candidate = `ap_${message.id ?? `${location.runId}:${message.at}`}`
      if (candidate === id) {
        // t147/T2：已被回答/标记解决的提问不再可答
        const resolved = messages.some(
          (entry) => entry?.kind === 'question-resolved' && entry?.refs?.questionId === (message.id ?? null),
        )
        if (resolved) return null
        return { projectKey: location.projectKey, runId: location.runId, sessionId: message.sessionId ?? null }
      }
    }
  }
  return null
}
