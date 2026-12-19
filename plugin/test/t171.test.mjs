/**
 * t171：验证支撑——empty-run 带 teamId、用量样本脚本、approvals.ask 桥入口。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import { createService, apply } from '../index.js'
import { aggregateUsage } from '../lib/usage-ledger.js'

const run = promisify(execFile)

function makeCtx() {
  const routes = []
  const noop = () => () => {}
  const scope = { effect: (fn) => (fn(), noop()), connection: { fetch: { register: (route) => (routes.push(route), noop()) } } }
  const ctx = {
    effect: (fn) => (fn(), noop()),
    provide: () => noop(),
    logger: { info: () => {}, warn: () => {} },
    tools: { register: () => noop() },
    on: () => noop(),
    inject: (_services, callback) => callback(scope),
    agents: { list: () => [], get: () => undefined, withInitiator: (_a, fn) => fn() },
    subagents: { getProvider: () => undefined, sendMessage: async () => ({}) },
    agentTeams: { listTasks: () => [], createTask: async () => ({}), updateTask: async () => ({}) },
  }
  return { ctx, routes }
}

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t171-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.10.14-test' })
  await store.init()
  await mkdir(join(dataDir, 'roles'), { recursive: true })
  await writeFile(
    join(dataDir, 'roles', 'architect.json'),
    JSON.stringify({ schemaVersion: 1, id: 'architect', roleName: 'architect', displayName: 'architect', description: '', prompt: '你是架构师。', promptSha256: 'x', provider: 'skyze', model: 'm', tools: ['read'], skills: [], enabled: true, revision: 1 }),
  )
  const host = {
    pickParent: () => ({ id: 'root-1' }),
    pickProvider: () => 'spawn',
    findAgent: (id) => (id === 'root-1' ? { id: 'root-1' } : undefined),
    async spawnMember() { return { childId: 'sess-1', messageId: 'm', result: new Promise(() => {}), model: null } },
    interrupt: () => {},
    wakeMember: async () => {},
    unfinishedTasks: async () => ({}),
    createTaskFor: async () => ({ id: 't', revision: 1 }),
    deliverToMember: async () => {},
    deliverToRoot: async () => ({ channel: 'followup' }),
    async sendToSession() { return 'mid' },
    async startMemberSession(input) { return { sessionId: input.sessionKey, messageId: 'm', result: new Promise(() => {}) } },
  }
  const runs = new RunManager({ store, host })
  const service = createService(store, { defaultDataDir: dataDir, runsFor: () => runs, rolesSource: join(root, 'roles.json'), selfTest: null })
  const team = (await store.create({ displayName: '验证组', members: [{ displayName: '甲', roleId: 'architect' }] })).team
  const staged = await runs.launch({ teamId: team.id, projectKey: 'p1' })
  return { root, dataDir, store, runs, service, team, member: team.members[0], staged, async cleanup() { await store.close().catch(() => {}); await rm(root, { recursive: true, force: true }) } }
}

test('t171 make-empty-run --team-id：run.json 带 teamId，出现在团队运行列表，可 cleanup', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  t.after(async () => env.cleanup())
  const script = join(process.cwd(), 'scripts', 'make-empty-run.mjs')
  const created = await run(process.execPath, [script, '--data-dir', env.dataDir, '--team-id', env.team.id])
  const info = JSON.parse(created.stdout.trim().split('\n').at(-1))
  assert.equal(info.teamId, env.team.id)
  assert.equal(info.projectKey, 'ws1_000000000000')
  const dir = join(env.dataDir, 'runs', info.projectKey, info.runId)
  const runJson = JSON.parse(await readFile(join(dir, 'run.json'), 'utf8'))
  assert.equal(runJson.teamId, env.team.id)
  assert.equal(runJson.state, 'stopped')
  assert.equal((await readFile(join(dir, 'messages.jsonl'), 'utf8')), '')

  // 团队运行列表（scanRuns 按 teamId 过滤）应能看到
  const teamRuns = (await env.runs.scanRuns({})).filter((location) => location.run.teamId === env.team.id)
  assert.ok(teamRuns.some((location) => location.run.id === info.runId), '空样本应出现在团队运行列表')

  await run(process.execPath, [script, '--data-dir', env.dataDir, '--cleanup', info.runId])
  assert.equal(await stat(dir).then(() => true).catch(() => false), false)
})

test('t171 seed-usage：样本计入聚合（配单价后 cost>0），--cleanup 可清除', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  await env.service.data.pricing.set({ models: { 'deepseek-v4.1-flash-1017': { input: 1, output: 2 } } })
  const script = join(process.cwd(), 'scripts', 'seed-usage.mjs')
  const seeded = await run(process.execPath, [script, '--data-dir', env.dataDir, '--team-id', env.team.id, '--run-id', 'r_sample_test', '--member-id', env.member.id, '--count', '2'])
  const info = JSON.parse(seeded.stdout.trim().split('\n').at(-1))
  assert.equal(info.seeded, 2)

  const aggregate = await aggregateUsage(env.dataDir, { groupBy: 'model' })
  assert.equal(aggregate.costUnavailable, false)
  assert.ok(aggregate.totalCostCny > 0, '配单价后样本成本应 > 0')
  assert.ok(aggregate.totalTokens >= 4_000_000, '两条样本 = 4M token')

  const cleaned = await run(process.execPath, [script, '--data-dir', env.dataDir, '--cleanup'])
  const cleanInfo = JSON.parse(cleaned.stdout.trim().split('\n').at(-1))
  assert.equal(cleanInfo.cleaned, 2)
  const after = await aggregateUsage(env.dataDir, { groupBy: 'model' })
  assert.equal(after.entries, 0)
})

test('t171 approvals.ask 桥入口：带 runId 与不带 runId 都可用（后者挂最近一次 run）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  await env.runs.approve('p1', env.staged.id)

  const { ctx, routes } = makeCtx()
  apply(ctx, { dataDir: env.dataDir, version: '0.10.14' })
  const bridge = routes[0]
  const call = async (method, args) => (await bridge.fetch(new Request('http://localhost/api/team-console/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method, args }) }))).json()

  const withRun = await call('approvals.ask', { teamId: env.team.id, memberId: env.member.id, runId: env.staged.id, question: '带 runId 的提问' })
  assert.equal(withRun.ok, true)
  assert.ok(withRun.result.questionId)
  assert.ok(withRun.result.inboxId)

  const noRun = await call('approvals.ask', { teamId: env.team.id, memberId: env.member.id, question: '不带 runId 的提问' })
  assert.equal(noRun.ok, true)
  assert.ok(noRun.result.questionId)
  assert.ok(noRun.result.inboxId)

  const messages = await env.runs.readMessages('p1', env.staged.id)
  assert.ok(messages.some((message) => message.id === withRun.result.questionId && message.kind === 'question'))
  assert.ok(messages.some((message) => message.id === noRun.result.questionId && message.kind === 'question'), '无 runId 也应落在最近 run 的 messages')

  const inbox = await env.service.inbox.list({ runId: env.staged.id, unreadOnly: true })
  const items = inbox.items ?? inbox.result?.items ?? []
  assert.ok(items.some((item) => item.refs?.questionId === noRun.result.questionId && item.severity === 'high'))

  const listed = await env.service.approvals.list({})
  assert.ok((listed.items ?? []).some((item) => item.id === `ap_${noRun.result.questionId}` && item.source === 'message'))
})

test('t171 approvals.ask 边界：团队不存在 / 团队无 run 且未给 runId', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  await assert.rejects(() => env.service.approvals.ask({ teamId: 't_nope', memberId: env.member.id, question: 'x' }), (error) => error.code === 'tc/not-found')
  // 无 run 的团队（有成员，避免先撞成员校验）
  const empty = await env.store.create({ displayName: '空团队', members: [{ displayName: '乙', roleId: 'architect' }] })
  await assert.rejects(
    () => env.service.approvals.ask({ teamId: empty.team.id, memberId: empty.team.members[0].id, question: 'x' }),
    (error) => error.code === 'tc/validation',
  )
})