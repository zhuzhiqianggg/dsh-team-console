/**
 * t190：projects.get/list 聚合（成员 / tasks / blocked / nextAction / sessionsCount）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import { createService } from '../index.js'
import { nextActionFor } from '../lib/project-aggregate.js'

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t190-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.10.27-test' })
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
  const team = (await store.create({ displayName: '聚合团队', members: [{ displayName: '甲', roleId: 'architect' }] })).team
  const projectRoot = join(root, 'workspace')
  await mkdir(projectRoot, { recursive: true })
  const created = await service.projects.create({ displayName: '聚合项目', rootPath: projectRoot, teamId: team.id, autoLaunch: false })
  return { root, dataDir, store, runs, service, team, member: team.members[0], projectRoot, created, async cleanup() { await store.close().catch(() => {}); await rm(root, { recursive: true, force: true }) } }
}

test('t190 nextAction 四态', () => {
  assert.equal(nextActionFor({ state: 'staged' }), 'approve')
  assert.equal(nextActionFor({ state: 'paused' }), 'resume')
  assert.equal(nextActionFor({ state: 'running' }), 'open-board')
  assert.equal(nextActionFor({ state: 'stopped' }), 'none')
  assert.equal(nextActionFor(null), 'none')
})

test('t190 projects.get：members 聚合 + runs[].tasks/blocked + sessionsCount + nextAction', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  // 造带 tasks 的 run（staged → nextAction approve）
  const staged = await env.runs.launch({ teamId: env.team.id, projectRoot: env.projectRoot, tasks: [{ id: 'T1', title: '样本任务', state: 'open' }] })
  // 写一条成员消息（lastMessageAt）
  await env.runs.appendMessage('', staged.id, { from: env.member.id, kind: 'prompt', content: 'hello' })

  const detail = await env.service.projects.get({ projectKey: staged.projectKey })
  assert.equal(detail.nextAction, 'approve')
  assert.equal(detail.reasons.length, 0)
  assert.ok(Array.isArray(detail.members))
  const member = detail.members.find((item) => item.id === env.member.id)
  assert.equal(member.displayName, '甲')
  assert.equal(member.roleId, 'architect')
  assert.equal(member.status, 'pending')
  assert.equal(member.sessionId, null)
  assert.equal(typeof member.lastMessageAt, 'string')
  assert.equal(typeof member.unread, 'number')

  const runRow = detail.runs.find((row) => row.runId === staged.id)
  assert.equal(runRow.tasksCount, 1)
  assert.deepEqual(runRow.tasks, [{ id: 'T1', title: '样本任务', state: 'open', boardTaskId: null, boardError: null }])
  assert.equal(runRow.blocked, null)
  assert.equal(detail.sessionsCount, 0)

  // blocked + paused → nextAction resume
  await env.runs.approve(staged.projectKey, staged.id)
  await env.runs.setBlocked(staged.projectKey, staged.id, { reason: '等接口契约', at: new Date().toISOString(), taskId: 'T1' })
  const blocked = await env.service.projects.get({ projectKey: staged.projectKey })
  assert.equal(blocked.nextAction, 'resume')
  assert.equal(blocked.runs.find((row) => row.runId === staged.id).blocked.reason, '等接口契约')
})

test('t190 projects.list：每条补 tasksCount/blocked（scanRuns 一次）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const staged = await env.runs.launch({ teamId: env.team.id, projectRoot: env.projectRoot, tasks: [{ id: 'T1', title: 'T1' }, { id: 'T2', title: 'T2' }] })
  await env.runs.setBlocked(staged.projectKey, staged.id, { reason: '等待确认', at: new Date().toISOString(), taskId: 'T1' })
  const list = await env.service.projects.list()
  const row = list.find((item) => item.projectKey === staged.projectKey)
  assert.equal(row.tasksCount, 2)
  assert.equal(row.blocked.reason, '等待确认')
  assert.equal(row.teamName, '聚合团队')
})

test('t190 团队/run 缺失：字段给 null/空，不编造也不拖垮列表', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  // 把项目记录的 teamId 改成一个不存在的团队
  const file = join(env.dataDir, 'projects', env.created.projectKey, 'project.json')
  const { readFile } = await import('node:fs/promises')
  const record = JSON.parse(await readFile(file, 'utf8'))
  record.teamId = 't_missing'
  await writeFile(file, JSON.stringify(record, null, 2))
  const detail = await env.service.projects.get({ projectKey: env.created.projectKey })
  assert.equal(detail.members, null, '团队缺失 → null（不编造）'); assert.ok(detail.reasons.some((x) => x.includes('团队不可读')))
  assert.equal(detail.sessionsCount, 0)
  assert.ok(detail.reasons.some((text) => /团队不可读/.test(text)))
  const list = await env.service.projects.list()
  assert.ok(list.some((item) => item.projectKey === env.created.projectKey), '单个项目异常不影响列表')
})
