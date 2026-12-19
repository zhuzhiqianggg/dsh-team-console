/**
 * t142：成员常驻会话（chat/home.json/chat.jsonl/session/tree.list）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import { createService } from '../index.js'
import { chatHistory, readHome, readChat } from '../lib/member-chat.js'
import { ensureProject } from '../lib/project.js'

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t142-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.10.2-test' })
  await store.init()
  await mkdir(join(dataDir, 'roles'), { recursive: true })
  await writeFile(
    join(dataDir, 'roles', 'architect.json'),
    JSON.stringify({ schemaVersion: 1, id: 'architect', roleName: 'architect', displayName: 'architect', description: '', prompt: '你是架构师。', promptSha256: 'x', provider: 'skyze', model: 'm', tools: ['read'], skills: [], enabled: true, revision: 1 }, null, 2),
    'utf8',
  )
  const activations = []
  const messages = []
  let seq = 0
  const host = {
    pickParent: () => ({ id: 'root-1' }),
    pickProvider: () => 'spawn',
    findAgent: () => undefined,
    async startMemberSession(input) {
      seq += 1
      let resolve
      const result = new Promise((r) => {
        resolve = r
      })
      activations.push({ ...input, childId: input.sessionKey, result, resolve })
      return { sessionId: input.sessionKey, messageId: `msg-${seq}`, result }
    },
    async sendToSession(sessionId, text) {
      messages.push({ sessionId, text })
      return 'mid'
    },
    async spawnMember() {
      return { childId: `task-${seq}`, messageId: 'm', result: new Promise(() => {}), model: null }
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
  const team = (await store.create({ displayName: '常驻组', members: [{ displayName: '甲', roleId: 'architect' }] })).team
  return {
    root,
    dataDir,
    store,
    runs,
    service,
    team,
    member: team.members[0],
    activations,
    messages,
    async cleanup() {
      await store.close().catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

test('t142 首次 chat：创建常驻会话（tc-team-member），home.json 与 chat.jsonl 落盘', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const result = await env.service.members.chat({ teamId: env.team.id, memberId: env.member.id, text: '你好，请介绍你自己' })
  assert.equal(result.created, true)
  // INC-20261216-2323 关联修复：不允许 ":"，统一 tc-<team>-<member>
  assert.equal(result.sessionId, `tc-${env.team.id.replace(/_/g, '-')}-${env.member.id.replace(/_/g, '-')}`)
  assert.doesNotMatch(result.sessionId, /:/)
  assert.ok(typeof result.deliveredAt === 'string')
  assert.equal(result.reply, null)
  assert.equal(env.activations.length, 1)
  assert.equal(env.activations[0].prompt, '你好，请介绍你自己')

  const home = await readHome(env.dataDir, env.team.id, env.member.id)
  assert.equal(home.sessionId, result.sessionId)
  assert.equal(home.status, 'active')
  const chat = await readChat(env.dataDir, env.team.id, env.member.id)
  assert.equal(chat.length, 1)
  assert.equal(chat[0].role, 'user')
  assert.equal(chat[0].text, '你好，请介绍你自己')

  const view = await env.service.members.session({ teamId: env.team.id, memberId: env.member.id })
  assert.equal(view.status, 'active')
  assert.equal(view.canResume, true)
})

test('t142 二次 chat：续聊同一 sessionId（不新建），用户消息继续留档', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const first = await env.service.members.chat({ teamId: env.team.id, memberId: env.member.id, text: '第一条' })
  const second = await env.service.members.chat({ teamId: env.team.id, memberId: env.member.id, text: '第二条' })
  assert.equal(second.created, false)
  assert.equal(second.sessionId, first.sessionId)
  assert.equal(env.activations.length, 1, '不应新建第二个常驻会话')
  assert.equal(env.messages.length, 1)
  assert.equal(env.messages[0].sessionId, first.sessionId)
  assert.equal((await readChat(env.dataDir, env.team.id, env.member.id)).length, 2)
})

test('t142 会话结束：status=ended，下次 chat 自动重建（r2）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const first = await env.service.members.chat({ teamId: env.team.id, memberId: env.member.id, text: '开始' })
  env.activations[0].resolve({ output: [], stopReason: 'completed' })
  // 并行跑时 60ms 不够稳定：轮询到 status 落定（最多 2s）
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const current = await env.service.members.session({ teamId: env.team.id, memberId: env.member.id })
    if (current.status === 'ended') break
    await new Promise((resolve) => setTimeout(resolve, 50))
  }

  const ended = await env.service.members.session({ teamId: env.team.id, memberId: env.member.id })
  assert.equal(ended.status, 'ended')
  assert.equal(ended.canResume, false)
  assert.match(ended.reason, /重建/)

  const rebuilt = await env.service.members.chat({ teamId: env.team.id, memberId: env.member.id, text: '再来' })
  assert.equal(rebuilt.created, true)
  // INC-20261216-2323 关联修复：DSH agent name 不允许 ":"，统一 tc-<team>-<member>[-rN]
  assert.equal(rebuilt.sessionId, `tc-${env.team.id.replace(/_/g, '-')}-${env.member.id.replace(/_/g, '-')}-r2`)
  assert.doesNotMatch(rebuilt.sessionId, /:/)
  assert.notEqual(rebuilt.sessionId, first.sessionId)
  assert.equal(env.activations.length, 2)
})

test('t142 chatHistory：分页（limit/before）与倒序', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  for (let index = 1; index <= 5; index += 1) {
    await env.service.members.chat({ teamId: env.team.id, memberId: env.member.id, text: `m${index}` })
  }
  const page1 = await chatHistory(env.dataDir, env.team.id, env.member.id, { limit: 2 })
  assert.equal(page1.total, 5)
  assert.equal(page1.items.length, 2)
  assert.equal(page1.items[0].text, 'm5')
  assert.equal(page1.items[1].text, 'm4')
  const page2 = await chatHistory(env.dataDir, env.team.id, env.member.id, { limit: 2, before: page1.nextBefore })
  assert.equal(page2.items[0].text, 'm3')
  assert.equal(page2.items[1].text, 'm2')
  const page3 = await chatHistory(env.dataDir, env.team.id, env.member.id, { limit: 2, before: page2.nextBefore })
  assert.equal(page3.items.length, 1)
  assert.equal(page3.items[0].text, 'm1')
  assert.equal(page3.nextBefore, null)
})

test('t142 tree.list：项目 → 团队 → 成员会话状态；未归属进 unassigned', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const projectRoot = join(env.root, 'proj-a')
  await mkdir(projectRoot, { recursive: true })
  const key = (await ensureProject(env.dataDir, { projectKey: 'ws1_aaaaaaaaaaaa', projectRoot })).projectKey

  await env.store.update(env.team.id, { ext: { projectHint: projectRoot } })
  await env.service.members.chat({ teamId: env.team.id, memberId: env.member.id, text: 'hi' })
  const orphan = await env.store.create({ displayName: '未归属组', members: [{ displayName: '乙', roleId: 'architect' }] })

  const tree = await env.service.tree.list()
  assert.ok(Array.isArray(tree.projects))
  assert.ok(tree.unassigned && Array.isArray(tree.unassigned.teams))
  const project = tree.projects.find((item) => item.projectKey === key)
  assert.ok(project, '项目应出现')
  assert.equal(project.projectRoot, projectRoot)
  const node = project.teams.find((item) => item.teamId === env.team.id)
  assert.ok(node, '按 projectHint 归属')
  assert.equal(node.members[0].displayName, '甲')
  assert.equal(node.members[0].sessionStatus, 'active')
  assert.ok(tree.unassigned.teams.some((item) => item.teamId === orphan.team.id))
})
