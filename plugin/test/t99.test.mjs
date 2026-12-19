/**
 * t99：成员契约——`model` 恒为对象（未覆盖回填角色模型），tools/writeScopes/skills 恒为数组。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { createService } from '../index.js'
import { normalizeMember } from '../lib/member-contract.js'

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t99-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.9.3-test' })
  await store.init()
  const service = createService(store, {
    defaultDataDir: dataDir,
    runsFor: () => null,
    rolesSource: join(root, 'roles.json'),
    selfTest: null,
  })
  return {
    root,
    dataDir,
    store,
    service,
    async writeRole(id, shape) {
      await mkdir(join(dataDir, 'roles'), { recursive: true })
      await writeFile(
        join(dataDir, 'roles', `${id}.json`),
        JSON.stringify({ schemaVersion: 1, id, roleName: id, displayName: id, description: '', prompt: '你是助手。', promptSha256: 'x', enabled: true, revision: 1, ...shape }, null, 2),
        'utf8',
      )
    },
    async cleanup() {
      await store.close().catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

test('teams.get：成员无 model → 回填角色模型，source=role；tools/writeScopes/skills 是数组', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  await env.writeRole('architect', { provider: 'skyze', model: 'deepseek-v4.1-flash-1017', reasoningEffort: 'high', tools: ['read', 'grep'], skills: ['dsh-doc'] })

  const created = await env.store.create({ displayName: '模型契约组', members: [{ displayName: 'arch', roleId: 'architect' }] })
  const { team } = await env.service.teams.get(created.team.id)
  const member = team.members[0]
  assert.equal(typeof member.model, 'object')
  assert.deepEqual(member.model, {
    provider: 'skyze',
    model: 'deepseek-v4.1-flash-1017',
    reasoningEffort: 'high',
    source: 'role',
  })
  assert.ok(Array.isArray(member.tools) && member.tools.length > 0, 'tools 应回填角色工具')
  assert.ok(Array.isArray(member.writeScopes) && member.writeScopes.length === 0)
  assert.deepEqual(member.skills, ['dsh-doc'])
})

test('members.upsert / teams.list 同样返回对象 model；成员覆盖时 source=member', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  await env.writeRole('architect', { provider: 'skyze', model: 'base-model', tools: ['read'] })

  const created = await env.store.create({ displayName: '覆盖组', members: [{ displayName: 'arch', roleId: 'architect' }] })
  const upserted = await env.service.members.upsert({
    teamId: created.team.id,
    member: { id: created.team.members[0].id, displayName: 'arch', roleId: 'architect', overrides: { model: { provider: 'skyze', model: 'glm-5.3' } } },
  })
  assert.equal(upserted.member.model.source, 'member')
  assert.equal(upserted.member.model.model, 'glm-5.3')

  const listed = await env.service.teams.list()
  const summary = listed.teams.find((team) => team.id === created.team.id)
  assert.ok(summary !== undefined)
  // 列表摘要不含 members 时保持原样；含 members 时也必须规范化
  if (Array.isArray(summary.members)) {
    for (const member of summary.members) assert.equal(typeof member.model, 'object')
  }
})

test('角色也没有模型 → source=unset 且不抛；缺字段仍返回数组', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  await env.writeRole('bare', {})

  const created = await env.store.create({ displayName: '无模型组', members: [{ displayName: 'bare', roleId: 'bare' }] })
  const { team } = await env.service.teams.get(created.team.id)
  const member = team.members[0]
  assert.deepEqual(member.model, { provider: null, model: null, reasoningEffort: null, source: 'unset' })
  assert.deepEqual(member.tools, [])
  assert.deepEqual(member.writeScopes, [])
  assert.deepEqual(member.skills, [])
})

test('normalizeMember 是纯函数，且 tools 优先级 ext > overrides.allow > role', () => {
  const role = { provider: 'p', model: 'm', tools: ['read'], skills: ['s'] }
  const input = { id: 'm1', displayName: 'x', roleId: 'r' }
  const out = normalizeMember(input, role)
  assert.equal(out.model.source, 'role')
  assert.deepEqual(input.model, undefined, '不得修改入参')

  const narrowed = normalizeMember({ id: 'm2', displayName: 'y', roleId: 'r', ext: { tools: ['read'] } }, role)
  assert.deepEqual(narrowed.tools, ['read'])

  const override = normalizeMember({ id: 'm3', displayName: 'z', roleId: 'r', overrides: { tools: { allow: ['grep'] } } }, role)
  assert.deepEqual(override.tools, ['grep'])
})
