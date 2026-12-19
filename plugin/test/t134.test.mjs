/**
 * t134（G14）：健康灯聚合——正常 / 部分缺失 / 全缺失三种场景。
 * G7（写范围排队）本轮只保留独立模块，不接 launch 生命周期（见 03 §44）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { createService } from '../index.js'
import { healthLights } from '../lib/health-lights.js'

test('G14 正常：五盏灯齐全，overall=ok', async () => {
  const now = Date.parse('2026-12-16T00:00:00.000Z')
  const lights = await healthLights(
    {
      snapshot: async () => ({ counts: { teams: 1, members: 2, roles: 9 } }),
      health: async () => ({ version: '0.10.0', ok: true }),
      listRuns: async () => [
        { id: 'r1', state: 'running', createdAt: '2026-12-15T00:00:00.000Z', members: [{ status: 'running' }] },
        { id: 'r2', state: 'stopped', createdAt: '2026-12-14T00:00:00.000Z', members: [] },
      ],
      schedulerStatus: () => ({ mode: 'queue', counts: { active: 1, queued: 0 }, active: [], queued: [] }),
    },
    { nowMs: now },
  )
  assert.equal(lights.lights.data.ok, true)
  assert.equal(lights.lights.data.latestDate, '2026-12-15T00:00:00.000Z')
  assert.equal(lights.lights.data.lagDays, 1)
  assert.equal(lights.lights.scheduler.ok, true)
  assert.equal(lights.lights.members.ok, true)
  assert.equal(lights.lights.members.active, 1)
  assert.equal(lights.lights.members.total, 2)
  assert.equal(lights.lights.bridge.ok, true)
  assert.equal(lights.lights.bridge.version, '0.10.0')
  assert.equal(lights.lights.clock.ok, null, '时钟偏差不可测 → null，不假绿')
  assert.match(lights.lights.clock.reason, /没有第二个时钟源/)
  assert.equal(lights.overall, 'unknown', '有一项 null 就不能说 ok')
  assert.equal(typeof lights.checkedAt, 'string')
})

test('G14 部分缺失：无 run / 无调度器 / 无编制 → ok:null + reason，不假绿', async () => {
  const lights = await healthLights(
    {
      snapshot: async () => ({ counts: { teams: 0, members: 0, roles: 9 } }),
      health: async () => ({ ok: true }),
      listRuns: async () => [],
      schedulerStatus: () => null,
    },
    { nowMs: Date.parse('2026-12-16T00:00:00.000Z') },
  )
  assert.equal(lights.lights.data.ok, null)
  assert.match(lights.lights.data.reason, /没有任何运行记录/)
  assert.equal(lights.lights.scheduler.ok, null)
  assert.match(lights.lights.scheduler.reason, /调度器未接入/)
  assert.equal(lights.lights.members.ok, null)
  assert.match(lights.lights.members.reason, /没有任何成员/)
  assert.equal(lights.lights.bridge.ok, null)
  assert.match(lights.lights.bridge.reason, /health\.version/)
  assert.equal(lights.overall, 'unknown')
})

test('G14 全缺失：所有依赖抛错 → 全部 ok:null + reason（不崩）', async () => {
  const boom = async () => {
    throw new Error('storage down')
  }
  const lights = await healthLights({
    snapshot: boom,
    health: boom,
    listRuns: boom,
    schedulerStatus: () => {
      throw new Error('no scheduler')
    },
  })
  for (const key of ['data', 'scheduler', 'members', 'bridge', 'clock']) {
    assert.ok(lights.lights[key], `${key} 必须存在`)
    assert.equal(lights.lights[key].ok, null, `${key}.ok 必须是 null`)
    assert.ok(typeof lights.lights[key].reason === 'string' && lights.lights[key].reason !== '', `${key} 必须有 reason`)
  }
  assert.equal(lights.overall, 'unknown')
})

test('G14 数据滞后超阈值 → data.ok=false + reason', async () => {
  const now = Date.parse('2026-12-16T00:00:00.000Z')
  const lights = await healthLights(
    {
      snapshot: async () => ({ counts: { members: 1 } }),
      health: async () => ({ version: '0.10.0' }),
      listRuns: async () => [{ id: 'r1', state: 'stopped', createdAt: '2026-12-01T00:00:00.000Z' }],
      schedulerStatus: () => ({ counts: { active: 0, queued: 0 } }),
    },
    { nowMs: now, lagWarnDays: 7 },
  )
  assert.equal(lights.lights.data.ok, false)
  assert.equal(lights.lights.data.lagDays, 15)
  assert.equal(lights.overall, 'warn')
})

test('服务门面：health.lights 与 scheduler.status 已挂上（无 runs 时明确 unavailable）', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tc-t134-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = new TeamConsoleStore({ dataDir: join(root, 'team-console'), version: '0.10.0-test' })
  await store.init()
  const service = createService(store, { defaultDataDir: store.dataDir, runsFor: () => null, rolesSource: join(root, 'roles.json'), selfTest: null })
  try {
    const lights = await service.health.lights()
    assert.deepEqual(Object.keys(lights.lights).sort(), ['bridge', 'clock', 'data', 'members', 'scheduler'])
    assert.equal(lights.lights.bridge.ok, true, 'health.version 可读')
    const status = service.scheduler.status({ projectKey: 'p1' })
    assert.equal(status.mode, 'unavailable')
    assert.match(status.reason, /拉起链路未就绪/)
  } finally {
    await store.close().catch(() => {})
  }
})
