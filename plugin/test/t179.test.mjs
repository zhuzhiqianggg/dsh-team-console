/**
 * t179：persona schema + 内置角色自动补齐（技能/人格）+ 启动下发。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import { createService } from '../index.js'
import { normalizePersona, PERSONA_DEFAULTS } from '../lib/roles-store.js'
import { loadBuiltinRoles } from '../lib/builtin-roles.js'
import { catalogSkills } from '../lib/skills.js'

const run = promisify(execFile)

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t179-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.10.22-test' })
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
  const team = (await store.create({ displayName: '人格组', members: [{ displayName: '甲', roleId: 'architect' }] })).team
  return { root, dataDir, store, runs, service, team, member: team.members[0], spawned, async cleanup() { await store.close().catch(() => {}); await rm(root, { recursive: true, force: true }) } }
}

test('t179 persona schema：默认、枚举校验、outputFormat 截断、旧角色读取补默认', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  // 默认
  assert.deepEqual(normalizePersona(undefined), PERSONA_DEFAULTS)
  // 非法枚举
  assert.throws(() => normalizePersona({ tone: '暴躁' }), (error) => error.code === 'tc/validation')
  assert.throws(() => normalizePersona({ verification: '极高' }), (error) => error.code === 'tc/validation')
  // 合法 + 截断
  const persona = normalizePersona({ tone: '直接', risk: '激进', autonomy: '高', verification: '强', collaboration: '主导', identity: 'x', outputFormat: 'a'.repeat(260) })
  assert.equal(persona.tone, '直接')
  assert.equal(persona.outputFormat.length, 200)

  const created = await env.service.roles.create({ displayName: '人格角色', prompt: '你是人格角色。', provider: 'skyze', model: 'm', tools: ['read'], persona: { tone: '严谨', risk: '保守' }, enabled: true })
  const roleId = (created.role ?? created).id
  const role = await env.service.roles.get(roleId)
  assert.equal(role.persona.tone, '严谨')
  assert.equal(role.persona.risk, '保守')
  assert.equal(role.persona.autonomy, '中', '缺省字段补默认')

  // 旧角色（architect）读取补默认
  const legacy = await env.service.roles.get('architect')
  assert.deepEqual(legacy.persona, PERSONA_DEFAULTS)
  const list = await env.service.roles.list()
  const items = Array.isArray(list) ? list : list.roles
  assert.ok(items.every((item) => item.persona && typeof item.persona.tone === 'string'))
})

test('t179 enrich 脚本：43 角色补齐且幂等（二次运行零变更）', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tc-t179-enrich-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dir = join(root, 'roles')
  await cp(join(process.cwd(), 'builtin', 'roles'), dir, { recursive: true })
  // 模拟未补齐的旧内置角色：去 persona、清空 skills
  const { readdir } = await import('node:fs/promises')
  const strip = async (target) => {
    const entries = await readdir(target, { withFileTypes: true })
    for (const entry of entries) {
      const path = join(target, entry.name)
      if (entry.isDirectory()) { await strip(path); continue }
      if (!entry.name.endsWith('.json')) continue
      const role = JSON.parse(await readFile(path, 'utf8'))
      delete role.persona
      role.skills = []
      await writeFile(path, JSON.stringify(role, null, 2))
    }
  }
  await strip(dir)
  const script = join(process.cwd(), 'scripts', 'enrich-builtin-roles.mjs')

  const first = await run(process.execPath, [script, '--dir', dir])
  const summary1 = JSON.parse(first.stdout)
  assert.equal(summary1.roles, 43)
  assert.equal(summary1.personaAdded, 43)
  assert.equal(summary1.skillsFilled, 43, '测试夹具把全部 skills 清空，故 43 个都补齐')

  const second = await run(process.execPath, [script, '--dir', dir])
  const summary2 = JSON.parse(second.stdout)
  assert.equal(summary2.personaAdded, 0)
  assert.equal(summary2.personaUpdated, 0)
  assert.equal(summary2.skillsFilled, 0)
  assert.deepEqual(summary2.changed, [], '幂等：二次运行零变更')

  // 落盘后仍可被内置角色校验通过（技能用 catalog 已知 id）
  const catalog = await catalogSkills(join(root, 'no-custom'))
  const loaded = await loadBuiltinRoles(dir, { knownSkills: catalog.items.map((item) => item.id) })
  assert.equal(loaded.roles.size, 43)
  assert.equal(loaded.invalid.length, 0)
  // 抽样：code-reviewer 的 persona 特化
  const reviewer = [...loaded.roles.values()].find((role) => /review/i.test(role.id))
  assert.equal(reviewer.persona.verification, '强')
  assert.equal(reviewer.persona.risk, '保守')
  // 抽样：空 skills 的 media 角色应有 2–5 个真实技能
  const media = [...loaded.roles.values()].find((role) => role.category === 'media' && Array.isArray(role.skills) && role.skills.length > 0)
  assert.ok(media.skills.length >= 2 && media.skills.length <= 5)
})

test('t179 启动下发：run.members[].persona 快照 + systemPrompt 含 persona 摘要', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const created = await env.service.roles.create({
    displayName: '架构人格',
    prompt: '你是架构人格。',
    provider: 'skyze',
    model: 'm',
    tools: ['read'],
    persona: { tone: '直接', risk: '保守', autonomy: '高', verification: '强', collaboration: '主导', identity: '系统架构负责人', outputFormat: '先结论后理由' },
    enabled: true,
  })
  const roleId = (created.role ?? created).id
  await env.store.upsertMember({ teamId: env.team.id, member: { id: env.member.id, displayName: '甲', roleId, roleName: roleId, enabled: true } })
  const staged = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  assert.equal(staged.members[0].persona.tone, '直接')
  assert.equal(staged.members[0].persona.verification, '强')
  await env.runs.approve('p1', staged.id)
  assert.equal(env.spawned.length, 1)
  assert.match(env.spawned[0].prompt, /沟通风格：直接；风险偏好：保守；自主度：高；验证：强；协作：主导/)
  assert.match(env.spawned[0].prompt, /身份：系统架构负责人/)
  assert.match(env.spawned[0].prompt, /输出格式：先结论后理由/)
})