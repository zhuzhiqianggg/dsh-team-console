/**
 * S4-G6：Run Goal / 验收目标（t133）。
 *
 * 存储：`runs/<projectKey>/<runId>/goal.json`（不新增别的文件）。
 * 结构：`{schemaVersion, runId, title, description, acceptance:[{id,text,status}], dueAt, status, createdAt, updatedAt}`
 *   - 验收项 `status ∈ pending|passed|failed`；整体 `status` 由验收项推导：
 *     全部 passed → passed；任一 failed → failed；否则 pending。
 *   - `setGoal` 支持**逐条勾选**：只想改某几项状态时，`acceptance` 里只传 `{id, status}` 即可（按 id 合并）。
 */
import { join } from 'node:path'
import { TcError } from './errors.js'
import { atomicWriteJson, readJsonFile, ensureDir } from './fsx.js'

const FILE = 'goal.json'
const ITEM_STATUS = new Set(['pending', 'passed', 'failed'])
const nowIso = () => new Date().toISOString()

const goalFile = (dataDir, projectKey, runId) => join(dataDir, 'runs', projectKey, runId, FILE)

/** 整体状态由验收项推导。 */
export function deriveGoalStatus(acceptance) {
  const items = Array.isArray(acceptance) ? acceptance : []
  if (items.length === 0) return 'pending'
  if (items.some((item) => item.status === 'failed')) return 'failed'
  if (items.every((item) => item.status === 'passed')) return 'passed'
  return 'pending'
}

function validateGoalInput(goal, current) {
  if (goal === null || typeof goal !== 'object' || Array.isArray(goal)) {
    throw new TcError('tc/validation', 'goal 必须是对象', { field: 'goal' })
  }
  const title = goal.title === undefined ? current?.title : String(goal.title).trim()
  if (typeof title !== 'string' || title === '') throw new TcError('tc/validation', 'goal.title 必填', { field: 'title' })
  if (title.length > 200) throw new TcError('tc/validation', 'goal.title 超长（>200）', { field: 'title' })
  const description = goal.description === undefined ? (current?.description ?? '') : String(goal.description)
  if (description.length > 4000) throw new TcError('tc/validation', 'goal.description 超长（>4000）', { field: 'description' })
  const dueAt = goal.dueAt === undefined ? (current?.dueAt ?? null) : goal.dueAt
  if (dueAt !== null && (typeof dueAt !== 'string' || Number.isNaN(Date.parse(dueAt)))) {
    throw new TcError('tc/validation', 'goal.dueAt 必须是 ISO 时间或 null', { field: 'dueAt' })
  }

  const existing = Array.isArray(current?.acceptance) ? current.acceptance : []
  const byId = new Map(existing.map((item) => [item.id, item]))
  let incoming = goal.acceptance === undefined ? existing : goal.acceptance
  // 逐条勾选语义：**按 id 合并，未提及的旧项保留**（不会因为只传一条就把其余验收项弄丢）。
  if (Array.isArray(incoming) && incoming.length > 0) {
    const merged = new Map(existing.map((item) => [item.id, { ...item }]))
    for (const item of incoming) {
      if (item === null || typeof item !== 'object') continue
      const id = String(item.id ?? '')
      if (id === '') continue
      const base = merged.get(id) ?? { id, text: '', status: 'pending' }
      merged.set(id, {
        ...base,
        ...(item.text === undefined ? {} : { text: String(item.text).trim() }),
        ...(item.status === undefined ? {} : { status: String(item.status) }),
      })
    }
    incoming = [...merged.values()]
  }
  if (!Array.isArray(incoming)) throw new TcError('tc/validation', 'goal.acceptance 必须是数组', { field: 'acceptance' })
  if (incoming.length > 50) throw new TcError('tc/validation', 'goal.acceptance 最多 50 项', { field: 'acceptance' })

  const acceptance = incoming.map((item, index) => {
    if (item === null || typeof item !== 'object') {
      throw new TcError('tc/validation', `acceptance[${index}] 必须是对象`, { field: 'acceptance' })
    }
    const id = String(item.id ?? `ac_${index + 1}`)
    const base = byId.get(id) ?? null
    const text = item.text === undefined ? (base?.text ?? '') : String(item.text).trim()
    if (text === '') throw new TcError('tc/validation', `acceptance[${index}].text 必填`, { field: 'acceptance' })
    const status = item.status === undefined ? (base?.status ?? 'pending') : String(item.status)
    if (!ITEM_STATUS.has(status)) {
      throw new TcError('tc/validation', `acceptance[${index}].status 必须是 pending|passed|failed`, { field: 'acceptance' })
    }
    return { id, text: text.slice(0, 500), status }
  })

  return { title, description, dueAt, acceptance, status: deriveGoalStatus(acceptance) }
}

/** 读 goal（不存在返回 null，不抛——供首轮提示词与 UI 判断）。 */
export async function readGoal(dataDir, projectKey, runId) {
  const result = await readJsonFile(goalFile(dataDir, projectKey, runId))
  return result.ok && result.value !== null && typeof result.value === 'object' ? result.value : null
}

/**
 * 设置/更新 goal（逐条勾选也走它）。
 * @returns {Promise<object>} 写入后的 goal
 */
export async function setGoal(dataDir, projectKey, runId, goal) {
  const current = await readGoal(dataDir, projectKey, runId)
  const normalized = validateGoalInput(goal, current)
  const at = nowIso()
  const next = {
    schemaVersion: 1,
    runId,
    ...normalized,
    createdAt: current?.createdAt ?? at,
    updatedAt: at,
  }
  await ensureDir(join(dataDir, 'runs', projectKey, runId))
  await atomicWriteJson(goalFile(dataDir, projectKey, runId), next)
  return next
}

/** 读取（不存在 → tc/not-found，UI 用这个语义）。 */
export async function getGoal(dataDir, projectKey, runId) {
  const goal = await readGoal(dataDir, projectKey, runId)
  if (goal === null) throw new TcError('tc/not-found', `运行 ${runId} 还没有设置 Goal`, { runId })
  return goal
}

/** 首轮提示词摘要（includeGoal 开关用）。 */
export function goalSummary(goal) {
  if (goal === null || typeof goal !== 'object') return ''
  const items = Array.isArray(goal.acceptance) ? goal.acceptance : []
  const passed = items.filter((item) => item.status === 'passed').length
  const lines = [`本次运行有验收目标：**${goal.title}**（${passed}/${items.length} 项通过）`]
  if (typeof goal.description === 'string' && goal.description !== '') lines.push(`目标说明：${goal.description.slice(0, 500)}`)
  for (const item of items.slice(0, 10)) lines.push(`- [${item.status === 'passed' ? 'x' : ' '}] ${item.text}`)
  if (typeof goal.dueAt === 'string') lines.push(`截止：${goal.dueAt}`)
  return lines.join('\n')
}
