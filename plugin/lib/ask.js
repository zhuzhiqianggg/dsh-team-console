/**
 * t147/T2：成员主动提问（人工介入通道）。
 *
 * 写两条：
 *   1. `runs/<k>/<runId>/messages.jsonl`：`{kind:'question', from:memberId, content, options, sessionId}`
 *   2. 收件箱：`{kind:'approval', from:memberId, severity:'high', title, body, refs:{type:'question', questionId, runId}}`
 *
 * 用户回答走 `approvals.answer`：写 `kind:'answer'` + `kind:'question-resolved'`，并把对应 inbox 未读置读。
 */
import { randomBytes } from 'node:crypto'
import { TcError } from './errors.js'
import { appendInbox } from './inbox.js'

/**
 * @param {{store: object, runs: object, dataDir: string}} deps
 * @param {{teamId: string, memberId: string, question: string, options?: string[], runId: string, projectKey?: string}} input
 */
export async function askQuestion(deps, input = {}) {
  const teamId = String(input.teamId ?? '')
  const memberId = String(input.memberId ?? '')
  const question = String(input.question ?? '').trim()
  let runId = String(input.runId ?? '')
  if (teamId === '') throw new TcError('tc/validation', 'teamId 必填')
  if (memberId === '') throw new TcError('tc/validation', 'memberId 必填')
  if (question === '') throw new TcError('tc/validation', 'question 必填')

  const { team } = await deps.store.get(teamId)
  const member = (Array.isArray(team.members) ? team.members : []).find((item) => item.id === memberId)
  if (member === undefined) throw new TcError('tc/not-found', `成员 ${memberId} 不在团队 ${teamId}`, { teamId, memberId })

  // t171：无 runId 时自动挂到该团队最近一次 run（inbox 必须有载体，不伪造载体）
  if (runId === '') {
    const locations = await deps.runs.scanRuns({})
    const candidates = locations
      .filter((item) => item?.run?.teamId === teamId)
      .sort((a, b) => String(b.run.updatedAt ?? b.run.createdAt ?? '').localeCompare(String(a.run.updatedAt ?? a.run.createdAt ?? '')))
    if (candidates.length === 0) {
      throw new TcError('tc/validation', '该团队还没有运行，无法落收件箱；请先拉起一次 run（或使用成员工具 team_console_ask）', { teamId })
    }
    runId = candidates[0].run.id
  }

  const options = Array.isArray(input.options) ? input.options.map((option) => String(option)).slice(0, 10) : []
  const questionId = `q_${randomBytes(5).toString('hex')}`
  const located = await deps.runs.get(input.projectKey ?? '', runId)
  const message = { id: questionId, projectKey: located.projectKey }
  await deps.runs.appendMessage(input.projectKey ?? '', runId, {
    id: questionId,
    from: memberId,
    kind: 'question',
    content: question,
    options,
    ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
  })
  const inbox = await appendInbox(deps.dataDir, {
    projectKey: located.projectKey,
    runId,
    kind: 'approval',
    from: member.displayName ?? memberId,
    severity: 'high',
    title: `成员提问：${question.slice(0, 60)}`,
    body: question,
    refs: { type: 'question', questionId, runId, memberId },
  })
  return {
    questionId,
    inboxId: inbox?.id ?? null,
    runId,
    memberId,
    options,
    message,
  }
}
