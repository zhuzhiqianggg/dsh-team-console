/**
 * t220（Batch2-H2）：成员工具注册（从 index.js 抽出，工具名/schema/文案逐字不变）。
 *
 * 依赖显式传入：deps = { store, runsFor, logger }；不读全局。
 */
import { askQuestion } from '../ask.js'
import { projectKeyOf } from '../project.js'
export function registerTools(ctx, deps) {
  const { store, runsFor, logger } = deps
  const requireRuns = () => {
    const runs = runsFor()
    if (runs === null) throw new Error('拉起链路未就绪：subagents/agents/agentTeams 不可用')
    return runs
  }
  const text = (value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }]

  /** 等到成员产出第一条 result（最多 25s），供工具返回值里直接带证据。 */
  async function collectOutputs(projectKey, runId, timeoutMs = 25_000) {
    const runs = requireRuns()
    const deadline = Date.now() + timeoutMs
    let messages = []
    while (Date.now() < deadline) {
      messages = await runs.readMessages(projectKey, runId)
      if (messages.some((entry) => entry.kind === 'result')) break
      await new Promise((resolve) => setTimeout(resolve, 1000))
    }
    return messages
      .filter((entry) => entry.kind === 'result')
      .map((entry) => ({
        memberId: entry.from,
        sessionId: entry.sessionId ?? null,
        chars: String(entry.content ?? '').length,
        preview: String(entry.content ?? '').slice(0, 200),
        stopReason: entry.stopReason ?? null,
      }))
  }

  ctx.effect(() =>
    ctx.tools.register({
      name: 'team_console_launch',
      description:
        '在当前会话（队长会话）里发起一次「团队控制台」运行：按团队编制创建 staged Run，不激活任何成员。'
        + '仅当用户明确要求「拉起团队 / 让某成员开始干活 / 起一个运行」时使用；纯查询不要用。'
        + '调用后必须再用 team_console_approve 确认激活（第二道闸）。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['teamId'],
        properties: {
          teamId: { type: 'string', required: true, description: '团队 id（t_xxxxxxxx）' },
          projectRoot: { type: 'string', description: '项目根目录（绝对路径）；用于派生 projectKey 与项目注册' },
          goal: { type: 'string', description: '本次运行的目标/首轮指令（可选，会写进 Run 记录）' },
        },
      },
      output: {
        schema: {
          type: 'object',
          required: true,
          additionalProperties: false,
          properties: {
            runId: { type: 'string', required: true },
            projectKey: { type: 'string', required: true },
            state: { type: 'string', required: true },
            members: {
              type: 'array',
              required: true,
              items: {
                type: 'object',
                required: true,
                additionalProperties: false,
                properties: {
                  name: { type: 'string', required: true },
                  roleId: { type: 'string', required: true },
                  sessionId: { type: 'string' },
                  state: { type: 'string', required: true },
                },
              },
            },
            next: { type: 'string', required: true },
          },
        },
        render: (_args, value) => text(value),
      },
      async execute(args, exec) {
        const runs = requireRuns()
        const run = await runs.launch({
          teamId: args.teamId,
          ...(args.projectRoot ? { projectRoot: args.projectRoot } : {}),
          ...(args.goal ? { goal: args.goal } : {}),
          actor: exec?.agent?.id ?? 'tool',
        })
        logger(`[team-console] team_console_launch → run ${run.id} (staged)`)
        return {
          runId: run.id,
          projectKey: run.projectKey,
          state: run.state,
          members: run.members.map((member) => ({
            name: member.displayName,
            roleId: member.roleId,
            state: member.status,
          })),
          next: `确认后调用 team_console_approve({ runId: "${run.id}", projectKey: "${run.projectKey}" }) 才会真正激活成员`,
        }
      },
    }),
  )

  ctx.effect(() =>
    ctx.tools.register({
      name: 'team_console_approve',
      description:
        '批准一个 staged 的团队控制台 Run 并真正拉起成员（在队长会话的回合内执行，第二道闸）。'
        + '只在用户确认「批准 / 开始 / 拉起」之后调用；返回每个成员的 sessionId 与首个输出摘要。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['runId'],
        properties: {
          runId: { type: 'string', required: true, description: 'team_console_launch 返回的 runId' },
          projectKey: { type: 'string', description: '项目键（launch 已返回；省略则用当前项目根推导）' },
          projectRoot: { type: 'string', description: '项目根目录（用于推导 projectKey）' },
        },
      },
      output: {
        schema: {
          type: 'object',
          required: true,
          additionalProperties: false,
          properties: {
            runId: { type: 'string', required: true },
            state: { type: 'string', required: true },
            parentSessionId: { type: 'string' },
            members: {
              type: 'array',
              required: true,
              items: {
                type: 'object',
                required: true,
                additionalProperties: false,
                properties: {
                  name: { type: 'string', required: true },
                  roleId: { type: 'string', required: true },
                  sessionId: { type: 'string' },
                  state: { type: 'string', required: true },
                },
              },
            },
            outputs: {
              type: 'array',
              required: true,
              items: {
                type: 'object',
                required: true,
                additionalProperties: false,
                properties: {
                  memberId: { type: 'string' },
                  sessionId: { type: 'string' },
                  chars: { type: 'integer', required: true },
                  preview: { type: 'string', required: true },
                  stopReason: { type: 'string' },
                },
              },
            },
          },
        },
        render: (args, value) =>
          text({
            runId: value.runId,
            state: value.state,
            members: value.members,
            outputs: value.outputs,
          }),
      },
      async execute(args, exec) {
        const runs = requireRuns()
        const projectKey =
          args.projectKey ??
          (args.projectRoot ? projectKeyOf(args.projectRoot) : undefined)
        if (projectKey === undefined) throw new Error('需要 projectKey 或 projectRoot')
        const run = await runs.approve(projectKey, args.runId, { agent: exec?.agent ?? null })
        // t38：approve 不阻塞——立即返回，成员结果用 team_console_status 轮询。
        const outputs = []
        logger(`[team-console] team_console_approve → run ${run.id} ${run.state}，输出 ${outputs.length} 条`)
        return {
          runId: run.id,
          state: run.state,
          ...(run.parentSessionId ? { parentSessionId: run.parentSessionId } : {}),
          members: run.members.map((member) => ({
            name: member.displayName,
            roleId: member.roleId,
            ...(member.sessionId ? { sessionId: member.sessionId } : {}),
            state: member.status,
          })),
          outputs,
        }
      },
    }),
  )

  ctx.effect(() =>
    ctx.tools.register({
      name: 'team_console_status',
      description: '读取一个团队控制台 Run 的状态、成员 sessionId 与最近输出（只读）。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['runId'],
        properties: {
          runId: { type: 'string', required: true },
          projectKey: { type: 'string', required: true, description: '项目键（launch 返回值）' },
        },
      },
      output: {
        schema: { type: 'object', required: true, additionalProperties: true },
        render: (_args, value) => text(value),
      },
      async execute(args) {
        const runs = requireRuns()
        const run = await runs.get(args.projectKey, args.runId)
        const messages = await runs.readMessages(args.projectKey, args.runId)
        return {
          runId: run.id,
          state: run.state,
          members: run.members.map((member) => ({
            name: member.displayName,
            roleId: member.roleId,
            sessionId: member.sessionId ?? null,
            state: member.status,
          })),
          results: messages.filter((entry) => entry.kind === 'result').map((entry) => ({
            sessionId: entry.sessionId,
            chars: String(entry.content ?? '').length,
            preview: String(entry.content ?? '').slice(0, 200),
            stopReason: entry.stopReason ?? null,
          })),
        }
      },
    }),
    // t147/T2：成员主动向用户提问（写 messages.jsonl + inbox，等待 approvals.answer）
    ctx.tools.register({
      name: 'team_console_ask',
      description: '向用户提问并等待回答（写入运行消息与收件箱；用户回答后你会收到回复）。用于需要人工决策的阻塞点。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['teamId', 'memberId', 'question', 'runId'],
        properties: {
          teamId: { type: 'string', required: true },
          memberId: { type: 'string', required: true },
          runId: { type: 'string', required: true },
          projectKey: { type: 'string', description: '项目键（可省略，Host 会按 runId 定位）' },
          question: { type: 'string', required: true, description: '要问用户的问题' },
          options: { type: 'array', items: { type: 'string' }, description: '可选项（最多 10 个）' },
        },
      },
      output: {
        schema: { type: 'object', required: true, additionalProperties: true },
        render: (_args, value) => text(value),
      },
      async execute(args) {
        const runs = requireRuns()
        const result = await askQuestion(
          { store, runs, dataDir: store.dataDir },
          {
            teamId: String(args.teamId ?? ''),
            memberId: String(args.memberId ?? ''),
            runId: String(args.runId ?? ''),
            question: String(args.question ?? ''),
            ...(args.projectKey === undefined ? {} : { projectKey: String(args.projectKey) }),
            ...(Array.isArray(args.options) ? { options: args.options } : {}),
          },
        )
        return { questionId: result.questionId, inboxId: result.inboxId, status: 'asked', runId: result.runId }
      },
    }),
  )
}
