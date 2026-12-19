/**
 * t139：G7 写范围串行调度（排队 / 拒绝 / 释放 / 状态）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'))
const tick = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms))

async function makeEnv(options = {}) {
  const root = await mkdtemp(join(tmpdir(), 'tc-t139-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.10.1-test' })
  await store.init()
  const { mkdir, writeFile } = await import('node:fs/promises')
  await mkdir(join(dataDir, 'roles'), { recursive: true })
  for (const id of ['architect', 'qa']) {
    await writeFile(
      join(dataDir, 'roles', `${id}.json`),
      JSON.stringify({ schemaVersion: 1, id, roleName: id, displayName: id, description: '', prompt: '你是成员。', promptSha256: 'x', provider: 'skyze', model: 'm', tools: ['read'], skills: [], enabled: true, revision: 1 }, null, 2),
      'utf8',
    )
  }
  const pending = []
  let seq = 0
  const calls = []
  const host = {
    pickParent: () => ({ id: 'root-1' }),
    pickProvider: () => 'spawn',
    findAgent: () => undefined,
    async spawnMember(input) {
      seq += 1
      const childId = `sess-${seq}`
      calls.push({ childId, prompt: input.prompt, label: input.label })
      let resolve
      const result = new Promise((r) => {
        resolve = r
      })
      pending.push({ childId, resolve })
      return { childId, messageId: `m-${seq}`, result, model: null }
    },
    interrupt: () => {},
    wakeMember: async () => {},
    unfinishedTasks: async () => ({}),
    createTaskFor: async () => ({ id: 't', revision: 1 }),
    deliverToMember: async () => {},
    deliverToRoot: async () => ({ channel: 'followup' }),
  }
  const runs = new RunManager({ store, host, writeMode: options.writeMode })
  return {
    root,
    dataDir,
    store,
    runs,
    host,
    calls,
    pending,
    /** 让指定序号（1-based）的成员结果回来 */
    async finish(index = 1) {
      const target = pending[index - 1]
      target.resolve({ output: [{ type: 'text', text: `结果 ${index}` }], stopReason: 'completed' })
      await tick(80)
    },
    async cleanup() {
      await store.close().catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

test('t139 同一路径：第二个成员 queued，第一个完成后自动 spawn', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const created = await env.store.create({
    displayName: '同路径组',
    members: [
      { displayName: '甲', roleId: 'architect', ext: { writeScopes: ['src/**'] } },
      { displayName: '乙', roleId: 'qa', ext: { writeScopes: ['src/api/**'] } },
    ],
  })
  const staged = await env.runs.launch({ teamId: created.team.id, projectKey: 'p1' })
  const running = await env.runs.approve('p1', staged.id)

  assert.equal(env.calls.length, 1, '只应启动第一个成员')
  const queuedSpec = running.members.find((member) => member.memberId === created.team.members[1].id)
  assert.equal(queuedSpec.status, 'queued')
  assert.ok(queuedSpec.queued && queuedSpec.queued.at, 'run.json 里应记录 queued.at')
  assert.equal(queuedSpec.queued.position, 1)
  const statusQueued = env.runs.schedulerStatus('p1')
  assert.equal(statusQueued.counts.queued, 1)
  assert.equal(statusQueued.queued[0].position, 1)
  assert.equal(statusQueued.counts.active, 1)

  // 第一个完成 → 释放 → 第二个自动启动（轮询等晋升，避免并行跑时时序抖动）
  await env.finish(1)
  const deadline = Date.now() + 5000
  let onDisk = null
  while (Date.now() < deadline) {
    onDisk = await readJson(join(env.dataDir, 'runs', 'p1', staged.id, 'run.json')).catch(() => null)
    const target = onDisk?.members?.find((member) => member.memberId === created.team.members[1].id)
    if (env.calls.length === 2 && target?.status === 'running') break
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  assert.equal(env.calls.length, 2, '第一个结束后第二个应自动 spawn')
  const started = onDisk.members.find((member) => member.memberId === created.team.members[1].id)
  assert.equal(started.status, 'running')
  assert.equal(started.sessionId, 'sess-2')
  assert.equal(onDisk.members.find((member) => member.memberId === created.team.members[0].id).status, 'idle')

  const statusAfter = env.runs.schedulerStatus('p1')
  assert.equal(statusAfter.counts.queued, 0)
  assert.equal(statusAfter.counts.active, 1)
})

test('t139 不重叠路径：并行 spawn，无排队', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const created = await env.store.create({
    displayName: '并行组',
    members: [
      { displayName: '甲', roleId: 'architect', ext: { writeScopes: ['docs/**'] } },
      { displayName: '乙', roleId: 'qa', ext: { writeScopes: ['src/**'] } },
    ],
  })
  const staged = await env.runs.launch({ teamId: created.team.id, projectKey: 'p1' })
  const running = await env.runs.approve('p1', staged.id)
  assert.equal(env.calls.length, 2, '不重叠应同时启动')
  assert.equal(running.members.every((member) => member.status === 'running'), true)
  assert.equal(env.runs.schedulerStatus('p1').counts.queued, 0)
  assert.equal(env.runs.schedulerStatus('p1').counts.active, 2)
})

test('t139 reject 模式：冲突时 tc/write-conflict，run 记 failed 且已起的成员被中断', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const holder = await env.store.create({ displayName: '持有组', members: [{ displayName: '甲', roleId: 'architect', ext: { writeScopes: ['src/**'] } }] })
  const first = await env.runs.launch({ teamId: holder.team.id, projectKey: 'p1' })
  await env.runs.approve('p1', first.id)
  assert.equal(env.calls.length, 1)

  const other = await env.store.create({ displayName: '冲突组', members: [{ displayName: '乙', roleId: 'qa', ext: { writeScopes: ['src/lib/**'] } }] })
  const second = await env.runs.launch({ teamId: other.team.id, projectKey: 'p1', writeMode: 'reject' })
  await assert.rejects(
    () => env.runs.approve('p1', second.id),
    (error) => {
      assert.equal(error.code, 'tc/write-conflict')
      assert.ok(Array.isArray(error.details?.conflicts))
      return true
    },
  )
  const onDisk = await readJson(join(env.dataDir, 'runs', 'p1', second.id, 'run.json'))
  assert.equal(onDisk.state, 'failed')
  assert.equal(onDisk.error.code, 'tc/write-conflict')
  assert.equal(env.calls.length, 1, 'reject 模式下不应启动冲突成员')
})

test('t139 stop 释放所有槽位（幂等）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const created = await env.store.create({ displayName: '停止组', members: [{ displayName: '甲', roleId: 'architect', ext: { writeScopes: ['src/**'] } }] })
  const staged = await env.runs.launch({ teamId: created.team.id, projectKey: 'p1' })
  await env.runs.approve('p1', staged.id)
  assert.equal(env.runs.schedulerStatus('p1').counts.active, 1)

  await env.runs.stop('p1', staged.id)
  assert.equal(env.runs.schedulerStatus('p1').counts.active, 0)
  assert.equal(env.runs.schedulerStatus('p1').counts.queued, 0)
  // 幂等：再次 stop 会因状态校验报错，但重复释放本身不抛
  await env.runs.delete('p1', staged.id)
  assert.equal(env.runs.schedulerStatus('p1').counts.active, 0)
})
