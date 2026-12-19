/**
 * t176：DSH skills 目录/导入 + 角色配置完整化 + 启动下发。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import { createService } from '../index.js'
import { catalogSkills, parseFrontmatter } from '../lib/skills.js'

function skillMd(name, description, whenToUse = '') {
  return `---\nname: ${name}\ndescription: ${description}\nwhenToUse: ${whenToUse}\n---\n\n正文忽略。\n`
}

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t176-'))
  const dataDir = join(root, 'team-console')
  const home = join(root, 'dsh-home')
  await mkdir(join(home, 'skills', 'alpha-skill'), { recursive: true })
  await writeFile(join(home, 'skills', 'alpha-skill', 'SKILL.md'), skillMd('alpha-skill', '甲技能描述', '需要甲时'))
  await mkdir(join(home, 'skills', 'broken-skill'), { recursive: true })
  await writeFile(join(home, 'skills', 'broken-skill', 'SKILL.md'), '没有 frontmatter')
  await mkdir(join(dataDir, 'roles'), { recursive: true })
  await writeFile(
    join(dataDir, 'roles', 'architect.json'),
    JSON.stringify({ schemaVersion: 1, id: 'architect', roleName: 'architect', displayName: 'architect', description: '', prompt: '你是架构师。', promptSha256: 'x', provider: 'skyze', model: 'm', tools: ['read'], skills: [], enabled: true, revision: 1 }),
  )
  process.env.DSH_HOME = home
  const store = new TeamConsoleStore({ dataDir, version: '0.10.17-test' })
  await store.init()
  const spawned = []
  const host = {
    pickParent: () => ({ id: 'root-1' }),
    pickProvider: () => 'spawn',
    findAgent: (id) => (id === 'root-1' ? { id: 'root-1' } : undefined),
    async spawnMember(input) {
      spawned.push({ childId: `sess-${spawned.length + 1}`, prompt: input.prompt, label: input.label })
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
  const team = (await store.create({ displayName: '技能组', members: [{ displayName: '甲', roleId: 'architect' }] })).team
  return {
    root, dataDir, home, store, runs, service, team, member: team.members[0], spawned,
    async cleanup() { delete process.env.DSH_HOME; await store.close().catch(() => {}); await rm(root, { recursive: true, force: true }) },
  }
}

test('t176 frontmatter 解析：key:value、引号、缺 frontmatter', () => {
  assert.deepEqual(parseFrontmatter('---\nname: x\ndescription: "带 空格"\n---\nbody').data, { name: 'x', description: '带 空格' })
  assert.equal(parseFrontmatter('no fm').ok, false)
})

test('t176 skills catalog：DSH 只读 + 自定义 + 非法隔离', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const catalog = await env.service.roles.skills.catalog()
  assert.equal(catalog.unsupported, false)
  const alpha = catalog.items.find((item) => item.id === 'alpha-skill')
  assert.ok(alpha, 'DSH 技能应被列出')
  assert.equal(alpha.source, 'dsh')
  assert.equal(alpha.description, '甲技能描述')
  assert.equal(alpha.whenToUse, '需要甲时')
  assert.ok(catalog.invalid.some((item) => item.id === 'broken-skill'))

  // import → custom
  const imported = await env.service.roles.skills.import({ path: join(env.home, 'skills', 'alpha-skill') })
  assert.equal(imported.source, 'custom')
  assert.equal(imported.id, 'alpha-skill')
  const catalog2 = await env.service.roles.skills.catalog()
  assert.ok(catalog2.items.some((item) => item.id === 'alpha-skill' && item.source === 'custom'))
  // 冲突加 -2
  const second = await env.service.roles.skills.import({ path: join(env.home, 'skills', 'alpha-skill', 'SKILL.md') })
  assert.equal(second.id, 'alpha-skill-2')

  // 删除 custom 可，DSH 内置 forbidden，缺失 not-found
  const deleted = await env.service.roles.skills.delete({ id: 'alpha-skill-2' })
  assert.equal(deleted.deleted, true)
  // 纯 DSH 内置（无 custom 副本）不可删
  await mkdir(join(env.home, 'skills', 'beta-skill'), { recursive: true })
  await writeFile(join(env.home, 'skills', 'beta-skill', 'SKILL.md'), skillMd('beta-skill', '乙技能'))
  await assert.rejects(() => env.service.roles.skills.delete({ id: 'beta-skill' }), (error) => error.code === 'tc/forbidden')
  // 删除后 custom 没了，但 DSH 内置同名仍存在 → 应仍视为 dsh 只读；换一个纯自定义 id 测 not-found
  await assert.rejects(() => env.service.roles.skills.delete({ id: 'nope-skill' }), (error) => error.code === 'tc/not-found')
  await assert.rejects(() => env.service.roles.skills.import({ path: join(env.root, 'missing') }), (error) => error.code === 'tc/validation')
})

test('t176 角色 schema：新字段持久化、校验、旧角色补默认', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const created = await env.service.roles.create({
    displayName: '技能架构师',
    description: '带技能',
    prompt: '你是架构师。',
    provider: 'skyze',
    model: 'm',
    tools: ['read'],
    skills: ['alpha-skill'],
    memory: 'off',
    maxTurns: 12,
    fallbackModels: ['glm-5.3'],
    enabled: true,
  })
  const role = await env.service.roles.get((created.role ?? created).id)
  assert.deepEqual(role.skills, ['alpha-skill'])
  assert.equal(role.memory, 'off')
  assert.equal(role.maxTurns, 12)
  assert.deepEqual(role.fallbackModels, ['glm-5.3'])

  await assert.rejects(
    () => env.service.roles.create({ displayName: 'x', prompt: 'y', provider: 'p', model: 'm', tools: ['read'], skills: ['no-such-skill'], enabled: true }),
    (error) => error.code === 'tc/validation',
  )
  await assert.rejects(
    () => env.service.roles.create({ displayName: 'x', prompt: 'y', provider: 'p', model: 'm', tools: ['read'], maxTurns: 999, enabled: true }),
    (error) => error.code === 'tc/validation',
  )
  // 旧角色（architect）读取补默认
  const legacy = await env.service.roles.get('architect')
  assert.equal(legacy.memory, 'project')
  assert.equal(legacy.maxTurns, null)
  assert.deepEqual(legacy.fallbackModels, [])
})

test('t176 下发：run.members[].skills 快照 + 成员提示词含「可用技能」', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const role = await env.service.roles.create({ displayName: '技能角色', prompt: '你是技能角色。', provider: 'skyze', model: 'm', tools: ['read'], skills: ['alpha-skill'], enabled: true })
  const roleId = (role.role ?? role).id
  await env.store.upsertMember({ teamId: env.team.id, member: { id: env.member.id, displayName: '甲', roleId, roleName: roleId, enabled: true } })
  const staged = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  assert.deepEqual(staged.members[0].skills, ['alpha-skill'], 'run.members 快照应带 skills')
  await env.runs.approve('p1', staged.id)
  assert.equal(env.spawned.length, 1)
  assert.match(env.spawned[0].prompt, /可用技能：alpha-skill — 甲技能描述/)
})
