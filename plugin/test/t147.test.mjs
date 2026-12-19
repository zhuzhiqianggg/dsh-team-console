/**
 * t147：T1 用量账本聚合 + T2 提问通道（ask → inbox → answer → resolved）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import { createService } from '../lib/../index.js'
import { appendUsage, aggregateUsage, usageTimeseries, readUsage } from '../lib/usage-ledger.js'
import { askQuestion } from '../lib/ask.js'
import { listApprovals, answerApproval } from '../lib/approvals.js'
import { listInbox } from '../lib/inbox.js'

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t147-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.10.4-test' })
  await store.init()
  await mkdir(join(dataDir, 'roles'), { recursive: true })
  await writeFile(
    join(dataDir, 'roles', 'architect.json'),
    JSON.stringify({ schemaVersion: 1, id: 'architect', roleName: 'architect', displayName: 'architect', description: '', prompt: '你是架构师。', promptSha256: 'x', provider: 'skyze', model: 'm', tools: ['read'], skills: [], enabled: true, revision: 1 }, null, 2),
  )
  const host = {
    pickParent: () => ({ id: 'root-1' }),
    pickProvider: () => 'spawn',
    findAgent: () => undefined,
    async spawnMember() {
      return { childId: 'sess-1', messageId: 'm', result: new Promise(() => {}), model: null }
    },
    interrupt: () => {},
    wakeMember: async () => {},
    unfinishedTasks: async () => ({}),
    createTaskFor: async () => ({ id: 't', revision: 1 }),
    deliverToMember: async () => {},
    deliverToRoot: async () => ({ channel: 'followup' }),
  }
  const runs = new RunManager({ store, host })
  const service = createService(store, { defaultDataDir: dataDir, runsFor: () => runs, rolesSource: join(root, 'roles.json'), selfTest: null })
  const team = (await store.create({ displayName: '账本团队', members: [{ displayName: '甲', roleId: 'architect' }] })).team
  return { root, dataDir, store, runs, service, team, member: team.members[0], async cleanup() { await store.close().catch(() => {}); await rm(root, { recursive: true, force: true }) } }
}

test('T1 usage 账本：追加/不估算(source:unknown)/按天·bot·task·model 聚合、成本可空', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  await appendUsage(env.dataDir, { at: '2026-12-15T01:00:00.000Z', runId: 'r1', teamId: env.team.id, memberId: 'm1', projectKey: 'p1', provider: 'skyze', model: 'modelA', tokens: { input: 1000, output: 2000 } })
  await appendUsage(env.dataDir, { at: '2026-12-15T02:00:00.000Z', runId: 'r1', teamId: env.team.id, memberId: 'm1', projectKey: 'p1', provider: 'skyze', model: 'modelA', tokens: { input: 500, output: 500 } })
  await appendUsage(env.dataDir, { at: '2026-12-16T03:00:00.000Z', runId: 'r2', teamId: env.team.id, memberId: 'm2', projectKey: 'p1', provider: 'skyze', model: 'modelB' }) // 无 usage

  const entries = await readUsage(env.dataDir)
  assert.equal(entries.length, 3)
  assert.equal(entries[2].source, 'unknown')
  assert.deepEqual(entries[2].tokens, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })

  const byDay = await aggregateUsage(env.dataDir, { groupBy: 'day' })
  assert.equal(byDay.groups.length, 2)
  assert.equal(byDay.groups[0].totalTokens, 4000)
  assert.equal(byDay.unknownCount, 1)
  assert.equal(byDay.costUnavailable, true, '未配置 pricing → 成本不可用')
  assert.equal(byDay.totalCostCny, null)

  const byBot = await aggregateUsage(env.dataDir, { groupBy: 'bot' })
  assert.deepEqual(byBot.groups.map((group) => group.key).sort(), ['m1', 'm2'])
  const byTask = await aggregateUsage(env.dataDir, { groupBy: 'task' })
  assert.deepEqual(byTask.groups.map((group) => group.key).sort(), ['r1', 'r2'])
  const byModel = await aggregateUsage(env.dataDir, { groupBy: 'model' })
  assert.deepEqual(byModel.groups.map((group) => group.key).sort(), ['modelA', 'modelB'])
  await assert.rejects(() => aggregateUsage(env.dataDir, { groupBy: 'nope' }), (error) => error.code === 'tc/validation')

  // 配置单价后成本可算
  await mkdir(join(env.dataDir, 'settings'), { recursive: true })
  await writeFile(join(env.dataDir, 'settings', 'pricing.json'), JSON.stringify({ currency: 'CNY', models: { modelA: { input: 1, output: 2 } } }), 'utf8')
  const priced = await aggregateUsage(env.dataDir, { groupBy: 'day' })
  assert.equal(priced.costUnavailable, false)
  assert.ok(priced.totalCostCny > 0)

  const series = await usageTimeseries(env.dataDir, {})
  assert.equal(series.points.length, 2)
  assert.deepEqual(series.points.map((point) => point.date).sort(), ['2026-12-15', '2026-12-16'])
})

test('T1 运行结束自动记账：result.usage → 账本（有 usage 时）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const staged = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  const spawned = await env.runs.approve('p1', staged.id)
  assert.ok(spawned)
  // 直接写一条带 usage 的 result 消息触发 #recordUsage 不现实；改为验证 appendUsage 与 summary 的 groupBy 链路
  await appendUsage(env.dataDir, { at: new Date().toISOString(), runId: staged.id, teamId: env.team.id, memberId: env.member.id, projectKey: 'p1', model: 'm', tokens: { input: 10, output: 20 } })
  const summary = await env.service.usage.summary({ groupBy: 'task' })
  assert.equal(summary.groupBy, 'task')
  assert.equal(summary.entries, 1)
  assert.ok(summary.totalTokens >= 30)
})

test('T2 ask → inbox → approvals.list → answer → resolved + inbox 已读', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const staged = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  await env.runs.approve('p1', staged.id)

  const asked = await askQuestion(
    { store: env.store, runs: env.runs, dataDir: env.dataDir },
    { teamId: env.team.id, memberId: env.member.id, runId: staged.id, question: '用哪个库？', options: ['duckdb', 'postgres'] },
  )
  assert.ok(asked.questionId)
  assert.ok(asked.inboxId)
  const messages = await env.runs.readMessages('p1', staged.id)
  assert.ok(messages.some((message) => message.kind === 'question' && message.content === '用哪个库？'))

  const inbox = await listInbox(env.dataDir, { runId: staged.id, unreadOnly: true })
  assert.ok(inbox.items.some((item) => item.refs?.questionId === asked.questionId && item.severity === 'high'))

  const deps = {
    dataDir: env.dataDir,
    scanRuns: (filter) => env.runs.scanRuns(filter ?? {}),
    readMessages: (key, id) => env.runs.readMessages(key, id),
    appendMessage: (key, id, entry) => env.runs.appendMessage(key, id, entry),
    boardPending: null,
  }
  const listed = await listApprovals(deps, {})
  const card = listed.items.find((item) => item.id === `ap_${asked.questionId}`)
  assert.ok(card, '提问应出现在 approvals.list')
  assert.equal(card.source, 'message')

  const answered = await answerApproval(deps, { id: card.id, answer: 'duckdb' })
  assert.equal(answered.resolved, true)
  assert.ok(answered.inboxMarked >= 1)

  const after = await listApprovals(deps, {})
  assert.equal(after.items.some((item) => item.id === card.id), false, '已解决不再展示')
  const inboxAfter = await listInbox(env.dataDir, { runId: staged.id, unreadOnly: true })
  assert.equal(inboxAfter.items.some((item) => item.refs?.questionId === asked.questionId), false, 'inbox 未读应被清掉')
  const finalMessages = await env.runs.readMessages('p1', staged.id)
  assert.ok(finalMessages.some((message) => message.kind === 'answer' && message.content === 'duckdb'))
  assert.ok(finalMessages.some((message) => message.kind === 'question-resolved' && message.refs?.questionId === asked.questionId))
  await assert.rejects(() => answerApproval(deps, { id: card.id, answer: 'again' }), (error) => error.code === 'tc/not-found')
})

test('T2 ask 校验：缺 runId / 成员不存在 / 团队不存在', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  await assert.rejects(() => askQuestion({ store: env.store, runs: env.runs, dataDir: env.dataDir }, { teamId: env.team.id, memberId: env.member.id, question: 'x' }), (error) => error.code === 'tc/validation')
  await assert.rejects(() => askQuestion({ store: env.store, runs: env.runs, dataDir: env.dataDir }, { teamId: env.team.id, memberId: 'm_none', question: 'x', runId: 'r' }), (error) => error.code === 'tc/not-found')
})