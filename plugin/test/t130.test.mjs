/**
 * t130：桥就绪核对（重启后 qa/用户要验的那一组方法，先在桥层跑一遍）。
 *
 * 用 mock cordis ctx 抓取 `connection.fetch.register`，再按 UI 的调用形状逐个打：
 * `health / members.get / members.upsert / members.setRole / inbox.list / approvals.list /
 *  budget.get / tasks.gate / templates.list / data.exportCsv / runs.memberMessages / runs.sendMessage / context.summary`
 * —— 断言都返回 `{ok:true}`（业务上可以是 unknown/unsupported，但**不能**是 tc/forbidden/404 路由缺失）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../index.js'

function makeCtx() {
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
    subagents: {
      getProvider: () => undefined,
      sendMessage: async () => ({}),
    },
    agentTeams: { listTasks: () => [], createTask: async () => ({}), updateTask: async () => ({}) },
  }
  return { ctx, routes }
}

test('t130 桥就绪：12 个方法都不返回 tc/forbidden（路由与方法都在）', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tc-t130-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dataDir = join(root, 'team-console')
  const { ctx, routes } = makeCtx()
  apply(ctx, { dataDir })
  const route = routes[0]
  const call = async (method, args = {}) => {
    const response = await route.fetch(
      new Request('http://127.0.0.1/api/team-console/api', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ method, args }),
      }),
    )
    const body = await response.json().catch(() => ({}))
    return { status: response.status, body }
  }
  const waitReady = async () => {
    const deadline = Date.now() + 10000
    while (Date.now() < deadline) {
      const probe = await call('health').catch(() => null)
      if (probe?.body?.ok === true) return probe.body
      await new Promise((resolve) => setTimeout(resolve, 30))
    }
    throw new Error('health 未在 10s 内就绪')
  }

  const health = await waitReady()
  assert.match(String(health.result.version), /^\d+\.\d+\.\d+$/, 'health.version 应是语义化版本')

  // 造一个团队 + 一个角色，供成员相关方法使用
  await mkdir(join(dataDir, 'roles'), { recursive: true })
  await writeFile(
    join(dataDir, 'roles', 'architect.json'),
    JSON.stringify({ schemaVersion: 1, id: 'architect', roleName: 'architect', displayName: 'architect', description: '', prompt: '你是架构师。', promptSha256: 'x', provider: 'skyze', model: 'm', tools: ['read'], skills: [], enabled: true, revision: 1 }, null, 2),
    'utf8',
  )
  const created = await call('teams.create', { displayName: '就绪组', members: [{ displayName: '甲', roleId: 'architect' }] })
  assert.equal(created.body.ok, true, JSON.stringify(created.body))
  const teamId = created.body.result.team.id
  const memberId = created.body.result.team.members[0].id

  const cases = [
    ['members.get', { teamId, memberId }],
    ['members.upsert', { teamId, member: { id: memberId, displayName: '甲', roleId: 'architect', limits: { maxConcurrent: 1, retry: 1, timeoutSec: 30 } } }],
    ['members.setRole', { teamId, memberId, roleId: 'architect' }],
    ['inbox.list', {}],
    ['approvals.list', { pending: true }],
    ['budget.get', {}],
    ['tasks.gate', { runId: 'r_none', taskId: 'task_none' }],
    ['templates.list', {}],
    ['data.exportCsv', { kind: 'teams' }],
    ['context.summary', { teamId }],
  ]
  for (const [method, args] of cases) {
    const response = await call(method, args)
    assert.equal(response.body.ok, true, `${method} 应 ok:true，实际 ${JSON.stringify(response.body).slice(0, 200)}`)
    if (response.body.error) assert.notEqual(response.body.error.code, 'tc/forbidden', `${method} 不应 tc/forbidden`)
  }

  // t161 补齐的方法：桥层必须可达且返回业务结果（不能 404 / forbidden）
  const cases2 = [
    ['teams.duplicate', { teamId }],
    ['members.list', { teamId }],
    ['members.rename', { teamId, memberId, displayName: '甲' }],
    ['members.setEnabled', { teamId, memberId, enabled: true }],
    ['members.summary', { teamId }],
    ['members.rebuildSession', { teamId, memberId }],
    ['audit.recent', { teamId, limit: 5 }],
    ['console.teamCount', {}],
  ]
  for (const [method, args] of cases2) {
    const response = await call(method, args)
    assert.notEqual(response.status, 404, `${method} 不应 404`)
    if (response.body.ok === false) {
      assert.notEqual(response.body.error?.code, 'tc/forbidden', `${method} 不应 forbidden`)
    } else {
      assert.equal(response.body.ok, true, `${method} 应 ok:true，实际 ${JSON.stringify(response.body).slice(0, 200)}`)
    }
  }
  // unarchive 需要幂等：团队未归档时 changed:false
  const unarchive = await call('teams.unarchive', { teamId })
  assert.notEqual(unarchive.status, 404)
  assert.equal(unarchive.body.ok, true)

  // runs.delete：无该 run 时必须是业务错误（tc/not-found），不能 404「未知方法」
  const deleted = await call('runs.delete', { projectKey: 'selftest', runId: 'r_none' })
  assert.notEqual(deleted.status, 404, 'runs.delete 不应 404（方法必须注册）')
  if (deleted.body.ok === false) assert.notEqual(deleted.body.error?.code, 'tc/forbidden')

  // 运行相关：桥层只验「方法存在且不是 forbidden/404」——mock ctx 没有活跃父会话，
  // runs.launch 会返回 tc/no-live-parent（业务错误，不是路由缺失）。
  const launched = await call('runs.launch', { teamId, projectKey: 'selftest' })
  if (launched.body.ok === false) {
    assert.equal(launched.body.error.code, 'tc/no-live-parent')
    assert.notEqual(launched.status, 404)
  } else {
    const runId = launched.body.result.id ?? launched.body.result.runId
    const memberMessages = await call('runs.memberMessages', { runId, memberId, projectKey: 'selftest' })
    assert.equal(memberMessages.body.ok, true, JSON.stringify(memberMessages.body).slice(0, 200))
    assert.equal(memberMessages.body.result.partial, true)
  }
  // sendMessage 在无 run 时也必须是业务错误（而不是 forbidden/404）
  const sent = await call('runs.sendMessage', { runId: 'r_none', projectKey: 'selftest', text: 'ping', to: memberId })
  assert.equal(sent.body.ok, false)
  assert.ok(['tc/no-session', 'tc/not-found', 'tc/validation'].includes(sent.body.error.code), 'sendMessage 错误码异常：' + sent.body.error.code)

  // 模板 save/apply 也验一下（依赖上面创建的团队）
  const saved = await call('templates.save', { name: '就绪模板', teamId })
  assert.equal(saved.body.ok, true, JSON.stringify(saved.body).slice(0, 200))
  const applied = await call('templates.apply', { templateId: saved.body.result.id, teamName: '模板就绪组' })
  assert.equal(applied.body.ok, true, JSON.stringify(applied.body).slice(0, 200))
  const removed = await call('templates.delete', { id: saved.body.result.id })
  assert.equal(removed.body.ok, true)
})
