/**
 * 拉起状态机（M2-d）：staged → approve → running → paused → resume → stopped。
 * 用假 host 跑，不创建真实会话；真实拉起见 03 §14.6 的宿主自检。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { atomicWriteJson } from '../lib/fsx.js'
import { RunManager, waitForLiveParent } from '../lib/launch.js'

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'))
const lines = async (path) => (await readFile(path, 'utf8')).split('\n').filter((l) => l.trim() !== '')

async function makeEnv(hostOptions = {}) {
  const root = await mkdtemp(join(tmpdir(), 'tc-launch-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.4.0-test' })
  await store.init()
  // 角色镜像（M2-c 的产物）：工具白名单从这里来
  for (const roleId of ['architect', 'qa-engineer']) {
    await atomicWriteJson(join(dataDir, 'roles', roleId + '.json'), {
      schemaVersion: 1,
      id: roleId,
      roleName: roleId,
      displayName: roleId,
      description: roleId + ' 角色',
      prompt: '你是 ' + roleId + '。',
      promptSha256: 'x',
      tools: ['read', 'grep', 'pwsh'],
      skills: [],
      enabled: true,
      revision: 1,
    })
  }

  const calls = { spawn: [], interrupt: [], wake: [], install: [] }
  const host = {
    pickParent: () => ({ id: 'lead-session' }),
    pickProvider: () => 'spawn',
    async spawnMember(input) {
      calls.spawn.push({ label: input.label, agentOptions: input.agentOptions, provider: input.provider })
      const childCtx = {
        systemPrompt: { section: (section) => calls.install.push({ kind: 'section', text: section.text, name: section.name }) },
        tools: {
          getAll: () => [
            { name: 'read' },
            { name: 'grep' },
            { name: 'pwsh' },
            { name: 'team_task_create' },
            { name: 'team_task_list' },
            { name: 'team_task_get' },
            { name: 'team_task_update' },
            { name: 'list_agents' },
            { name: 'send_message' },
            { name: 'wait_agent' },
          ],
          restrict: (filter) => calls.install.push({ kind: 'restrict', ...filter }),
          guard: (fn) => calls.install.push({ kind: 'guard', fn }),
        },
        logger: { warn: () => {} },
      }
      input.install?.(childCtx)
      if (hostOptions.failOn !== undefined && calls.spawn.length - 1 === hostOptions.failOn) {
        throw Object.assign(new Error('模拟：provider 拒绝创建'), { code: 'LAUNCH_REFUSED' })
      }
      return {
        childId: 'child-' + calls.spawn.length,
        messageId: 'msg-' + calls.spawn.length,
        result: new Promise(() => {}),
        model: input.agentOptions,
      }
    },
    interrupt: (childId) => calls.interrupt.push(childId),
    wakeMember: async (parent, childId, text) => calls.wake.push({ childId, text }),
    unfinishedTasks: async () => hostOptions.unfinished ?? {},
    createTaskFor: async () => ({ id: 'task-1', revision: 1 }),
  }

  const runs = new RunManager({ store, host })
  const team = await store.create({
    displayName: '自检组',
    members: [
      { displayName: 'architect', roleId: 'architect' },
      { displayName: 'qa-engineer', roleId: 'qa-engineer' },
    ],
  })
  return {
    root,
    store,
    runs,
    team: team.team,
    calls,
    async cleanup() {
      await store.close().catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

test('launch 只建 staged，不创建任何会话（第二道闸）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const run = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  assert.equal(run.state, 'staged')
  assert.equal(run.members.length, 2)
  assert.equal(run.members.every((member) => member.sessionId === null), true)
  assert.equal(env.calls.spawn.length, 0, 'launch 不得调用 startActivation')

  const onDisk = await readJson(join(env.store.dataDir, 'runs', 'p1', run.id, 'run.json'))
  assert.equal(onDisk.state, 'staged')
  const events = (await lines(join(env.store.dataDir, 'runs', 'p1', run.id, 'events.jsonl'))).map((l) => JSON.parse(l))
  assert.deepEqual(events.map((event) => event.type), ['run.staged'])

  // staged 不能 pause/resume
  await assert.rejects(() => env.runs.pause('p1', run.id), (error) => error.code === 'tc/validation')
})

test('approve 真起成员：running + sessionId/model/startedAt 落盘 + 角色注入', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const staged = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  const running = await env.runs.approve('p1', staged.id)

  assert.equal(running.state, 'running')
  assert.equal(env.calls.spawn.length, 2, '应为 2 个成员各起一次 startActivation')
  assert.deepEqual(
    running.members.map((member) => member.roleId),
    ['architect', 'qa-engineer'],
  )
  for (const member of running.members) {
    assert.match(member.sessionId, /^child-\d$/)
    assert.ok(member.startedAt)
    assert.equal(member.status, 'running')
  }
  assert.equal(running.parentSessionId, 'lead-session')

  // 角色注入：两段 systemPrompt.section + restrict + guard
  const sections = env.calls.install.filter((entry) => entry?.kind === 'section')
  assert.equal(sections.length, 4, '2 成员 × (角色段 + 项目段)')
  assert.match(sections[0].text, /团队角色/)
  assert.match(sections[0].text, /自检组|architect/)
  assert.match(sections[1].text, /运行上下文/)
  const restrict = env.calls.install.find((entry) => entry?.kind === 'restrict')
  assert.ok(restrict.allow.includes('read'))
  assert.ok(restrict.allow.includes('team_task_list'), '官方任务板工具必须在 allow 里')
  assert.ok(restrict.allow.includes('list_agents'), '协调工具必须保留')
  assert.ok(restrict.deny.includes('reassign_task'))
  assert.equal(restrict.deny.includes('run_code'), false, 'run_code 是 PTC 保留名，不能出现在 deny')
  const guard = env.calls.install.find((entry) => entry?.kind === 'guard')
  assert.equal(typeof guard.fn, 'function')
  // guard 命中：读凭证文件 → 拒绝；普通读 → 放行
  assert.ok(guard.fn({ name: 'read', arguments: '{"file_path":"C:/x/.env"}' }))
  assert.equal(guard.fn({ name: 'read', arguments: '{"file_path":"D:/Projects/a.js"}' }), undefined)

  const onDisk = await readJson(join(env.store.dataDir, 'runs', 'p1', running.id, 'run.json'))
  assert.equal(onDisk.state, 'running')
  assert.equal(onDisk.members.every((member) => typeof member.sessionId === 'string'), true)
  const events = (await lines(join(env.store.dataDir, 'runs', 'p1', running.id, 'events.jsonl'))).map((l) => JSON.parse(l))
  assert.deepEqual(events.map((event) => event.type), [
    'run.staged',
    'member.started',
    'member.started',
    'run.running',
  ])
  // 首批 prompt 也记入 messages
  const messages = (await lines(join(env.store.dataDir, 'runs', 'p1', running.id, 'messages.jsonl'))).map((l) => JSON.parse(l))
  assert.equal(messages.filter((entry) => entry.kind === 'prompt').length, 2)
})

test('成员起不来 → 整个 Run failed，绝不 running', async (t) => {
  const env = await makeEnv({ failOn: 1 }) // 第二个成员创建失败
  t.after(() => env.cleanup())

  const staged = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  await assert.rejects(
    () => env.runs.approve('p1', staged.id),
    (error) => {
      assert.equal(error.code, 'tc/launch-failed')
      assert.match(error.message, /模拟：provider 拒绝创建/)
      return true
    },
  )
  const onDisk = await readJson(join(env.store.dataDir, 'runs', 'p1', staged.id, 'run.json'))
  assert.equal(onDisk.state, 'failed')
  assert.match(onDisk.error.message, /provider 拒绝创建/)
  assert.ok(onDisk.members.some((member) => member.status === 'failed'))
  assert.equal(onDisk.members.every((member) => member.status !== 'running'), true, '不允许「假 running」')
  // 已起的第一个成员被中断（回滚）
  assert.ok(env.calls.interrupt.includes('child-1'))
  const events = (await lines(join(env.store.dataDir, 'runs', 'p1', staged.id, 'events.jsonl'))).map((l) => JSON.parse(l))
  assert.equal(events.at(-1).type, 'run.failed')
})

test('pause 中断全部在跑成员；resume 只唤醒有未收尾任务的成员', async (t) => {
  const env = await makeEnv({ unfinished: { 'child-2': 2 } }) // 只有 qa-engineer 有任务
  t.after(() => env.cleanup())

  const staged = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  const running = await env.runs.approve('p1', staged.id)

  const paused = await env.runs.pause('p1', running.id)
  assert.equal(paused.state, 'paused')
  assert.equal(env.calls.interrupt.length, 2, '两个成员都应被中断')
  assert.equal(paused.members.every((member) => member.status === 'paused'), true)

  const resumed = await env.runs.resume('p1', running.id)
  assert.equal(resumed.state, 'running')
  assert.equal(env.calls.wake.length, 1, '只唤醒有未收尾任务的成员')
  assert.equal(env.calls.wake[0].childId, 'child-2')
  const woken = resumed.members.filter((member) => member.status === 'running')
  assert.deepEqual(woken.map((member) => member.roleId), ['qa-engineer'])
  assert.equal(resumed.members.find((member) => member.roleId === 'architect').status, 'idle')

  const events = (await lines(join(env.store.dataDir, 'runs', 'p1', resumed.id, 'events.jsonl'))).map((l) => JSON.parse(l))
  assert.deepEqual(
    events.map((event) => event.type).slice(-4),
    ['member.interrupted', 'run.paused', 'member.resumed', 'run.resumed'],
  )
  const stop = await env.runs.stop('p1', resumed.id)
  assert.equal(stop.state, 'stopped')
})

test('没有任何未收尾任务时 resume 唤醒 0 人（不会凭空拉起）', async (t) => {
  const env = await makeEnv({ unfinished: {} })
  t.after(() => env.cleanup())
  const staged = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  const running = await env.runs.approve('p1', staged.id)
  await env.runs.pause('p1', running.id)
  const resumed = await env.runs.resume('p1', running.id)
  assert.equal(env.calls.wake.length, 0)
  assert.equal(resumed.members.every((member) => member.status === 'idle'), true)
})
test('waitForLiveParent：启动期无根会话时等待，首个会话出现后继续；超时返回 null', async () => {
  let calls = 0
  const lateHost = {
    pickParent: () => {
      calls += 1
      if (calls < 3) throw Object.assign(new Error('no live parent'), { code: 'tc/no-live-parent' })
      return { id: 'root-first' }
    },
  }
  const sleeps = []
  const parent = await waitForLiveParent(lateHost, {
    timeoutMs: 10_000,
    intervalMs: 5,
    sleep: async (ms) => {
      sleeps.push(ms)
    },
  })
  assert.equal(parent.id, 'root-first')
  assert.equal(calls, 3, '应重试到第 3 次才拿到父会话')
  assert.deepEqual(sleeps, [5, 5])

  const neverHost = {
    pickParent: () => {
      throw Object.assign(new Error('no live parent'), { code: 'tc/no-live-parent' })
    },
  }
  assert.equal(await waitForLiveParent(neverHost, { timeoutMs: 0, intervalMs: 1, sleep: async () => {} }), null)

  const brokenHost = {
    pickParent: () => {
      throw Object.assign(new Error('boom'), { code: 'tc/internal' })
    },
  }
  await assert.rejects(
    () => waitForLiveParent(brokenHost, { timeoutMs: 1000, intervalMs: 1, sleep: async () => {} }),
    (error) => error.code === 'tc/internal',
  )
})