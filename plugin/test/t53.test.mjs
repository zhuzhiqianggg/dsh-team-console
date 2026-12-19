/**
 * t53：runs.sendMessage（真实投递）+ builder.apply（原子建团队）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import { applyDraft, findProjectLeak } from '../lib/builder.js'

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'))
const readJsonl = async (path) => {
  const text = await readFile(path, 'utf8')
  return text.split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line))
}

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t53-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.8.0-test' })
  await store.init()
  // 角色（builder 需要 enabled + tools 白名单）
  for (const [id, tools] of [
    ['architect', ['read', 'grep', 'pwsh']],
    ['qa-engineer', ['read', 'grep']],
  ]) {
    await writeFile(
      join(dataDir, 'roles', `${id}.json`),
      JSON.stringify(
        {
          schemaVersion: 1,
          id,
          roleName: id,
          displayName: id,
          description: `${id} 角色`,
          prompt: `你是 ${id}。`,
          promptSha256: 'x',
          provider: 'skyze',
          model: 'deepseek-v4.1-flash-1017',
          tools,
          skills: [],
          enabled: true,
          revision: 1,
          mirror: { readOnly: true, source: 'agent-roles' },
          legacy: { source: 'agent-roles' },
        },
        null,
        2,
      ),
    )
  }

  const calls = { spawn: [], toMember: [], toRoot: [] }
  const host = {
    pickParent: () => ({ id: 'root-1' }),
    pickProvider: () => 'spawn',
    findAgent: (id) =>
      id === 'root-1'
        ? { id: 'root-1', followup: async (content) => void calls.toRoot.push({ agent: id, text: content[0].text }) }
        : undefined,
    async spawnMember(input) {
      calls.spawn.push(input)
      const seq = calls.spawn.length
      return { childId: `sess-${seq}`, messageId: `msg-${seq}`, result: new Promise(() => {}), model: null }
    },
    interrupt: () => {},
    wakeMember: async () => {},
    unfinishedTasks: async () => ({}),
    createTaskFor: async () => ({ id: 'task', revision: 1 }),
    deliverToMember: async (root, sessionId, text) => void calls.toMember.push({ agent: root.id, sessionId, text }),
    deliverToRoot: async (agent, text) => {
      calls.toRoot.push({ agent: agent.id, text })
      return { channel: 'followup' }
    },
  }
  const runs = new RunManager({ store, host })
  const team = await store.create({
    displayName: '投递测试组',
    members: [
      { displayName: 'arch', roleId: 'architect' },
      { displayName: 'qa', roleId: 'qa-engineer' },
    ],
  })
  return {
    root,
    dataDir,
    store,
    runs,
    host,
    calls,
    team: team.team,
    async cleanup() {
      await store.close().catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

test('sendMessage：默认投给队长根会话，messages.jsonl 记 delivered', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const staged = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  await env.runs.approve('p1', staged.id)

  const result = await env.runs.sendMessage({ projectKey: 'p1', runId: staged.id, text: '大家就位' })
  assert.equal(result.delivered.length, 1)
  assert.equal(result.delivered[0].to, 'root-1')
  assert.equal(env.calls.toRoot.at(-1).text, '大家就位')

  const messages = await readJsonl(join(env.dataDir, 'runs', 'p1', staged.id, 'messages.jsonl'))
  const entry = messages.find((item) => item.kind === 'user-message')
  assert.equal(entry.from, 'user')
  assert.equal(entry.to, 'root-1')
  assert.equal(entry.deliveryState, 'delivered')
  assert.equal(entry.text, '大家就位')
})

test('sendMessage：定向投给成员走 subagents.sendMessage（fake host 记录 sessionId）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const staged = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  const running = await env.runs.approve('p1', staged.id)
  const target = running.members.find((member) => member.roleId === 'qa-engineer')

  const result = await env.runs.sendMessage({
    projectKey: 'p1',
    runId: staged.id,
    text: 'qa 先跑冒烟',
    to: target.memberId,
  })
  assert.equal(result.delivered.length, 1)
  assert.equal(env.calls.toMember.at(-1).sessionId, target.sessionId)
  const messages = await readJsonl(join(env.dataDir, 'runs', 'p1', staged.id, 'messages.jsonl'))
  const entry = messages.find((item) => item.kind === 'user-message' && item.to === target.memberId)
  assert.equal(entry.deliveryState, 'delivered')
  assert.equal(entry.sessionId, target.sessionId)
})

test('sendMessage：成员不存在抛 tc/no-session，失败原文落盘', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const staged = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  await env.runs.approve('p1', staged.id)

  await assert.rejects(
    () => env.runs.sendMessage({ projectKey: 'p1', runId: staged.id, text: 'x', to: 'm_ffffffff' }),
    (error) => {
      assert.equal(error.code, 'tc/no-session')
      assert.match(error.message, /不在(本次)?运行/)
      return true
    },
  )
  const messages = await readJsonl(join(env.dataDir, 'runs', 'p1', staged.id, 'messages.jsonl'))
  const failed = messages.find((item) => item.kind === 'user-message' && item.deliveryState === 'failed')
  assert.ok(failed, '失败投递必须落盘')
  assert.match(failed.error, /不在(本次)?运行/)
})

test('sendMessage @all：逐个投递，未激活成员进 failed（不广播）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const staged = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  const running = await env.runs.approve('p1', staged.id)

  // 手工把第二个成员的 sessionId 抹掉，模拟「会话已结束」
  const runFile = join(env.dataDir, 'runs', 'p1', staged.id, 'run.json')
  const run = await readJson(runFile)
  run.members[1].sessionId = null
  await writeFile(runFile, JSON.stringify(run, null, 2))

  const result = await env.runs.sendMessage({ projectKey: 'p1', runId: staged.id, text: '全员通知', to: '@all' })
  assert.equal(result.delivered.length, 1)
  assert.equal(result.failed.length, 1)
  assert.match(result.failed[0].error, /尚未激活/)
  assert.equal(env.calls.toMember.length, 1, '只对活着的成员投递一次')
})

test('builder.apply：原子创建团队 + 成员，返回 teamId/members/revision', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const result = await applyDraft(env.store, {
    teamName: '对话建团队',
    description: '来自 builder',
    projectHint: '本项目',
    members: [
      { name: '架构', roleId: 'architect', tools: ['read', 'grep'], writeScopes: ['dsh-team-console/**'] },
      { name: '测试', roleId: 'qa-engineer', tools: ['read'], model: { provider: 'skyze', model: 'glm-5.3' } },
    ],
  })
  assert.match(result.teamId, /^t_[0-9a-f]{8}$/)
  assert.equal(result.members.length, 2)
  assert.equal(result.revision, 1)
  assert.equal(result.projectHint, '本项目')

  const stored = await readJson(join(env.dataDir, 'teams', result.teamId, 'team.json'))
  assert.equal(stored.displayName, '对话建团队')
  assert.equal(stored.members.length, 2)
  const first = stored.members.find((member) => member.displayName === '架构')
  assert.deepEqual(first.ext.writeScopes, ['dsh-team-console/**'])
  const second = stored.members.find((member) => member.displayName === '测试')
  assert.equal(second.overrides.model.model, 'glm-5.3')
  assert.equal(stored.ext.builder.source, 'builder.apply')
})

test('builder.apply 原子性：第二个成员非法 → 团队完全不落库', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const before = (await env.store.list()).teams.length

  await assert.rejects(
    () =>
      applyDraft(env.store, {
        teamName: '应当失败',
        members: [
          { name: '甲', roleId: 'architect' },
          { name: '乙', roleId: 'no-such-role' },
        ],
      }),
    (error) => {
      assert.equal(error.code, 'tc/role-not-found')
      assert.equal(error.details.roleId, 'no-such-role')
      return true
    },
  )
  const after = (await env.store.list()).teams.length
  assert.equal(after, before, '失败时不得创建团队')
  const names = (await env.store.list()).teams.map((team) => team.displayName)
  assert.equal(names.includes('应当失败'), false)
})

test('builder.apply 校验：保留名 / 工具越权 / project-leak', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  await assert.rejects(
    () => applyDraft(env.store, { teamName: 'X', members: [{ name: 'system', roleId: 'architect' }] }),
    (error) => error.code === 'tc/reserved-name' && /保留名/.test(error.message),
  )
  await assert.rejects(
    () => applyDraft(env.store, { teamName: 'X', members: [{ name: '甲', roleId: 'qa-engineer', tools: ['pwsh'] }] }),
    (error) => {
      assert.equal(error.code, 'tc/tool-not-allowed')
      assert.deepEqual(error.details.outside, ['pwsh'])
      return true
    },
  )
  await assert.rejects(
    () =>
      applyDraft(env.store, {
        teamName: 'X',
        members: [{ name: '甲', roleId: 'architect', promptAppend: '项目在 D:\\Projects\\quant，注意口径' }],
      }),
    (error) => {
      assert.equal(error.code, 'tc/project-leak')
      assert.match(error.message, /项目文本/)
      return true
    },
  )
  // 纯业务文本不误报
  assert.equal(findProjectLeak('先写测试再写实现'), null)
  assert.equal(findProjectLeak(''), null)
})
