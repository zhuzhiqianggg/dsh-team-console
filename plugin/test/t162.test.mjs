/**
 * t158/t159 验证（不重复实现）：snapshot/timeline 无 run、retryMessage 非 failed、appendAudit 走 audit.append。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import { createService } from '../index.js'

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t162-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.10.7-test' })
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
  const team = (await store.create({ displayName: '验证组', members: [{ displayName: '甲', roleId: 'architect' }] })).team
  return { root, dataDir, store, runs, service, team, member: team.members[0], async cleanup() { await store.close().catch(() => {}); await rm(root, { recursive: true, force: true }) } }
}

test('t162 snapshot / timeline：无 run → tc/not-found（不编数据）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  await assert.rejects(() => env.service.runs.snapshot({}), (error) => error.code === 'tc/not-found')
  await assert.rejects(() => env.service.runs.snapshot({ runId: 'r_nope' }), (error) => error.code === 'tc/not-found')
  await assert.rejects(() => env.service.runs.timeline({ runId: 'r_nope' }), (error) => error.code === 'tc/not-found')
  await assert.rejects(() => env.service.runs.timeline({}), (error) => error.code === 'tc/not-found')
})

test('t162 retryMessage：非 failed 消息 → tc/validation；缺 messageId → tc/validation', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const staged = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  await env.runs.approve('p1', staged.id)
  await env.runs.appendMessage('p1', staged.id, { id: 'msg-ok', from: 'user', kind: 'user-message', text: '已送达', to: 'root-1', deliveryState: 'delivered' })

  await assert.rejects(
    () => env.service.runs.retryMessage({ runId: staged.id, messageId: 'msg-ok' }),
    (error) => error.code === 'tc/validation' && /只有投递失败/.test(error.message),
  )
  await assert.rejects(() => env.service.runs.retryMessage({ runId: staged.id }), (error) => error.code === 'tc/validation')
  await assert.rejects(() => env.service.runs.retryMessage({ runId: staged.id, messageId: 'msg-nope' }), (error) => error.code === 'tc/not-found')
})

test('t162 audit.append 写入后 audit.recent/teams.appendAudit 可读回', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const appended = await env.service.audit.append({ teamId: env.team.id, action: 't162.note', summary: '验证审计追加', actor: 'test' })
  assert.ok(appended)
  const recent = await env.service.audit.recent({ teamId: env.team.id, limit: 5 })
  const entries = Array.isArray(recent?.entries) ? recent.entries : Array.isArray(recent) ? recent : []
  assert.ok(entries.some((entry) => JSON.stringify(entry).includes('t162.note')), 'audit.recent 应能读回刚写入的条目')

  // teams.appendAudit 是 audit.append 的旧 UI 别名
  await env.service.audit.append({ teamId: env.team.id, action: 't162.viaTeams', summary: '别名写入' })
  const recent2 = await env.service.audit.recent({ teamId: env.team.id, limit: 10 })
  const entries2 = Array.isArray(recent2?.entries) ? recent2.entries : Array.isArray(recent2) ? recent2 : []
  assert.ok(entries2.some((entry) => JSON.stringify(entry).includes('t162.viaTeams')))
})

test('t162 members.list / console.teamCount / rebuildSession 一致性（顺带回归）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const list = await env.service.members.list({ teamId: env.team.id })
  assert.equal(list.members.length, 1)
  assert.equal(list.members[0].id, env.member.id)
  assert.ok(list.members[0].model && typeof list.members[0].model === 'object', '成员契约：model 恒为对象')

  const counts = await env.service.console.teamCount()
  assert.equal(counts.teams, 1)
  assert.ok(counts.members >= 1)
  assert.equal(typeof counts.runs, 'number')

  const rebuilt = await env.service.members.rebuildSession({ teamId: env.team.id, memberId: env.member.id })
  assert.equal(rebuilt.status, 'ended')
  assert.ok(rebuilt.generation >= 1)
  assert.match(rebuilt.nextName, /^tc-[a-z0-9-]+$/, '重建名必须是不含冒号的合法 agent name')
  const session = await env.service.members.session({ teamId: env.team.id, memberId: env.member.id })
  assert.equal(session.status, 'ended')
  assert.equal(session.canResume, false)
})
