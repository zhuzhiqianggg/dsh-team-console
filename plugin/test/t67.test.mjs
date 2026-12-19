/**
 * t67：F2 projectRoot 必填、F3 pause 落盘/CAS、F5 overrides.model 空值兼容。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import { validateOverrides } from '../lib/validate.js'

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'))

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t67-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.8.7-test' })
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
  const calls = { spawn: 0, interrupt: [] }
  const host = {
    pickParent: () => ({ id: 'root-1' }),
    pickProvider: () => 'spawn',
    findAgent: () => undefined,
    async spawnMember() {
      calls.spawn += 1
      return { childId: `sess-${calls.spawn}`, messageId: `msg-${calls.spawn}`, result: new Promise(() => {}), model: null }
    },
    interrupt: (childId) => calls.interrupt.push(childId),
    wakeMember: async () => {},
    unfinishedTasks: async () => ({}),
    createTaskFor: async () => ({ id: 'task', revision: 1 }),
    deliverToMember: async () => {},
    deliverToRoot: async () => ({ channel: 'followup' }),
  }
  const runs = new RunManager({ store, host })
  const team = await store.create({ displayName: '状态机组', members: [{ displayName: 'arch', roleId: 'architect' }] })
  return {
    root,
    dataDir,
    store,
    runs,
    calls,
    team: team.team,
    async cleanup() {
      await store.close().catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

test('F2：runs.launch 缺 projectRoot/projectKey → tc/no-project（不落 default、不建 Run）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  await assert.rejects(
    () => env.runs.launch({ teamId: env.team.id }),
    (error) => {
      assert.equal(error.code, 'tc/no-project')
      assert.match(error.message, /projectRoot/)
      return true
    },
  )
  const runsDir = await readFile(join(env.dataDir, 'index.json'), 'utf8').catch(() => null)
  assert.ok(runsDir !== null)
  // 没有任何 run 目录（default 也没建）
  const listed = await env.runs.list('default').catch(() => [])
  assert.deepEqual(listed, [])
})

test('F3：pause 落盘 state=paused + pausedAt，resume 可恢复，stop 收尾（状态链）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const projectKey = 'ws1_aaaaaaaaaaaa'
  const staged = await env.runs.launch({ teamId: env.team.id, projectKey })
  const running = await env.runs.approve(projectKey, staged.id)
  assert.equal(running.state, 'running')

  const paused = await env.runs.pause(projectKey, staged.id)
  assert.equal(paused.state, 'paused')
  assert.ok(typeof paused.pausedAt === 'string' && paused.pausedAt.includes('T'), 'pausedAt 必须是 ISO 时间')

  const onDisk = await readJson(join(env.dataDir, 'runs', projectKey, staged.id, 'run.json'))
  assert.equal(onDisk.state, 'paused', 'run.json 必须真的写成 paused')
  assert.ok(typeof onDisk.pausedAt === 'string' && onDisk.pausedAt !== '', 'run.json 的 pausedAt 必须非空')
  assert.equal(onDisk.revision, paused.revision)
  assert.equal(env.calls.interrupt.length, 1, 'pause 应中断在跑成员')

  const events = (await readFile(join(env.dataDir, 'runs', projectKey, staged.id, 'events.jsonl'), 'utf8'))
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line).type)
  assert.ok(events.includes('member.interrupted'), '应有 member.interrupted 事件')
  assert.ok(events.includes('run.paused'), '应有 run.paused 事件')

  const resumed = await env.runs.resume(projectKey, staged.id)
  assert.equal(resumed.state, 'running')
  const stopped = await env.runs.stop(projectKey, staged.id)
  assert.equal(stopped.state, 'stopped')
  const final = await readJson(join(env.dataDir, 'runs', projectKey, staged.id, 'run.json'))
  assert.equal(final.state, 'stopped')
  assert.ok(final.pausedAt)
  assert.ok(final.resumedAt)
  assert.ok(final.stoppedAt)
})

test('F3：pause 支持只传 runId（按 id 定位项目）；非 running 拒绝；过期 revision → tc/conflict', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const projectKey = 'ws1_bbbbbbbbbbbb'
  const staged = await env.runs.launch({ teamId: env.team.id, projectKey })
  const running = await env.runs.approve(projectKey, staged.id)

  // 只传 runId（projectKey 传空）也能定位并暂停
  const paused = await env.runs.pause('', staged.id)
  assert.equal(paused.state, 'paused')
  await assert.rejects(
    () => env.runs.pause(projectKey, staged.id),
    (error) => error.code === 'tc/validation',
    '已 paused 再 pause 应拒绝',
  )

  // 过期 revision（模拟并发写者）→ tc/conflict + currentRevision
  const resumed = await env.runs.resume(projectKey, staged.id)
  assert.equal(resumed.state, 'running')
  await assert.rejects(
    () => env.runs.pause(projectKey, staged.id, { expectedRevision: running.revision }),
    (error) => {
      assert.equal(error.code, 'tc/conflict')
      assert.equal(error.details.currentRevision, resumed.revision)
      return true
    },
  )
})

test('F5：overrides.model 空字符串 / 空对象 / promptAppend 空串 均视为未覆盖', () => {
  assert.equal(validateOverrides({ model: '' }), undefined)
  assert.equal(validateOverrides({ model: { provider: '', model: '' } }), undefined)
  assert.equal(validateOverrides({ model: null }), undefined)
  assert.equal(validateOverrides({ promptAppend: '' }), undefined)
  const kept = validateOverrides({ model: { provider: 'skyze', model: 'glm-5.3' }, promptAppend: '  ' })
  assert.equal(kept.model.provider, 'skyze')
  assert.equal(kept.model.model, 'glm-5.3')
  assert.equal(kept.promptAppend, undefined, '空白 promptAppend 视为未覆盖')
})
