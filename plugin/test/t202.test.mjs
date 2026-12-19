/**
 * t202：角色 → 团队（fromRole）+ 团队模板列表。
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
  const root = await mkdtemp(join(tmpdir(), 'tc-t202-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.10.35-test' })
  await store.init()
  await mkdir(join(dataDir, 'roles'), { recursive: true })
  await writeFile(
    join(dataDir, 'roles', 'architect.json'),
    JSON.stringify({ schemaVersion: 1, id: 'architect', roleName: 'architect', displayName: '架构师模板', description: '系统设计负责人', prompt: '你是架构师（模板）。', promptSha256: 'x', provider: 'skyze', model: 'deepseek-v4.1-flash-1017', reasoningEffort: 'high', tools: ['read', 'grep'], skills: [], enabled: true, revision: 1, category: 'software', persona: { tone: '严谨', risk: '保守', autonomy: '高', verification: '强', collaboration: '协作', identity: '', outputFormat: '' } }),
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
  return {
    root,
    dataDir,
    store,
    runs,
    service,
    async cleanup() {
      await store.close().catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

test('t202 teams.create({fromRole})：生成团队 + 1 成员（profile 快照/leader/sharedPrompt）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const created = await env.service.teams.create({ fromRole: 'architect' })
  const team = created.team
  assert.equal(team.displayName, '架构师模板')
  assert.equal(team.members.length, 1)
  const member = team.members[0]
  assert.equal(member.displayName, '架构师模板')
  assert.equal(member.roleId, 'architect')
  assert.equal(team.leaderId, member.id, 'leader = 唯一成员')
  assert.equal(team.sharedPrompt, '系统设计负责人', 'sharedPrompt = 角色 description')
  assert.equal(member.profile.prompt, '你是架构师（模板）。')
  assert.equal(member.profile.model.provider, 'skyze')
  assert.deepEqual(member.profile.tools, ['read', 'grep'])
  assert.equal(member.profile.persona.risk, '保守')

  // 自定义 displayName
  const renamed = await env.service.teams.create({ fromRole: 'architect', displayName: '我的架构团队' })
  assert.equal(renamed.team.displayName, '我的架构团队')

  // 角色不存在
  await assert.rejects(() => env.service.teams.create({ fromRole: 'no-such-role' }), (error) => error.code === 'tc/role-not-found')
})

test('t202 teams.templates：内置 + 用户角色，字段与排序（不含 prompt）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const templates = await env.service.teams.templates()
  assert.ok(templates.total >= 1)
  const userTemplate = templates.items.find((item) => item.roleId === 'architect')
  assert.ok(userTemplate, '用户角色应出现')
  assert.equal(userTemplate.source, 'user')
  assert.equal(userTemplate.category, 'software')
  assert.equal(userTemplate.toolCount, 2)
  assert.equal(userTemplate.skillCount, 0)
  assert.equal(userTemplate.description, '系统设计负责人')
  assert.equal('prompt' in userTemplate, false, '模板列表不含 prompt 正文')

  // 内置角色也在（plugin/builtin/roles，source=builtin）
  const builtin = templates.items.find((item) => item.source === 'builtin')
  assert.ok(builtin, '内置角色模板应出现')
  assert.ok(typeof builtin.displayName === 'string' && builtin.displayName.length > 0)
  // 按分类排序（localeCompare，与实现一致）
  const categories = templates.items.map((item) => item.category ?? '')
  assert.deepEqual([...categories].sort((a, b) => String(a).localeCompare(String(b))), categories)
})

test('t202 保留 fromTemplate（团队模板复制）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const team = (await env.service.teams.create({ fromRole: 'architect' })).team
  const copied = await env.service.teams.create({ fromTemplate: team.id, displayName: '复制组' })
  assert.equal(copied.team.displayName, '复制组')
  assert.equal(copied.team.members.length, 1)
  assert.notEqual(copied.team.members[0].id, team.members[0].id)
  assert.equal(copied.team.members[0].profile.prompt, '你是架构师（模板）。')
  assert.equal(copied.team.sharedPrompt, '系统设计负责人')
})
