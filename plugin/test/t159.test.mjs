/**
 * t159：兼容方法（UI 在调用、Host 后补的 10 个）——正常/缺失/边界。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import { createService } from '../index.js'

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t159-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.11.0-test' })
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
    findAgent: (id) => (id === 'root-1' ? { id: 'root-1' } : undefined),
    async spawnMember() {
      return { childId: 'sess-1', messageId: 'm', result: new Promise(() => {}), model: null }
    },
    async deliverToRoot(_root, text) {
      delivered.push(text)
      return { channel: 'followup' }
    },
    interrupt: () => {},
    wakeMember: async () => {},
    unfinishedTasks: async () => ({}),
    createTaskFor: async () => ({ id: 't', revision: 1 }),
    deliverToMember: async () => {},
    async sendToSession() {
      return 'mid'
    },
    async startMemberSession(input) {
      return { sessionId: input.sessionKey, messageId: 'm', result: new Promise(() => {}) }
    },
  }
  const runs = new RunManager({ store, host })
  const service = createService(store, { defaultDataDir: dataDir, runsFor: () => runs, rolesSource: join(root, 'roles.json'), selfTest: null })
  const team = (await store.create({ displayName: '兼容组', members: [{ displayName: '甲', roleId: 'architect', ext: { writeScopes: ['src/**'] } }] })).team
  const staged = await runs.launch({ teamId: team.id, projectKey: 'p1' })
  return { root, dataDir, store, runs, service, team, member: team.members[0], staged, delivered, async cleanup() { await store.close?.(); await rm(root, { recursive: true, force: true }) } }
}

test('t159 teams.duplicate：成员 id 重生成、ext.copiedFrom、成员 ext 保留', async (t) => {
  const env = await makeEnv()
  t.after(async () => { await env.cleanup() })
  const result = await env.service.teams.duplicate({ teamId: env.team.id, newName: '兼容副本' })
  assert.notEqual(result.teamId, env.team.id)
  assert.equal(result.team.displayName, '兼容副本')
  assert.equal(result.team.ext.copiedFrom, env.team.id)
  assert.ok(result.team.ext.copiedAt)
  assert.equal(result.team.members.length, 1)
  assert.notEqual(result.team.members[0].id, env.member.id)
  assert.deepEqual(result.team.members[0].ext, { writeScopes: ['src/**'] }, 't159 加固：成员 ext 必须保留')
  // 缺失团队 → tc/not-found
  await assert.rejects(() => env.service.teams.duplicate({ teamId: 't_nope' }), (error) => error.code === 'tc/not-found')
})

test('t159 teams.unarchive / members.rename / setEnabled / summary', async (t) => {
  const env = await makeEnv()
  t.after(async () => { await env.cleanup() })
  await env.store.archive(env.team.id)
  // 服务签名是 (teamId, options)（桥就是这样调用的）
  const unarchived = await env.service.teams.unarchive(env.team.id, {})
  assert.equal(unarchived.archived, false)
  assert.equal(unarchived.changed, true)

  const renamed = await env.service.members.rename({ teamId: env.team.id, memberId: env.member.id, displayName: '甲改' })
  assert.equal(renamed.member.displayName, '甲改')
  await assert.rejects(() => env.service.members.rename({ teamId: env.team.id, memberId: env.member.id, displayName: '  ' }), (error) => error.code === 'tc/validation')

  const disabled = await env.service.members.setEnabled({ teamId: env.team.id, memberId: env.member.id, enabled: false })
  assert.equal(disabled.enabled, false)
  const summary = await env.service.members.summary({ teamId: env.team.id })
  assert.equal(summary.total, 1)
  assert.equal(summary.disabled, 1)
  assert.equal(summary.active, 0)
  await assert.rejects(() => env.service.members.summary({ teamId: 't_nope' }), (error) => error.code === 'tc/not-found')
})

test('t159 members.rebuildSession：关闭旧会话、generation+1、保留 previousSessionId', async (t) => {
  const env = await makeEnv()
  t.after(async () => { await env.cleanup() })
  await env.service.members.chat({ teamId: env.team.id, memberId: env.member.id, text: '你好' })
  const before = await env.service.members.session({ teamId: env.team.id, memberId: env.member.id })
  assert.equal(before.status, 'active')
  const rebuilt = await env.service.members.rebuildSession({ teamId: env.team.id, memberId: env.member.id })
  assert.equal(rebuilt.sessionId, null)
  assert.equal(rebuilt.status, 'ended')
  const homeBefore = JSON.parse(await readFile(join(env.dataDir, 'teams', env.team.id, 'members', env.member.id, 'home.json'), 'utf8'))
  assert.equal(rebuilt.generation, 2, 'chat 已建 gen1，重建后应为 gen2')
  assert.equal(homeBefore.generation, 2)
  const home = JSON.parse(await readFile(join(env.dataDir, 'teams', env.team.id, 'members', env.member.id, 'home.json'), 'utf8'))
  assert.equal(home.status, 'ended')
  assert.equal(home.previousSessionId, before.sessionId, '旧 sessionId 必须保留以便追溯')
  const next = await env.service.members.chat({ teamId: env.team.id, memberId: env.member.id, text: '重建后' })
  assert.match(next.sessionId, /-r3$/, '重建后 generation=3 → -r3')
  await assert.rejects(() => env.service.members.rebuildSession({ teamId: env.team.id, memberId: 'm_nope' }), (error) => error.code === 'tc/not-found')
})

test('t159 runs.snapshot / timeline 正常与缺 run', async (t) => {
  const env = await makeEnv()
  t.after(async () => { await env.cleanup() })
  await env.runs.approve('p1', env.staged.id)
  const snapshot = await env.service.runs.snapshot({ projectKey: 'p1', runId: env.staged.id })
  assert.equal(snapshot.run.id, env.staged.id)
  assert.ok(Array.isArray(snapshot.members))
  assert.ok(Array.isArray(snapshot.tasks))
  assert.ok('metrics' in snapshot, 'snapshot 必须带 metrics 字段（可为 null）')
  assert.ok(snapshot.metrics === null || typeof snapshot.metrics === 'object')
  const timeline = await env.service.runs.timeline({ runId: env.staged.id })
  assert.equal(timeline.runId, env.staged.id)
  assert.ok(Array.isArray(timeline.items))
  await assert.rejects(() => env.service.runs.snapshot({ runId: 'r_nope' }), (error) => error.code === 'tc/not-found')
  await assert.rejects(() => env.service.runs.timeline({ runId: 'r_nope' }), (error) => error.code === 'tc/not-found')
})

test('t159 runs.retryMessage：失败消息可重投（新消息带 id，旧记录不变）；非失败拒绝', async (t) => {
  const env = await makeEnv()
  t.after(async () => { await env.cleanup() })
  await env.runs.approve('p1', env.staged.id)
  // 制造一次失败投递：停掉 run 后 sendMessage 会被状态守卫拦截，所以直接写一条 failed 记录（模拟当时失败）
  await env.runs.appendMessage('p1', env.staged.id, { id: 'msg-failed', from: 'user', kind: 'user-message', text: '补发内容', to: 'root-1', deliveryState: 'failed', error: 'boom' })
  const retried = await env.service.runs.retryMessage({ runId: env.staged.id, messageId: 'msg-failed' })
  assert.ok(retried.delivered.length >= 1)
  assert.equal(env.delivered.at(-1), '补发内容')
  const messages = await env.runs.readMessages('p1', env.staged.id)
  assert.ok(messages.some((message) => message.id === 'msg-failed' && message.deliveryState === 'failed'), '旧记录不被篡改')
  const fresh = messages.filter((message) => message.kind === 'user-message' && message.deliveryState === 'delivered')
  assert.ok(fresh.length >= 1 && fresh.at(-1).id, '新消息必须有 id（t159 加固）')

  await env.runs.appendMessage('p1', env.staged.id, { id: 'msg-ok', from: 'user', kind: 'user-message', text: '已送达', to: 'root-1', deliveryState: 'delivered' })
  await assert.rejects(() => env.service.runs.retryMessage({ runId: env.staged.id, messageId: 'msg-ok' }), (error) => error.code === 'tc/validation')
})

test('t159 runs.abort 是 stop 的别名（states 不允许时同样报错）', async (t) => {
  const env = await makeEnv()
  t.after(async () => { await env.cleanup() })
  await env.runs.approve('p1', env.staged.id)
  const aborted = await env.service.runs.abort('p1', env.staged.id)
  assert.equal(aborted.state, 'stopped')
  await assert.rejects(() => env.service.runs.abort('p1', env.staged.id), (error) => error.code === 'tc/validation')
})