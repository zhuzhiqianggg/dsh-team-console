/**
 * G1 收件箱（t104）：`runs/<projectKey>/<runId>/inbox.json`，追加式、最多 500 条轮转。
 *
 * 条目字段：`{id, at, runId, projectKey, kind, from, severity, title, body, refs, readAt}`
 * `kind ∈ member.result | message.failed | run.paused | run.stopped | approval | system`
 * `severity ∈ info | warn | error`
 *
 * 只 append / ack，不删除（除轮转）；所有写都是 CAS 无关的「读-改-写」，由 per-run 队列串行（见 index 侧）。
 */
import { join } from 'node:path'
import { readJsonFile, atomicWriteJson, ensureDir } from './fsx.js'
import { TcError } from './errors.js'
import { randomBytes } from 'node:crypto'

export const INBOX_LIMIT = 500
const FILE = 'inbox.json'

const nowIso = () => new Date().toISOString()
const newId = () => `ib_${randomBytes(5).toString('hex')}`

function inboxFile(dataDir, projectKey, runId) {
  return join(join(dataDir, 'runs', projectKey, runId), FILE)
}


async function readInbox(dataDir, projectKey, runId) {
  const result = await readJsonFile(inboxFile(dataDir, projectKey, runId))
  if (!result.ok) return { schemaVersion: 1, runId, projectKey, items: [] }
  const items = Array.isArray(result.value?.items) ? result.value.items : []
  return { schemaVersion: 1, runId, projectKey, items }
}

/**
 * 追加一条收件箱条目（内部用；`at` 缺省现在）。
 * @returns {Promise<object|null>} 写入的条目；参数不完整时返回 null（不抛，事件侧不应因收件箱失败中断）
 */
export async function appendInbox(dataDir, { projectKey, runId, kind, from = null, severity = 'info', title = '', body = '', refs = null }) {
  if (typeof projectKey !== 'string' || projectKey === '' || typeof runId !== 'string' || runId === '') return null
  const entry = {
    id: newId(),
    at: nowIso(),
    runId,
    projectKey,
    kind: String(kind ?? 'system'),
    from: from === null ? 'host' : String(from),
    severity: ['info', 'warn', 'error', 'high'].includes(severity) ? severity : 'info',
    title: String(title ?? '').slice(0, 200),
    body: String(body ?? '').slice(0, 4000),
    refs: refs ?? null,
    readAt: null,
  }
  const box = await readInbox(dataDir, projectKey, runId)
  box.items.push(entry)
  await ensureDir(join(dataDir, 'runs', projectKey, runId))
  // 轮转：只保留最新 500 条
  if (box.items.length > INBOX_LIMIT) box.items = box.items.slice(box.items.length - INBOX_LIMIT)
  await atomicWriteJson(inboxFile(dataDir, projectKey, runId), box)
  return entry
}

/** 列出收件箱条目（跨项目可选；按时间倒序）。 */
export async function listInbox(dataDir, { projectKey, runId, unreadOnly = false, limit = 50 } = {}) {
  const max = Number.isInteger(limit) && limit > 0 ? Math.min(limit, INBOX_LIMIT) : 50
  const boxes = []
  if (typeof runId === 'string' && runId !== '') {
    let key = projectKey ?? ''
    if (key === '') {
      // 只给 runId：按目录定位所属项目
      const { readdir } = await import('node:fs/promises')
      const projects = await readdir(join(dataDir, 'runs'), { withFileTypes: true }).catch(() => [])
      for (const project of projects) {
        if (!project.isDirectory()) continue
        const foundRun = await readJsonFile(join(dataDir, 'runs', project.name, runId, 'run.json'))
        const foundInbox = foundRun.ok ? foundRun : await readJsonFile(join(dataDir, 'runs', project.name, runId, 'inbox.json'))
        if (foundInbox.ok) {
          key = project.name
          break
        }
      }
    }
    boxes.push(await readInbox(dataDir, key, runId))
  } else if (typeof projectKey === 'string' && projectKey !== '') {
    const { readdir } = await import('node:fs/promises')
    const runs = await readdir(join(dataDir, 'runs', projectKey), { withFileTypes: true }).catch(() => [])
    for (const run of runs) {
      if (run.isDirectory()) boxes.push(await readInbox(dataDir, projectKey, run.name))
    }
  } else {
    const { readdir } = await import('node:fs/promises')
    const projects = await readdir(join(dataDir, 'runs'), { withFileTypes: true }).catch(() => [])
    for (const project of projects) {
      if (!project.isDirectory()) continue
      const runs = await readdir(join(dataDir, 'runs', project.name), { withFileTypes: true }).catch(() => [])
      for (const run of runs) {
        if (run.isDirectory()) boxes.push(await readInbox(dataDir, project.name, run.name))
      }
    }
  }
  const items = boxes
    .flatMap((box) => box.items)
    .filter((item) => (unreadOnly ? item.readAt === null : true))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
  return { total: items.length, unread: items.filter((item) => item.readAt === null).length, items: items.slice(0, max) }
}

/** 标记单条已读（id 全局唯一；找不到 → tc/not-found）。 */
export async function ackInbox(dataDir, { id } = {}) {
  if (typeof id !== 'string' || id === '') throw new TcError('tc/validation', 'id 必填')
  const { readdir } = await import('node:fs/promises')
  const projects = await readdir(join(dataDir, 'runs'), { withFileTypes: true }).catch(() => [])
  for (const project of projects) {
    if (!project.isDirectory()) continue
    const runs = await readdir(join(dataDir, 'runs', project.name), { withFileTypes: true }).catch(() => [])
    for (const run of runs) {
      if (!run.isDirectory()) continue
      const box = await readInbox(dataDir, project.name, run.name)
      const item = box.items.find((entry) => entry.id === id)
      if (item === undefined) continue
      if (item.readAt !== null) return { id, readAt: item.readAt, alreadyRead: true }
      item.readAt = nowIso()
      await atomicWriteJson(inboxFile(dataDir, project.name, run.name), box)
      return { id, readAt: item.readAt, alreadyRead: false }
    }
  }
  throw new TcError('tc/not-found', `收件箱条目 ${id} 不存在`, { id })
}

/** 标记某个 run 的全部条目已读。 */
export async function markAllInbox(dataDir, { projectKey, runId } = {}) {
  if (typeof runId !== 'string' || runId === '') throw new TcError('tc/validation', 'runId 必填')
  let key = typeof projectKey === 'string' && projectKey !== '' ? projectKey : ''
  if (key === '') {
    const { readdir } = await import('node:fs/promises')
    const projects = await readdir(join(dataDir, 'runs'), { withFileTypes: true }).catch(() => [])
    for (const project of projects) {
      if (!project.isDirectory()) continue
      const found = await readJsonFile(join(dataDir, 'runs', project.name, runId, 'run.json'))
      if (found.ok) {
        key = project.name
        break
      }
    }
  }
  if (key === '') throw new TcError('tc/not-found', `run ${runId} 不存在`, { runId })
  const box = await readInbox(dataDir, key, runId)
  const at = nowIso()
  let changed = 0
  for (const item of box.items) {
    if (item.readAt === null) {
      item.readAt = at
      changed += 1
    }
  }
  if (changed > 0) await atomicWriteJson(inboxFile(dataDir, key, runId), box)
  return { runId, marked: changed }
}

/** 事件类型 → 收件箱条目（t104 先接这些来源）。 */
export function inboxEntryFromEvent(run, type, detail = {}) {
  const base = { projectKey: run.projectKey, runId: run.id, refs: { type } }
  switch (type) {
    case 'member.result':
      return {
        ...base,
        kind: 'member.result',
        from: detail.memberId ?? detail.sessionId ?? 'member',
        severity: 'info',
        title: `成员结果回来（${detail.chars ?? 0} 字）`,
        body: `stopReason=${detail.stopReason ?? 'n/a'}`,
        refs: { type, memberId: detail.memberId ?? null, sessionId: detail.sessionId ?? null },
      }
    case 'member.error':
      return {
        ...base,
        kind: 'message.failed',
        from: detail.memberId ?? detail.sessionId ?? 'member',
        severity: 'error',
        title: '成员执行失败',
        body: String(detail.message ?? ''),
        refs: { type, memberId: detail.memberId ?? null, code: detail.code ?? null },
      }
    case 'run.paused':
      return { ...base, kind: 'run.paused', from: 'host', severity: 'warn', title: '运行已暂停', body: detail.note ?? '', refs: { type } }
    case 'run.stopped':
      return { ...base, kind: 'run.stopped', from: 'host', severity: 'info', title: '运行已停止', body: '', refs: { type } }
    default:
      return null
  }
}
