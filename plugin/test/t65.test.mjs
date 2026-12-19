/**
 * t65：浏览器桥路由必须是带 `/api` 前缀的完整路径（DSH 0.3 connection 只派发 /api 前缀的
 * exact Fetch 路由；旧路径（不带 `/api` 前缀的那个）会被 `endpointFromPath` 拒绝/落到静态 WebServer 的 405）。
 *
 * 用 mock cordis ctx 抓取 `connection.fetch.register` 的注册对象，再直接调用它的 `fetch`
 * 证明 `POST /api/team-console/api` 返回 `{ok:true, …}`。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { apply, API_ROUTE_PATH } from '../index.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** 最小 cordis ctx：只实现 apply() 实际用到的面。 */
function makeCtx() {
  const routes = []
  const noop = () => () => {}
  const scope = {
    effect: (fn) => {
      fn()
      return noop()
    },
    connection: {
      fetch: {
        register: (route) => {
          routes.push(route)
          return noop()
        },
      },
    },
  }
  const ctx = {
    effect: (fn) => {
      fn()
      return noop()
    },
    provide: () => noop(),
    logger: { info: () => {}, warn: () => {} },
    tools: { register: () => noop() },
    on: () => noop(),
    inject: (_services, callback) => callback(scope),
    agents: { list: () => [], get: () => undefined, withInitiator: (_agent, fn) => fn() },
    subagents: { getProvider: () => undefined, sendMessage: async () => ({}) },
    agentTeams: { listTasks: () => [], createTask: async () => ({}), updateTask: async () => ({}) },
  }
  return { ctx, routes }
}

/** 轮询等待（apply 的 store.init 是异步的）。 */
async function waitFor(predicate, label, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`等待超时：${label}`)
}
test('桥路由：注册路径必须是 /api/team-console/api（完整前缀）', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tc-t65-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dataDir = join(root, 'team-console')
  const { ctx, routes } = makeCtx()

  apply(ctx, { dataDir })
  await waitFor(() => existsSync(join(dataDir, 'layout.json')), '启动自检完成（layout.json）')

  assert.equal(routes.length, 1, '应只注册一条 exact Fetch 路由')
  const route = routes[0]
  assert.equal(route.path, '/api/team-console/api')
  assert.equal(route, route)
  assert.deepEqual(route.methods, ['POST'], '只接受 POST（写操作由 Connection 同源/认证栅栏保护）')
  assert.equal(API_ROUTE_PATH, '/api/team-console/api', '导出的常量必须带 /api 前缀')
  // layout.json 已在上面 waitFor 里断言
})

test('桥处理：POST /api/team-console/api {method:"health"} → {ok:true, result.dataDir}', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tc-t65-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dataDir = join(root, 'team-console')
  const { ctx, routes } = makeCtx()
  apply(ctx, { dataDir })
  const route = routes[0]
  // t65 曾在此处只等 layout.json 出现，但 store.init 是异步的：health 可能在 layoutVersion 就绪前被调用（并行跑时偶发 null）。
  // 改为轮询一次真实 health 调用，直到 layoutVersion 就绪。
  const healthBody = async () => {
    const probe = await route.fetch(
      new Request('http://127.0.0.1/api/team-console/api', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ method: 'health' }),
      }),
    )
    return probe.json()
  }
  await waitFor(() => true, 'noop')
  let ready = null
  const deadline = Date.now() + 10000
  while (Date.now() < deadline) {
    const body = await healthBody().catch(() => null)
    if (body?.ok === true && body?.result?.layoutVersion === 2) {
      ready = body
      break
    }
    await new Promise((resolve) => setTimeout(resolve, 30))
  }
  assert.ok(ready !== null, 'health 未在 10s 内就绪（layoutVersion=2）')

  const request = new Request('http://127.0.0.1/api/team-console/api', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ method: 'health' }),
  })
  const response = await route.fetch(request)
  assert.equal(response.status, 200, '不能用 405/404 冒充成功')
  const body = await response.json()
  assert.equal(body.ok, true)
  assert.ok(String(body.result?.dataDir ?? '').includes('team-console'))
  assert.equal(body.result?.layoutVersion, 2)

  // 未知方法 → 400 + tc/validation（白名单兜底）
  const bad = await route.fetch(
    new Request('http://127.0.0.1/api/team-console/api', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ method: 'nope.nope' }),
    }),
  )
  assert.equal(bad.status, 400)
  assert.equal((await bad.json()).error.code, 'tc/validation')
})

test('全仓无未加 /api 前缀的旧路径；常量定义带前缀', async () => {
  const files = ['index.js', 'client.js', join('ui', 'panel.js')]
  for (const file of files) {
    const text = await readFile(join(ROOT, file), 'utf8')
    assert.equal(
      /(?<!\/api)\/team-console\/api/.test(text),
      false,
      `${file} 仍残留未带 /api 前缀的旧路径`,
    )
  }
  const index = await readFile(join(ROOT, 'index.js'), 'utf8')
  const client = await readFile(join(ROOT, 'client.js'), 'utf8')
  const panel = await readFile(join(ROOT, 'ui', 'panel.js'), 'utf8')
  assert.equal((index.match(/API_ROUTE_PATH = '\/api\/team-console\/api'/g) ?? []).length, 1, 'index.js 常量定义应唯一')
  assert.equal((client.match(/API_PATH = '\/api\/team-console\/api'/g) ?? []).length, 1, 'client.js（生成物）常量定义应唯一')
  assert.equal((panel.match(/API_PATH = '\/api\/team-console\/api'/g) ?? []).length, 1, 'ui/panel.js（源）常量定义应唯一')
})
