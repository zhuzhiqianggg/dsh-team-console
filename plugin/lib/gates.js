/**
 * G4 质量闸执行面（t104，最小可用）。
 *
 * `tasks.gate({runId, taskId})` 从官方任务板读取任务与评审信息，返回：
 *   `{requireReview, requireFindings, reviewRounds, verdict, findings[], unknown, source}`
 *
 * 拿不到任务板 / 找不到任务时 **不猜**：`unknown:true` + `verdict:'unknown'`，并按「未配置闸」处理
 * （`requireReview:false`、`reviewRounds:0`），`reason` 说明原因。
 */
import { TcError } from './errors.js'

/**
 * @param {object} deps
 * @param {(runId?: string) => Promise<Array<object>>} [deps.boardTasks] 官方任务板任务（拿不到抛错）
 * @param {(task: object) => Promise<Array<object>>} [deps.taskComments] 任务评论/评审（拿不到抛错）
 */
export async function taskGate(deps, { runId = null, taskId = null } = {}) {
  if (typeof taskId !== 'string' || taskId === '') throw new TcError('tc/validation', 'taskId 必填')
  if (typeof deps.boardTasks !== 'function') {
    return unknownGate(taskId, runId, '官方任务板未接入（无活跃父会话或未启用 Agent Teams）')
  }
  let tasks
  try {
    tasks = await deps.boardTasks(runId)
  } catch (error) {
    return unknownGate(taskId, runId, `官方任务板不可用：${error?.message ?? error}`)
  }
  const task = (Array.isArray(tasks) ? tasks : []).find((item) => item?.id === taskId)
  if (task === undefined) return unknownGate(taskId, runId, `任务 ${taskId} 不在官方任务板（已扫 ${Array.isArray(tasks) ? tasks.length : 0} 条）`)

  const findings = []
  if (typeof deps.taskComments === 'function') {
    try {
      const comments = await deps.taskComments(task)
      for (const comment of Array.isArray(comments) ? comments : []) {
        const text = String(comment?.text ?? comment?.content ?? '')
        const severity = String(comment?.severity ?? '').toLowerCase()
        if (text === '') continue
        if (['low', 'medium', 'high', 'blocker'].includes(severity)) {
          findings.push({ id: comment.id ?? null, severity, problem: text.slice(0, 2000), resolved: comment.resolved === true })
        }
      }
    } catch {
      /* 评论拿不到 → findings 为空，verdict 按任务状态判断 */
    }
  }

  const stat = String(task.status ?? '')
  const verdict = stat === 'completed' ? (findings.some((finding) => finding.resolved !== true && finding.severity === 'blocker') ? 'needs_revision' : 'pass') : 'pending'
  return {
    runId,
    taskId,
    title: task.subject ?? task.title ?? null,
    status: stat === '' ? 'unknown' : stat,
    owner: task.owner ?? null,
    requireReview: true,
    requireFindings: true,
    reviewRounds: Number.isInteger(task.reviewRounds) ? task.reviewRounds : 0,
    verdict,
    findings,
    unknown: false,
    source: 'task-board',
    reason: '',
  }
}

/** 未接入/找不到时的统一返回（按「未配置闸」处理）。 */
export function unknownGate(taskId, runId, reason) {
  return {
    runId,
    taskId,
    title: null,
    status: 'unknown',
    owner: null,
    requireReview: false,
    requireFindings: false,
    reviewRounds: 0,
    verdict: 'unknown',
    findings: [],
    unknown: true,
    source: 'unsupported',
    reason,
  }
}
