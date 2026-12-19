/**
 * t216（Batch2-H1）：桥方法 dispatch 查表。
 *
 * - 由 index.js 原 switch 机械抽取而来，**行为/参数/错误形状不变**；
 * - 每个 handler 为 `(service, args) => result`；未知方法返回 UNKNOWN_METHOD 由调用方回 400。
 */
export const UNKNOWN_METHOD = Symbol('unknown-method')

/** 方法表：method → handler(service, args) */
export const METHODS = {
  'health': async (service, args) => {
    return  service.health()
  },
  'health.lights': async (service, args) => {
    return  await service.health.lights()
  },
  'scheduler.status': async (service, args) => {
    return  service.scheduler.status(args)
  },
  'console.attention': async (service, args) => {
    return  await service.console.attention()
  },
  'console.snapshot': async (service, args) => {
    return  await service.console.snapshot()
  },
  'teams.list': async (service, args) => {
    return  await service.teams.list()
  },
  'teams.get': async (service, args) => {
    return  await service.teams.get(String(args.teamId ?? ''))
  },
  'teams.create': async (service, args) => {
    return  await service.teams.create(args.input ?? args)
  },
  'teams.update': async (service, args) => {
    return  await service.teams.update(String(args.teamId ?? ''), args.patch ?? {}, { expectedRevision: args.expectedRevision })
  },
  'teams.archive': async (service, args) => {
    return  await service.teams.archive(String(args.teamId ?? ''), { expectedRevision: args.expectedRevision })
  },
  'members.upsert': async (service, args) => {
    return  await service.members.upsert(args)
  },
  'members.remove': async (service, args) => {
    return  await service.members.remove(args)
  },
  'audit.read': async (service, args) => {
    return  await service.audit.read(String(args.teamId ?? ''), { limit: args.limit, includeArchived: true })
  },
  'roles.mirrorPreview': async (service, args) => {
    return  await service.roles.mirrorPreview()
                // t51：角色 CRUD（只写 store；镜像角色编辑会生成用户副本）
  },
  'roles.list': async (service, args) => {
    return  await service.roles.list()
  },
  'roles.get': async (service, args) => {
    return  await service.roles.get(String(args.roleId ?? ''))
  },
  'roles.create': async (service, args) => {
    return  await service.roles.create(args.input ?? args)
  },
  'roles.update': async (service, args) => {
    // 兼容两种载荷：{roleId,patch} 或摊平字段（{roleId,skills,...}）
    return  await service.roles.update(String(args.roleId ?? ''), args.patch ?? args)
  },
  'roles.delete': async (service, args) => {
    return  await service.roles.delete(String(args.roleId ?? ''))
  },
  'roles.duplicate': async (service, args) => {
    return  await service.roles.duplicate(String(args.roleId ?? ''))
  },
  'roles.bind': async (service, args) => {
    return  await service.roles.bind(args)
                // t51：数据面
                // t104：P0 后端（收件箱 / 审批卡 / 用量预算 / 质量闸）
                // t115：S3 后端（成员换角色 / 模板库 / CSV / 上下文）
  },
  'roles.skills.catalog': async (service, args) => {
    return  await service.roles.skills.catalog()
  },
  'roles.skills.import': async (service, args) => {
    return  await service.roles.skills.import(args)
  },
  'roles.skills.delete': async (service, args) => {
    return  await service.roles.skills.delete(args)
  },
  'roles.catalog': async (service, args) => {
    return  await service.roles.catalog()
  },
  'roles.catalogItem': async (service, args) => {
    return  await service.roles.catalogItem({ id: String(args.id ?? '') })
  },
  'roles.install': async (service, args) => {
    return  await service.roles.install({ roleIds: Array.isArray(args.roleIds) ? args.roleIds : [] })
  },
  'members.chat': async (service, args) => {
    return  await service.members.chat(args)
  },
  'members.chatHistory': async (service, args) => {
    return  await service.members.chatHistory(args)
  },
  'members.session': async (service, args) => {
    return  await service.members.session(args)
  },
  'agents.live': async (service, args) => {
    return  await service.agents.live(args)
  },
  'agents.summary': async (service, args) => {
    return  await service.agents.summary(args)
  },
  'tree.list': async (service, args) => {
    return  await service.tree.list()
  },
  'members.get': async (service, args) => {
    return  await service.members.get({ teamId: String(args.teamId ?? ''), memberId: String(args.memberId ?? '') })
  },
  'members.setRole': async (service, args) => {
    return  await service.members.setRole(args)
  },
  'templates.list': async (service, args) => {
    return  await service.templates.list()
  },
  'templates.save': async (service, args) => {
    return  await service.templates.save(args)
  },
  'templates.apply': async (service, args) => {
    return  await service.templates.apply(args)
  },
  'templates.delete': async (service, args) => {
    return  await service.templates.delete({ id: String(args.id ?? args.templateId ?? '') })
  },
  'data.exportCsv': async (service, args) => {
    return  await service.data.exportCsv(args)
  },
  'context.summary': async (service, args) => {
    return  await service.context.summary(args)
  },
  'inbox.list': async (service, args) => {
    return  await service.inbox.list(args)
  },
  'inbox.ack': async (service, args) => {
    return  await service.inbox.ack({ id: String(args.id ?? '') })
  },
  'inbox.markAll': async (service, args) => {
    return  await service.inbox.markAll(args)
  },
  'approvals.list': async (service, args) => {
    return  await service.approvals.list(args)
  },
  'approvals.ask': async (service, args) => {
    return  await service.approvals.ask(args)
  },
  'approvals.answer': async (service, args) => {
    return  await service.approvals.answer({ id: String(args.id ?? ''), answer: String(args.answer ?? '') })
  },
  'approvals.reject': async (service, args) => {
    return  await service.approvals.reject({ id: String(args.id ?? ''), reason: String(args.reason ?? '') })
  },
  'usage.summary': async (service, args) => {
    return  await service.usage.summary(args)
  },
  'usage.timeseries': async (service, args) => {
    return  await service.usage.timeseries(args)
  },
  'budget.get': async (service, args) => {
    return  await service.budget.get()
  },
  'budget.set': async (service, args) => {
    return  await service.budget.set(args)
  },
  'tasks.gate': async (service, args) => {
    return  await service.tasks.gate(args)
  },
  'data.pricing': async (service, args) => {
    // 兼容：无参/仅查询 → get；带 models/pricing → set
    return  args !== null && typeof args === 'object' && (args.models !== undefined || args.pricing !== undefined)
      ? await service.data.pricing.set(args)
      : await service.data.pricing.get()
  },
  'data.pricing.get': async (service, args) => {
    return  await service.data.pricing.get()
  },
  'data.pricing.set': async (service, args) => {
    return  await service.data.pricing.set(args)
  },
  'data.stats': async (service, args) => {
    return  await service.data.stats()
  },
  'data.export': async (service, args) => {
    return  await service.data.export()
  },
  'data.import': async (service, args) => {
    return  await service.data.import({ payload: args.payload, mode: args.mode })
  },
  'data.clearSample': async (service, args) => {
    return  await service.data.clearSample()
  },
  'teams.remove': async (service, args) => {
    return  await service.teams.remove(String(args.teamId ?? ''), { expectedRevision: args.expectedRevision })
  },
  'teams.seedBuiltin': async (service, args) => {
    return  await service.teams.seedBuiltin()
  },
  'teams.templates': async (service, args) => {
    return  await service.teams.templates()
  },
  'teams.duplicate': async (service, args) => {
    return  await service.teams.duplicate({ teamId: String(args.teamId ?? ''), ...(args.newName === undefined ? {} : { newName: String(args.newName) }) })
  },
  'teams.unarchive': async (service, args) => {
    return  await service.teams.unarchive(String(args.teamId ?? ''), { expectedRevision: args.expectedRevision })
  },
  'teams.appendAudit': async (service, args) => {
    // 兼容旧 UI：本质是 audit.append
    return  await service.audit.append(args)
  },
  'console.teamCount': async (service, args) => {
    return  await service.console.teamCount()
  },
  'members.list': async (service, args) => {
    return  await service.members.list({ teamId: String(args.teamId ?? '') })
  },
  'members.rename': async (service, args) => {
    return  await service.members.rename({ teamId: String(args.teamId ?? ''), memberId: String(args.memberId ?? ''), displayName: String(args.displayName ?? args.name ?? '') })
  },
  'members.setEnabled': async (service, args) => {
    return  await service.members.setEnabled({ teamId: String(args.teamId ?? ''), memberId: String(args.memberId ?? ''), enabled: args.enabled !== false })
  },
  'members.summary': async (service, args) => {
    return  await service.members.summary({ teamId: String(args.teamId ?? '') })
  },
  'members.rebuildSession': async (service, args) => {
    return  await service.members.rebuildSession({ teamId: String(args.teamId ?? ''), memberId: String(args.memberId ?? '') })
  },
  'audit.recent': async (service, args) => {
    return  await service.audit.recent({ teamId: String(args.teamId ?? ''), limit: args.limit })
  },
  'projects.create': async (service, args) => {
    return  await service.projects.create(args)
  },
  'projects.get': async (service, args) => {
    return  await service.projects.get(args)
  },
  'projects.setTeam': async (service, args) => {
    return  await service.projects.setTeam(args)
  },
  'projects.workflow.get': async (service, args) => {
    return  await service.projects.workflow.get(args)
  },
  'projects.brief.get': async (service, args) => {
    return  await service.projects.brief.get(args)
  },
  'projects.brief.set': async (service, args) => {
    return  await service.projects.brief.set(args)
  },
  'projects.brief.append': async (service, args) => {
    return  await service.projects.brief.append(args)
  },
  'projects.brief.summary': async (service, args) => {
    return  await service.projects.brief.summary(args)
  },
  'projects.workflow.set': async (service, args) => {
    // 兼容两种载荷：{projectKey, workflow:{...}} 与 {projectKey, tracker,...}
    return  await service.projects.workflow.set(args.workflow === undefined
      ? args
      : { projectKey: args.projectKey, ...args.workflow })
  },
  'runs.block': async (service, args) => {
    return  await service.runs.block(args)
  },
  'runs.resolveBlock': async (service, args) => {
    return  await service.runs.resolveBlock(args)
  },
  'runs.proof': async (service, args) => {
    return  await service.runs.proof(args)
  },
  'runs.reconcileTasks': async (service, args) => {
    return  await service.runs.reconcileTasks(args)
  },
  'runs.gc': async (service, args) => {
    return  await service.runs.gc(args)
  },
  'projects.list': async (service, args) => {
    return  await service.projects.list()
  },
  'sessions.list': async (service, args) => {
    return  await service.sessions.list()
  },
  'runs.list': async (service, args) => {
    return  await service.runs.list(String(args.projectKey ?? ''))
  },
  'runs.listAll': async (service, args) => {
    return  await service.runs.listAll()
  },
  'runs.get': async (service, args) => {
    return  await service.runs.get(String(args.projectKey ?? ''), String(args.runId ?? ''))
  },
  'runs.snapshot': async (service, args) => {
    return  await service.runs.snapshot(args)
  },
  'runs.timeline': async (service, args) => {
    return  await service.runs.timeline({ runId: String(args.runId ?? ''), ...(args.projectKey === undefined ? {} : { projectKey: String(args.projectKey) }) })
  },
  'runs.retryMessage': async (service, args) => {
    return  await service.runs.retryMessage({ runId: String(args.runId ?? ''), messageId: String(args.messageId ?? '') })
  },
  'runs.abort': async (service, args) => {
    return  await service.runs.abort(String(args.projectKey ?? ''), String(args.runId ?? ''))
  },
  'runs.delete': async (service, args) => {
    return  await service.runs.delete(String(args.projectKey ?? ''), String(args.runId ?? ''))
  },
  'runs.launch': async (service, args) => {
    return  await service.runs.launch(args.input ?? args)
  },
  'runs.approve': async (service, args) => {
    return  await service.runs.approve(String(args.projectKey ?? ''), String(args.runId ?? ''))
  },
  'runs.pause': async (service, args) => {
    return  await service.runs.pause(String(args.projectKey ?? ''), String(args.runId ?? ''))
  },
  'runs.resume': async (service, args) => {
    return  await service.runs.resume(String(args.projectKey ?? ''), String(args.runId ?? ''))
  },
  'runs.stop': async (service, args) => {
    return  await service.runs.stop(String(args.projectKey ?? ''), String(args.runId ?? ''))
  },
  'runs.messages': async (service, args) => {
    return  await service.runs.readMessages(String(args.projectKey ?? ''), String(args.runId ?? ''))
  },
  'runs.events': async (service, args) => {
    return  await service.runs.readEvents(String(args.projectKey ?? ''), String(args.runId ?? ''))
  },
  'runs.setGoal': async (service, args) => {
    return  await service.runs.setGoal({ runId: String(args.runId ?? ''), ...(args.projectKey === undefined ? {} : { projectKey: String(args.projectKey) }), goal: args.goal ?? {} })
  },
  'runs.getGoal': async (service, args) => {
    return  await service.runs.getGoal({ runId: String(args.runId ?? ''), ...(args.projectKey === undefined ? {} : { projectKey: String(args.projectKey) }) })
  },
  'memory.list': async (service, args) => {
    return  await service.memory.list(args)
  },
  'memory.delete': async (service, args) => {
    return  await service.memory.delete({ scope: String(args.scope ?? ''), id: String(args.id ?? '') })
  },
  'memory.export': async (service, args) => {
    return  await service.memory.export(args)
  },
  'memory.audit': async (service, args) => {
    return  await service.memory.audit(args)
  },
  'runs.memberMessages': async (service, args) => {
    return  await service.runs.memberMessages({
      runId: String(args.runId ?? ''),
      memberId: String(args.memberId ?? ''),
      ...(args.projectKey === undefined ? {} : { projectKey: String(args.projectKey) }),
      ...(args.limit === undefined ? {} : { limit: Number(args.limit) }),
    })
  },
  'runs.sendMessage': async (service, args) => {
    return  await service.runs.sendMessage({
      runId: String(args.runId ?? ''),
      projectKey: String(args.projectKey ?? ''),
      text: String(args.text ?? ''),
      ...(args.to === undefined ? {} : { to: String(args.to) }),
    })
  },
  'builder.apply': async (service, args) => {
    return await service.builder.apply({ draft: args.draft ?? args })
  },
}

/** 执行 dispatch；未知方法返回 UNKNOWN_METHOD（调用方负责 400）。 */
export async function dispatch(service, method, args) {
  const handler = METHODS[method]
  if (typeof handler !== 'function') return UNKNOWN_METHOD
  return await handler(service, args)
}
