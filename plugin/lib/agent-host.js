/**
 * 宿主适配层：把 DSH 的 `agents / subagents / agentTeams` 服务包成 RunManager 需要的原语。
 *
 * 为什么要有这一层：
 *   - 0.3.0-rc.1 的 `startActivation` **不接受** `persona/toolFilter`，角色注入只能落在
 *     子代理自己的 `agent.ctx` 上；而 `agent/created` 是唯一能在首轮之前拿到它的时机。
 *   - 成员的会话 id 必须由调用方预留（`childId`），这样才能在 `agent/created` 里按 id 匹配。
 *   - provider 名与深度预算随宿主版本变化，这里做探测并给出可读错误，而不是写死。
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { TcError } from './errors.js'

/** 候选中继 provider 名（按顺序探测；`subagents.getProvider` 未命中为 undefined）。 */
export const PROVIDER_CANDIDATES = ['spawn', 'in-process', 'fork', 'subagent-spawn']

/**
 * 打开某个会话的官方 Team 模式（t190 根因，可直接单测）。
 *
 * 宿主 `@deepseek-ai/dsh-tool-agent-team` 的 `team_task_*` 工具在注册表里**一直存在**
 * （所以 `tools.getAll()` 能看到、`toolsMissing` 恒为空），但 Team 模式默认关，
 * 模型面被隐藏；且其 `defaultEnabled` 实现显式跳过 `origin === 'subagent'`，
 * 子代理不会自己继承到开着的模式。结论：**必须显式对父会话 setEnabled(true)**，
 * 否则成员拿到的是一份「名字在、工具不在」的 allow，首轮必然报「没有任务板工具」。
 *
 * 只开不关：关掉会把队长自己的板也收走，且不属于本插件职责。
 * @param {{ isEnabled?: (agent: object) => boolean, setEnabled?: (agent: object, enabled: boolean) => Promise<void> } | null | undefined} teams
 * @param {object} parent 父 Agent（live session）
 * @param {(message: string) => void} [logger]
 * @returns {Promise<'on'|'already-on'|'unsupported'|'failed'>}
 */
export async function enableTeamMode(teams, parent, logger = () => {}) {
  if (teams === undefined || teams === null || typeof teams.setEnabled !== 'function') return 'unsupported'
  try {
    if (typeof teams.isEnabled === 'function' && teams.isEnabled(parent) === true) return 'already-on'
    await teams.setEnabled(parent, true)
    return 'on'
  } catch (error) {
    logger(`[team-console] 打开官方 Team 模式失败：${error?.message ?? error}`)
    return 'failed'
  }
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx 已 inject ['subagents','agents','agentTeams'] 的上下文
 * @param {{ logger?: Function }} [options]
 */
export function createAgentHost(ctx, options = {}) {
  const logger = options.logger ?? (() => {})
  /** childId → install(childCtx) */
  const pendingInstalls = new Map()
  /** childId → 失败原因（install 抛错时记录，spawnMember 随后抛出） */
  const installFailures = new Map()
  /** childId → 创建它的 parent Agent（interrupt/sendMessage 的授权锚点） */
  const parents = new Map()

  ctx.on('agent/created', ({ agent }) => {
    const install = pendingInstalls.get(agent.id)
    if (install === undefined) return
    pendingInstalls.delete(agent.id)
    try {
      install(agent.ctx, agent)
    } catch (error) {
      installFailures.set(agent.id, error)
      logger(`[team-console] 子代理 ${agent.id} 的角色注入失败：${error?.message ?? error}`)
    }
  })

  /**
   * 已归档会话集合（t37 根因）：宿主把「父会话已归档」的激活直接 block，
   * block 又被映射成 `stopReason=refusal`。注册表在 `$DSH_HOME/storages/workspace.json`
   * 的 `global.archivedSessionIds`，元素形如 `session-<uuid>`。
   * @returns {Set<string>} 裸 id 与 `session-<id>` 两种写法都收进来
   */
  function archivedSessionIds() {
    const ids = new Set()
    try {
      const home = process.env.DSH_HOME ?? join(homedir(), '.dsh')
      const raw = JSON.parse(readFileSync(join(home, 'storages', 'workspace.json'), 'utf8'))
      const list = raw?.global?.archivedSessionIds
      if (Array.isArray(list)) {
        for (const id of list) {
          if (typeof id !== 'string') continue
          ids.add(id)
          ids.add(id.replace(/^session-/, ''))
        }
      }
    } catch {
      // 注册表不可读时按「没有归档信息」处理；pickParent 仍会做存活校验。
    }
    return ids
  }

  /**
   * 挑选父代理：只用 depth 0 且**未归档**的根会话（t37）。
   * 找不到就明确报 `tc/no-live-parent`，绝不兜底成 roots[0]（那正是 t28 的坑）。
   * @param {object | null} caller 回合内调用者（工具执行时传 exec.agent）
   */
  function pickParent(caller = null) {
    const archived = archivedSessionIds()
    const live = ctx.agents.list()
    const isArchived = (agent) => archived.has(agent.id) || archived.has(`session-${agent.id}`)
    const isRoot = (agent) => {
      const depth = agent?.session?.header?.delegationDepth
      return depth === undefined || depth === 0
    }
    const usable = live.filter((agent) => !isArchived(agent) && (isRoot(agent) || agent === caller))

    // 回合内调用：优先 caller 自己的会话链根（仍须未归档）。
    if (caller !== null && typeof ctx.subagents.rootOf === 'function') {
      try {
        const root = ctx.subagents.rootOf(caller)
        if (root !== undefined && root !== null && !isArchived(root)) return root
      } catch {
        /* 调用者不在树里：继续按下面顺序挑 */
      }
    }
    // t43：caller 自己就是未归档的 depth 0 根（工具在根会话里被调用）→ 直接用它。
    if (caller !== null && isRoot(caller) && !isArchived(caller)) return caller

    if (usable.length === 0) {
      throw new TcError(
        'tc/no-live-parent',
        '没有可用的活动（未归档）根会话作为成员父代理：请先在控制台里新建/打开一个会话再拉起团队',
        { archived: [...archived].slice(0, 5), live: live.length },
      )
    }
    // 多个候选取最新的（createdAt 降序），保证结果是确定的。
    const created = (agent) => {
      const value = agent?.session?.header?.createdAt
      return typeof value === 'number' ? value : 0
    }
    usable.sort((left, right) => created(right) - created(left))
    return usable[0]
  }

  /** 探测 provider 名。 */
  function pickProvider() {
    const tried = []
    for (const name of PROVIDER_CANDIDATES) {
      tried.push(name)
      if (ctx.subagents.getProvider(name) !== undefined) return name
    }
    throw new TcError(
      'tc/launch-failed',
      `没有可用的 subagent provider（已试：${tried.join(', ')}）；请确认 subagent-spawn-in-process 行已挂载`,
      { tried },
    )
  }

  /**
   * 真正创建成员会话。
   * @param {object} input
   */
  async function spawnMember(input) {
    const childId = randomUUID()
    pendingInstalls.set(childId, input.install)
    parents.set(childId, input.parent)

    // t190：先开 Team 模式，再起子会话——成员的 team_task_* 才能真的下发。
    const teamMode = await enableTeamMode(ctx.agentTeams, input.parent, logger)

    const agentOptions = {}
    for (const key of ['provider', 'model', 'reasoningEffort']) {
      const value = input.agentOptions?.[key]
      if (typeof value === 'string' && value !== '') agentOptions[key] = value
    }

    let activation
    // t34：以 parent 建立 initiator 边界——插件在 agent 回合之外调用 startActivation 时，
    // 没有继承的 initiator，宿主可能直接 block 首轮（实测 4 变体均 blocked→refusal）。
    const start = () =>
      ctx.subagents.startActivation({
        provider: input.provider,
        label: input.label,
        childId,
        prompt: [{ type: 'text', text: input.prompt }],
        parent: input.parent,
        signal: input.signal,
        delivery: 'parent',
        ...(Object.keys(agentOptions).length > 0 ? { agentOptions } : {}),
        // t34：子代理必须显式带 agentPreset，否则没有系统段（systemSections=[]）→ 首轮 refusal。
        ...(typeof input.agentPreset === 'string' && input.agentPreset !== ''
          ? { agentPreset: input.agentPreset }
          : {}),
        // 不传 maxDepth：它限制的是「本次创建」的绝对深度，传 0 会把自己挡在门外
        // （实测错误：subagent depth 1 exceeds maxDepth 1）。深度预算交给宿主
        // subagent.maxDepth（默认 1）与 resolveMaxDepth()。
      })
    try {
      activation =
        typeof ctx.agents.withInitiator === 'function'
          ? await ctx.agents.withInitiator(input.parent, start)
          : await start()
    } catch (error) {
      pendingInstalls.delete(childId)
      parents.delete(childId)
      throw new TcError('tc/launch-failed', `startActivation 失败：${error?.message ?? error}`, {
        code: error?.code ?? null,
      })
    }

    const failure = installFailures.get(childId)
    if (failure !== undefined) {
      installFailures.delete(childId)
      try {
        ctx.subagents.interrupt(activation.childId, { kind: 'ancestor', agent: input.parent })
      } catch {
        /* 已退出 */
      }
      throw new TcError('tc/launch-failed', `角色注入失败：${failure?.message ?? failure}`, {
        sessionId: activation.childId,
      })
    }

    return {
      childId: activation.childId,
      messageId: activation.messageId ?? null,
      result: activation.result,
      activation,
      model: Object.keys(agentOptions).length > 0 ? agentOptions : null,
      teamMode,
    }
  }

  /** 中断某个成员（需要它的创建祖先做授权）。 */
  function interrupt(childId) {
    const parent = parents.get(childId)
    if (parent === undefined) throw new TcError('tc/validation', `未知成员会话：${childId}`)
    ctx.subagents.interrupt(childId, { kind: 'ancestor', agent: parent })
  }

  /** 唤醒成员（idle 的连续会话会起一轮）。 */
  async function wakeMember(parent, childId, text) {
    return ctx.subagents.sendMessage(parent, childId, [{ type: 'text', text }], {
      signal: new AbortController().signal,
    })
  }

  /**
   * 官方任务板上「owner=成员 且未完成」的任务数。
   * t50：**不要**依赖 `team_task_list` 的 `unowned=true` 过滤（实测不可靠：
   * 同一时刻全量显示无主、unowned=true 却返回 0 条）；这里一直是全量 listTasks 后在本地按 owner 统计。
   */
  async function unfinishedTasks(parent) {
    const tasks = ctx.agentTeams.listTasks(parent)
    const counts = {}
    for (const task of tasks) {
      if (task.status !== 'pending' && task.status !== 'in_progress') continue
      if (task.ownerId === undefined) continue
      counts[task.ownerId] = (counts[task.ownerId] ?? 0) + 1
    }
    return counts
  }

  /** 在官方板上建一个 unowned 任务（成员随后自己 claim；用于给成员「有活可干」）。 */
  async function createTaskOnly(parent, { subject, description, writeScopes }) {
    return ctx.agentTeams.createTask(parent, {
      subject,
      description,
      ...(writeScopes ? { writeScopes } : {}),
    })
  }

  /** 读一条官方任务（用于 claim 撞车后取最新 revision/owner）。 */
  function getTask(parent, taskId) {
    return ctx.agentTeams.getTask(parent, taskId)
  }

  /** 把任务派给某成员会话：claim 后复核 owner，不对就用 reassign 纠正（t34/t37）。 */
  async function claimTask(parent, { taskId, expectedRevision, ownerSessionId }) {
    const claimed = await ctx.agentTeams.updateTask(parent, {
      taskId,
      expectedRevision,
      action: 'claim',
      owner: ownerSessionId,
    })
    if (claimed?.ownerId !== ownerSessionId) {
      const reassigned = await ctx.agentTeams.updateTask(parent, {
        taskId: claimed.id,
        expectedRevision: claimed.revision,
        action: 'reassign',
        owner: ownerSessionId,
      })
      return { ...reassigned, claimFixed: true, claimOwnerBefore: claimed.ownerId ?? null }
    }
    return { ...claimed, claimFixed: false }
  }

  /** 在官方板上建一个任务并派给某成员（返回 task 视图）。 */
  async function createTaskFor(parent, { subject, description, ownerSessionId, writeScopes }) {
    const created = await createTaskOnly(parent, { subject, description, writeScopes })
    return claimTask(parent, { taskId: created.id, expectedRevision: created.revision, ownerSessionId })
  }

  /**
   * 「完成并备注」：官方 `team_task_update(complete)` **不持久化 note**（t50 实测），
   * 所以这里实现成两步：complete → edit(description) ，并把 revision 递增后的最新视图返回。
   * 调用方不要假设 revision 只 +1（complete + edit 至少 +2，若有并发还会更多）。
   * @param {object} parent 调用方 agent（队长/根会话）
   * @param {{ taskId: string, expectedRevision: number, note: string }} input
   */
  async function completeTaskWithNote(parent, { taskId, expectedRevision, note }) {
    const completed = await ctx.agentTeams.updateTask(parent, {
      taskId,
      expectedRevision,
      action: 'complete',
    })
    const description = String(note ?? '')
    const edited = await ctx.agentTeams.updateTask(parent, {
      taskId,
      expectedRevision: completed.revision,
      action: 'edit',
      description,
    })
    return {
      task: edited,
      revisions: [expectedRevision, completed.revision, edited.revision],
      notePersisted: edited.description === description,
    }
  }

  /** 读某个 agent 作用域里真实可见的工具名（用于校验 allow 计算）。 */
  function resolveTools(agent) {
    try {
      return ctx.tools.getAll(agent).map((tool) => tool.name)
    } catch {
      return []
    }
  }

  /**
   * t104：官方任务板读取（拿不到就抛错，由调用方标记 unsupported/unknown，绝不伪造）。
   * @param {string|null} runId 可选，仅用于日志/筛选
   */
  async function boardTasks(runId = null) {
    const parent = pickParent(null)
    if (parent === undefined || parent === null) throw new Error('无活跃父会话，无法访问官方任务板')
    return ctx.agentTeams.listTasks(parent, ...(runId === null ? [] : []))
  }

  /** 查一个活动 agent（投递前确认会话还活着）。 */
  function findAgent(id) {
    if (typeof id !== 'string' || id === '') return undefined
    try {
      return ctx.agents.get(id)
    } catch {
      return undefined
    }
  }

  /** 定向投递给成员（subagents.sendMessage 的 sender 必须是树内根/常驻成员）。 */
  async function deliverToMember(senderAgent, sessionId, text) {
    return ctx.subagents.sendMessage(senderAgent, sessionId, [{ type: 'text', text }], {
      signal: new AbortController().signal,
    })
  }

  /**
   * t142：为成员开一条**常驻会话**（bot 名 = 会话名 = `tc:<teamId>:<memberId>`）。
   * 返回 `{sessionId, result}`；调用方负责把 result 的落定映射为 home.status='ended'。
   */
  async function startMemberSession(input) {
    const parent = pickParent(input?.parent ?? null)
    const provider = pickProvider()
    if (parent === undefined || parent === null) {
      throw new TcError('tc/no-session', '无活跃父会话，无法创建成员常驻会话')
    }
    if (typeof ctx.subagents.startActivation !== 'function') {
      throw new TcError('tc/unsupported', 'subagents.startActivation 不可用，无法创建成员常驻会话')
    }
    const label = String(input?.label ?? input?.sessionKey ?? '')
    if (label === '') throw new TcError('tc/validation', 'sessionKey 必填')
    const activation = await ctx.subagents.startActivation({
      provider,
      label,
      name: label,
      childId: input.sessionKey,
      prompt: [{ type: 'text', text: String(input?.prompt ?? '') }],
      parent,
      signal: new AbortController().signal,
      delivery: 'caller',
      ...(input?.agentOptions === undefined || input.agentOptions === null ? {} : { agentOptions: input.agentOptions }),
    })
    // 让 DSH 会话列表显示可读标题（否则显示「未命名」）
    try {
      const agent = typeof ctx.agents?.get === 'function' ? ctx.agents.get(activation.childId) : undefined
      const session = agent && (agent.session ?? agent)
      const title = String(input?.title ?? label)
      if (session && ctx.sessionTitle && typeof ctx.sessionTitle.rename === 'function') ctx.sessionTitle.rename(session, title)
    } catch { /* 标题失败不影响会话 */ }
    return { sessionId: activation.childId, messageId: activation.messageId ?? null, result: activation.result }
  }

  /** t142：向一条已存在的成员会话续聊（消息进该会话上下文）。 */
  async function sendToSession(sessionId, text) {
    const target = String(sessionId ?? '')
    if (target === '') throw new TcError('tc/validation', 'sessionId 必填')
    const parent = pickParent(null)
    if (parent === undefined || parent === null) throw new TcError('tc/no-session', '无活跃父会话，无法续聊成员会话')
    return ctx.subagents.sendMessage(parent, target, [{ type: 'text', text: String(text ?? '') }], {
      signal: new AbortController().signal,
    })
  }

  /**
   * 投给队长/根会话：按通道能力依次尝试（followup → inject → send → subagents 自投），
   * 成功返回 {channel}；全部失败抛 tc/no-session，并把每次失败的原文带出来。
   */
  async function deliverToRoot(agent, text) {
    if (agent === undefined || agent === null) {
      throw new TcError('tc/no-session', '队长会话不存在或已结束（run.parentSessionId 不可解析）')
    }
    const content = [{ type: 'text', text }]
    const tried = []
    let lastError = null
    for (const method of ['followup', 'inject', 'send']) {
      if (typeof agent[method] !== 'function') continue
      tried.push(method)
      try {
        await agent[method](content)
        return { channel: method }
      } catch (error) {
        lastError = error
      }
    }
    tried.push('subagents.sendMessage')
    try {
      await ctx.subagents.sendMessage(agent, agent.id, content, { signal: new AbortController().signal })
      return { channel: 'subagents.sendMessage' }
    } catch (error) {
      lastError = error
    }
    throw new TcError(
      'tc/no-session',
      `队长会话 ${agent.id} 无可用投递通道（已试：${tried.join(', ')}）：${lastError?.message ?? 'n/a'}`,
      { tried, sessionId: agent.id },
    )
  }

  return {
    pickParent,
    // t150：真实活跃度（catalog）；不支持/无 session → 调用方退化到推断
    listDescendants: async (sessionId) => {
      const parent = pickParent(null)
      if (parent === undefined || parent === null) return null
      if (typeof ctx.subagents.listDescendants !== 'function') return null
      try {
        return await ctx.subagents.listDescendants(sessionId, new AbortController().signal)
      } catch {
        return null
      }
    },
    capacity: async () => {
      const parent = pickParent(null)
      if (parent === undefined || parent === null || typeof ctx.subagents.capacityOf !== 'function') return null
      try {
        const value = await ctx.subagents.capacityOf(parent.agent ?? parent)
        return value ?? null
      } catch {
        return null
      }
    },
    resolveTools,
    findAgent,
    boardTasks,
    startMemberSession,
    sendToSession,
    deliverToMember,
    deliverToRoot,
    pickProvider,
    spawnMember,
    interrupt,
    wakeMember,
    unfinishedTasks,
    createTaskOnly,
    claimTask,
    getTask,
    createTaskFor,
    completeTaskWithNote,
    listLiveAgents: () => ctx.agents.list().map((agent) => agent.id),
  }
}
