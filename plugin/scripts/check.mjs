/**
 * 静态自检：不启动 DSH、不写磁盘，只核对本包内部一致性。
 *
 *   node scripts/check.mjs        # 清单 / 槽位 / 版本 / locale / 图标 / 持久化层结构
 *   node --test test/             # 持久化层行为测试（独立临时目录）
 *
 * 检查项：
 *   1. package.json 的 dsh.bundle.patch / dsh.client / exports 齐备；
 *   2. cordis.patch.yml 只有一个 insert，行 id 与包名一致；
 *   3. client.js 的 main key 与 sidebar.panellist id 相同，且等于补丁 id；
 *   4. 三处版本号一致（package.json / index.js / client.js）；
 *   5. Host 入口不直接做文件 IO（写盘只在 lib/ 里，便于集中审计）；
 *   6. 持久化层模块齐全，且关键不变量在代码里（原子写、CAS、200 窗口、quarantine）；
 *   7. locale meta 齐备、detail 文件存在、icon 合规；
 *   8. 测试文件齐全。
 */
import { readFileSync, existsSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
const checks = []

function check(name, run) {
  try {
    const detail = run()
    checks.push(`PASS  ${name}${detail ? ` — ${detail}` : ''}`)
  } catch (error) {
    failures.push(`FAIL  ${name} — ${error instanceof Error ? error.message : String(error)}`)
  }
}

const read = (relative) => readFileSync(join(ROOT, relative), 'utf8')
const assert = (condition, message) => {
  if (!condition) throw new Error(message)
}

const pkg = JSON.parse(read('package.json'))
const patch = read('cordis.patch.yml')
const client = read('client.js')
const host = read('index.js')

check('package name', () => {
  assert(pkg.name === '@local/dsh-team-console', `期望 @local/dsh-team-console，实际 ${pkg.name}`)
  return pkg.name
})

check('package type=module', () => {
  assert(pkg.type === 'module', 'package.json 需要 "type": "module"')
  return pkg.type
})

check('dsh.bundle.patch', () => {
  assert(pkg.dsh?.bundle?.patch === './cordis.patch.yml', 'dsh.bundle.patch 应指向 ./cordis.patch.yml')
  assert(existsSync(join(ROOT, 'cordis.patch.yml')), 'cordis.patch.yml 不存在')
  return pkg.dsh.bundle.patch
})

check('dsh.client', () => {
  const clientDecl = pkg.dsh?.client ?? {}
  assert(clientDecl.platform === 'web', 'dsh.client.platform 应为 web')
  const required = [
    '@deepseek-ai/dsh-client-ui-slots',
    '@deepseek-ai/dsh-client-ui-primitives',
    '@deepseek-ai/dsh-client-locale',
  ]
  for (const name of required) {
    assert(clientDecl.inject?.includes(name), `dsh.client.inject 缺少 ${name}`)
  }
  return `${clientDecl.platform}; inject=${clientDecl.inject.length}`
})

check('exports', () => {
  assert(pkg.exports?.['.'] === './index.js', 'exports["."] 应为 ./index.js')
  assert(pkg.exports?.['./client'] === './client.js', 'exports["./client"] 应为 ./client.js')
  assert(pkg.exports?.['./locale/*.json'], '缺少 exports["./locale/*.json"]')
  assert(pkg.exports?.['./icon'] === './icon.svg', 'exports["./icon"] 应为 ./icon.svg')
  return 'index.js / client.js / locale / icon'
})

check('patch row', () => {
  const inserts = patch.match(/^\s*-\s*insert:/gm) ?? []
  assert(inserts.length === 1, `cordis.patch.yml 应只有 1 个 insert，实际 ${inserts.length}`)
  assert(/id:\s*team-console\b/.test(patch), '补丁行 id 应为 team-console')
  assert(/name:\s*'@local\/dsh-team-console'/.test(patch), "补丁行 name 应为 '@local/dsh-team-console'")
  return 'id=team-console'
})

check('client slot ids agree', () => {
  assert(/PANEL_ID\s*=\s*'team-console'/.test(client), "client.js 的 PANEL_ID 应为 'team-console'")
  assert(client.includes("ctx.slots.inject('main'"), 'client.js 未注册 main 槽位')
  assert(client.includes("ctx.slots.inject('sidebar.panellist'"), 'client.js 未注册 sidebar.panellist')
  return 'main key = sidebar id = team-console'
})

check('version strings agree', () => {
  assert(host.includes(`PACKAGE_VERSION = '${pkg.version}'`), 'index.js 的 PACKAGE_VERSION 与 package.json 不一致')
  assert(client.includes(`VERSION = '${pkg.version}'`), 'client.js 的 VERSION 与 package.json 不一致')
  return pkg.version
})

check('host entry does no direct file IO', () => {
  for (const banned of ['writeFileSync', 'mkdirSync', 'appendFileSync', 'openSync', 'createWriteStream']) {
    assert(!host.includes(banned), `index.js 不应直接使用 ${banned}（写盘只允许在 lib/ 内）`)
  }
  assert(!/from 'node:fs\/promises'/.test(host), 'index.js 不应直接 import node:fs/promises')
  return 'index.js 只做编排'
})

check('storage modules present', () => {
  const modules = ['errors', 'fsx', 'lock', 'layout', 'jsonl', 'quarantine', 'validate', 'store', 'roles', 'launch', 'agent-host', 'project', 'roles-store', 'data-io', 'builder', 'selftest-log', 'selftest-evidence', 'ui-static', 'team-defaults', 'member-contract', 'inbox', 'approvals', 'usage', 'gates', 'member-role', 'templates', 'csv', 'context', 'member-detail', 'member-write', 'goal', 'memory', 'health-lights', 'write-scheduler', 'member-chat', 'builtin-roles', 'usage-ledger', 'ask', 'agents-live', 'args-normalize', 'pricing', 'project-lifecycle', 'skills']
  for (const name of modules) {
    assert(existsSync(join(ROOT, 'lib', `${name}.js`)), `缺少 lib/${name}.js`)
  }
  return modules.join(', ')
})

check('role mirror is read-only by design', () => {
  const roles = read('lib/roles.js')
  assert(roles.includes('mirror') && roles.includes('readOnly: true'), '镜像文件必须带 mirror.readOnly = true')
  assert(/MIRRORED_FIELDS/.test(roles), '缺少镜像字段清单 MIRRORED_FIELDS')
  assert(/promptSha256/.test(roles), '缺少 promptSha256')
  assert(/history\.jsonl/.test(roles), '缺少 <roleId>.history.jsonl')
  for (const banned of ['writeFile(', 'rm(', 'unlink(']) {
    assert(!roles.includes(banned), `lib/roles.js 不应直接调用 ${banned}（写盘走 fsx）`)
  }
  assert(existsSync(join(ROOT, 'scripts', 'mirror-roles.mjs')), '缺少 scripts/mirror-roles.mjs')
  const detail = read('docs/DETAIL.md')
  assert(/只读镜像/.test(detail), 'docs/DETAIL.md 必须写明「只读镜像」')
  assert(/roles\.json 仍是唯一真源|唯一真源/.test(detail), 'docs/DETAIL.md 必须写明 roles.json 仍是唯一真源')
  return 'mirror.readOnly / sha256 / history / 文档口径'
})

check('storage invariants in code', () => {
  const fsx = read('lib/fsx.js')
  const store = read('lib/store.js')
  const jsonl = read('lib/jsonl.js')
  const layout = read('lib/layout.js')
  assert(fsx.includes('handle.sync()'), '原子写必须 fsync 数据')
  assert(/renameWithRetry/.test(fsx), '原子写必须走 rename 重试（Windows）')
  assert(/RENAME_ATTEMPTS\s*=\s*3/.test(fsx), 'rename 重试次数应为 3')
  assert(/TcError\('tc\/conflict'/.test(store), '团队/索引 CAS 冲突必须抛 tc/conflict')
  assert(/expectedRevision/.test(store), '写路径必须支持 expectedRevision')
  assert(/AUDIT_WINDOW\s*=\s*200/.test(store), '审计窗口应为 200')
  assert(/rollWindow/.test(jsonl), 'jsonl 应提供窗口轮转')
  assert(/readOnly/.test(store), '写锁抢不到应转只读')
  assert(/LAYOUT_VERSION\s*=\s*2/.test(layout), 'layoutVersion 应为 2')
  assert(/incidents/.test(layout), 'layout 应维护 incidents 账本')
  return 'atomic/fsync/rename×3, CAS=409, window=200, read-only, layout=2'
})

check('tests present', () => {
  const tests = ['store.test.mjs', 'audit.test.mjs', 'recovery.test.mjs', 'roles.test.mjs', 'launch.test.mjs', 'project.test.mjs', 't51.test.mjs', 't53.test.mjs', 't55.test.mjs', 't61.test.mjs', 't65.test.mjs', 't67.test.mjs', 't70.test.mjs', 't78.test.mjs', 't88.test.mjs', 't96.test.mjs', 't99.test.mjs', 't104.test.mjs', 't115.test.mjs', 't120.test.mjs', 't124.test.mjs', 't130.test.mjs', 't133.test.mjs', 't134.test.mjs', 't139.test.mjs', 't142.test.mjs', 't145.test.mjs', 't147.test.mjs', 't150.test.mjs', 't154.test.mjs', 't162.test.mjs', 't156.test.mjs', 't159.test.mjs', 't169.test.mjs', 't171.test.mjs', 't172.test.mjs', 't176.test.mjs', 't178.test.mjs', 't179.test.mjs', 't182.test.mjs', 't185.test.mjs', 't187.test.mjs', 't190.test.mjs', 't198.test.mjs', 't200.test.mjs', 't202.test.mjs', 't204.test.mjs', 't210-helpers.test.mjs', 't216.test.mjs', 't220.test.mjs']
  for (const name of tests) assert(existsSync(join(ROOT, 'test', name)), `缺少 test/${name}`)
  // 支撑件放 test-support/：放 test/ 下会被 `node --test` 默认发现，导致与 npm test 计数不一致（t63/F2）
  assert(existsSync(join(ROOT, 'test-support', 'helpers.mjs')), '缺少 test-support/helpers.mjs')
  assert(!existsSync(join(ROOT, 'test', 'helpers.mjs')), 'test/helpers.mjs 不应存在（会污染 node --test 计数）')
  return tests.join(', ')
})

check('locale meta', () => {
  for (const file of ['locale/zh.json', 'locale/en.json']) {
    const dict = JSON.parse(read(file))
    assert(typeof dict.meta?.title === 'string' && dict.meta.title.length > 0, `${file} 缺少 meta.title`)
    assert(
      typeof dict.meta?.description === 'string' && dict.meta.description.length > 0,
      `${file} 缺少 meta.description`,
    )
    assert(dict.meta?.detail === 'docs/DETAIL.md', `${file} 的 meta.detail 应为 docs/DETAIL.md`)
  }
  assert(existsSync(join(ROOT, 'docs/DETAIL.md')), 'docs/DETAIL.md 不存在')
  return 'zh + en'
})

check('icon', () => {
  assert(existsSync(join(ROOT, 'icon.svg')), 'icon.svg 不存在')
  const bytes = statSync(join(ROOT, 'icon.svg')).size
  assert(bytes > 0 && bytes < 256 * 1024, `icon.svg 体积异常：${bytes} B`)
  return `${bytes} B`
})

for (const line of checks) console.log(line)
for (const line of failures) console.log(line)

if (failures.length > 0) {
  console.log(`\n${failures.length} failed, ${checks.length} passed`)
  process.exitCode = 1
} else {
  console.log(`\n${checks.length} checks passed`)
}
