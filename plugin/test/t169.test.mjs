/**
 * t169：单价配置 + 0 事件 run 样本 + 审批问答闭环（桥级）。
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
import { appendUsage, aggregateUsage } from '../lib/usage-ledger.js'
import { askQuestion } from '../lib/ask.js'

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
  const root = await mkdtemp(join(tmpdir(), 'tc-t169-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.10.13-test' })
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
  const team = (await store.create({ displayName: '定价组', members: [{ displayName: '甲', roleId: 'architect' }] })).team
  const staged = await runs.launch({ teamId: team.id, projectKey: 'p1' })
  return { root, dataDir, store, runs, service, team, member: team.members[0], staged, async cleanup() { await store.close().catch(() => {}); await rm(root, { recursive: true, force: true }) } }
}

test('t169 pricing：缺文件 configured:false、写入校验/读回、负值与超限拒绝、审计', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const before = await env.service.data.pricing.get()
  assert.equal(before.configured, false)
  assert.deepEqual(before.models, {})
  assert.equal(before.unit, 'CNY/1M tokens')

  const written = await env.service.data.pricing.set({
    models: { 'deepseek-v4.1-flash-1017': { input: 1.5, output: 6, cacheRead: 0.3, cacheWrite: 0 } },
    actor: 'tester',
  })
  assert.equal(written.configured, true)
  assert.equal(written.models['deepseek-v4.1-flash-1017'].input, 1.5)
  assert.equal(written.audited, true, '有团队时应写入审计')
  const raw = JSON.parse(await readFile(join(env.dataDir, 'settings', 'pricing.json'), 'utf8'))
  assert.equal(raw.unit, 'CNY/1M tokens')
  assert.equal(raw.models['deepseek-v4.1-flash-1017'].output, 6)

  // 桥兼容：data.pricing（无参=get；带 pricing=set，UI 的写法）
  const { ctx, routes } = makeCtx()
  apply(ctx, { dataDir: env.dataDir, version: '0.10.13' })
  const bridge = routes[0]
  const callBridge = async (method, args) => (await bridge.fetch(new Request('http://localhost/api/team-console/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method, args }) }))).json()
  const aliasGet = await callBridge('data.pricing', {})
  assert.equal(aliasGet.ok, true)
  assert.equal(aliasGet.result.configured, true)
  const aliasSet = await callBridge('data.pricing', { pricing: { glm5: { input: 2 } } })
  assert.equal(aliasSet.ok, true)
  assert.equal(aliasSet.result.models.glm5.input, 2)
  // 与 usage-ledger 同口径：配置后成本可算
  await appendUsage(env.dataDir, { at: new Date().toISOString(), runId: 'r1', teamId: env.team.id, memberId: 'm1', model: 'glm5', tokens: { input: 1_000_000, output: 1_000_000 } })
  const aggregate = await aggregateUsage(env.dataDir, { groupBy: 'model' })
  assert.equal(aggregate.costUnavailable, false)
  assert.ok(aggregate.totalCostCny > 0)

  // 校验：负数 / 非数字 / 空对象 / 超 50 模型
  await assert.rejects(() => env.service.data.pricing.set({ models: { x: { input: -1 } } }), (error) => error.code === 'tc/validation')
  await assert.rejects(() => env.service.data.pricing.set({ models: { x: { input: '1' } } }), (error) => error.code === 'tc/validation')
  await assert.rejects(() => env.service.data.pricing.set({ models: { x: {} } }), (error) => error.code === 'tc/validation')
  const many = {}
  for (let index = 0; index < 51; index += 1) many[`model-${index}`] = { input: 1 }
  await assert.rejects(() => env.service.data.pricing.set({ models: many }), (error) => error.code === 'tc/validation')

  // 审计可读回
  const recent = await env.service.audit.recent({ teamId: env.team.id, limit: 10 })
  const entries = recent.entries ?? []
  assert.ok(entries.some((entry) => JSON.stringify(entry).includes('pricing.update')), '审计应记录 pricing.update')
})

test('t169 make-empty-run：造 0 事件 run 并支持 --cleanup', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tc-empty-'))
  const dataDir = join(root, 'team-console')
  await mkdir(join(dataDir, 'runs'), { recursive: true })
  t.after(() => rm(root, { recursive: true, force: true }))
  const script = join(process.cwd(), 'scripts', 'make-empty-run.mjs')

  const created = await run(process.execPath, [script, '--data-dir', dataDir, '--project-key', 'ws1_empty_sample'])
  const info = JSON.parse(created.stdout.trim().split('\n').at(-1))
  assert.ok(info.runId.startsWith('r_empty_'))
  assert.equal(info.state, 'stopped')
  const dir = join(dataDir, 'runs', 'ws1_empty_sample', info.runId)
  const runJson = JSON.parse(await readFile(join(dir, 'run.json'), 'utf8'))
  assert.equal(runJson.state, 'stopped')
  assert.equal(runJson.id, info.runId)
  assert.equal((await readFile(join(dir, 'events.jsonl'), 'utf8')), '')
  assert.equal((await readFile(join(dir, 'messages.jsonl'), 'utf8')), '')

  await run(process.execPath, [script, '--data-dir', dataDir, '--cleanup', info.runId])
  const gone = await stat(dir).then(() => true).catch(() => false)
  assert.equal(gone, false, '--cleanup 应删除 run 目录')
})

test('t169 桥级闭环：ask → inbox(high) → approvals.list(message) → answer → resolved', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  await env.runs.approve('p1', env.staged.id)

  const { ctx, routes } = makeCtx()
  apply(ctx, { dataDir: env.dataDir, version: '0.10.13' })
  assert.equal(routes.length, 1)
  const route = routes[0]
  const call = async (method, args) => {
    const response = await route.fetch(new Request('http://localhost/api/team-console/api', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ method, args }),
    }))
    return response.json()
  }

  const asked = await askQuestion({ store: env.store, runs: env.runs, dataDir: env.dataDir }, {
    teamId: env.team.id, memberId: env.member.id, runId: env.staged.id, question: '发布窗口选哪个？', options: ['今晚', '明早'],
  })
  assert.ok(asked.questionId)

  const inbox = await call('inbox.list', { runId: env.staged.id })
  assert.equal(inbox.ok, true)
  const high = (inbox.result?.items ?? []).find((item) => item.refs?.questionId === asked.questionId)
  assert.ok(high, 'inbox 应收到提问')
  assert.equal(high.severity, 'high')

  const listed = await call('approvals.list', {})
  assert.equal(listed.ok, true)
  const card = (listed.result?.items ?? []).find((item) => item.id === `ap_${asked.questionId}`)
  assert.ok(card, 'approvals.list 应包含卡片')
  assert.equal(card.source, 'message')

  const answered = await call('approvals.answer', { id: card.id, answer: '今晚' })
  assert.equal(answered.ok, true)
  assert.equal(answered.result?.resolved, true)
  assert.ok((answered.result?.inboxMarked ?? 0) >= 1)

  const after = await call('approvals.list', {})
  const stillThere = (after.result?.items ?? []).some((item) => item.id === card.id)
  assert.equal(stillThere, false, '回答后不再待办')
  const inboxAfter = await call('inbox.list', { runId: env.staged.id, unreadOnly: true })
  assert.equal((inboxAfter.result?.items ?? []).some((item) => item.refs?.questionId === asked.questionId), false, 'inbox 未读应清空')
})