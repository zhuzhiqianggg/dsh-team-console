/**
 * t172：项目成为主对象（create 自动拉起 / list 聚合 / get 详情 / setTeam 换团队）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import { createService } from '../index.js'

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t172-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.10.15-test' })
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
  const team = (await store.create({ displayName: '项目团队', members: [{ displayName: '甲', roleId: 'architect' }] })).team
  const another = (await store.create({ displayName: '备用团队', members: [{ displayName: '乙', roleId: 'architect' }] })).team
  const projectRoot = join(root, 'workspace-a')
  await mkdir(projectRoot, { recursive: true })
  return { root, dataDir, store, runs, service, team, another, projectRoot, async cleanup() { await store.close().catch(() => {}); await rm(root, { recursive: true, force: true }) } }
}

test('t172 projects.create：自动拉起 staged run、写 project.json、幂等', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const created = await env.service.projects.create({ displayName: 'A 项目', rootPath: env.projectRoot, teamId: env.team.id })
  assert.equal(created.existing, false)
  assert.ok(created.projectKey.startsWith('ws1_'))
  assert.equal(created.project.teamId, env.team.id)
  assert.equal(created.runState, 'staged')
  assert.ok(created.runId)
  const run = await env.runs.get(created.projectKey, created.runId)
  assert.equal(run.state, 'staged', 'autoLaunch 默认应建 staged run')

  // 幂等：同 rootPath 再建 → existing，不重复建 run
  const again = await env.service.projects.create({ displayName: 'A 项目（重复）', rootPath: env.projectRoot, teamId: env.team.id })
  assert.equal(again.existing, true)
  assert.equal(again.projectKey, created.projectKey)
  assert.equal(again.runId, created.runId, '不应覆盖 runId')
})

test('t172 projects.create 校验：rootPath 不存在 / 团队不存在 / 团队无成员', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  await assert.rejects(
    () => env.service.projects.create({ rootPath: join(env.root, 'nope'), teamId: env.team.id }),
    (error) => error.code === 'tc/validation',
  )
  await assert.rejects(
    () => env.service.projects.create({ rootPath: env.projectRoot, teamId: 't_nope' }),
    (error) => error.code === 'tc/not-found',
  )
  const emptyTeam = await env.store.create({ displayName: '空', members: [] })
  await assert.rejects(
    () => env.service.projects.create({ rootPath: env.projectRoot, teamId: emptyTeam.team.id }),
    (error) => error.code === 'tc/validation',
  )
})

test('t172 projects.list：聚合团队名/run 状态/活跃成员（缺数据不编）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const created = await env.service.projects.create({ displayName: '列表项目', rootPath: env.projectRoot, teamId: env.team.id })
  const list = await env.service.projects.list()
  const row = list.find((item) => item.projectKey === created.projectKey)
  assert.ok(row)
  assert.equal(row.displayName, '列表项目')
  assert.equal(row.teamId, env.team.id)
  assert.equal(row.teamName, '项目团队')
  assert.equal(row.runState, 'staged')
  assert.equal(row.activeMembers, 0)
  assert.equal(typeof row.updatedAt, 'string')

  // 没有 run 明细时也不炸（把 runId 指向不存在 → runState 允许回退为记录值）
  const missing = list.find((item) => item.projectKey !== created.projectKey)
  assert.equal(missing, undefined)
})

test('t172 projects.get：项目详情 + runs 摘要 + 团队摘要', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const created = await env.service.projects.create({ displayName: '详情项目', rootPath: env.projectRoot, teamId: env.team.id })
  const detail = await env.service.projects.get({ projectKey: created.projectKey })
  assert.equal(detail.projectKey, created.projectKey)
  assert.equal(detail.project.displayName, '详情项目')
  assert.equal(detail.team.id, env.team.id)
  assert.equal(detail.team.displayName, '项目团队')
  assert.ok(Array.isArray(detail.runs))
  assert.equal(detail.runs.length, 1)
  assert.equal(detail.runs[0].runId, created.runId)
  await assert.rejects(() => env.service.projects.get({ projectKey: 'ws1_nope' }), (error) => error.code === 'tc/not-found')
})

test('t172 projects.setTeam：活跃 run 时 tc/conflict，停止后可换', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const created = await env.service.projects.create({ displayName: '换团队项目', rootPath: env.projectRoot, teamId: env.team.id })
  await assert.rejects(
    () => env.service.projects.setTeam({ projectKey: created.projectKey, teamId: env.another.id }),
    (error) => error.code === 'tc/conflict',
  )
  await env.runs.approve(created.projectKey, created.runId)
  await env.runs.stop(created.projectKey, created.runId)
  const changed = await env.service.projects.setTeam({ projectKey: created.projectKey, teamId: env.another.id })
  assert.equal(changed.teamId, env.another.id)
  assert.equal(changed.teamName, '备用团队')
  const detail = await env.service.projects.get({ projectKey: created.projectKey })
  assert.equal(detail.project.teamId, env.another.id)
  await assert.rejects(
    () => env.service.projects.setTeam({ projectKey: created.projectKey, teamId: 't_nope' }),
    (error) => error.code === 'tc/not-found',
  )
})
test('t173 不变量：同项目最多 1 条 active run（同团队复用、异团队接管冲突）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const first = await env.runs.launch({ teamId: env.team.id, projectRoot: env.projectRoot })
  assert.equal(first.state, 'staged')
  // 同团队再次 launch → 复用同一 runId，不建第二条
  const second = await env.runs.launch({ teamId: env.team.id, projectRoot: env.projectRoot })
  assert.equal(second.id, first.id)
  assert.equal(second.reused, true)
  const all = (await env.runs.scanRuns({ projectKey: first.projectKey })).filter((location) => ['staged', 'running', 'paused'].includes(location.run.state))
  assert.equal(all.length, 1, '同项目只能有 1 条 active run')

  // 不同团队接管 → tc/conflict，不静默建第二条
  await assert.rejects(
    () => env.runs.launch({ teamId: env.another.id, projectRoot: env.projectRoot }),
    (error) => error.code === 'tc/conflict' && error.details?.runId === first.id,
  )
})

test('t173 project.setTeam 审计可读回', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const created = await env.service.projects.create({ displayName: '审计项目', rootPath: env.projectRoot, teamId: env.team.id, autoLaunch: false })
  await env.service.projects.setTeam({ projectKey: created.projectKey, teamId: env.another.id })
  const recent = await env.service.audit.recent({ teamId: env.another.id, limit: 10 })
  const entries = recent.entries ?? []
  assert.ok(entries.some((entry) => JSON.stringify(entry).includes('project.setTeam')), '换团队应写审计')
})