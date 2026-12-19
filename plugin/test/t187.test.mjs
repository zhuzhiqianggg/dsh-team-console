/**
 * t187：console.attention 聚合「需要你处理」的决策（blocked/approvals/questions/failed）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import { createService } from '../index.js'
import { askQuestion } from '../lib/ask.js'
import { consoleAttention } from '../lib/attention.js'
import { projectKeyOf } from '../lib/project.js'

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t187-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.10.26-test' })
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
  }
  const runs = new RunManager({ store, host })
  const service = createService(store, { defaultDataDir: dataDir, runsFor: () => runs, rolesSource: join(root, 'roles.json'), selfTest: null })
  const team = (await store.create({ displayName: '注意团队', members: [{ displayName: '甲', roleId: 'architect' }] })).team
  const projectRoot = join(root, 'workspace')
  await mkdir(projectRoot, { recursive: true })
  const created = await service.projects.create({ displayName: '注意项目', rootPath: projectRoot, teamId: team.id })
  return { root, dataDir, store, runs, service, team, member: team.members[0], projectRoot, created, async cleanup() { await store.close().catch(() => {}); await rm(root, { recursive: true, force: true }) } }
}

test('t187 attention：blocked / approval / question / failed 各一条 + 名称聚合', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const run = await env.runs.get(env.created.projectKey, env.created.runId)
  await env.runs.approve(env.created.projectKey, run.id)

  // blocked
  await env.runs.setBlocked(run.projectKey, run.id, { reason: '等待接口契约确认', at: new Date().toISOString(), taskId: 'T1' })
  // question（ask → inbox high + approvals.list pending message）
  await askQuestion({ store: env.store, runs: env.runs, dataDir: env.dataDir }, { teamId: env.team.id, memberId: env.member.id, runId: run.id, question: '选哪个方案？' })

  const attention = await env.service.console.attention()
  assert.equal(attention.stale, false, `不应 stale：${JSON.stringify(attention.reasons)}`)
  assert.ok(attention.blocked.length >= 1)
  const blocked = attention.blocked.find((item) => item.runId === run.id)
  assert.equal(blocked.reason, '等待接口契约确认')
  assert.equal(blocked.projectKey, run.projectKey)
  assert.equal(blocked.projectName, '注意项目')
  assert.equal(blocked.teamName, '注意团队')
  assert.equal(blocked.taskId, 'T1')
  assert.ok(typeof blocked.at === 'string')

  assert.ok(attention.approvals.length >= 1, 'pending 提问应进入 approvals')
  const card = attention.approvals.find((item) => item.runId === run.id)
  assert.ok(card.id.startsWith('ap_'))
  assert.ok(['question', 'approval'].includes(card.kind), `kind=${card.kind}`)
  assert.equal(card.teamName, '注意团队')

  assert.ok(attention.questions.length >= 1)
  const question = attention.questions.find((item) => item.runId === run.id)
  assert.equal(question.question, '选哪个方案？')
  assert.equal(question.teamId, env.team.id)
  assert.equal(question.memberName, '甲')

  // failed：造一条 failed run（带 error）
  await env.runs.appendMessage(run.projectKey, run.id, { from: 'host', kind: 'incident', content: 'boom' })
  const failedRun = await env.runs.get(run.projectKey, run.id)
  await env.runs.setBlocked(run.projectKey, run.id, null)
  const locations = await env.runs.scanRuns({})
  assert.ok(locations.length >= 1)
  // 直接改 run.json 模拟 failed（RunManager 没有公开 fail 方法）
  const { readFile } = await import('node:fs/promises')
  const file = join(env.dataDir, 'runs', failedRun.projectKey, failedRun.id, 'run.json')
  const raw = JSON.parse(await readFile(file, 'utf8'))
  raw.state = 'failed'
  raw.error = { message: '拉起失败：样例错误', code: 'tc/sample' }
  raw.updatedAt = new Date().toISOString()
  await writeFile(file, JSON.stringify(raw, null, 2))

  const again = await env.service.console.attention()
  assert.ok(again.failed.some((item) => item.runId === run.id && /样例错误/.test(item.error)))
  assert.ok(again.total >= 3)
})

test('t187 attention 来源不可用：返回空类 + reasons + stale，不抛错', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tc-t187b-'))
  const dataDir = join(root, 'tc')
  const store = new TeamConsoleStore({ dataDir, version: 'test' })
  await store.init()
  try {
    const attention = await consoleAttention({ store, runs: null, dataDir })
    assert.equal(attention.stale, true)
    assert.ok(attention.reasons.length >= 1)
    assert.deepEqual(attention.blocked, [])
    assert.deepEqual(attention.failed, [])
    assert.equal(attention.total, 0)
  } finally {
    await store.close().catch(() => {})
    await rm(root, { recursive: true, force: true })
  }
})
