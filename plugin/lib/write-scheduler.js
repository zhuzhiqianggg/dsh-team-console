/**
 * S4-G7：写范围串行调度（t134）。
 *
 * 目标：同一 `projectKey` 下，**同一路径最多 1 个活跃写者**。
 *   - 成员拉起前按 `writeScopes` 申请槽位；
 *   - 与现有活跃写者重叠时：`mode:'queue'`（默认）排队等前者结束；`mode:'reject'` 直接 `tc/write-conflict`；
 *   - 释放后按 FIFO 自动晋升不冲突的排队项。
 *
 * 只做**进程内**内存队列（Host 单写者锁已保证只有一个宿主实例）；排队信息另外由 RunManager 落进 run.json
 * （`queuedAt`/`startedAt`），因此进程重启后历史仍可读，但内存队列不恢复（重启即空，文档已写明）。
 */

/** 把 writeScope 归一成前缀（`dsh-team-console/**` → `dsh-team-console`；`docs/x.md` → `docs/x.md`）。 */
export function scopePrefix(scope) {
  const text = String(scope ?? '').replace(/\\/g, '/').trim()
  if (text === '') return ''
  return text.replace(/\/\*\*$/, '').replace(/\*$/, '').replace(/\/+$/, '') || '.'
}

/** 两个 scope 是否重叠（前缀包含视为重叠；空 scope 视为不限制 → 与任何重叠）。 */
export function scopesOverlap(a, b) {
  const left = scopePrefix(a)
  const right = scopePrefix(b)
  if (left === '' || right === '' || left === '.' || right === '.') return true
  return left === right || left.startsWith(`${right}/`) || right.startsWith(`${left}/`)
}

function pathsOverlap(pathsA, pathsB) {
  for (const a of pathsA) for (const b of pathsB) if (scopesOverlap(a, b)) return true
  return false
}

export class WriteScheduler {
  constructor({ mode = 'queue', now = () => new Date().toISOString() } = {}) {
    this.mode = mode === 'reject' ? 'reject' : 'queue'
    this.now = now
    /** @type {Map<string, Map<string, {entryId:string, runId:string, memberId:string, paths:string[], startedAt:string}>>} */
    this.byProject = new Map()
    /** @type {Map<string, Array<object>>} */
    this.queued = new Map()
    this.seq = 0
  }

  #project(projectKey) {
    const key = String(projectKey ?? '')
    if (!this.byProject.has(key)) this.byProject.set(key, new Map())
    return this.byProject.get(key)
  }

  #queue(projectKey) {
    const key = String(projectKey ?? '')
    if (!this.queued.has(key)) this.queued.set(key, [])
    return this.queued.get(key)
  }

  /**
   * 申请槽位。
   * @returns {{granted:true, entry:object} | {granted:false, queued:true, position:number, waitingFor:object[]}}
   */
  request({ projectKey, runId, memberId, paths = [], mode = null }) {
    if (typeof runId !== 'string' || runId === '') throw new Error('runId 必填')
    if (typeof memberId !== 'string' || memberId === '') throw new Error('memberId 必填')
    const list = Array.isArray(paths) && paths.length > 0 ? paths.map(scopePrefix).filter(Boolean) : ['*']
    const active = this.#project(projectKey)
    // 同一成员重复申请不算冲突；不同成员（即使同一 run）路径重叠仍算冲突
    const conflicts = [...active.values()].filter((entry) => !(entry.runId === runId && entry.memberId === memberId) && pathsOverlap(entry.paths, list))
    const effectiveMode = mode === 'reject' || mode === 'queue' ? mode : this.mode
    if (conflicts.length === 0) {
      const entry = { entryId: `ws_${++this.seq}`, runId, memberId, paths: list, startedAt: this.now() }
      active.set(entry.entryId, entry)
      return { granted: true, entry }
    }
    if (effectiveMode === 'reject') {
      const error = new Error('写范围冲突：同一路径已有活跃写者')
      error.code = 'tc/write-conflict'
      error.details = { projectKey, runId, memberId, paths: list, conflicts: conflicts.map((item) => ({ runId: item.runId, memberId: item.memberId, paths: item.paths })) }
      throw Object.assign(error, { isWriteConflict: true })
    }
    const queue = this.#queue(projectKey)
    const existing = queue.find((item) => item.runId === runId && item.memberId === memberId)
    const entry = existing ?? { entryId: `ws_${++this.seq}`, projectKey, runId, memberId, paths: list, queuedAt: this.now() }
    if (existing === undefined) queue.push(entry)
    return {
      granted: false,
      queued: true,
      position: queue.findIndex((item) => item.entryId === entry.entryId) + 1,
      waitingFor: conflicts.map((item) => ({ runId: item.runId, memberId: item.memberId, paths: item.paths })),
      entry,
    }
  }

  /**
   * 释放某个 run（或某个成员）的活跃槽位，并按 FIFO 晋升排队项。
   * @returns {Array<object>} 被晋升的条目（调用方负责真正启动它们）
   */
  release({ projectKey, runId, memberId = null }) {
    const active = this.#project(projectKey)
    const removed = []
    for (const [entryId, entry] of active) {
      if (entry.runId !== runId) continue
      if (memberId !== null && entry.memberId !== memberId) continue
      active.delete(entryId)
      removed.push(entry)
    }
    const promoted = []
    const queue = this.#queue(projectKey)
    let progressed = true
    while (progressed) {
      progressed = false
      for (let index = 0; index < queue.length; index += 1) {
        const candidate = queue[index]
        const busy = [...active.values()].some((entry) => pathsOverlap(entry.paths, candidate.paths))
        if (busy) continue
        active.set(candidate.entryId, { ...candidate, projectKey, startedAt: this.now() })
        queue.splice(index, 1)
        promoted.push({ ...candidate, projectKey, startedAt: this.now() })
        progressed = true
        break
      }
    }
    return { released: removed, promoted }
  }

  status({ projectKey } = {}) {
    const keys = projectKey === undefined || projectKey === null || projectKey === '' ? [...new Set([...this.byProject.keys(), ...this.queued.keys()])] : [String(projectKey)]
    const active = []
    const queued = []
    for (const key of keys) {
      for (const entry of this.#project(key).values()) active.push({ projectKey: key, ...entry })
      const queue = this.#queue(key)
      queue.forEach((entry, index) => queued.push({ projectKey: key, ...entry, position: index + 1 }))
    }
    return { mode: this.mode, active, queued, counts: { active: active.length, queued: queued.length } }
  }

  /** 测试用：清空。 */
  reset() {
    this.byProject.clear()
    this.queued.clear()
    this.seq = 0
  }
}
