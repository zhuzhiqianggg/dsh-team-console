/**
 * t124：成员页后端——`members.upsert` 扩展字段 + `members.get` 聚合。
 *
 * 覆盖：新字段持久化、改名唯一性、enabled/limits 校验、聚合里的 role/memory/audit/lastRun。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import { createService } from '../index.js'
import { validateMember } from '../lib/validate.js'

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'))

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t124-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.9.7-test' })
  await store.init()
  await mkdir(join(dataDir, 'roles'), { recursive: true })
  const writeRole = async (id, shape) =>
    writeFile(
      join(dataDir, 'roles', `${id}.json`),
      JSON.stringify({ schemaVersion: 1, id, roleName: id, displayName: id, description: '', prompt: '你是助手。', promptSha256: 'x', enabled: true, revision: 1, provider: 'skyze', model: 'role-model', tools: ['read'], skills: [], fallbacks: [], ...shape }, null, 2),
      'utf8',
    )
  await writeRole('architect')
  await writeRole('qa', { model: 'qa-model', tools: ['read', 'grep'], skills: ['qa-skill'] })
  const host = {
    pickParent: () => ({ id: 'root-1' }),
    pickProvider: () => 'spawn',
    findAgent: () => undefined,
    async spawnMember() {
      return { childId: 'sess-1', messageId: 'm', result: new Promise(() => {}), model: null }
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
    team: (await store.create({ displayName: '成员页组', members: [{ displayName: '甲', roleId: 'architect' }] })).team,
    async cleanup() {
      await store.close().catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

test('members.upsert：扩展字段（改名/skills/fallbacks/limits/enabled/notes）落盘并可读回', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const member = env.team.members[0]

  const updated = await env.service.members.upsert({
    teamId: env.team.id,
    member: {
      id: member.id,
      displayName: '甲-改名',
      roleId: 'architect',
      enabled: false,
      skills: ['qa-skill'],
      fallbacks: [{ provider: 'skyze', model: 'glm-5.3', reasoningEffort: 'high' }],
      limits: { maxConcurrent: 2, retry: 3, timeoutSec: 600 },
      notes: '偏好先写测试',
    },
  })
  assert.equal(updated.member.displayName, '甲-改名')
  assert.equal(updated.member.enabled, false)
  assert.deepEqual(updated.member.skills, ['qa-skill'])
  assert.deepEqual(updated.member.fallbacks, [{ provider: 'skyze', model: 'glm-5.3', reasoningEffort: 'high' }])
  assert.deepEqual(updated.member.limits, { maxConcurrent: 2, retry: 3, timeoutSec: 600 })
  assert.equal(updated.member.notes, '偏好先写测试')

  const onDisk = await readJson(join(env.dataDir, 'teams', env.team.id, 'team.json'))
  const stored = onDisk.members.find((item) => item.id === member.id)
  assert.equal(stored.displayName, '甲-改名')
  assert.deepEqual(stored.limits, { maxConcurrent: 2, retry: 3, timeoutSec: 600 })

  // 校验：limits 负数 / skills 非数组 / notes 过长
  await assert.rejects(
    () => env.service.members.upsert({ teamId: env.team.id, member: { id: member.id, displayName: '甲', roleId: 'architect', limits: { maxConcurrent: -1 } } }),
    (error) => error.code === 'tc/validation',
  )
  // skills 超出角色允许集（architect 角色 skills=[] → 不限制，换成 qa 角色验证限制）
  await assert.rejects(
    () =>
      env.service.members.upsert({
        teamId: env.team.id,
        member: { id: member.id, displayName: '甲', roleId: 'qa', skills: ['not-allowed'] },
      }),
    (error) => error.code === 'tc/validation' && error.details.field === 'skills',
  )
  await assert.rejects(
    () => env.service.members.upsert({ teamId: env.team.id, member: { id: member.id, displayName: '甲', roleId: 'architect', skills: 'read' } }),
    (error) => error.code === 'tc/validation',
  )
  await assert.rejects(
    () => env.service.members.upsert({ teamId: env.team.id, member: { id: member.id, displayName: '甲', roleId: 'architect', notes: 'x'.repeat(4001) } }),
    (error) => error.code === 'tc/validation',
  )
})

test('members.get：成员定义 + 角色默认 + 记忆/审计 + 最近 run session', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const member = env.team.members[0]

  // 团队/成员 learnings（真实行数）
  await mkdir(join(env.dataDir, 'teams', env.team.id), { recursive: true })
  await writeFile(join(env.dataDir, 'teams', env.team.id, 'learnings.jsonl'), '{"a":1}\n{"a":2}\n', 'utf8')
  await mkdir(join(env.dataDir, 'members', member.id), { recursive: true })
  await writeFile(join(env.dataDir, 'members', member.id, 'learnings.jsonl'), '{"m":1}\n', 'utf8')

  // 拉一个 run，得到 sessionId
  const staged = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  const running = await env.runs.approve('p1', staged.id)
  const sessionId = running.members[0].sessionId

  const detail = await env.service.members.get({ teamId: env.team.id, memberId: member.id })
  assert.equal(detail.member.memberId, member.id)
  assert.equal(detail.member.roleId, 'architect')
  assert.equal(detail.member.model.source, 'role')
  assert.equal(detail.member.model.model, 'role-model')
  assert.deepEqual(detail.member.tools, ['read'])
  assert.ok(Array.isArray(detail.member.skills))
  assert.ok(Array.isArray(detail.member.fallbacks))
  assert.equal(detail.role.model, 'role-model')
  assert.equal(detail.role.readOnly === true || detail.role.readOnly === false, true)
  assert.equal(detail.memory.project, 2)
  assert.equal(detail.memory.member, 1)
  assert.ok(detail.memory.audit >= 1)
  assert.ok(Array.isArray(detail.audit) && detail.audit.length >= 1)
  assert.equal(detail.lastRun.runId, staged.id)
  assert.equal(detail.lastRun.projectKey, 'p1')
  assert.equal(detail.lastRun.sessionId, sessionId)
  assert.equal(detail.lastRun.state, 'running')

  // 未知成员/团队、缺参
  await assert.rejects(() => env.service.members.get({ teamId: env.team.id, memberId: 'm_none' }), (e) => e.code === 'tc/not-found')
  await assert.rejects(() => env.service.members.get({ teamId: 't_ffffffff', memberId: member.id }), (e) => e.code === 'tc/not-found')
  await assert.rejects(() => env.service.members.get({ teamId: env.team.id }), (e) => e.code === 'tc/validation')
})

test('members.get：无 run/无记忆时 lastRun=null、计数为 0（不编造）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const detail = await env.service.members.get({ teamId: env.team.id, memberId: env.team.members[0].id })
  assert.equal(detail.lastRun, null)
  assert.equal(detail.memory.project, 0)
  assert.equal(detail.memory.member, 0)
  assert.equal(detail.member.notes, '')
})

test('validateMember：新字段可选、幂等去重、limits 非负整数', () => {
  const base = { displayName: 'x', roleId: 'architect' }
  const parsed = validateMember({ ...base, skills: ['a', 'a', 'b'], limits: { maxTurns: 0 } })
  assert.deepEqual(parsed.skills, ['a', 'b'])
  assert.deepEqual(parsed.limits, { maxTurns: 0 })
  assert.equal(parsed.notes, undefined)
  assert.throws(() => validateMember({ ...base, limits: { maxConcurrent: 1.5 } }), /非负整数/)
  assert.throws(() => validateMember({ ...base, fallbacks: [1] }), /对象/)
})
