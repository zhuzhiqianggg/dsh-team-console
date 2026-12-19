/**
 * t198：成员 profile（自带能力）——创建/更新/技能校验/旧成员回退/launch 用 profile。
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
  const root = await mkdtemp(join(tmpdir(), 'tc-t198-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.10.28-test' })
  await store.init()
  await mkdir(join(dataDir, 'roles'), { recursive: true })
  await writeFile(
    join(dataDir, 'roles', 'architect.json'),
    JSON.stringify({ schemaVersion: 1, id: 'architect', roleName: 'architect', displayName: 'architect', description: '角色描述', prompt: '你是架构师（角色模板）。', promptSha256: 'x', provider: 'role-provider', model: 'role-model', tools: ['read'], skills: [], enabled: true, revision: 1, persona: { tone: '严谨', risk: '平衡', autonomy: '中', verification: '强', collaboration: '协作', identity: '', outputFormat: '' } }),
  )
  const spawned = []
  const host = {
    pickParent: () => ({ id: 'root-1' }),
    pickProvider: () => 'spawn',
    findAgent: (id) => (id === 'root-1' ? { id: 'root-1' } : undefined),
    async spawnMember(input) {
      spawned.push({ childId: `sess-${spawned.length + 1}`, prompt: input.prompt, agentOptions: input.agentOptions })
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
  const team = (await store.create({ displayName: 'Profile 团队', members: [{ displayName: '甲', roleId: 'architect' }] })).team
  return { root, dataDir, store, runs, service, team, member: team.members[0], spawned, async cleanup() { await store.close().catch(() => {}); await rm(root, { recursive: true, force: true }) } }
}

test('t198 创建：仅 roleId → 创建时快照角色为 profile（roleId 仅作来源）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const created = await env.service.members.upsert({ teamId: env.team.id, member: { displayName: '乙', roleId: 'architect', enabled: true } })
  const member = (created.member ?? created).profile !== undefined ? created.member : created.member
  const profile = member.profile
  assert.ok(profile, '创建时应快照 profile')
  assert.match(profile.prompt, /角色模板/)
  assert.equal(profile.model.provider, 'role-provider')
  assert.deepEqual(profile.skills, [])
  assert.equal(profile.persona.tone, '严谨')

  // 再次 upsert 不传 profile → 不覆盖
  const updated = await env.service.members.upsert({ teamId: env.team.id, member: { ...member, displayName: '乙改' } })
  const updatedMember = updated.member ?? updated
  assert.equal(updatedMember.profile.prompt, profile.prompt)
  assert.equal(updatedMember.displayName, '乙改')
})

test('t198 profile 自带：无需 roleId，技能校验；members.get 返回 profile', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const created = await env.service.members.upsert({
    teamId: env.team.id,
    member: {
      displayName: '丙',
      enabled: true,
      profile: {
        prompt: '你是自带提示词的成员。',
        model: { provider: 'own-provider', model: 'own-model', reasoningEffort: 'high' },
        tools: ['read', 'grep'],
        skills: ['change-plan'],
        persona: { tone: '直接', risk: '保守' },
      },
    },
  })
  const member = created.member ?? created
  assert.equal(member.roleId, null, 'profile 模式下 roleId 可为空')
  assert.equal(member.profile.prompt, '你是自带提示词的成员。')
  assert.deepEqual(member.profile.skills, ['change-plan'])

  const detail = await env.service.members.get({ teamId: env.team.id, memberId: member.id })
  assert.equal(detail.member.profile.prompt, '你是自带提示词的成员。')
  assert.equal(detail.member.profile.persona.tone, '直接')

  await assert.rejects(
    () => env.service.members.upsert({ teamId: env.team.id, member: { displayName: '丁', enabled: true, profile: { prompt: 'x', skills: ['no-such-skill'] } } }),
    (error) => error.code === 'tc/validation',
  )
  await assert.rejects(
    () => env.service.members.upsert({ teamId: env.team.id, member: { displayName: '戊', enabled: true, profile: { prompt: '   ' } } }),
    (error) => error.code === 'tc/validation',
  )
})

test('t198 旧成员无 profile：读取时由角色生成只读 profile（不写盘）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const detail = await env.service.members.get({ teamId: env.team.id, memberId: env.member.id })
  assert.ok(detail.member.profile, '旧成员应有只读 profile')
  assert.equal(detail.member.profile.fromRole, true)
  assert.match(detail.member.profile.prompt, /角色模板/)
  const list = await env.service.members.list({ teamId: env.team.id })
  const row = list.members.find((item) => item.id === env.member.id)
  assert.ok(row.profile, 'list 也返回 profile')
  // 不写盘：team.json 里没有 profile 字段
  const { readFile } = await import('node:fs/promises')
  const teamFile = JSON.parse(await readFile(join(env.dataDir, 'teams', env.team.id, 'team.json'), 'utf8'))
  assert.equal(teamFile.members[0].profile, undefined, '读取回退不得写盘')
})

test('t198 launch 用 profile 而非角色：模型/技能/人格快照与提示词来源', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  await env.service.members.upsert({
    teamId: env.team.id,
    member: {
      id: env.member.id,
      displayName: '甲',
      roleId: 'architect',
      enabled: true,
      profile: {
        prompt: '我是 profile 提示词（不是角色模板）。',
        model: { provider: 'own-provider', model: 'own-model' },
        tools: ['read'],
        skills: [],
        persona: { tone: '简洁', risk: '激进', autonomy: '高', verification: '弱', collaboration: '主导' },
      },
    },
  })
  const staged = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  const spec = staged.members[0]
  assert.equal(spec.profileModel.provider, 'own-provider', '路由用 profile.model')
  assert.equal(spec.persona.tone, '简洁', '快照用 profile.persona')
  await env.runs.approve('p1', staged.id)
  assert.equal(env.spawned.length, 1)
  assert.equal(env.spawned[0].agentOptions.provider, 'own-provider', 'spawn 路由用 profile.model')
})