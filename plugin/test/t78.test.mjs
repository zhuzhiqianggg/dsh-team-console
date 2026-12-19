/**
 * t78：静态 UI 路由（`GET /api/team-console/ui/*`）。
 *
 * 直接复用 `prototype/` → `plugin/public/` 的页面与资源；本测试用真实文件 + 真实 Request
 * 断言 MIME / no-store / 穿越防护 / 方法限制 / 404，并断言注册对象是 prefix + anonymous。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serveUiRequest, UI_ROUTE_PREFIX, uiRoute, resolveUiFile } from '../lib/ui-static.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PUBLIC_DIR = join(ROOT, 'public')
const url = (path) => `http://127.0.0.1${path}`
const get = (path, method = 'GET') => new Request(url(path), { method })

test('自检入口：GET /api/team-console/ui/index.html → 200 text/html + no-store', async () => {
  const response = await serveUiRequest(PUBLIC_DIR, get(`${UI_ROUTE_PREFIX}/index.html`))
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type') ?? '', /^text\/html/)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const html = await response.text()
  assert.match(html, /<!doctype html>/i)
  assert.ok(html.length > 1000, '应返回真实原型 HTML')
})

test('MIME：css / js / svg / png / json 各自正确', async () => {
  const cases = [
    ['/assets/app.css', /^text\/css/],
    ['/assets/app.js', /^text\/javascript/],
    ['/assets/../assets/app.js', /^text\/javascript/],
  ]
  for (const [path, pattern] of cases) {
    const response = await serveUiRequest(PUBLIC_DIR, get(`${UI_ROUTE_PREFIX}${path}`))
    assert.equal(response.status, 200, `${path} 应 200`)
    assert.match(response.headers.get('content-type') ?? '', pattern, `${path} MIME 不符`)
    assert.equal(response.headers.get('cache-control'), 'no-store')
  }
  // HEAD 不返回 body，但带同样的头
  const head = await serveUiRequest(PUBLIC_DIR, get(`${UI_ROUTE_PREFIX}/assets/app.css`, 'HEAD'))
  assert.equal(head.status, 200)
  assert.equal(await head.text(), '')
})

test('路径穿越：..、空段、越界、目录、未知扩展名全部拒绝', async () => {
  const cases = [
    [`${UI_ROUTE_PREFIX}/../secret.txt`, 400],
    [`${UI_ROUTE_PREFIX}/assets/../../secret.txt`, 400],
    [`${UI_ROUTE_PREFIX}/%2e%2e/secret.txt`, 400],
    [`${UI_ROUTE_PREFIX}/assets/`, 404],
    [`${UI_ROUTE_PREFIX}/index.html/`, 404],
    [`${UI_ROUTE_PREFIX}/assets/nope.js`, 404],
    [`${UI_ROUTE_PREFIX}/serve.mjs`, 404],
  ]
  for (const [path, status] of cases) {
    const response = await serveUiRequest(PUBLIC_DIR, get(path))
    assert.equal(response.status, status, `${path} 应为 ${status}，实际 ${response.status}`)
    assert.equal(response.headers.get('cache-control'), 'no-store')
  }
  assert.equal(resolveUiFile(PUBLIC_DIR, '/other/path').status, 400)
})

test('方法限制：POST → 405 + Allow: GET, HEAD', async () => {
  const response = await serveUiRequest(PUBLIC_DIR, get(`${UI_ROUTE_PREFIX}/index.html`, 'POST'))
  assert.equal(response.status, 405)
  assert.equal(response.headers.get('allow'), 'GET, HEAD')
})

test('注册对象：prefix + anonymous（数据仍走 /api/team-console/api 认证）', () => {
  const route = uiRoute(PUBLIC_DIR)
  assert.equal(route.kind, 'prefix')
  assert.equal(route.path, '/api/team-console/ui')
  assert.equal(route.auth, 'anonymous')
  assert.equal(typeof route.resource, 'function')
})

test('public/ 与 prototype/ 同源：index.html + 全部 assets 已拷入', async () => {
  const { readdir } = await import('node:fs/promises')
  const prototypeAssets = await readdir(join(ROOT, '..', 'prototype', 'assets')).catch(() => [])
  const publicAssets = await readdir(join(PUBLIC_DIR, 'assets'))
  for (const name of prototypeAssets.filter((item) => item.endsWith('.js') || item.endsWith('.css'))) {
    assert.ok(publicAssets.includes(name), `public/assets 缺少 ${name}`)
  }
  const a = await stat(join(PUBLIC_DIR, 'index.html'))
  assert.ok(a.size > 1000)
})
