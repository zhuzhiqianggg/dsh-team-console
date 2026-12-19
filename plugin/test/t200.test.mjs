/**
 * t200：团队公共配置（leader/sharedPrompt/sharedNotes）+ 模板复制 + 启动快照。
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
  const root = await mkdtemp(join(tmpdir(), 'tc-t200-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.10.29-test' })
  await store.init()
  await mkdir(join(dataDir, 'roles'), { recursive: true })
  await writeFile(
    join(dataDir, 'roles', 'architect.json'),
    JSON.stringify({ schemaVersion: 1, id: 'architect', roleName: 'architect', displayName: 'architect', description: '', prompt: '你是架构师。', promptSha256: 'x', provider: 'skyze', model: 'm', tools: ['read'], skills: [], enabled: true, revision: 1 }),
  )
  const spawned = []
  const host = {
    pickParent: () => ({ id: 'root-1' }),
    pickProvider: () => 'spawn',
    findAgent: (id) => (id === 'root-1' ? { id: 'root-1' } : undefined),
    async spawnMember(input) {
      spawned.push({ childId: `sess-${spawned.length + 1}`, prompt: input.prompt })
      return { childId: `sess-${spawned.length}`, messageId: 'm', result: new Promise(() => {}), model: null }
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
  return {
    root,
    dataDir,
    store,
    runs,
    service,
    spawned,
    async cleanup() {
      await store.close().catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

test('t200 团队扩展：leaderId/sharedPrompt/sharedNotes 校验与默认', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const created = await env.service.teams.create({
    displayName: '公共组',
    sharedPrompt: '所有成员先读 docs/README。',
    sharedNotes: '周五发版。',
    members: [{ displayName: '甲', roleId: 'architect' }, { displayName: '乙', roleId: 'architect' }],
  })
  const team = created.team
  assert.equal(team.leaderId, team.members[0].id, '缺省 leader=第一个成员')
  assert.equal(team.sharedPrompt, '所有成员先读 docs/README。')
  assert.equal(team.sharedNotes, '周五发版。')

  // leader 必须在本团队
  await assert.rejects(
    () => env.service.teams.create({ displayName: '坏组', leaderId: 'm_nope', members: [{ displayName: '甲', roleId: 'architect' }] }),
    (error) => error.code === 'tc/validation',
  )
  // 超长 sharedPrompt 拒绝
  await assert.rejects(
    () => env.service.teams.create({ displayName: '长组', sharedPrompt: 'x'.repeat(4001), members: [{ displayName: '甲', roleId: 'architect' }] }),
    (error) => error.code === 'tc/validation',
  )
  // 旧团队读取补默认
  const legacy = await env.store.create({ displayName: '旧组', members: [{ displayName: '丙', roleId: 'architect' }] })
  const listed = await env.service.teams.get(legacy.team.id)
  assert.equal(listed.team.sharedPrompt, '')
  assert.equal(listed.team.sharedNotes, '')
  assert.equal(listed.team.leaderId, legacy.team.members[0].id)
})

test('t200 launch：systemPrompt 追加团队公共上下文 + run.teamSharedPrompt + members[].isLeader', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const created = await env.service.teams.create({
    displayName: '快照组',
    sharedPrompt: '团队约定：先写测试再改代码。',
    members: [{ displayName: '甲', roleId: 'architect' }, { displayName: '乙', roleId: 'architect' }],
  })
  const team = created.team
  const staged = await env.runs.launch({ teamId: team.id, projectKey: 'p1' })
  assert.equal(staged.teamSharedPrompt, '团队约定：先写测试再改代码。')
  assert.equal(staged.members[0].isLeader, true)
  assert.equal(staged.members[1].isLeader, false)
  await env.runs.approve('p1', staged.id)
  assert.equal(env.spawned.length, 2)
  assert.match(env.spawned[0].prompt, /【团队公共上下文】/)
  assert.match(env.spawned[0].prompt, /先写测试再改代码/)
})

test('t200 teams.create({fromTemplate})：复制成员/profile/共享上下文，成员 id 重生成', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const template = (await env.service.teams.create({
    displayName: '模板组',
    sharedPrompt: '模板上下文',
    sharedNotes: '模板备注',
    members: [
      { displayName: '甲', roleId: 'architect', profile: { prompt: '自带提示词甲', skills: [], tools: ['read'] } },
      { displayName: '乙', roleId: 'architect' },
    ],
  })).team
  const copied = await env.service.teams.create({ fromTemplate: template.id, displayName: '新组' })
  const team = copied.team
  assert.equal(team.displayName, '新组')
  assert.equal(team.sharedPrompt, '模板上下文')
  assert.equal(team.sharedNotes, '模板备注')
  assert.equal(team.members.length, 2)
  assert.notEqual(team.members[0].id, template.members[0].id)
  assert.equal(team.members[0].profile.prompt, '自带提示词甲', 'profile 应复制')
  assert.equal(team.leaderId, team.members[0].id)
})

test('t200 teams.list：memberCount/leaderName/projectCount', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const created = await env.service.teams.create({ displayName: '计数组', members: [{ displayName: '甲', roleId: 'architect' }] })
  const team = created.team
  const projectRoot = join(env.root, 'ws')
  await mkdir(projectRoot, { recursive: true })
  await env.service.projects.create({ displayName: '计数项目', rootPath: projectRoot, teamId: team.id, autoLaunch: false })
  await env.runs.launch({ teamId: team.id, projectKey: 'p1' })
  const list = await env.service.teams.list()
  const row = list.teams.find((item) => item.id === team.id)
  assert.equal(row.memberCount, 1)
  assert.equal(row.leaderName, '甲')
  assert.ok(row.projectCount >= 1, `projectCount=${row.projectCount}`)
})
test('t200 teams.update：leader 校验 + sharedPrompt 更新 + sharedPromptLength', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const created = await env.service.teams.create({ displayName: '更新组', members: [{ displayName: '甲', roleId: 'architect' }, { displayName: '乙', roleId: 'architect' }] })
  const team = created.team
  const [first, second] = team.members

  // 换 leader 到第二个成员
  const updated = await env.service.teams.update(team.id, { leaderId: second.id, sharedPrompt: '新公共上下文' })
  const updatedTeam = (await env.service.teams.get(team.id)).team
  assert.equal(updatedTeam.leaderId, second.id)
  assert.equal(updatedTeam.sharedPrompt, '新公共上下文')

  // leader 不在团队 → tc/validation
  await assert.rejects(
    () => env.service.teams.update(team.id, { leaderId: 'm_nope' }),
    (error) => error.code === 'tc/validation',
  )
  // sharedPrompt 超长 → tc/validation
  await assert.rejects(
    () => env.service.teams.update(team.id, { sharedPrompt: 'x'.repeat(4001) }),
    (error) => error.code === 'tc/validation',
  )
  const list = await env.service.teams.list()
  const row = list.teams.find((item) => item.id === team.id)
  assert.equal(row.sharedPromptLength, '新公共上下文'.length)
  assert.equal(row.leaderName, '乙')
})