/**
 * t120：成员会话历史读取 + 续聊校验（到同一 sessionId）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'

const readJsonl = async (path) => {
  const text = await readFile(path, 'utf8')
  return text.split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line))
}

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t120-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.9.6-test' })
  await store.init()
  const sent = []
  const host = {
    pickParent: () => ({ id: 'root-1' }),
    pickProvider: () => 'spawn',
    findAgent: () => undefined,
    async spawnMember() {
      return { childId: `sess-${sent.length + 1}`, messageId: 'msg', result: new Promise(() => {}), model: null }
    },
    interrupt: () => {},
    wakeMember: async () => {},
    unfinishedTasks: async () => ({}),
    createTaskFor: async () => ({ id: 't', revision: 1 }),
    deliverToMember: async (rootAgent, sessionId, text) => {
      sent.push({ sessionId, text })
    },
    deliverToRoot: async () => ({ channel: 'followup' }),
  }
  const runs = new RunManager({ store, host })
  const team = await store.create({ displayName: '续聊组', members: [{ displayName: '甲', roleId: 'architect' }] })
  const projectKey = 'ws1_aaaaaaaaaaaa'
  const staged = await runs.launch({ teamId: team.team.id, projectKey })
  const running = await runs.approve(projectKey, staged.id)
  return {
    root,
    dataDir,
    store,
    runs,
    sent,
    projectKey,
    runId: staged.id,
    member: running.members[0],
    async cleanup() {
      await store.close().catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

test('runs.memberMessages：空历史 → items [] + partial:true + reason（不编造）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const result = await env.runs.memberMessages({ projectKey: env.projectKey, runId: env.runId, memberId: env.member.memberId })
  assert.deepEqual(result.items, [])
  assert.equal(result.partial, true)
  assert.match(result.reason, /暂无 team-console 记录/)
  assert.equal(result.sessionId, env.member.sessionId)
  assert.equal(result.memberId, env.member.memberId)

  // 未知成员 → tc/not-found；缺参 → tc/validation
  await assert.rejects(
    () => env.runs.memberMessages({ projectKey: env.projectKey, runId: env.runId, memberId: 'm_none' }),
    (error) => error.code === 'tc/not-found',
  )
  await assert.rejects(() => env.runs.memberMessages({ runId: env.runId }), (error) => error.code === 'tc/validation')
})

test('runs.memberMessages：只返回该成员的消息（user 投递 + 成员结果），按时间顺序', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  await env.runs.sendMessage({ projectKey: env.projectKey, runId: env.runId, text: '第一条', to: env.member.memberId })
  await env.runs.appendMessage(env.projectKey, env.runId, {
    from: env.member.memberId,
    kind: 'result',
    content: '成员回话',
    sessionId: env.member.sessionId,
    stopReason: 'completed',
  })
  await env.runs.appendMessage(env.projectKey, env.runId, { from: 'm_other', kind: 'system', content: '别人的消息' })

  const result = await env.runs.memberMessages({ projectKey: env.projectKey, runId: env.runId, memberId: env.member.memberId })
  const contents = result.items.map((item) => item.content)
  assert.ok(contents.includes('第一条'))
  assert.ok(contents.includes('成员回话'))
  assert.equal(contents.includes('别人的消息'), false, '不应混入其他成员的消息')
  const userEntry = result.items.find((item) => item.content === '第一条')
  assert.equal(userEntry.from, 'user')
  assert.equal(userEntry.deliveryState, 'delivered')
  assert.equal(result.partial, true)
  assert.match(result.reason, /仅包含 team-console 记录的消息/)

  // limit 生效（只取最后 1 条）
  const limited = await env.runs.memberMessages({ projectKey: env.projectKey, runId: env.runId, memberId: env.member.memberId, limit: 1 })
  assert.equal(limited.items.length, 1)
})

test('runs.sendMessage：投到同一 sessionId，返回 sessionId + deliveredAt，messages.jsonl from=user', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const result = await env.runs.sendMessage({ projectKey: env.projectKey, runId: env.runId, text: '继续聊', to: env.member.memberId })
  assert.equal(result.delivered.length, 1)
  const delivery = result.delivered[0]
  assert.equal(delivery.sessionId, env.member.sessionId, '必须发到成员同一 sessionId（续聊，不是新会话）')
  assert.ok(typeof delivery.deliveredAt === 'string' && !Number.isNaN(Date.parse(delivery.deliveredAt)))
  assert.equal(env.sent.at(-1).sessionId, env.member.sessionId)
  assert.equal(env.sent.at(-1).text, '继续聊')

  const messages = await readJsonl(join(env.dataDir, 'runs', env.projectKey, env.runId, 'messages.jsonl'))
  const entry = messages.find((item) => item.kind === 'user-message' && item.text === '继续聊')
  assert.equal(entry.from, 'user')
  assert.equal(entry.deliveryState, 'delivered')
  assert.equal(entry.to, env.member.memberId)

  // 成员不存在 → tc/no-session（而不是静默成功）
  await assert.rejects(
    () => env.runs.sendMessage({ projectKey: env.projectKey, runId: env.runId, text: 'x', to: 'm_missing' }),
    (error) => {
      assert.equal(error.code, 'tc/no-session')
      assert.match(error.message, /不在(本次)?运行/)
      return true
    },
  )
})
