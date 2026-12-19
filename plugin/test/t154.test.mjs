/**
 * t154 + t156：入参兼容层（字符串主键 / rest 合并 / text·message·content 别名）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import { chatWithMember } from '../lib/member-chat.js'
import { normalizeArgs, pickText } from '../lib/args-normalize.js'

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t154-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.10.6-test' })
  await store.init()
  await mkdir(join(dataDir, 'roles'), { recursive: true })
  await writeFile(
    join(dataDir, 'roles', 'architect.json'),
    JSON.stringify({ schemaVersion: 1, id: 'architect', roleName: 'architect', displayName: 'architect', description: '', prompt: '你是架构师。', promptSha256: 'x', provider: 'skyze', model: 'm', tools: ['read'], skills: [], enabled: true, revision: 1 }),
  )
  const delivered = []
  const host = {
    pickParent: () => ({ id: 'root-1' }),
    pickProvider: () => 'spawn',
    findAgent: () => ({ id: 'root-1' }),
    async spawnMember() {
      return { childId: 'sess-1', messageId: 'm', result: new Promise(() => {}), model: null }
    },
    async deliverToRoot(_root, text) {
      delivered.push(text)
      return { channel: 'followup' }
    },
    async sendToSession(sessionId, text) {
      delivered.push(`${sessionId}:${text}`)
      return 'mid'
    },
    async startMemberSession(input) {
      return { sessionId: input.sessionKey, messageId: 'm', result: new Promise(() => {}) }
    },
    interrupt: () => {},
    wakeMember: async () => {},
    unfinishedTasks: async () => ({}),
    createTaskFor: async () => ({ id: 't', revision: 1 }),
    deliverToMember: async () => {},
  }
  const runs = new RunManager({ store, host })
  const team = (await store.create({ displayName: '兼容组', members: [{ displayName: '甲', roleId: 'architect' }] })).team
  const staged = await runs.launch({ teamId: team.id, projectKey: 'p1' })
  await runs.approve('p1', staged.id)
  return { root, dataDir, store, runs, host, team, member: team.members[0], staged, delivered, async cleanup() { await store.close().catch(() => {}); await rm(root, { recursive: true, force: true }) } }
}

test('t154 runs.sendMessage：字符串+rest、三别名、全缺报 text 必填', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  // 字符串 runId + rest
  const first = await env.runs.sendMessage(env.staged.id, { projectKey: 'p1', text: '你好' })
  assert.equal(first.delivered.length, 1)
  assert.equal(env.delivered.at(-1), '你好')
  // message 别名
  await env.runs.sendMessage({ runId: env.staged.id, projectKey: 'p1', message: '用 message' })
  assert.equal(env.delivered.at(-1), '用 message')
  // content 别名
  await env.runs.sendMessage({ runId: env.staged.id, projectKey: 'p1', content: '用 content' })
  assert.equal(env.delivered.at(-1), '用 content')
  // 全缺
  await assert.rejects(() => env.runs.sendMessage({ runId: env.staged.id, projectKey: 'p1' }), (error) => error.code === 'tc/validation' && /text 必填/.test(error.message))
})

test('t154 members.chat：字符串 memberId+rest、别名、全缺', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const deps = { store: env.store, host: env.host, dataDir: env.dataDir }
  const first = await chatWithMember(deps, env.member.id, { teamId: env.team.id, text: '你好' })
  assert.equal(first.created, true)
  const second = await chatWithMember(deps, { teamId: env.team.id, memberId: env.member.id, message: '用 message' })
  assert.equal(second.created, false)
  const third = await chatWithMember(deps, { teamId: env.team.id, memberId: env.member.id, content: '用 content' })
  assert.equal(third.sessionId, first.sessionId)
  await assert.rejects(() => chatWithMember(deps, { teamId: env.team.id, memberId: env.member.id }), (error) => error.code === 'tc/validation' && /text 必填/.test(error.message))
})

test('t156 normalizeArgs：字符串主键、rest、别名、透传与非法入参', () => {
  assert.deepEqual(normalizeArgs('runs.sendMessage', 'r1', { text: 'hi', projectKey: 'p' }), { runId: 'r1', text: 'hi', projectKey: 'p' })
  assert.deepEqual(normalizeArgs('members.chat', 'm1'), { memberId: 'm1' })
  assert.deepEqual(normalizeArgs('roles.catalogItem', 'role-x'), { id: 'role-x' })
  // 别名归一（保留原字段，不裁剪）
  assert.equal(normalizeArgs('runs.sendMessage', { runId: 'r', message: '用 message' }).text, '用 message')
  assert.equal(normalizeArgs('members.chat', { memberId: 'm', content: '用 content' }).text, '用 content')
  // 对象形式原样透传未知字段
  assert.equal(normalizeArgs('runs.get', { runId: 'r', projectKey: 'p', extra: 1 }).extra, 1)
  // 非对象非字符串 → tc/validation
  assert.throws(() => normalizeArgs('runs.get', Symbol('x')), (error) => error.code === 'tc/validation')
  assert.equal(pickText({ text: 'a', message: 'b' }), 'a')
  assert.equal(pickText({ message: '   ', content: 'c' }), 'c')
})
