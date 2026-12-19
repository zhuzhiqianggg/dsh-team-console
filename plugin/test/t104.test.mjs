/**
 * t104：P0 后端（G1 收件箱 / G2 审批卡 / G3 用量预算 / G4 质量闸）。
 *
 * 覆盖：空数据、未知 id、500 条轮转上限、拒绝、budget 超限只告警、闸未接入 → unknown。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import { createService } from '../index.js'
import { appendInbox, listInbox, ackInbox, markAllInbox, INBOX_LIMIT } from '../lib/inbox.js'
import { listApprovals, answerApproval, rejectApproval } from '../lib/approvals.js'
import { usageSummary, setBudget, getBudget } from '../lib/usage.js'
import { taskGate } from '../lib/gates.js'

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'))

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t104-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.9.4-test' })
  await store.init()
  await mkdir(join(dataDir, 'roles'), { recursive: true })
  await writeFile(
    join(dataDir, 'roles', 'architect.json'),
    JSON.stringify({ schemaVersion: 1, id: 'architect', roleName: 'architect', displayName: 'architect', description: '', prompt: '你是架构师。', promptSha256: 'x', provider: 'skyze', model: 'm', tools: ['read'], skills: [], enabled: true, revision: 1 }, null, 2),
    'utf8',
  )
  const calls = { spawn: 0 }
  const host = {
    pickParent: () => ({ id: 'root-1' }),
    pickProvider: () => 'spawn',
    findAgent: () => undefined,
    async spawnMember() {
      calls.spawn += 1
      return { childId: `sess-${calls.spawn}`, messageId: 'msg', result: Promise.resolve({ output: [{ type: 'text', text: '就位' }], stopReason: 'completed' }), model: null }
    },
    interrupt: () => {},
    wakeMember: async () => {},
    unfinishedTasks: async () => ({}),
    createTaskFor: async () => ({ id: 'task', revision: 1 }),
    deliverToMember: async () => {},
    deliverToRoot: async () => ({ channel: 'followup' }),
  }
  let runs = null
  const inboxEvents = []
  runs = new RunManager({
    store,
    host,
    onEvent: async (run, type, detail) => {
      inboxEvents.push(type)
      const { inboxEntryFromEvent } = await import('../lib/inbox.js')
      const entry = inboxEntryFromEvent(run, type, detail)
      if (entry !== null) await appendInbox(dataDir, entry)
    },
  })
  const service = createService(store, { defaultDataDir: dataDir, runsFor: () => runs, rolesSource: join(root, 'roles.json'), selfTest: null })
  return { root, dataDir, store, runs, service, host, inboxEvents, async cleanup() { await store.close().catch(() => {}); await rm(root, { recursive: true, force: true }) } }
}

test('G1 收件箱：事件 → 条目；list 过滤、ack、markAll', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const staged = await env.runs.launch({ teamId: (await env.store.create({ displayName: '收件箱组', members: [{ displayName: 'a', roleId: 'architect' }] })).team.id, projectKey: 'ws1_aaaaaaaaaaaa' })
  await env.runs.approve('ws1_aaaaaaaaaaaa', staged.id)
  await new Promise((resolve) => setTimeout(resolve, 120))
  assert.ok(env.inboxEvents.includes('member.result'), 'member.result 应进入收件箱事件流')

  const box = await listInbox(env.dataDir, { runId: staged.id })
  assert.ok(box.total >= 1)
  assert.equal(box.unread, box.total)
  const first = box.items[0]
  assert.equal(first.kind, 'member.result')
  assert.equal(first.readAt, null)
  assert.ok(typeof first.id === 'string' && first.id.startsWith('ib_'))

  const acked = await ackInbox(env.dataDir, { id: first.id })
  assert.equal(acked.readAt !== null, true)
  const again = await ackInbox(env.dataDir, { id: first.id })
  assert.equal(again.alreadyRead, true)

  const unread = await listInbox(env.dataDir, { runId: staged.id, unreadOnly: true })
  assert.equal(unread.items.some((item) => item.id === first.id), false)

  // 再加一条未读，验证 markAll 只标记未读
  await appendInbox(env.dataDir, { projectKey: 'ws1_aaaaaaaaaaaa', runId: staged.id, kind: 'system', title: '再来一条' })
  const marked = await markAllInbox(env.dataDir, { runId: staged.id })
  assert.equal(marked.marked, 1)
  assert.equal((await listInbox(env.dataDir, { runId: staged.id, unreadOnly: true })).total, 0)
  await assert.rejects(() => ackInbox(env.dataDir, { id: 'ib_nope' }), (error) => error.code === 'tc/not-found')
})

test('G1 收件箱：500 条上限轮转（只保留最新）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  for (let index = 0; index < INBOX_LIMIT + 5; index += 1) {
    await appendInbox(env.dataDir, { projectKey: 'p', runId: 'r_x', kind: 'system', title: `t${index}` })
  }
  const box = await readJson(join(env.dataDir, 'runs', 'p', 'r_x', 'inbox.json'))
  assert.equal(box.items.length, INBOX_LIMIT)
  assert.equal(box.items.at(-1).title, `t${INBOX_LIMIT + 4}`)
  const list = await listInbox(env.dataDir, { runId: 'r_x', limit: 9999 })
  assert.equal(list.items.length, INBOX_LIMIT)
})

test('G2 审批：空数据 unsupported:true + 原因；未知 id → tc/not-found；answer 写回 messages', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const team = await env.store.create({ displayName: '审批组', members: [{ displayName: 'a', roleId: 'architect' }] })
  const staged = await env.runs.launch({ teamId: team.team.id, projectKey: 'p1' })

  const deps = {
    dataDir: env.dataDir,
    scanRuns: (filter) => env.runs.scanRuns(filter ?? {}),
    readMessages: (key, id) => env.runs.readMessages(key, id),
    appendMessage: (key, id, entry) => env.runs.appendMessage(key, id, entry),
  }
  const empty = await listApprovals({ ...deps, boardPending: null }, {})
  assert.equal(empty.total, 0)
  assert.equal(empty.unsupported, true)
  assert.match(empty.reason, /任务板未接入/)

  await assert.rejects(() => answerApproval(deps, { id: 'ap_nope', answer: 'ok' }), (error) => error.code === 'tc/not-found')
  await assert.rejects(() => rejectApproval(deps, { id: 'ap_nope', reason: 'no' }), (error) => error.code === 'tc/not-found')

  // 有 question 条目时能列出并回答
  await env.runs.appendMessage('p1', staged.id, { from: 'm_1', kind: 'question', content: '用哪个库？', sessionId: 'sess-1' })
  const withQuestion = await listApprovals({ ...deps, boardPending: null }, {})
  assert.equal(withQuestion.total, 1)
  assert.equal(withQuestion.items[0].question, '用哪个库？')
  const answered = await answerApproval(deps, { id: withQuestion.items[0].id, answer: '用 duckdb' })
  assert.equal(answered.answered, true)
  const messages = await env.runs.readMessages('p1', staged.id)
  const answerEntry = messages.find((message) => message.kind === 'answer')
  assert.equal(answerEntry.content, '用 duckdb')
  assert.equal(answerEntry.from, 'user')
})

test('G3 用量：无 usage → available:false；有 usage + pricing → configured 成本；budget 超限只告警', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const team = await env.store.create({ displayName: '用量组', members: [{ displayName: 'a', roleId: 'architect' }] })
  const staged = await env.runs.launch({ teamId: team.team.id, projectKey: 'p1' })

  const deps = () => ({ runs: [{ projectKey: 'p1', runId: staged.id }], readMessages: (key, id) => env.runs.readMessages(key, id) })
  const none = await usageSummary(env.dataDir, deps())
  assert.equal(none.available, false)
  assert.equal(none.totalTokens, 0)
  assert.equal(none.cost.configured, false)
  assert.equal(none.cost.cny, null)
  assert.match(none.reason, /未记录 usage/)

  // 写入一条带 usage 的 result
  await env.runs.appendMessage('p1', staged.id, {
    from: 'm_1',
    kind: 'result',
    content: 'ok',
    model: 'skyze/m',
    usage: { input: 1000, output: 2000, cacheRead: 500, cacheWrite: 0 },
  })
  const withUsage = await usageSummary(env.dataDir, deps())
  assert.equal(withUsage.available, true)
  assert.deepEqual(withUsage.tokens, { input: 1000, output: 2000, cacheRead: 500, cacheWrite: 0 })
  assert.equal(withUsage.totalTokens, 3500)
  assert.ok(withUsage.cacheHit > 0)

  // 配单价：input 1 元/百万，output 2 元/百万，cacheRead 0.1
  await mkdir(join(env.dataDir, 'settings'), { recursive: true })
  await writeFile(
    join(env.dataDir, 'settings', 'pricing.json'),
    JSON.stringify({ currency: 'CNY', models: { 'skyze/m': { input: 1, output: 2, cacheRead: 0.1 } } }),
    'utf8',
  )
  const priced = await usageSummary(env.dataDir, deps())
  assert.equal(priced.cost.configured, true)
  assert.ok(priced.cost.cny > 0)

  const saved = await setBudget(env.dataDir, { monthCny: 0.000001, alertAt: 0.8 })
  assert.equal(saved.monthCny, 0.000001)
  const alerted = await usageSummary(env.dataDir, deps())
  assert.equal(alerted.budget.alert, true, '超限只告警')
  assert.equal((await getBudget(env.dataDir)).configured, true)
  await assert.rejects(() => setBudget(env.dataDir, { monthCny: -1 }), (error) => error.code === 'tc/validation')
})

test('G4 质量闸：任务板未接入 → unknown 且按未配置闸处理；任务板可用时按状态给 verdict', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const unknown = await taskGate({}, { runId: 'r1', taskId: 't9' })
  assert.equal(unknown.unknown, true)
  assert.equal(unknown.verdict, 'unknown')
  assert.equal(unknown.requireReview, false)
  assert.equal(unknown.reviewRounds, 0)
  assert.match(unknown.reason, /任务板未接入/)

  const failingBoard = await taskGate({ boardTasks: async () => { throw new Error('board off') } }, { runId: 'r1', taskId: 't9' })
  assert.equal(failingBoard.unknown, true)
  assert.match(failingBoard.reason, /任务板不可用/)

  const pending = await taskGate(
    { boardTasks: async () => [{ id: 't9', status: 'in_progress', subject: '评审' }] },
    { runId: 'r1', taskId: 't9' },
  )
  assert.equal(pending.unknown, false)
  assert.equal(pending.verdict, 'pending')

  const passed = await taskGate(
    { boardTasks: async () => [{ id: 't9', status: 'completed', subject: '评审', reviewRounds: 2 }] },
    { runId: 'r1', taskId: 't9' },
  )
  assert.equal(passed.verdict, 'pass')
  assert.equal(passed.reviewRounds, 2)

  const blocked = await taskGate(
    {
      boardTasks: async () => [{ id: 't9', status: 'completed', subject: '评审' }],
      taskComments: async () => [{ id: 'c1', severity: 'blocker', problem: '空指针', text: '空指针' }],
    },
    { runId: 'r1', taskId: 't9' },
  )
  assert.equal(blocked.verdict, 'needs_revision')
  assert.equal(blocked.findings.length, 1)

  await assert.rejects(() => taskGate({ boardTasks: async () => [] }, { runId: 'r1' }), (error) => error.code === 'tc/validation')
})

test('服务/桥：inbox/approvals/usage/budget/tasks 都挂上了', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  assert.equal(typeof env.service.inbox.list, 'function')
  assert.equal(typeof env.service.approvals.list, 'function')
  assert.equal(typeof env.service.usage.summary, 'function')
  assert.equal(typeof env.service.budget.set, 'function')
  assert.equal(typeof env.service.tasks.gate, 'function')
  const empty = await env.service.inbox.list({})
  assert.equal(empty.total, 0)
  const budget = await env.service.budget.set({ monthCny: 100, alertAt: 0.9 })
  assert.equal(budget.monthCny, 100)
  const gate = await env.service.tasks.gate({ runId: 'nope', taskId: 't1' })
  assert.equal(gate.unknown, true)
})
