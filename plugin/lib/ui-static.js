/**
 * 静态资源服务（t78）：把前端原型（`prototype/` → `plugin/public/`）原样挂到
 * `GET /api/team-console/ui/*`，面板用 iframe 直接复用同一套页面，不另写一套 UI。
 *
 * 安全口径：
 *   - 只读 `publicDir` 内的普通文件；`..`、绝对路径、符号链接逃逸一律拒绝；
 *   - MIME 白名单（html/js/css/svg/png/jpg/json/ico/woff2/map）；
 *   - `cache-control: no-store`（改原型后刷新即生效）；
 *   - 只接受 GET/HEAD；其它方法 405 + `Allow: GET, HEAD`。
 *
 * 认证口径（见 03 §32）：路由本身 `auth: 'anonymous'`（与 DSH 静态前端一致），
 * iframe 子资源拿不到 Bearer 头也能加载；**数据仍走 `/api/team-console/api`**，
 * 那条路由由 Connection 认证栅栏保护（未认证 401）。
 */
import { createReadStream } from 'node:fs'
import { stat, realpath } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'

/** 路由前缀（对外唯一常量）。 */
export const UI_ROUTE_PREFIX = '/api/team-console/ui'

/** 扩展名 → MIME。 */
export const MIME_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.htm', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
  ['.ico', 'image/x-icon'],
  ['.json', 'application/json; charset=utf-8'],
  ['.map', 'application/json; charset=utf-8'],
  ['.woff2', 'font/woff2'],
  ['.woff', 'font/woff'],
  ['.txt', 'text/plain; charset=utf-8'],
])

const DENY_HEADERS = { 'cache-control': 'no-store' }

/** 统一错误响应（不泄露真实路径）。 */
function errorResponse(status, message, extraHeaders = {}) {
  const body = JSON.stringify({ ok: false, error: { code: status === 404 ? 'ui/not-found' : status === 405 ? 'ui/method-not-allowed' : 'ui/bad-path', message } })
  return new Response(body, {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...DENY_HEADERS, ...extraHeaders },
  })
}

/**
 * 把 URL 路径解析成 `publicDir` 内的绝对文件路径。
 * @param {string} publicDir
 * @param {string} pathname 例如 `/api/team-console/ui/assets/app.css`
 * @returns {{ ok: true, file: string, rel: string } | { ok: false, status: number, message: string }}
 */
export function resolveUiFile(publicDir, pathname) {
  let decoded
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return { ok: false, status: 400, message: '路径编码非法' }
  }
  if (!decoded.startsWith(`${UI_ROUTE_PREFIX}/`)) {
    return { ok: false, status: 400, message: `路径必须以 ${UI_ROUTE_PREFIX}/ 开头` }
  }
  const relRaw = decoded.slice(UI_ROUTE_PREFIX.length + 1)
  if (relRaw === '' || relRaw.endsWith('/')) {
    return { ok: false, status: 404, message: '需要具体文件名（目录不列表）' }
  }
  if (relRaw.includes('\0')) return { ok: false, status: 400, message: '路径含非法字符' }
  const segments = relRaw.split('/')
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return { ok: false, status: 400, message: '路径不允许为空段/./..' }
  }
  const root = resolve(publicDir)
  const file = resolve(root, normalize(relRaw))
  if (file !== root && !file.startsWith(root + sep)) {
    return { ok: false, status: 400, message: '路径越界' }
  }
  return { ok: true, file, rel: relRaw }
}

/**
 * 处理一次 UI 静态请求。
 * @param {string} publicDir
 * @param {Request} request
 * @returns {Promise<Response>}
 */
export async function serveUiRequest(publicDir, request) {
  const method = (request.method ?? 'GET').toUpperCase()
  if (method !== 'GET' && method !== 'HEAD') {
    return errorResponse(405, '只支持 GET/HEAD', { allow: 'GET, HEAD' })
  }
  const url = new URL(request.url)
  const resolved = resolveUiFile(publicDir, url.pathname)
  if (!resolved.ok) return errorResponse(resolved.status, resolved.message)

  // 符号链接逃逸防护：真实路径也必须落在 publicDir 内。
  let real
  try {
    real = await realpath(resolved.file)
  } catch {
    return errorResponse(404, '文件不存在')
  }
  const rootReal = await realpath(resolve(publicDir)).catch(() => resolve(publicDir))
  if (real !== rootReal && !real.startsWith(rootReal + sep)) return errorResponse(400, '路径越界')

  let info
  try {
    info = await stat(real)
  } catch {
    return errorResponse(404, '文件不存在')
  }
  if (!info.isFile()) return errorResponse(404, '不是文件')

  const ext = extname(real).toLowerCase()
  const type = MIME_TYPES.get(ext)
  if (type === undefined) return errorResponse(404, `不支持的资源类型 ${ext || '(无扩展名)'}`)

  const headers = {
    'content-type': type,
    'content-length': String(info.size),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  }
  if (method === 'HEAD') return new Response(null, { status: 200, headers })

  const stream = createReadStream(real)
  const body = await new Promise((resolveBody, reject) => {
    const chunks = []
    stream.on('data', (chunk) => chunks.push(chunk))
    stream.on('end', () => resolveBody(Buffer.concat(chunks)))
    stream.on('error', reject)
  }).catch(() => null)
  if (body === null) return errorResponse(404, '文件读取失败')
  return new Response(body, { status: 200, headers })
}

/** 供 index.js 注册的 route 描述（kind/auth/resource 一次写清）。 */
export function uiRoute(publicDir) {
  return {
    kind: 'prefix',
    path: UI_ROUTE_PREFIX,
    auth: 'anonymous',
    resource: (request) => serveUiRequest(publicDir, request),
  }
}
