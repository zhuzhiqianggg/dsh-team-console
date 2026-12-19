/**
 * t88：`data.stats` 与团队 `defaults` 补齐（原型崩溃 / tc-forbidden 根因）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TeamConsoleStore } from '../lib/store.js'
import { dataStats } from '../lib/data-io.js'
import { apply } from '../index.js'
import { TEAM_DEFAULTS, withTeamDefaults } from '../lib/team-defaults.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'))

async function makeStore() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t88-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.9.1-test' })
  await store.init()
  return {
    root,
    dataDir,
    store,
    async cleanup() {
      await store.close().catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

/** 造一份「旧版」team.json：没有 defaults 字段（真实历史数据的形状）。 */
async function writeLegacyTeam(dataDir, id, extra = {}) {
  const dir = join(dataDir, 'teams', id)
  await mkdir(dir, { recursive: true })
  const now = new Date().toISOString()
  const team = {
    schemaVersion: 2,
    id,
    displayName: `旧团队 ${id.slice(-4)}`,
    description: 'legacy',
    goal: '',
    tags: [],
    archived: false,
    revision: 1,
    createdAt: now,
    updatedAt: now,
    members: [],
    ext: null,
    ...extra,
  }
  await writeFile(join(dir, 'team.json'), JSON.stringify(team, null, 2), 'utf8')
  return team
}

test('defaults：旧 team.json 无 defaults → teams.get 仍返回 maxMembers/requireApproval/projectHint', async (t) => {
  const env = await makeStore()
  t.after(() => env.cleanup())
  await writeLegacyTeam(env.dataDir, 't_aaaaaaaa')

  const { team } = await env.store.get('t_aaaaaaaa')
  assert.equal(team.defaults.maxMembers, TEAM_DEFAULTS.maxMembers)
  assert.equal(team.defaults.maxMembers, 8)
  assert.equal(team.defaults.requireApproval, true)
  assert.equal(team.defaults.projectHint, null)
  // 读取层补齐不写盘
  const onDisk = await readJson(join(env.dataDir, 'teams', 't_aaaaaaaa', 'team.json'))
  assert.equal(onDisk.defaults, undefined, '不应把 defaults 写回历史文件')
})

test('defaults：legacy workspaceHint 兼容读、maxMembers 收敛到 1–32', async () => {
  assert.equal(withTeamDefaults({ defaults: { workspaceHint: '/x/y' } }).defaults.projectHint, '/x/y')
  assert.equal(withTeamDefaults({ defaults: { projectHint: '/a' } }).defaults.projectHint, '/a')
  assert.equal(withTeamDefaults({ defaults: { maxMembers: 99 } }).defaults.maxMembers, 32)
  assert.equal(withTeamDefaults({ defaults: { maxMembers: 0 } }).defaults.maxMembers, 1)
  assert.equal(withTeamDefaults({ defaults: { maxMembers: 'x' } }).defaults.maxMembers, 8)
  assert.equal(withTeamDefaults({ defaults: { requireApproval: false } }).defaults.requireApproval, false)
  // 不修改入参
  const input = { defaults: { maxMembers: 99 } }
  withTeamDefaults(input)
  assert.equal(input.defaults.maxMembers, 99)
})

test('defaults：teams.list 的每条摘要都带 defaults（表格读 maxMembers 不再崩）', async (t) => {
  const env = await makeStore()
  t.after(() => env.cleanup())
  await writeLegacyTeam(env.dataDir, 't_bbbbbbbb')
  const created = await env.store.create({ displayName: '新团队' })
  const { teams } = await env.store.list()
  assert.ok(teams.length >= 2)
  for (const team of teams) {
    assert.ok(team.defaults, `${team.id} 缺 defaults`)
    assert.equal(typeof team.defaults.maxMembers, 'number')
  }
  assert.ok(teams.some((team) => team.id === created.team.id))
})

test('data.stats：计数与 console.snapshot 同源，runs 实扫，lastUpdatedAt 是 ISO', async (t) => {
  const env = await makeStore()
  t.after(() => env.cleanup())

  // 一个旧团队 + 一个归档团队 + 一个 run
  await writeLegacyTeam(env.dataDir, 't_cccccccc')
  const created = await env.store.create({ displayName: '有运行的团队' })
  await env.store.archive(created.team.id)
  const runDir = join(env.dataDir, 'runs', 'ws1_1234567890ab', 'r_TEST0001')
  await mkdir(runDir, { recursive: true })
  await writeFile(join(runDir, 'run.json'), JSON.stringify({ id: 'r_TEST0001', teamId: created.team.id, state: 'stopped', revision: 1 }), 'utf8')

  const stats = await dataStats(env.store)
  const snapshot = await env.store.snapshot()
  assert.equal(stats.teams, snapshot.counts.teams)
  assert.equal(stats.archived, snapshot.counts.archived)
  assert.equal(stats.members, snapshot.counts.members)
  assert.equal(stats.roles, snapshot.counts.roles)
  assert.equal(stats.projects, snapshot.counts.projects)
  // 注意：直接写盘的 legacy 团队不在索引里（snapshot 只数索引）——这里断言的是「与 snapshot 同源」。
  assert.equal(stats.archived, 1)
  assert.equal(stats.runs, 1)
  assert.ok(typeof stats.lastUpdatedAt === 'string' && !Number.isNaN(Date.parse(stats.lastUpdatedAt)))
})

test('桥白名单：POST {method:"data.stats"} 返回 ok:true 与计数', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tc-t88-bridge-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dataDir = join(root, 'team-console')
  const routes = []
  const noop = () => () => {}
  const scope = { effect: (fn) => (fn(), noop()), connection: { fetch: { register: (route) => (routes.push(route), noop()) } } }
  const ctx = {
    effect: (fn) => (fn(), noop()),
    provide: () => noop(),
    logger: { info: () => {}, warn: () => {} },
    tools: { register: () => noop() },
    on: () => noop(),
    inject: (_services, callback) => callback(scope),
    agents: { list: () => [], get: () => undefined, withInitiator: (_a, fn) => fn() },
    subagents: { getProvider: () => undefined, sendMessage: async () => ({}) },
    agentTeams: { listTasks: () => [], createTask: async () => ({}), updateTask: async () => ({}) },
  }
  apply(ctx, { dataDir })
  const route = routes[0]

  const call = async (method) => {
    const response = await route.fetch(
      new Request('http://127.0.0.1/api/team-console/api', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ method }),
      }),
    )
    return { status: response.status, body: await response.json() }
  }

  const deadline = Date.now() + 5000
  let stats = null
  while (Date.now() < deadline) {
    const probe = await call('data.stats').catch(() => null)
    if (probe?.body?.ok === true) {
      stats = probe
      break
    }
    await new Promise((resolve) => setTimeout(resolve, 30))
  }
  assert.ok(stats !== null, 'data.stats 未在 5s 内就绪')
  assert.equal(stats.status, 200)
  assert.deepEqual(
    Object.keys(stats.body.result).sort(),
    ['archived', 'lastUpdatedAt', 'members', 'projects', 'roles', 'runs', 'teams'],
  )

  // teams.get 也经桥补齐 defaults
  const created = await call('teams.create')
  assert.equal(created.body.ok, false, 'teams.create 缺参数应报错（白名单存在）')
  assert.equal(created.body.error.code, 'tc/validation')
})

test('public 资源仍可服务（回归：路由未受影响）', async () => {
  const html = await readFile(join(ROOT, 'public', 'index.html'), 'utf8')
  assert.match(html, /<!doctype html>/i)
})
