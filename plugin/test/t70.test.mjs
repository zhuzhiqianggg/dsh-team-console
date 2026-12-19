/**
 * t70：F3 深挖——pause 事件写了但 run.json 未落 state 的回归。
 *
 * 真实成因：`approve()` 的异步 `#watchResults` 持有 approve 时的旧 run 对象，
 * 在用户 pause 之后把整份旧对象 `#save` 回磁盘（state=running、revision 更小），
 * 于是「events 有 run.paused、run.json 却是 running」。
 *
 * 本测试：让成员结果在 pause **之后**才 resolve，断言状态不被回写覆盖；
 * 并断言「events 最后一条 ↔ run.json.state」一致（状态机不变量）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'))
const lastEvent = async (path) => {
  const lines = (await readFile(path, 'utf8')).split('\n').filter((line) => line.trim() !== '')
  return JSON.parse(lines.at(-1))
}

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t70-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.8.8-test' })
  await store.init()
  await writeFile(
    join(dataDir, 'roles', 'architect.json'),
    JSON.stringify(
      {
        schemaVersion: 1,
        id: 'architect',
        roleName: 'architect',
        displayName: 'architect',
        description: '架构',
        prompt: '你是架构师。',
        promptSha256: 'x',
        provider: 'skyze',
        model: 'deepseek-v4.1-flash-1017',
        tools: ['read'],
        skills: [],
        enabled: true,
        revision: 1,
        mirror: { readOnly: true, source: 'agent-roles' },
      },
      null,
      2,
    ),
  )
  /** 成员结果延后 resolve：用来复现「结果回写晚于 pause」。 */
  const deferred = []
  const host = {
    pickParent: () => ({ id: 'root-1' }),
    pickProvider: () => 'spawn',
    findAgent: () => undefined,
    async spawnMember() {
      let resolve
      const result = new Promise((r) => {
        resolve = r
      })
      deferred.push({ resolve, childId: `sess-${deferred.length}` })
      return { childId: `sess-${deferred.length}`, messageId: 'msg', result, model: null }
    },
    interrupt: () => {},
    wakeMember: async () => {},
    unfinishedTasks: async () => ({}),
    createTaskFor: async () => ({ id: 'task', revision: 1 }),
    deliverToMember: async () => {},
    deliverToRoot: async () => ({ channel: 'followup' }),
  }
  const runs = new RunManager({ store, host })
  const team = await store.create({ displayName: '并发写组', members: [{ displayName: 'arch', roleId: 'architect' }] })
  return {
    root,
    dataDir,
    store,
    runs,
    team: team.team,
    deferred,
    async cleanup() {
      await store.close().catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

test('t70：pause 之后才到的成员结果不得把 state 回写成 running（旧对象覆盖回归）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const projectKey = 'ws1_cccccccccccc'

  const staged = await env.runs.launch({ teamId: env.team.id, projectKey })
  await env.runs.approve(projectKey, staged.id)
  const paused = await env.runs.pause(projectKey, staged.id)
  assert.equal(paused.state, 'paused')

  // 现在才让成员结果 resolve —— 旧实现会在这里把 approve 时的旧对象写回磁盘
  env.deferred[0].resolve({ output: [{ type: 'text', text: '迟到的结果' }], stopReason: 'completed' })
  // 等「member.result 事件出现」而不是固定 sleep（并行跑时 120ms 不够，会出现异步活动越过测试边界）。
  const eventsFile = join(env.dataDir, 'runs', projectKey, staged.id, 'events.jsonl')
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    const text = await readFile(eventsFile, 'utf8').catch(() => '')
    if (text.includes('member.result')) break
    await new Promise((resolve) => setTimeout(resolve, 25))
  }

  const runFile = join(env.dataDir, 'runs', projectKey, staged.id, 'run.json')
  const onDisk = await readJson(runFile)
  assert.equal(onDisk.state, 'paused', 'run.json 必须仍是 paused（不能被迟到回写覆盖）')
  assert.ok(onDisk.pausedAt, 'pausedAt 必须保留')

  const event = await lastEvent(join(env.dataDir, 'runs', projectKey, staged.id, 'events.jsonl'))
  assert.equal(event.type, 'member.result', '迟到结果仍应记录事件')
})

test('t70：events 最后一条与 run.json.state 必须一致（状态机不变量）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const projectKey = 'ws1_dddddddddddd'

  const staged = await env.runs.launch({ teamId: env.team.id, projectKey })
  const eventsFile = join(env.dataDir, 'runs', projectKey, staged.id, 'events.jsonl')
  const runFile = join(env.dataDir, 'runs', projectKey, staged.id, 'run.json')

  const expect = async (state, type) => {
    const run = await readJson(runFile)
    const event = await lastEvent(eventsFile)
    assert.equal(run.state, state, `run.json.state 应为 ${state}`)
    assert.equal(event.type, type, `events 最后一条应为 ${type}`)
  }

  await expect('staged', 'run.staged')

  await env.runs.approve(projectKey, staged.id)
  await expect('running', 'run.running')
  env.deferred[0].resolve({ output: [{ type: 'text', text: '结果' }], stopReason: 'completed' })
  await new Promise((resolve) => setTimeout(resolve, 120))
  await expect('running', 'member.result')

  await env.runs.pause(projectKey, staged.id)
  await expect('paused', 'run.paused')

  await env.runs.resume(projectKey, staged.id)
  await expect('running', 'run.resumed')

  await env.runs.stop(projectKey, staged.id)
  // stop 之后可能还有迟到的 member.result 事件；只要求 state 与「非结果类」最后状态一致
  const run = await readJson(runFile)
  assert.equal(run.state, 'stopped')
  assert.ok(run.pausedAt && run.resumedAt && run.stoppedAt, '三个时间戳都应保留')
})

test('t70：UI 传错 projectKey 时以 runId 为准并回填 projectKey', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const projectKey = 'ws1_eeeeeeeeeeee'

  const staged = await env.runs.launch({ teamId: env.team.id, projectKey })
  await env.runs.approve(projectKey, staged.id)

  const paused = await env.runs.pause('ws1_wrongproject', staged.id)
  assert.equal(paused.projectKey, projectKey, '返回的 projectKey 应回填为实际项目')
  const onDisk = await readJson(join(env.dataDir, 'runs', projectKey, staged.id, 'run.json'))
  assert.equal(onDisk.state, 'paused')
  assert.equal(onDisk.projectKey, projectKey, 'run.json 的 projectKey 不应被写坏')
})
