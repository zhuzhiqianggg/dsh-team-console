/**
 * 真拉起（M2-d）：官方任务板 + subagents 激活 + 子代理 ctx 注入。
 *
 * 三条硬约束（对应 03 §14）：
 *   1. **任务板只认官方 `agentTeams`（team_task_*）**：本模块不写任何 team/task 事件，
 *      只在官方板子上建/读/派任务；没有第二块板。
 *   2. **拉起是第二道闸**：`launch` 只写 `state: staged` 的 run.json（不建会话）；
 *      只有 `approve` 才真正 `subagents.startActivation`，失败则 `failed`，
 *      **绝不出现「没起会话却 running」**。
 *   3. **角色注入在子代理 agent.ctx 上做**（DSH 0.3.0-rc.1 的 `startActivation` 不接受
 *      persona/toolFilter）：`agent/created` → `systemPrompt.section` +
 *      `tools.restrict` + `tools.guard`。
 *
 * 实测签名（cordis_inspect 2026-12-14）：
 *   subagents.startActivation({ provider, label, prompt: ContentBlock[], parent: Agent,
 *     childId, signal, delivery: 'parent'|'caller', agentOptions?, maxDepth? })
 *     → { childId, name, messageId?, result: Promise<SubagentResult>, dispose() }
 *   subagents.interrupt(childSessionId, { kind: 'ancestor', agent })
 *   subagents.sendMessage(sender, targetId, content, { signal })
 *   subagents.resolveMaxDepth()
 *   agents.list() / agents.get(id)
 *   agentTeams.listTasks(caller) / createTask(caller, {...}) / updateTask(caller, {...})
 *   childCtx.systemPrompt.section({ name, order, text })
 *   childCtx.tools.restrict({ allow?, deny? })
 *   childCtx.tools.guard(exec => string | { reason } | undefined)
 */
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { TcError } from './errors.js'
import { isActiveRunState } from './run-states.js'
import { ensureDir, atomicWriteJson, readJsonFile } from './fsx.js'
import { appendJsonl, readRawLines, parseLines } from './jsonl.js'
import { projectKeyOf, ensureProject, upsertRunIndex, deleteRunDir, readTombstone, updateProjectRunState } from './project.js'
import { readBrief, briefSummary } from './project-brief.js'
import { normalizeMember, loadRoleMap } from './member-contract.js'
import { readGoal, getGoal as readGoalOrThrow, setGoal as writeGoal, goalSummary } from './goal.js'
import { WriteScheduler } from './write-scheduler.js'
import { appendUsage, costOf, readPricing } from './usage-ledger.js'
import { skillDescriptions } from './skills.js'
import { prepareWorktrees } from './worktree.js'
import { effectiveProfile, profileFromRole } from './member-profile.js'

export const RUN_STATES = ['staged', 'running', 'paused', 'stopped', 'failed']
export const RUN_SCHEMA_VERSION = 1
/** 成员必需的工具集（t39/t40 口径，见 07 §6.3）：官方任务板 4 件 + 协调 3 件。 */
export const TEAM_TOOLS = [
  'team_task_create',
  'team_task_list',
  'team_task_get',
  'team_task_update',
  'list_agents',
  'send_message',
  'wait_agent',
]
/** 兜底 deny：不允许成员碰凭证 / profile 配置 / 平台级工具。 */
export const BASE_DENY = [
  'reassign_task',
  'approve_review',
  // 注意：不能写 'run_code'（PTC 程序入口是保留名，restrict 会直接拒绝）
]
/** 参数级 guard：读环境变量 / 凭证 / profile 配置的调用一律拒绝。 */
const GUARD_PATTERNS = [
  /(^|[\\/\s"'])\.env(\.|["'\s]|$)/i,
  /credentials?\.json/i,
  /(^|[\\/"'])\.dsh[\\/]profiles?[\\/]/i,
  /agent-roles[\\/]roles\.json/i,
  /\bos\.environ\b|process\.env|printenv/i,
  /(^|["'\s:])(env|set)(["'\s]|$)/i, // 裸 env/set 会打印全部环境变量
]

const nowIso = () => new Date().toISOString()
const runId = () => `r_${Date.now().toString(36)}${randomUUID().slice(0, 6)}`

/**
 * t43：等到「有活跃（未归档）根会话」再继续。
 *
 * 启动期插件激活时进程里还没有任何根会话，`pickParent` 会抛 `tc/no-live-parent`；
 * 自检不该在这时就失败，而应挂起等待——首个会话出现后自动跑一次。
 *
 * @param {{ pickParent: (caller?: object | null) => object }} host
 * @param {{ timeoutMs?: number, intervalMs?: number, caller?: object | null, sleep?: (ms: number) => Promise<void> }} [options]
 * @returns {Promise<object | null>} 可用的父代理；超时返回 null（错误保留在 `lastError` 上）
 */
export async function waitForLiveParent(host, options = {}) {
  const timeoutMs = options.timeoutMs ?? 120_000
  const intervalMs = options.intervalMs ?? 3_000
  const caller = options.caller ?? null
  const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
  const deadline = Date.now() + timeoutMs
  let lastError = null
  for (;;) {
    try {
      return host.pickParent(caller)
    } catch (error) {
      if (error?.code !== 'tc/no-live-parent') throw error
      lastError = error
    }
    if (Date.now() >= deadline) return null
    await sleep(intervalMs)
  }
}

/** 流式工具名归一（兜底过滤空串）。 */
const uniq = (list) => [...new Set((list ?? []).filter((item) => typeof item === 'string' && item !== ''))]

export class RunManager {
  /**
   * @param {{ store: import('./store.js').TeamConsoleStore, host: object, logger?: Function }} options
   */
  constructor(options) {
    this.store = options.store
    this.host = options.host
    this.logger = options.logger ?? (() => {})
    this.active = new Map() // runId → { signal, activations: Map<memberId, activation>, parent }
    /** 同一 run 的写操作串行（t70：UI 操作 × 成员结果回写不能互相覆盖）。 */
    this.runQueues = new Map()
    /** S4-G7：写范围串行调度（默认 queue，可由 options.writeMode 配置）。 */
    this.scheduler = options.scheduler ?? new WriteScheduler({ mode: options.writeMode === 'reject' ? 'reject' : 'queue' })
    /** 排队中的启动闭包：${projectKey}|| → 启动所需上下文 */
    this.pendingSpawns = new Map()
    /** 已授予的槽位：key → { projectKey, runId, memberId } */
    this.grantedSlots = new Map()
    /** 调度器当前模式 */
    this.writeMode = options.writeMode === 'reject' ? 'reject' : 'queue'
    /** t104：事件钩子（收件箱等订阅方用）；不阻塞、失败不影响事件写入。 */
    this.onEvent = typeof options.onEvent === 'function' ? options.onEvent : null
  }

  // ───────────────────────── 路径 ─────────────────────────

  #root(projectKey, id) {
    return join(this.store.dataDir, 'runs', projectKey, id)
  }

  runFile(projectKey, id) {
    return join(this.#root(projectKey, id), 'run.json')
  }

  #eventsFile(projectKey, id) {
    return join(this.#root(projectKey, id), 'events.jsonl')
  }

  #messagesFile(projectKey, id) {
    return join(this.#root(projectKey, id), 'messages.jsonl')
  }

  // ───────────────────────── 读 ─────────────────────────

  /**
   * t67：按 runId 定位项目（容忍 projectKey 缺失/不匹配）。
   * UI 的 pause/resume/stop 有时只传 runId（或传了页面选中的项目，而 run 在另一个项目），
   * 直接拼路径会 `tc/not-found` 且写不落盘。这里：给定 key 且文件在 → 用它；否则扫 `runs/*\/<id>/run.json`。
   * @param {string} projectKey
   * @param {string} id
   * @returns {Promise<{ projectKey: string, run: object }>}
   */
  async #locate(projectKey, id) {
    const key = typeof projectKey === 'string' ? projectKey : ''
    const runId = String(id ?? '')
    if (runId === '') throw new TcError('tc/validation', 'runId 必填')
    if (key !== '') {
      const direct = await readJsonFile(this.runFile(key, runId))
      if (direct.ok) return { projectKey: key, run: direct.value }
    }
    const { readdir } = await import('node:fs/promises')
    let keys = []
    try {
      keys = (await readdir(join(this.store.dataDir, 'runs'), { withFileTypes: true }))
        // `_deleted` 是归档/墓碑区，不能被当成项目去扫 run.json。
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && !entry.name.startsWith('_'))
        .map((entry) => entry.name)
    } catch {
      keys = []
    }
    for (const candidate of keys) {
      const result = await readJsonFile(this.runFile(candidate, runId))
      if (result.ok) return { projectKey: candidate, run: result.value }
    }
    // 已删除的 run：报 not-found，但把归档位置一并带出（UI 能一句话说清「删了、在哪」）。
    const tomb = await this.#findTombstone(key, runId, keys)
    if (tomb.ok) {
      const archivedTo = tomb.value?.archivedTo ?? null
      throw new TcError('tc/not-found', `run ${runId} 已删除并归档${archivedTo ? `（${archivedTo}）` : ''}`, {
        projectKey: tomb.value?.projectKey ?? key,
        id: runId,
        deletedAt: tomb.value?.deletedAt ?? null,
        archivedTo,
      })
    }
    throw new TcError('tc/not-found', `run ${runId} 不存在（已扫 ${keys.length} 个项目）`, { projectKey: key, id: runId })
  }

  /**
   * 找墓碑：给了 projectKey 就只查那一个项目；没给就按候选项目键逐个查（项目个数很少）。
   * @returns {Promise<{ok: boolean, value: object|null}>}
   */
  async #findTombstone(projectKey, runId, candidateKeys = []) {
    const keys = projectKey !== '' ? [projectKey] : candidateKeys
    for (const key of keys) {
      const result = await readTombstone(this.store.dataDir, key, runId)
      if (result.ok) return result
    }
    return { ok: false, value: null }
  }

  /**
   * 删除墓碑守卫：run 一经删除归档，任何迟到写入都不得把目录复活。
   *
   * 现场事故（INC-20261219-1723）：`stop → delete` 之后活跃会话继续回写成员结果，
   * `#save` 里的 `ensureDir + atomicWriteJson` 把 run 目录整份复活，run.json 又变成
   * `state=running`，而索引已摘空、project.json 还停在 staged。
   */
  async #assertNotDeleted(projectKey, runId) {
    const key = typeof projectKey === 'string' ? projectKey : ''
    if (key === '') return
    const tomb = await readTombstone(this.store.dataDir, key, runId)
    if (tomb.ok) {
      const archivedTo = tomb.value?.archivedTo ?? null
      throw new TcError('tc/not-found', `run ${runId} 已删除并归档${archivedTo ? `（${archivedTo}）` : ''}，拒绝写入`, {
        runId,
        projectKey: key,
        deletedAt: tomb.value?.deletedAt ?? null,
        archivedTo,
      })
    }
  }

  async get(projectKey, id) {
    return (await this.#locate(projectKey, id)).run
  }

  /**
   * 任务闭环：把官方任务板的状态同步回 run.tasks；识别「挂着没人管」的任务。
   * - completed → done；in_progress → doing；pending → todo
   * - doing 且任务板 20 分钟未更新 → stalled（由队长催促/检查）
   */
  async reconcileTasks(input = {}) {
    const runId = String(input.runId ?? '')
    if (runId === '') throw new TcError('tc/validation', 'runId 必填')
    const located = await this.#locate(input.projectKey ?? '', runId)
    const run = located.run
    let board = []
    try {
      board = await this.host.boardTasks(runId)
    } catch (e) {
      return { runId, unsupported: true, reason: e?.message ?? '官方任务板不可用', closed: 0, stalled: 0, tasks: run.tasks || [], members: [] }
    }
    const byId = new Map((Array.isArray(board) ? board : []).map((task) => [task.id, task]))
    const now = Date.now()
    let closed = 0
    let stalled = 0
    for (const task of run.tasks || []) {
      const source = task.boardTaskId ? byId.get(task.boardTaskId) : null
      if (!source) continue
      const status = String(source.status ?? '')
      const next = status === 'completed' ? 'done' : status === 'in_progress' ? 'doing' : status === 'pending' ? 'todo' : null
      if (next !== null && task.status !== next) {
        task.status = next
        task.updatedAt = new Date().toISOString()
        if (next === 'done') { closed += 1; task.completedAt = task.updatedAt }
      }
      if (task.status === 'doing') {
        const stamp = Date.parse(source.updatedAt ?? source.updated_at ?? source.createdAt ?? '')
        if (Number.isFinite(stamp) && now - stamp > 20 * 60 * 1000) {
          task.stalled = true
          stalled += 1
        } else if (task.stalled === true) {
          task.stalled = false
        }
      } else {
        task.stalled = false
      }
    }
    await this.#save(run)
    return { runId, projectKey: located.projectKey, unsupported: false, closed, stalled, tasks: run.tasks || [], boardCount: byId.size }
  }

  async list(projectKey) {
    const { readdir } = await import('node:fs/promises')
    const dir = join(this.store.dataDir, 'runs', projectKey)
    let entries = []
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return []
    }
    const runs = []
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      const result = await readJsonFile(join(dir, entry.name, 'run.json'))
      if (result.ok) runs.push(result.value)
    }
    return runs.sort((left, right) => String(right.createdAt).localeCompare(String(left.createdAt)))
  }

  async readEvents(projectKey, id) {
    const located = await this.#locate(projectKey, id)
    const file = this.#eventsFile(located.projectKey, id)
    const { lines } = await readRawLines(file)
    return parseLines(lines).values
  }

  /**
   * t120：读取单个成员会话的历史消息（只读 team-console 记录，**不编造子会话转录**）。
   *
   * 数据源：
uns/<k>/<runId>/messages.jsonl 中 from/to/sessionId 命中该成员的条目。
   * 子代理会话自身的 transcript 在 DSH 内，Host 读不到 → 恒 partial:true + 
eason；
   * 空历史也返回 items:[] + partial:true（不是错误）。
   *
   * @param {{projectKey?: string, runId: string, memberId: string, limit?: number}} input
   */
  /** S4-G6：设置/更新运行 Goal（逐条勾选也走这里）。 */
  async setGoal(input = {}) {
    const runId = String(input.runId ?? '')
    if (runId === '') throw new TcError('tc/validation', 'runId 必填')
    const located = await this.#locate(input.projectKey ?? '', runId)
    // writeGoal 会按需建目录并写 goal.json，比 #mutate 更早落盘 → 必须自己先过墓碑。
    await this.#assertNotDeleted(located.projectKey, runId)
    const goal = await writeGoal(this.store.dataDir, located.projectKey, runId, input.goal ?? {})
    await this.#mutate(located.projectKey, runId, (fresh) => {
      fresh.goal = { title: goal.title, status: goal.status, updatedAt: goal.updatedAt }
    })
    await this.#event(located.run, 'run.goal', { status: goal.status, title: goal.title })
    return goal
  }

  /** S4-G6：读取运行 Goal（不存在 → tc/not-found）。 */
  async getGoal(input = {}) {
    const runId = String(input.runId ?? '')
    if (runId === '') throw new TcError('tc/validation', 'runId 必填')
    const located = await this.#locate(input.projectKey ?? '', runId)
    return readGoalOrThrow(this.store.dataDir, located.projectKey, runId)
  }

  async memberMessages(input = {}) {
    const runId = String(input.runId ?? '')
    const memberId = String(input.memberId ?? '')
    if (runId === '') throw new TcError('tc/validation', 'runId 必填')
    if (memberId === '') throw new TcError('tc/validation', 'memberId 必填')
    const located = await this.#locate(input.projectKey ?? '', runId)
    const run = located.run
    const member = (Array.isArray(run.members) ? run.members : []).find(
      (item) => item.memberId === memberId || item.id === memberId || item.sessionId === memberId || item.displayName === memberId,
    )
    if (member === undefined) {
      throw new TcError('tc/not-found', `成员 ${memberId} 不在运行 ${runId} 里`, { runId, memberId })
    }
    const limit = Number.isInteger(input.limit) && input.limit > 0 ? Math.min(input.limit, 500) : 100
    const messages = await this.readMessages(located.projectKey, runId)
    const keys = new Set([member.memberId, member.id, member.sessionId, member.displayName].filter(Boolean))
    const items = messages
      // 首轮 prompt 是系统指令，不算「对话历史」（否则空会话会看起来有消息）
      .filter((entry) => entry.kind !== 'prompt')
      .filter((entry) => keys.has(entry.from) || keys.has(entry.to) || (member.sessionId && entry.sessionId === member.sessionId))
      .map((entry) => ({
        at: entry.at ?? null,
        kind: entry.kind ?? 'message',
        from: entry.from ?? null,
        to: entry.to ?? null,
        sessionId: entry.sessionId ?? member.sessionId ?? null,
        content: String(entry.content ?? entry.text ?? ''),
        ...(entry.stopReason ? { stopReason: entry.stopReason } : {}),
        ...(entry.channel ? { channel: entry.channel } : {}),
        ...(entry.deliveryState ? { deliveryState: entry.deliveryState } : {}),
      }))
      .slice(-limit)
    return {
      runId,
      memberId: member.memberId ?? member.id ?? memberId,
      displayName: member.displayName ?? null,
      sessionId: member.sessionId ?? null,
      state: member.status ?? null,
      items,
      total: items.length,
      partial: true,
      reason:
        items.length === 0
          ? '该成员暂无 team-console 记录（子代理会话转录在 DSH 内部，Host 读不到）'
          : '仅包含 team-console 记录的消息（user 投递 / 成员结果）；子会话内 user/assistant 转录未暴露给 Host',
    }
  }

  async readMessages(projectKey, id) {
    const located = await this.#locate(projectKey, id)
    const { lines } = await readRawLines(this.#messagesFile(located.projectKey, id))
    return parseLines(lines).values
  }

  /**
   * 删除一条运行（M2-e 验收：删 A 项目 run 不影响 B 项目）。
   * 先摘本项目索引，再删目录；索引不会留下幽灵条目。
   */
  async delete(projectKey, id) {
    const run = await this.get(projectKey, id)
    if (run.state === 'running') {
      throw new TcError('tc/validation', `run ${id} 仍在 running，先 pause/stop 再删除`, { state: run.state })
    }
    // t139/G7：删除前释放该 run 的所有写范围槽位（幂等）
    await this.#releaseSlots(run.projectKey, run.id).catch(() => [])
    const archived = await deleteRunDir(this.store.dataDir, projectKey, id)
    this.active.delete(id)
    // 项目记录的运行指针同步清空：删除后 project.json 不应再指向一个已归档的 run。
    await updateProjectRunState(this.store.dataDir, run.projectKey ?? projectKey, { runId: null, runState: 'deleted' }).catch(() => null)
    // 透传归档路径（qa 复测要求：删除可回溯，响应里要能拿到归档位置）
    return { projectKey, runId: id, deleted: true, archivedTo: archived?.archivedTo ?? null }
  }

  // ───────────────────────── 写 ─────────────────────────

  /** per-run 串行队列（promise 链）：同一 run 的写操作按到达顺序执行。 */
  #serial(key, fn) {
    const previous = this.runQueues.get(key) ?? Promise.resolve()
    const run = previous.then(fn, fn)
    const tail = run.catch(() => {})
    this.runQueues.set(key, tail)
    void tail.finally(() => {
      if (this.runQueues.get(key) === tail) this.runQueues.delete(key)
    })
    return run
  }

  /**
   * 落盘（t70：**CAS 保护**）。
   *
   * 上一版的坑：`approve()` 的异步 `#watchResults` 持有的是 approve 时的内存 run 对象
   * （例如 revision=2、state=running）；用户在 UI 点「暂停」后 pause 把磁盘写成
   * revision=3、state=paused，随后 watchResults 的 `#save` 把 **旧对象**整份覆盖回去，
   * 于是 events 里已经有 `run.paused`、run.json 却回到 running（pausedAt 丢失）。
   *
   * 现在：写前读盘；`disk.revision > run.revision` 说明内存副本已过期 → **放弃写入**，
   * 返回磁盘上的新版本（调用方按返回值继续），并在日志里留一条 warning。
   */
  async #save(run) {
    await this.#assertNotDeleted(run.projectKey, run.id)
    const current = await readJsonFile(this.runFile(run.projectKey, run.id))
    if (current.ok && Number.isInteger(current.value?.revision) && current.value.revision > run.revision) {
      this.logger?.(`[team-console] 丢弃过期写入：run ${run.id} 内存 revision=${run.revision}，磁盘 revision=${current.value.revision}`)
      return current.value
    }
    run.updatedAt = nowIso()
    await ensureDir(this.#root(run.projectKey, run.id))
    await atomicWriteJson(this.runFile(run.projectKey, run.id), run)
    return run
  }

  /**
   * 以「磁盘最新」为准做一次写：读 → 改 → revision+1 → 写（per-run 串行）。
   * 所有并发来源（UI 操作、成员结果回写）都必须走它，避免互相覆盖。
   * @param {string} projectKey
   * @param {string} id
   * @param {(run: object) => void} mutator
   * @returns {Promise<object>} 写后的 run
   */
  async #mutate(projectKey, id, mutator) {
    return this.#serial(String(id), async () => {
      const located = await this.#locate(projectKey, id)
      await this.#assertNotDeleted(located.projectKey, id)
      const run = located.run
      // 回填：调用方传的 projectKey 可能与实际不一致（UI 传了别的项目）→ 以 runId 定位到的为准。
      run.projectKey = located.projectKey
      mutator(run)
      run.revision = (Number.isInteger(run.revision) ? run.revision : 1) + 1
      run.updatedAt = nowIso()
      await ensureDir(this.#root(located.projectKey, run.id))
      await atomicWriteJson(this.runFile(located.projectKey, run.id), run)
      return run
    })
  }

  /** 把本 run 的最新状态刷进**本项目**的索引（只在本方法的状态迁移点调用，避免每次事件都 bump）。 */
  async #syncIndex(run) {
    await upsertRunIndex(this.store.dataDir, run)
    // 项目记录上的运行指针同步刷新，避免 project.json 永远停在创建时的 staged。
    await updateProjectRunState(this.store.dataDir, run.projectKey, { runId: run.id, runState: run.state }).catch(() => null)
  }

  async #event(run, type, detail = {}) {
    // 先过墓碑：`appendJsonl` 会按需建目录，晚了就复活。
    await this.#assertNotDeleted(run.projectKey, run.id)
    await appendJsonl(this.#eventsFile(run.projectKey, run.id), { at: nowIso(), runId: run.id, type, ...detail })
    if (this.onEvent !== null) {
      try {
        await this.onEvent(run, type, detail)
      } catch (error) {
        this.logger(`[team-console] onEvent 失败（${type}）：${error?.message ?? error}`)
      }
    }
    run.events = Number.isInteger(run.events) ? run.events + 1 : 1
    await this.#save(run)
  }

  /**
   * t104：枚举 run 位置（收件箱/审批/用量汇总用）。
   * @param {{projectKey?: string|null, runId?: string|null}} [filter]
   * @returns {Promise<Array<{projectKey: string, runId: string, run: object}>>}
   */
  async scanRuns(filter = {}) {
    const { readdir } = await import('node:fs/promises')
    const locations = []
    const projects = typeof filter.projectKey === 'string' && filter.projectKey !== ''
      ? [filter.projectKey]
      : (await readdir(join(this.store.dataDir, 'runs'), { withFileTypes: true }).catch(() => []))
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name)
    for (const projectKey of projects) {
      const runIds = typeof filter.runId === 'string' && filter.runId !== ''
        ? [filter.runId]
        : (await readdir(join(this.store.dataDir, 'runs', projectKey), { withFileTypes: true }).catch(() => []))
            .filter((entry) => entry.isDirectory())
            .map((entry) => entry.name)
      for (const runId of runIds) {
        const result = await readJsonFile(this.runFile(projectKey, runId))
        if (result.ok) locations.push({ projectKey, runId, run: result.value })
      }
    }
    return locations
  }

  /** t104：公开的消息追加（审批回答/拒绝等写回 messages.jsonl）。 */
  async appendMessage(projectKey, id, entry) {
    const located = await this.#locate(projectKey, id)
    await this.#message(located.run, entry)
    return located.run
  }

  async #message(run, entry) {
    // appendJsonl 会按需建目录：先过墓碑，避免删除后一条迟到消息又把 run 目录建回来。
    await this.#assertNotDeleted(run.projectKey, run.id)
    // 每条消息必须有稳定 id，否则 retryMessage 按 messageId 永远查不到（t158 复核发现）
    const id = typeof entry.id === 'string' && entry.id !== ''
      ? entry.id
      : `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
    await appendJsonl(this.#messagesFile(run.projectKey, run.id), { id, at: nowIso(), runId: run.id, ...entry })
  }

  // ───────────────────────── 状态机 ─────────────────────────

  /** 第一道闸：只建 staged Run，不碰任何会话。 */
  async launch(input) {
    if (this.store.readOnly) throw new TcError('tc/read-only', '只读模式，不能创建 Run')
    const teamResult = await this.store.get(input.teamId)
    const team = teamResult.team
    const members = team.members.filter((member) => member.enabled !== false)
    if (members.length < 1) throw new TcError('tc/validation', '团队没有可用成员（enabled=false 不算）')

    // 多项目分区：有 projectRoot 就按 02 口径派生 projectKey（ws1_ + sha256(归一化路径)[:12]）
    // t67/F2：projectRoot 必填（或显式 projectKey）——绝不静默落 default。
    // 推不出来时抛 tc/no-project，让 UI 提示「先在项目里打开页面/选择项目」。
    const projectRoot = typeof input.projectRoot === 'string' && input.projectRoot.trim() !== '' ? input.projectRoot : null
    const explicitKey = typeof input.projectKey === 'string' && input.projectKey.trim() !== '' ? input.projectKey : null
    if (projectRoot === null && explicitKey === null) {
      throw new TcError('tc/no-project', '缺少项目上下文：runs.launch 需要 projectRoot（或 projectKey）；请在选定项目后拉起，避免落到 default 项目', {
        teamId: input.teamId ?? null,
      })
    }
    const projectKey = projectRoot !== null ? projectKeyOf(projectRoot) : explicitKey
    if (projectRoot !== null) {
      await ensureProject(this.store.dataDir, {
        projectKey,
        projectRoot,
        ...(typeof input.projectDisplayName === 'string' ? { displayName: input.projectDisplayName } : {}),
      })
    }
    // t173 不变量：同一项目最多 1 条 active run（staged/running/paused）。
    //   同团队 → 复用现有 run（不故障、不重复建）；不同团队 → 接管冲突（不静默建第二条）。
    // 仅对「真实项目」（给了 projectRoot）生效：显式 projectKey 的测试/脚本调用保持旧语义
    const existingRuns =
      projectRoot === null ? [] : (await this.scanRuns({ projectKey })).filter((location) => isActiveRunState(location.run?.state))
    const active = existingRuns.sort((a, b) => String(b.run.createdAt ?? '').localeCompare(String(a.run.createdAt ?? '')))[0]
    if (active !== undefined) {
      if (active.run.teamId === team.id) {
        active.run.reused = true
        return { ...active.run, reused: true }
      }
      throw new TcError('tc/conflict', `项目 ${projectKey} 已有活跃运行（${active.run.id} · 由团队 ${active.run.teamId} 接管），请先停止或换团队后再拉起`, {
        projectKey,
        runId: active.run.id,
        activeTeamId: active.run.teamId,
        teamId: team.id,
      })
    }
    const id = runId()
    const run = {
      schemaVersion: RUN_SCHEMA_VERSION,
      id,
      teamId: team.id,
      teamDisplayName: team.displayName,
      // t200：团队公共上下文快照
      teamSharedPrompt: typeof team.sharedPrompt === 'string' ? team.sharedPrompt : '',
      projectKey,
      state: 'staged',
      includeGoal: input.includeGoal === true,
      // t139/G7：写范围并发策略（queue 默认 / reject 直接冲突）
      writeMode: input.writeMode === 'reject' ? 'reject' : 'queue',
      // t182：blocked 与 per-task worktree 快照
      blocked: null,
      worktreeMode: null,
      worktrees: [],
      // t182/t190：任务快照（worktree/proof/tasksCount 口径）
      tasks: Array.isArray(input.tasks)
        ? input.tasks.map((task) => ({ id: String(task?.id ?? task), title: task?.title ?? task?.subject ?? null, state: task?.state ?? task?.status ?? null }))
        : [],
      revision: 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      actor: input.actor ?? 'host',
      events: 0,
      parentSessionId: null,
      approvedAt: null,
      pausedAt: null,
      stoppedAt: null,
      members: await Promise.all(
        members.map(async (member) => {
          const role = await this.#roleFor(member.roleId).catch(() => null)
          const profile = member.profile !== null && typeof member.profile === 'object' ? member.profile : profileFromRole(role)
          return {
            memberId: member.id,
            roleId: member.roleId,
            displayName: member.displayName,
            roleName: member.roleName ?? member.roleId,
            isLeader: member.id === (team.leaderId ?? (team.members ?? [])[0]?.id ?? null),
            model: member.overrides?.model ?? null,
            // t176：技能快照（下发 prompt 与 UI 展示用）
            skills: Array.isArray(member.skills) && member.skills.length > 0 ? member.skills : (Array.isArray(profile?.skills) ? profile.skills : []),
            // t179/t198：人格与模型快照（profile 优先）
            persona: profile?.persona ?? null,
            profileModel: profile?.model ?? null,
            profile,
            systemPromptPreview: [
              profile?.prompt ?? '',
              typeof team?.sharedPrompt === 'string' && team.sharedPrompt.trim() !== '' ? `【团队公共上下文】\n${team.sharedPrompt}` : '',
            ].filter((part) => typeof part === 'string' && part.trim() !== '').join('\n\n'),
            sessionId: null,
            status: 'pending',
            startedAt: null,
            messageId: null,
            error: null,
            tools: null,
          }
        }),
      ),
    }
    // t182：项目是 git 仓库 → 为任务建 worktree（无任务时只建 wt 根目录）；非 git 降级标记
    if (projectRoot !== null) {
      const taskIds = Array.isArray(input.tasks) ? input.tasks.map((task) => task?.id ?? task).filter(Boolean) : []
      const prepared = await prepareWorktrees({ rootPath: projectRoot, runDir: this.#root(projectKey, run.id), runId: run.id, taskIds, logger: this.logger }).catch(() => null)
      if (prepared !== null) {
        run.worktreeMode = prepared.mode
        run.worktrees = prepared.tasks
      }
    }
    // t195：把 run 任务绑定到官方任务板（建板任务并记录 boardTaskId；拿不到板就记原因，不阻断拉起）
    if (run.tasks.length > 0 && this.host && typeof this.host.createTaskOnly === 'function' && typeof this.host.pickParent === 'function') {
      try {
        const parent = this.host.pickParent(null)
        if (parent !== null && parent !== undefined) {
          for (const task of run.tasks) {
            try {
              const boardTask = await this.host.createTaskOnly(parent, {
                subject: task.title || task.id,
                description: `Run ${run.id} · 任务 ${task.id}`,
              })
              task.boardTaskId = boardTask.id
            } catch (error) {
              task.boardError = String(error?.message ?? error)
            }
          }
        }
      } catch (error) {
        run.tasksBoardError = String(error?.message ?? error)
      }
    }
    // 项目计划（Living Spec）：快照版本与摘要，供 systemPrompt 注入
    try {
      const brief = await readBrief(this.store.dataDir, projectKey)
      run.briefVersion = brief.version
      run.briefSummary = briefSummary(brief)
    } catch { /* 计划不可读不影响拉起 */ }
    await this.#save(run)
    await this.#event(run, 'run.staged', { teamId: team.id, members: run.members.length, projectKey })
    await this.#syncIndex(run)
    return run
  }

  /**
   * 第二道闸：真正激活成员。任一步失败 → 整个 Run failed（并回滚已起的会话）。
   */
  async approve(projectKey, id, options = {}) {
    const run = await this.get(projectKey, id)
    if (run.state !== 'staged') {
      throw new TcError('tc/validation', `run ${id} 状态为 ${run.state}，只有 staged 可以批准`, { state: run.state })
    }
    const teamResult = await this.store.get(run.teamId)
    const team = teamResult.team
    const members = team.members.filter((member) => member.enabled !== false)
    if (members.length !== run.members.length) {
      throw new TcError('tc/validation', '团队编制已变化，请重新 launch', {
        expected: run.members.length,
        actual: members.length,
      })
    }

    const parent = this.host.pickParent(options.agent ?? null)
    const provider = this.host.pickProvider()
    const started = []
    const controller = new AbortController()

    try {
      for (const spec of run.members) {
        const role = await this.#roleFor(spec.roleId)
        const member = members.find((item) => item.id === spec.memberId)
        const spawned = await this.#spawnMember(run, spec, { team, member, role, parent, provider, controller })
        if (spawned !== null) started.push(spawned)
      }

      run.state = 'running'
      run.approvedAt = nowIso()
      run.parentSessionId = parent.id
      run.revision += 1
      await this.#save(run)
      await this.#event(run, 'run.running', { members: run.members.length, provider, parentSessionId: parent.id })
      await this.#syncIndex(run)
      this.active.set(run.id, { signal: controller.signal, parent, members: new Map(run.members.map((m) => [m.memberId, m.sessionId])) })
      await this.#watchResults(run, started)
      return run
    } catch (error) {
      // 回滚：把已经起来的会话停掉，Run 记 failed（绝不 running）。
      for (const spec of run.members) {
        if (spec.sessionId) {
          try {
            this.host.interrupt(spec.sessionId)
          } catch {
            /* 已退出：忽略 */
          }
          spec.status = 'failed'
        }
      }
      run.state = 'failed'
      run.revision += 1
      run.error = {
        message: error instanceof Error ? error.message : String(error),
        code: error?.code ?? null,
        ...(error?.details === undefined ? {} : { details: error.details }),
      }
      await this.#save(run)
      await this.#event(run, 'run.failed', { message: run.error.message, code: run.error.code })
      await this.#syncIndex(run)
      // t139/G7：写范围冲突要保留原始错误码（不是笼统的 launch-failed）
      const code = run.error.code === 'tc/write-conflict' ? 'tc/write-conflict' : 'tc/launch-failed'
      throw new TcError(code, `拉起失败：${run.error.message}`, { runId: run.id, code: run.error.code, ...(run.error.details ?? {}) })
    }
  }

  /** 暂停：中断所有在跑成员（不删会话、不丢任务）。 */
  /**
   * 暂停：中断所有在跑成员，CAS 成功后才落盘 `state:'paused'` + `pausedAt`。
   * t67/F3：写前重读一次，revision 变了 → `tc/conflict`（带 currentRevision），绝不「返回 200 但没落盘」。
   */
  async pause(projectKey, id, options = {}) {
    const located = await this.#locate(projectKey, id)
    const run = located.run
    if (run.state !== 'running') throw new TcError('tc/validation', `只有 running 可以暂停（当前 ${run.state}）`, { currentRevision: run.revision })
    if (options.expectedRevision !== undefined && options.expectedRevision !== run.revision) {
      throw new TcError('tc/conflict', `run ${id} 已被修改（当前 revision=${run.revision}），刷新后重试`, {
        currentRevision: run.revision,
      })
    }
    const interrupted = []
    for (const spec of run.members) {
      if (!spec.sessionId || spec.status !== 'running') continue
      this.host.interrupt(spec.sessionId)
      interrupted.push(spec.sessionId)
      await this.#event(run, 'member.interrupted', { memberId: spec.memberId, sessionId: spec.sessionId })
    }
    // t70：以磁盘最新为准写（per-run 串行 + revision+1），避免与成员结果回写互相覆盖。
    const at = nowIso()
    const pausedRun = await this.#mutate(located.projectKey, id, (fresh) => {
      fresh.state = 'paused'
      fresh.pausedAt = at
      for (const member of fresh.members) {
        if (interrupted.includes(member.sessionId)) member.status = 'paused'
      }
    })
    await this.#event(pausedRun, 'run.paused', {
      interrupted: interrupted.length,
      interruptedMembers: pausedRun.members.filter((member) => member.status === 'paused').map((member) => member.displayName),
      note: 'pause 会在成员运行中直接中断其当前回合（设计行为）；成员状态置 paused，恢复后只唤醒有未收尾任务者',
    })
    // t139/G7：暂停 = 停止所有成员回合，槽位一并释放（排队者可继续）
    await this.#releaseSlots(pausedRun.projectKey, pausedRun.id).catch(() => [])
    await this.#syncIndex(pausedRun)
    return pausedRun
  }

  /**
   * 恢复：只唤醒「有未收尾任务」的成员（官方任务板里 owner=该成员且未完成）。
   */
  async resume(projectKey, id) {
    const run = await this.get(projectKey, id)
    if (run.state !== 'paused') throw new TcError('tc/validation', `只有 paused 可以恢复（当前 ${run.state}）`)
    const active = this.active.get(run.id)
    const parent = active?.parent ?? this.host.pickParent()
    // t67：官方任务板可能对该会话未启用（"enable Agent Teams for this Session..."）。
    // 此时按「未知」处理 → 唤醒全部 paused 成员（恢复优先于精确筛选），并在事件里标注降级原因。
    let unfinished = null
    let boardUnavailable = null
    try {
      unfinished = await this.host.unfinishedTasks(parent)
    } catch (error) {
      boardUnavailable = error?.message ?? String(error)
      unfinished = null
    }

    const woken = []
    const skipped = []
    for (const spec of run.members) {
      if (!spec.sessionId) continue
      const known = unfinished !== null
      const count = known ? (unfinished[spec.sessionId] ?? 0) : null
      const shouldWake = known ? count > 0 : spec.status === 'paused'
      if (shouldWake) {
        const text = known
          ? `继续处理你名下 ${count} 个未收尾任务。`
          : '恢复运行（任务板暂不可用，按暂停的全部成员唤醒）。'
        await this.host.wakeMember(parent, spec.sessionId, text)
        spec.status = 'running'
        woken.push({ memberId: spec.memberId, sessionId: spec.sessionId, tasks: count })
        await this.#event(run, 'member.resumed', { memberId: spec.memberId, sessionId: spec.sessionId, tasks: count })
      } else {
        spec.status = 'idle'
        skipped.push(spec.memberId)
      }
    }
    run.state = 'running'
    run.resumedAt = nowIso()
    run.revision += 1
    await this.#save(run)
    await this.#event(run, 'run.resumed', { woken: woken.length, skipped: skipped.length })
    await this.#syncIndex(run)
    return run
  }

  /** 停止：中断全部成员，Run → stopped（会话保留，可事后查日志）。 */
  async stop(projectKey, id) {
    const run = await this.get(projectKey, id)
    if (!['running', 'paused', 'failed'].includes(run.state)) {
      throw new TcError('tc/validation', `当前状态 ${run.state} 不能停止`)
    }
    for (const spec of run.members) {
      if (!spec.sessionId) continue
      try {
        this.host.interrupt(spec.sessionId)
      } catch {
        /* 已退出 */
      }
    }
    // t70：以磁盘最新为准写状态（保留 pausedAt/resumedAt 等历史时间戳）。
    const stoppedRun = await this.#mutate(run.projectKey, run.id, (fresh) => {
      fresh.state = 'stopped'
      fresh.stoppedAt = nowIso()
      for (const member of fresh.members) member.status = 'stopped'
    })
    await this.#event(stoppedRun, 'run.stopped', {})
    // t139/G7：停止 → 释放所有槽位（幂等），排队成员可继续
    await this.#releaseSlots(stoppedRun.projectKey, stoppedRun.id).catch(() => [])
    await this.#syncIndex(stoppedRun)
    this.active.delete(stoppedRun.id)
    return stoppedRun
  }

  /**
   * t53：把一条消息真实投递进运行。
   *   - `to` 省略 / 'captain' / 'lead' → 投给队长根会话（人类消息进会话）；
   *   - `to=<memberId | 成员显示名 | sessionId>` → 定向投给该成员会话；
   *   - `to='@all'` → **不做广播**，逐个投递并返回 `{delivered, failed}`。
   * 每次投递都写 `messages.jsonl`：`{from:'user', to, kind, text, deliveryState, error?}`；
   * 会话不存在/已结束 → `tc/no-session`（不静默成功）。
   */
  async sendMessage(input = {}, rest = null) {
    // t154：入参兼容层——字符串视为 runId；text/message/content 三别名取第一个非空 string
    const normalized = typeof input === 'string' ? { runId: input, ...(rest ?? {}) } : input ?? {}
    const alias = ['text', 'message', 'content']
      .map((key) => normalized[key])
      .find((value) => typeof value === 'string' && value.trim() !== '')
    const text = typeof alias === 'string' ? alias : ''
    input = normalized
    if (text.trim() === '') throw new TcError('tc/validation', 'text 必填')
    const run = await this.get(input.projectKey, input.runId)
    // INC-20261216-2323 关联修复：已停止/失败的 run 不再接受投递，
    // 否则消息会被误投到父会话（root），造成"越权 + 以为投给了成员"的假象。
    if (run.state !== 'running' && run.state !== 'paused') {
      throw new TcError('tc/run-not-active', `运行 ${run.id} 当前状态为 ${run.state}，不接受消息投递`, {
        runId: run.id,
        state: run.state,
      })
    }
    const rootId = run.parentSessionId ?? null
    const rootAgent =
      (rootId !== null ? this.host.findAgent?.(rootId) : undefined) ?? this.host.pickParent(null)
    const to = input.to === undefined || input.to === null ? '' : String(input.to)

    const record = async (entry) => {
      await this.#message(run, {
        // t159：消息要有稳定 id，retryMessage 才能按 messageId 重投失败消息
        id: `msg_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
        from: 'user',
        kind: 'user-message',
        text,
        ...entry,
      })
    }

    // ① 投给队长（默认）
    if (to === '' || to === 'captain' || to === 'lead' || to === rootId) {
      try {
        const delivered = await this.host.deliverToRoot(rootAgent, text)
        await record({ to: rootAgent.id, deliveryState: 'delivered', channel: delivered.channel })
        await this.#event(run, 'message.delivered', { to: rootAgent.id, channel: delivered.channel })
        return { delivered: [{ to: rootAgent.id, sessionId: rootAgent.id ?? null, channel: delivered.channel, deliveredAt: nowIso() }], failed: [] }
      } catch (error) {
        await record({ to: rootId, deliveryState: 'failed', error: error?.message ?? String(error) })
        await this.#event(run, 'message.failed', { to: rootId, message: error?.message ?? String(error) })
        throw new TcError('tc/no-session', error?.message ?? String(error), { runId: run.id })
      }
    }

    // ② 成员（单个或 @all）
    const targets =
      to === '@all'
        ? run.members.map((member) => ({ member }))
        : [{ member: run.members.find((member) => member.memberId === to) }]

    if (to !== '@all' && targets[0].member === undefined) {
      const byAlias = run.members.find((member) => member.displayName === to || member.sessionId === to)
      if (byAlias === undefined) {
        await record({ to, deliveryState: 'failed', error: `成员 ${to} 不在本次运行里` })
        // 指定了目标却不在本 run → tc/no-session（该成员在此运行里没有会话），绝不回退到 root
        throw new TcError('tc/no-session', `成员 ${to} 不在运行 ${run.id} 里`, { runId: run.id, to })
      }
      targets[0].member = byAlias
    }

    const delivered = []
    const failed = []
    for (const { member } of targets) {
      if (member === undefined) continue
      if (!member.sessionId) {
        failed.push({ memberId: member.memberId, name: member.displayName, error: '成员尚未激活（无 sessionId）' })
        await record({
          to: member.memberId,
          deliveryState: 'failed',
          error: '成员尚未激活（无 sessionId）；先 team_console_approve',
        })
        continue
      }
      try {
        await this.host.deliverToMember(rootAgent, member.sessionId, text)
        delivered.push({ memberId: member.memberId, name: member.displayName, sessionId: member.sessionId, deliveredAt: nowIso(), channel: 'subagents.sendMessage' })
        await record({ to: member.memberId, sessionId: member.sessionId, deliveryState: 'delivered' })
      } catch (error) {
        const message = error?.message ?? String(error)
        failed.push({ memberId: member.memberId, name: member.displayName, error: message })
        await record({ to: member.memberId, sessionId: member.sessionId, deliveryState: 'failed', error: message })
      }
    }
    await this.#event(run, 'message.dispatch', { to, delivered: delivered.length, failed: failed.length })
    if (to !== '@all' && failed.length > 0) {
      throw new TcError('tc/no-session', failed[0].error, { runId: run.id, to })
    }
    return { delivered, failed }
  }

  // ───────────────────────── 角色注入 ─────────────────────────

  /** t139/G7：申请写范围槽位（reject 模式冲突 → tc/write-conflict）。 */
  #requestSlot(run, spec, scopes) {
    try {
      const slot = this.scheduler.request({
        projectKey: run.projectKey,
        runId: run.id,
        memberId: spec.memberId,
        paths: scopes,
        mode: run.writeMode ?? this.writeMode,
      })
      if (slot.granted) {
        this.grantedSlots.set(`${run.projectKey}|${run.id}|${spec.memberId}`, { ...slot.entry, projectKey: run.projectKey })
      }
      return slot
    } catch (error) {
      if (error?.code === 'tc/write-conflict') {
        throw new TcError('tc/write-conflict', error.message, error.details ?? {})
      }
      throw error
    }
  }

  /**
   * t139/G7：释放该 run（或某成员）持有的槽位，并自动启动被晋升的排队成员。幂等。
   * @returns {Promise<string[]>} 已恢复启动的 memberId
   */
  async #releaseSlots(projectKey, runId, memberId = null) {
    const { promoted } = this.scheduler.release({ projectKey, runId, memberId })
    for (const key of [...this.grantedSlots.keys()]) {
      const slot = this.grantedSlots.get(key)
      if (slot.runId === runId && (memberId === null || slot.memberId === memberId)) this.grantedSlots.delete(key)
    }
    const resumed = []
    for (const entry of promoted) {
      const key = `${entry.projectKey}|${entry.runId}|${entry.memberId}`
      const pending = this.pendingSpawns.get(key)
      if (pending === undefined) continue
      this.pendingSpawns.delete(key)
      this.grantedSlots.set(key, { ...entry, projectKey: entry.projectKey })
      try {
        const spawned = await this.#spawnMember(pending.run, pending.spec, { ...pending.deps, skipRequest: true })
        if (spawned !== null) {
          // 持久化：approve 时的内存 run 已过期（CAS 会丢弃写入），这里用磁盘最新版本回写成员状态
          await this.#mutate(pending.run.projectKey, pending.run.id, (fresh) => {
            const target = fresh.members.find((member) => member.memberId === pending.spec.memberId)
            if (target === undefined) return
            Object.assign(target, {
              sessionId: spawned.childId,
              messageId: spawned.messageId ?? null,
              status: 'running',
              startedAt: nowIso(),
              model: spawned.model ?? target.model ?? null,
              tools: spawned.tools ?? target.tools ?? null,
              error: null,
              queued: null,
              queuedAt: null,
            })
          })
          await this.#watchResults(pending.run, [spawned])
          resumed.push(entry.memberId)
        }
      } catch (error) {
        this.logger(`[team-console] 排队成员启动失败（${entry.memberId}）：${error?.message ?? error}`)
      }
    }
    return resumed
  }

  /** t139/G7：调度器状态（service `scheduler.status` 用）。 */
  schedulerStatus(projectKey = null) {
    return this.scheduler.status(projectKey === null || projectKey === '' ? {} : { projectKey })
  }

  /** t182：写/清 blocked（人工介入标记；running 时降为 paused，不假装 running）。 */
  async setBlocked(projectKey, id, blocked) {
    return this.#mutate(projectKey, id, (fresh) => {
      fresh.blocked = blocked === null ? null : { reason: String(blocked.reason ?? '需要人工输入'), at: blocked.at ?? nowIso(), taskId: blocked.taskId ?? null }
      if (fresh.blocked !== null && fresh.state === 'running') fresh.state = 'paused'
    })
  }

  /**
   * t147/T1：成员回合结束写一条用量账本（`$TC/usage.jsonl`）。
   * 有 `result.usage` → 记真数；没有 → `source:'unknown'` + tokens 全 0（**不估算**）。
   */
  async #recordUsage(run, spec, result, text) {
    const usage = result?.usage ?? result?.tokens ?? null
    const pricing = typeof usage === 'object' && usage !== null ? await readPricing(this.store.dataDir) : null
    const model = spec?.model?.model ?? spec?.model ?? null
    const modelLabel = typeof model === 'string' ? model : model === null ? null : null
    await appendUsage(this.store.dataDir, {
      at: nowIso(),
      runId: run.id,
      teamId: run.teamId,
      memberId: spec?.memberId ?? null,
      projectKey: run.projectKey,
      provider: spec?.model?.provider ?? null,
      model: modelLabel,
      ...(usage === null || typeof usage !== 'object'
        ? { source: 'unknown' }
        : {
            tokens: {
              input: Number(usage.input ?? usage.inputTokens ?? 0),
              output: Number(usage.output ?? usage.outputTokens ?? 0),
              cacheRead: Number(usage.cacheRead ?? usage.cacheReadTokens ?? 0),
              cacheWrite: Number(usage.cacheWrite ?? usage.cacheWriteTokens ?? 0),
            },
            costCny: pricing === null ? null : costOf(pricing, modelLabel, usage),
            source: 'result.usage',
          }),
    })
  }

  /**
   * t139/G7：创建单个成员会话（从 approve 里原样抽出，行为不变）。
   * 写范围调度在这里接入：`queue` 模式未获准则返回 `null` 并记录 `spec.queued`；
   * `reject` 模式抛 `tc/write-conflict`。
   */
  async #spawnMember(run, spec, deps) {
    const { team, member, role, parent, provider, controller } = deps
    // t139/G7：写范围串行调度——重叠时排队（默认）或拒绝（mode:'reject'）
    const scopes = Array.isArray(member?.ext?.writeScopes)
      ? member.ext.writeScopes
      : Array.isArray(member?.overrides?.writeScopes)
        ? member.overrides.writeScopes
        : []
    // 没有写范围的成员不参与调度（不写盘就没有并发写冲突）；
    // 排队晋升（skipRequest）时槽位已在 #releaseSlots 里落好，不再重复申请。
    const slot =
      deps.skipRequest === true || scopes.length === 0
        ? { granted: true, entry: { paths: scopes } }
        : this.#requestSlot(run, spec, scopes)
    if (!slot.granted) {
      const queuedAt = nowIso()
      Object.assign(spec, {
        status: 'queued',
        queued: { at: queuedAt, position: slot.position, paths: slot.entry.paths, waitingFor: slot.waitingFor },
        queuedAt,
      })
      run.queuedAt = run.queuedAt ?? queuedAt
      this.pendingSpawns.set(`${run.projectKey}|${run.id}|${spec.memberId}`, { run, spec, deps })
      await this.#event(run, 'member.queued', {
        memberId: spec.memberId,
        paths: slot.entry.paths,
        position: slot.position,
        waitingFor: slot.waitingFor,
      })
      return null
    }
    // t198：有效配置 = member.profile 优先，roleId 仅回退兼容
    const profile = await effectiveProfile(member, role)
    const prompt = await this.#welcomePrompt(run, team, member, role, profile)
    const label = `tc:${run.id}:${spec.displayName}`
    const spawned = await this.host.spawnMember({
      provider,
      label,
      prompt,
      parent,
      // 路由：成员 overrides.model > profile.model > 角色模板
      agentOptions:
        spec.model ??
        (profile?.model && (profile.model.provider || profile.model.model)
          ? { provider: profile.model.provider ?? undefined, model: profile.model.model ?? undefined, reasoningEffort: profile.model.reasoningEffort ?? undefined }
          : role
            ? { provider: role.provider, model: role.model, reasoningEffort: role.reasoningEffort ?? undefined }
            : {}),
      signal: controller.signal,
      install: (childCtx, childAgent) =>
        this.#installRole(childCtx, { run, team, member, role, profile, childAgent }),
    })
    Object.assign(spec, {
      sessionId: spawned.childId,
      messageId: spawned.messageId ?? null,
      status: 'running',
      startedAt: nowIso(),
      model: spawned.model ?? spec.model,
      tools: spawned.tools ?? null,
      // t190：官方 Team 模式是否真的打开（未打开时成员必然看不到 team_task_*）。
      teamMode: spawned.teamMode ?? null,
      error: null,
    })
    await this.#message(run, {
      from: spec.memberId,
      kind: 'prompt',
      content: prompt,
      sessionId: spawned.childId,
    })
    await this.#event(run, 'member.started', {
      memberId: spec.memberId,
      roleId: spec.roleId,
      sessionId: spawned.childId,
      messageId: spawned.messageId ?? null,
      model: spec.model,
      teamMode: spawned.teamMode ?? null,
    })
    return spawned
  }

  /** 读镜像角色（M2-c 的 roles/<id>.json）。 */
  async #roleFor(roleId) {
    const result = await readJsonFile(join(this.store.dataDir, 'roles', `${roleId}.json`))
    return result.ok ? result.value : null
  }

  /** 团队成员欢迎语（角色提示词不进这里，进 systemPrompt.section）。 */
  async #welcomePrompt(run, team, member, role, profile = null) {
    let goalBlock = ''
    if (run.includeGoal === true) {
      const goal = await readGoal(this.store.dataDir, run.projectKey, run.id).catch(() => null)
      goalBlock = goalSummary(goal)
    }
    // t176：把角色 skills 以「可用技能：id — description」追加（无 skills 不追加）
    let skillsBlock = ''
    const skills = Array.isArray(profile?.skills) && profile.skills.length > 0 ? profile.skills : Array.isArray(role?.skills) ? role.skills : []
    if (skills.length > 0) {
      const descriptions = await skillDescriptions(this.store.dataDir).catch(() => new Map())
      skillsBlock = `可用技能：` + skills.map((id) => `${id} — ${descriptions.get(id) ?? id}`).join('；')
    }
    // t179：persona 摘要并入 systemPrompt（缺省不写）
    const persona = profile?.persona ?? role?.persona ?? null
    const personaLine =
      persona === null
        ? ''
        : `沟通风格：${persona.tone ?? '严谨'}；风险偏好：${persona.risk ?? '平衡'}；自主度：${persona.autonomy ?? '中'}；验证：${persona.verification ?? '中'}；协作：${persona.collaboration ?? '协作'}` +
          (persona.identity ? `；身份：${persona.identity}` : '') +
          (persona.outputFormat ? `；输出格式：${persona.outputFormat}` : '')
    const lines = [
      `你是「${team.displayName}」团队的成员 ${member.displayName}（角色 ${member.roleId}）。`,
      `本次运行 id = ${run.id}，项目键 = ${run.projectKey}。`,
      '任务来源只有官方任务板：**先调用 team_task_list** 读取任务列表，再用 team_task_update 认领属于你的任务；不要新建任务板，也不要编造任务。',
      typeof team.sharedPrompt === 'string' && team.sharedPrompt.trim() !== '' ? `【团队公共上下文】\n${team.sharedPrompt}` : '',
      role?.description ? `角色定位：${role.description}` : '',
      skillsBlock,
      personaLine,
      goalBlock,
      '第一轮只需要：确认你已就位（一句话），并列出你看到的可认领任务数量。不要展开实际工作。',
    ]
    return lines.filter((line) => line !== '').join('\n')
  }

  /**
   * 在子代理 ctx 上装：角色提示词段 + 项目上下文段 + 工具白名单 + guard。
   * `install` 由 host 在 `agent/created` 里调用（此时首轮还没开始）。
   */
  #installRole(childCtx, context) {
    const { run, team, member, role, profile = null, childAgent } = context
    const sections = []
    // t198：profile.prompt 优先（角色仅作模板回退）
    const promptText = (profile?.prompt !== undefined && profile.prompt !== '' ? profile.prompt : null) ?? role?.prompt ?? `你是团队成员 ${member.displayName}。`
    sections.push(
      childCtx.systemPrompt.section({
        name: `team-console/${run.id}/${member.id}/role`,
        order: 40,
        text: `【团队角色：${member.displayName}（${member.roleId}）】\n${promptText}`,
      }),
    )
    if (typeof run.briefSummary === 'string' && run.briefSummary.trim() !== '') {
      sections.push(
        childCtx.systemPrompt.section({
          name: `team-console/${run.id}/${member.id}/brief`,
          order: 44,
          text: run.briefSummary,
        }),
      )
    }
    // 11 的裁决：项目文本不进成员 promptAppend，单独一段只读上下文。
    sections.push(
      childCtx.systemPrompt.section({
        name: `team-console/${run.id}/${member.id}/project`,
        order: 46,
        text: [
          `【运行上下文（只读）】团队：${team.displayName}（${team.id}）；项目键：${run.projectKey}；运行：${run.id}`,
          '【任务板使用说明】唯一任务板是官方 agentTeams（工具 team_task_*）：',
          '1) 先调用 team_task_list **全量**读取（不要用 unowned=true 过滤——官方该过滤疑似语义/时序问题，'
            + '实测同一时刻全量显示无主、unowned=true 却返回 0 条；自己按 owner 字段过滤）；0 条也要明确回报「用 team_task_list 查到 0 条」；',
          '2) team_task_get 看详情；3) team_task_update(action=claim) 认领、完成时 action=complete；',
          '   注意：complete **不会持久化备注**（note/description 不保存）；要留验收备注，再补一次 action=edit 写 description（会多消耗一个 revision）。',
          '4) 队长用 team_task_create 建任务；你只推进自己名下任务，不要新建第二块板、不要编造任务。',
          '约束：不读环境变量与凭证文件；不修改 profile 配置；不扩权（工具白名单由团队控制台下发）。',
        ].join('\n'),
      }),
    )

    // t39：allow = (角色 tools ∪ 团队必需 7 件) ∩ (子代理作用域真实可见的工具名)
    //      子作用域快照可能不完整，所以与「子代理/父会话 scoped registry」取并集后再过滤。
    const spec = run.members.find((item) => item.memberId === member.id)
    const roleTools = uniq(role?.tools ?? [])
    const wanted = uniq([...roleTools, ...TEAM_TOOLS])
    let effective = wanted
    let missingTeamTools = []
    try {
      const childView = childCtx.tools.getAll().map((tool) => tool.name)
      const childScope = this.host.resolveTools?.(childAgent) ?? []
      const available = new Set([...childView, ...childScope])
      effective = wanted.filter((name) => available.has(name))
      missingTeamTools = TEAM_TOOLS.filter((name) => !available.has(name))
      const denied = wanted.filter((name) => !effective.includes(name))
      if (spec) {
        spec.allow = effective
        spec.denied = denied
        spec.toolsMissing = missingTeamTools
        spec.childTools = childView
        spec.childScopeTools = childScope
      }
      // 兜底：allow 若被算到近乎为空，说明名字来源错了——宁可失败也不要静默把工具换掉。
      if (effective.length < 3) {
        throw new TcError('tc/launch-failed', `成员可用工具过少（${effective.length}）：allow 计算异常，拒绝静默收窄`, {
          roleId: member.roleId,
          wanted,
          sample: [...available].slice(0, 12),
        })
      }
      childCtx.tools.restrict({ allow: effective, deny: [...BASE_DENY, ...denied] })
    } catch (error) {
      // restrict 失败必须可见：记录到 Run，不静默放行。
      childCtx.logger?.warn?.(`[team-console] restrict 失败：${error?.message ?? error}`)
      throw error
    }
    childCtx.logger?.info?.(
      `[team-console] ${member.displayName} allow=[${effective.join(', ')}] deny=[${wanted
        .filter((name) => !effective.includes(name))
        .join(', ')}] 缺团队工具=[${missingTeamTools.join(', ')}]`,
    )

    childCtx.tools.guard((exec) => {
      const name = exec?.name ?? ''
      const args = typeof exec?.arguments === 'string' ? exec.arguments : JSON.stringify(exec?.arguments ?? {})
      const haystack = `${name} ${args}`
      for (const pattern of GUARD_PATTERNS) {
        if (pattern.test(haystack)) {
          return { reason: `团队控制台 guard：禁止访问环境变量/凭证/profile 配置（命中 ${pattern}）` }
        }
      }
      return undefined
    })

    return {
      sections: sections.map((dispose) => typeof dispose === 'function'),
      tools: effective,
    }
  }

  /** 成员结果回传：把 activation.result 的文本追加到 run 的 messages。 */
  async #watchResults(run, started) {
    for (const spawned of started) {
      // t99：整个回写链路自己兜住异常——成员结果晚到、Run 已被删除/归档时不能抛成 unhandledRejection
      // （测试里表现为「异步活动越过测试边界」，生产里会污染进程错误处理）。
      const safe = async (operation, label) => {
        try {
          await operation()
        } catch (error) {
          this.logger(`[team-console] 成员结果回写失败（${label}，run ${run.id}）：${error?.message ?? error}`)
        }
      }
      void spawned.result
        .then(async (result) => {
          const text = (result?.output ?? [])
            .filter((block) => block?.type === 'text')
            .map((block) => block.text)
            .join('\n')
          const spec = run.members.find((member) => member.sessionId === spawned.childId)
          await safe(
            () =>
              this.#message(run, {
                from: spec?.memberId ?? spawned.childId,
                kind: 'result',
                content: text,
                stopReason: result?.stopReason ?? null,
                diagnostic: result?.diagnostic ?? null,
                sessionId: spawned.childId,
              }),
            'message',
          )
          // t70：结果回写一律以磁盘最新为准（#mutate），绝不整份覆盖——否则会吃掉 pause/stop 的状态。
          await safe(
            () =>
              this.#mutate(run.projectKey, run.id, (fresh) => {
                const target = fresh.members.find((member) => member.sessionId === spawned.childId)
                if (target && target.status === 'running') target.status = 'idle'
              }),
            'status',
          )
          await safe(
            () =>
              this.#event(run, 'member.result', {
                memberId: spec?.memberId ?? null,
                sessionId: spawned.childId,
                stopReason: result?.stopReason ?? null,
                chars: text.length,
              }),
            'event',
          )
          // t147/T1：把本次成员回合的用量记进账本（没有 usage → source:'unknown'，不估算）
          await safe(() => this.#recordUsage(run, spec, result, text), 'usage-ledger')
          // t139/G7：成员结束 → 释放写范围槽位（幂等；被晋升的排队成员自动启动）
          await safe(() => this.#releaseSlots(run.projectKey, run.id, spec?.memberId ?? null), 'release-slot')
        })
        .catch(async (error) => {
          const spec = run.members.find((member) => member.sessionId === spawned.childId)
          // t70：错误回写同样走 #mutate，避免覆盖 pause/stop 的状态。
          await safe(
            () =>
              this.#mutate(run.projectKey, run.id, (fresh) => {
                const target = fresh.members.find((member) => member.sessionId === spawned.childId)
                if (target) {
                  target.status = 'failed'
                  target.error = { message: error?.message ?? String(error), code: error?.code ?? null }
                }
              }),
            'error-status',
          )
          await safe(
            () =>
              this.#event(run, 'member.error', {
                memberId: spec?.memberId ?? null,
                sessionId: spawned.childId,
                message: error?.message ?? String(error),
                code: error?.code ?? null,
              }),
            'error-event',
          )
          await safe(() => this.#releaseSlots(run.projectKey, run.id, spec?.memberId ?? null), 'release-slot-error')
        })
    }
  }
}
