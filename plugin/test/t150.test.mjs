/**
 * t150：agents.live / agents.summary —— catalog 优先、推断标注、状态机与需关注。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import { createService } from '../index.js'
import { agentsLive, agentsSummary } from '../lib/agents-live.js'
import { askQuestion } from '../lib/ask.js'
import { writeHome } from '../lib/member-chat.js'

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t150-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.10.5-test' })
  await store.init()
  await mkdir(join(dataDir, 'roles'), { recursive: true })
  await writeFile(
    join(dataDir, 'roles', 'architect.json'),
    JSON.stringify({ schemaVersion: 1, id: 'architect', roleName: 'architect', displayName: 'architect', description: '', prompt: '你是架构师。', promptSha256: 'x', provider: 'skyze', model: 'm', tools: ['read'], skills: [], enabled: true, revision: 1 }),
  )
  let seq = 0
  const catalog = new Map()
  const host = {
    pickParent: () => ({ id: 'root-1' }),
    pickProvider: () => 'spawn',
    findAgent: () => undefined,
    listDescendants: async (parentId) => catalog.get(parentId) ?? null,
    capacity: async () => ({ running: 2, limit: 8 }),
    async spawnMember() {
      seq += 1
      const childId = `sess-${seq}`
      catalog.set('root-1', [...(catalog.get('root-1') ?? []), { id: childId, activity: 'running', label: childId, name: childId, mode: 'local', depth: 1, parentId: 'root-1' }])
      return { childId, messageId: `m-${seq}`, result: new Promise(() => {}), model: null }
    },
    interrupt: () => {},
    wakeMember: async () => {},
    unfinishedTasks: async () => ({}),
    createTaskFor: async () => ({ id: 't', revision: 1 }),
    deliverToMember: async () => {},
    deliverToRoot: async () => ({ channel: 'followup' }),
  }
  const runs = new RunManager({ store, host })
  const deps = { store, runs, host, dataDir }
  const service = createService(store, { defaultDataDir: dataDir, runsFor: () => runs, rolesSource: join(root, 'roles.json'), selfTest: null })
  const team = (await store.create({ displayName: '实时团队', members: [{ displayName: '甲', roleId: 'architect' }] })).team
  return { root, dataDir, store, runs, host, deps, service, team, member: team.members[0], catalog, async cleanup() { await store.close().catch(() => {}); await rm(root, { recursive: true, force: true }) } }
}

test('t150 catalog 命中：running 来自 listDescendants，activitySource=catalog', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const staged = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  await env.runs.approve('p1', staged.id)

  const live = await agentsLive(env.deps, { teamId: env.team.id, nowMs: Date.parse('2026-12-16T10:00:00.000Z') })
  assert.equal(live.counts.running, 1)
  const agent = live.agents[0]
  assert.equal(agent.state, 'running')
  assert.equal(agent.activitySource, 'catalog')
  assert.equal(agent.sessionId, 'sess-1')
  assert.equal(agent.runId, staged.id)
  assert.equal(agent.needsAttention, false)
})

test('t150 catalog 缺失：退化推断（activitySource=inferred，不冒充 running 除非在窗口内）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  // 无 session / 无 run → idle + inferred
  const idle = await agentsLive({ store: env.store, runs: env.runs, host: null, dataDir: env.dataDir }, { teamId: env.team.id })
  assert.equal(idle.agents[0].state, 'idle')
  assert.equal(idle.agents[0].activitySource, 'inferred')
  assert.equal(idle.agents[0].sessionId, null)

  // 有 home 且刚活跃 → inferred running（窗口内）
  await writeHome(env.dataDir, env.team.id, env.member.id, { sessionId: 'tc:x:y', parentSessionId: null, createdAt: '2026-12-16T09:00:00.000Z', lastActiveAt: '2026-12-16T09:59:00.000Z', status: 'active', runs: [] })
  const inferred = await agentsLive({ store: env.store, runs: env.runs, host: null, dataDir: env.dataDir }, { teamId: env.team.id, nowMs: Date.parse('2026-12-16T10:00:00.000Z') })
  assert.equal(inferred.agents[0].state, 'running')
  assert.equal(inferred.agents[0].activitySource, 'inferred')
  assert.match(String(inferred.agents[0].activity), /inferred/)

  // 超过窗口 → 不再 running（推断不冒充）
  const stale = await agentsLive({ store: env.store, runs: env.runs, host: null, dataDir: env.dataDir }, { teamId: env.team.id, nowMs: Date.parse('2026-12-16T11:00:00.000Z') })
  assert.equal(stale.agents[0].state, 'idle')
})

test('t150 awaiting-approval / queued / failed 判定与 needsAttention', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  // queued：写一个成员 status=queued 的 run
  const staged = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  await env.runs.approve('p1', staged.id)
  await env.store.get(env.team.id) // no-op 保证编排
  const runFile = join(env.dataDir, 'runs', 'p1', staged.id, 'run.json')
  const { readFile } = await import('node:fs/promises')
  const run = JSON.parse(await readFile(runFile, 'utf8'))
  run.members[0].status = 'queued'
  await writeFile(runFile, JSON.stringify(run, null, 2))
  const queued = await agentsLive(env.deps, { teamId: env.team.id })
  assert.equal(queued.agents[0].state, 'queued')
  assert.equal(queued.counts.queued, 1)

  // awaiting-approval：提问 → 卡片待答
  run.members[0].status = 'running'
  await writeFile(runFile, JSON.stringify(run, null, 2))
  await askQuestion({ store: env.store, runs: env.runs, dataDir: env.dataDir }, { teamId: env.team.id, memberId: env.member.id, runId: staged.id, question: '选哪个方案？' })
  const waiting = await agentsLive(env.deps, { teamId: env.team.id })
  assert.equal(waiting.agents[0].state, 'awaiting-approval')
  assert.equal(waiting.agents[0].needsAttention, true)
  assert.equal(waiting.counts.waiting, 1)

  // failed：追加一条 stopReason=error 的 result
  await env.runs.appendMessage('p1', staged.id, { from: env.member.id, kind: 'result', content: 'boom', stopReason: 'error' })
  const failed = await agentsLive(env.deps, { teamId: env.team.id })
  assert.equal(failed.agents[0].state, 'failed')
  assert.equal(failed.agents[0].attentionReason, 'failed')
})

test('t150 summary：counts/byTeam/capacity/topAttention', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const staged = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  await env.runs.approve('p1', staged.id)
  const summary = await agentsSummary(env.deps, {})
  assert.equal(summary.counts.running, 1)
  assert.equal(summary.byTeam.length, 1)
  assert.equal(summary.byTeam[0].teamId, env.team.id)
  assert.deepEqual(summary.capacity, { running: 2, limit: 8 })
  assert.ok(Array.isArray(summary.topAttention))

  // 无 runs → tc/unsupported（不编数据）
  await assert.rejects(() => agentsLive({ store: env.store, runs: null, host: null, dataDir: env.dataDir }, {}), (error) => error.code === 'tc/unsupported')
})
