/**
 * t156：入参归一化——对象 / 字符串 / 位置参数 / 数组 四种形式，错误码不变。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import { createService } from '../index.js'
import { normalizeArgs } from '../lib/args-normalize.js'

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t156-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.10.8-test' })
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
    async spawnMember() {
      return { childId: 'sess-1', messageId: 'm', result: new Promise(() => {}), model: null }
    },
    interrupt: () => {},
    wakeMember: async () => {},
    unfinishedTasks: async () => ({}),
    createTaskFor: async () => ({ id: 't', revision: 1 }),
    deliverToMember: async () => {},
    deliverToRoot: async () => ({ channel: 'followup' }),
    async sendToSession() {
      return 'mid'
    },
    async startMemberSession(input) {
      return { sessionId: input.sessionKey, messageId: 'm', result: new Promise(() => {}) }
    },
  }
  const runs = new RunManager({ store, host })
  const service = createService(store, { defaultDataDir: dataDir, runsFor: () => runs, rolesSource: join(root, 'roles.json'), selfTest: null })
  const team = (await store.create({ displayName: '归一组', members: [{ displayName: '甲', roleId: 'architect' }] })).team
  const staged = await runs.launch({ teamId: team.id, projectKey: 'p1' })
  return { root, dataDir, store, runs, service, team, member: team.members[0], staged, async cleanup() { await store.close().catch(() => {}); await rm(root, { recursive: true, force: true }) } }
}

test('t156 对象 / 字符串 / 位置 / 数组 四种形式归一', () => {
  // 对象
  assert.deepEqual(normalizeArgs('members.get', { teamId: 't', memberId: 'm' }), { teamId: 't', memberId: 'm' })
  // 单字符串（主键）
  assert.deepEqual(normalizeArgs('members.get', 'm1'), { memberId: 'm1' })
  // 位置参数
  assert.deepEqual(normalizeArgs('runs.get', 'p1', 'r1'), { projectKey: 'p1', runId: 'r1' })
  assert.deepEqual(normalizeArgs('members.chat', 't1', 'm1', '你好'), { teamId: 't1', memberId: 'm1', text: '你好' })
  assert.deepEqual(normalizeArgs('memory.list', 'member', { teamId: 't' }), { scope: 'member', teamId: 't' })
  assert.deepEqual(normalizeArgs('memory.delete', 'member', 'mem_1'), { scope: 'member', id: 'mem_1' })
  // 混用：字符串 + 对象
  assert.deepEqual(normalizeArgs('runs.sendMessage', 'r1', { text: 'hi' }), { runId: 'r1', text: 'hi' })
  // 数组形式
  assert.deepEqual(normalizeArgs('roles.install', ['a', 'b']), { roleIds: ['a', 'b'] })
  assert.deepEqual(normalizeArgs('runs.get', ['p1', 'r1']), { projectKey: 'p1', runId: 'r1' })
  // 别名
  assert.equal(normalizeArgs('runs.sendMessage', { runId: 'r', message: '用 message' }).text, '用 message')
  assert.equal(normalizeArgs('members.chat', 't', 'm', { content: '用 content' }).text, '用 content')
})

test('t156 服务层：位置参数与原错误码（缺参仍是 tc/validation，不缺不报错）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  // 对象形式
  const byObject = await env.service.members.get({ teamId: env.team.id, memberId: env.member.id })
  assert.equal(byObject.member.memberId ?? byObject.member.id, env.member.id)
  // 位置形式经归一后可被服务消费
  const positional = normalizeArgs('members.get', env.team.id, env.member.id)
  const byPositional = await env.service.members.get(positional)
  assert.equal(byPositional.member.memberId ?? byPositional.member.id, env.member.id)
  // runs.get 在服务层是位置参数（projectKey, runId）；归一对象只用于桥入口
  const run = await env.service.runs.get(env.staged.projectKey, env.staged.id)
  assert.equal(run.id, env.staged.id)
  // 全缺 → 原错误码
  await assert.rejects(() => env.service.members.get(normalizeArgs('members.get', '')), (error) => error.code === 'tc/validation')
  await assert.rejects(() => env.service.runs.get('', ''), (error) => error.code === 'tc/not-found' || error.code === 'tc/validation')
})

test('t156 桥入口：body.argsRest 位置参数也能归一（模拟 fetch）', async () => {
  // 直接验证桥使用的归一入口与 argsRest 展开行为
  const fromRest = normalizeArgs('members.get', 't1', 'm1')
  assert.deepEqual(fromRest, { teamId: 't1', memberId: 'm1' })
  // 数组 args 也支持
  const fromArray = normalizeArgs('members.chat', ['t1', 'm1', 'hi'])
  assert.deepEqual(fromArray, { teamId: 't1', memberId: 'm1', text: 'hi' })
  // 非法入参
  assert.throws(() => normalizeArgs('members.get', Symbol('x')), (error) => error.code === 'tc/validation')
})
