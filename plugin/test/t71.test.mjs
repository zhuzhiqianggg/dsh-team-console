import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildClient } from '../scripts/build-client.mjs'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const client = readFileSync(join(ROOT, 'client.js'), 'utf8')

test('F8 guard: client.js 必须与 ui/* 装配结果逐字一致', () => {
  assert.equal(client, buildClient(ROOT), 'client.js 与源不一致：运行 node scripts/build-client.mjs')
})

test('F8 guard: 旧文案不再进入最终 bundle', () => {
  assert.equal(client.includes('只读 · Host teamConsole'), false, '旧 subtitle 仍在 client.js')
  assert.equal(client.includes("'可读'"), false, '旧「可读」徽章仍在 client.js')
  assert.equal(client.includes('Host teamConsole · 写操作按权限执行'), true, '新 subtitle 未进入 bundle')
})

test('F8 guard: Host 桥前缀在生成物中完整', () => {
  assert.equal(client.includes("API_PATH = '/api/team-console/api'"), true)
  assert.equal(/(?<!\/api)\/team-console\/api/.test(client), false)
})

test('t79 guard: main 面板为 Host 原型 iframe', () => {
  assert.equal(client.includes("index.html?v="), true)
  assert.equal(client.includes("React.createElement('iframe'"), true)
  assert.equal(client.includes('tc-frame-error'), true)
})

test('t81 guard: 父页 postMessage 路由 origin/source/白名单/错误透传', () => {
  const assembly = readFileSync(join(ROOT, 'ui', 'assembly.js'), 'utf8')
  assert.equal(assembly.includes('event.origin !== window.location.origin'), true)
  assert.equal(assembly.includes('event.source !== frame.contentWindow'), true)
  assert.equal(assembly.includes('WHITELIST.has(data.method)'), true)
  assert.equal(assembly.includes("code: 'tc/forbidden'"), true)
  assert.equal(assembly.includes("type: 'tc:res'"), true)
})

test('t81 guard: iframe 侧只走 postMessage，无直接 fetch API', () => {
  const host = readFileSync(join(ROOT, 'public', 'assets', 'host.js'), 'utf8')
  assert.match(host, /tc:req/)
  assert.equal(host.includes('tc/timeout'), true)
  assert.equal(/fetch\(\s*['"]\/api\/team-console\/api/.test(host), false)
  assert.match(host, /tc:pong/)
})

test('t84 guard: 父页先注册 message 再设 iframe src；host boot 先 ping', () => {
  const assembly = readFileSync(join(ROOT, 'ui', 'assembly.js'), 'utf8')
  assert.equal(assembly.indexOf("window.addEventListener('message'") < assembly.indexOf('setActiveSrc(src)'), true)
  assert.equal(assembly.includes("setError('tc/timeout：iframe 未完成 tc:ping/tc:pong 握手')"), true)
  const host = readFileSync(join(ROOT, 'public', 'assets', 'host.js'), 'utf8')
  assert.equal(host.indexOf('function ping()') < host.indexOf('async function load()'), true)
  assert.match(host, /await ping\(\);[\s\S]{0,120}await load\(\)/)
})

test('t89 guard: 握手 timer 清于 tc:ping/tc:req；defaults/data.stats 兜底', () => {
  const assembly = readFileSync(join(ROOT, 'ui', 'assembly.js'), 'utf8')
  assert.match(assembly, /tc:ping[\s\S]{0,120}clearTimeout\(pongTimer\)/)
  assert.match(assembly, /if \(pongTimer\) \{ clearTimeout\(pongTimer\); pongTimer = null \}/)
  const host = readFileSync(join(ROOT, 'public', 'assets', 'host.js'), 'utf8')
  assert.match(host, /maxMembers:8/)
  assert.match(host, /counts:function\(\)/)
  assert.equal(/fetch\(\s*['"]\/api\/team-console\/api/.test(host), false)
})

test('t92 guard: 父页白名单含 data.stats', () => {
  const assembly = readFileSync(join(ROOT, 'ui', 'assembly.js'), 'utf8')
  assert.equal(/'data\.stats'/.test(assembly), true)
  assert.equal(assembly.includes("'data.stats'"), true)
})

test('t92 guard: remote host 暴露 persistence.available=true', () => {
  const host = readFileSync(join(ROOT, 'public', 'assets', 'host.js'), 'utf8')
  assert.match(host, /persistence:\{available:true,reason:''\}/)
})

test('t93 guard: counts 本地返回 snapshot.counts，无数据 stale', () => {
  const host = readFileSync(join(ROOT, 'public', 'assets', 'host.js'), 'utf8')
  assert.match(host, /counts:function\(\)/)
  assert.match(host, /stale:true/)
  assert.equal(host.includes("call('data.stats'"), false)
})

test('t94 guard: iframe src 与 index 资源都带 ?v=', () => {
  assert.match(client, /index\.html\?v=/)
  for (const file of [join(ROOT, '..', 'prototype', 'index.html'), join(ROOT, 'public', 'index.html')]) {
    const html = readFileSync(file, 'utf8')
    assert.equal(html.includes('http-equiv="cache-control"'), true)
    assert.equal(/assets\/[^"?]+\?v=/.test(html), true)
    assert.equal(/src="assets\/[^"?]+"/.test(html), false)
  }
})

test('t95 guard: 角色/成员数组防御 + 视图错误边界', () => {
  const roles = readFileSync(join(ROOT, '..', 'prototype', 'assets', 'views-roles.js'), 'utf8')
  assert.match(roles, /\(role\.prompt \|\| ''\)\.length/)
  assert.match(roles, /\(role\.tools \|\| \[\]\)\.length/)
  assert.match(roles, /\(role\.skills \|\| \[\]\)\.length/)
  assert.match(roles, /role\.fallbacks/)
  const team = readFileSync(join(ROOT, '..', 'prototype', 'assets', 'views-team.js'), 'utf8')
  assert.match(team, /\(team\.members \|\| \[\]\)/)
  const app = readFileSync(join(ROOT, '..', 'prototype', 'assets', 'app.js'), 'utf8')
  assert.match(app, /catch \(err\)[\s\S]{0,120}errorView\(err\)/)
  assert.match(app, /function errorView/)
})

test('t97 guard: boot 自动重试 + ready + 成功清错 + 诊断', () => {
  const host = readFileSync(join(ROOT, 'public', 'assets', 'host.js'), 'utf8')
  assert.match(host, /const delays=\[0,300,800\]/)
  assert.match(host, /ready:ready,get bootInfo/)
  assert.match(host, /bootInfo\.attempts=i\+1/)
  const app = readFileSync(join(ROOT, '..', 'prototype', 'assets', 'app.js'), 'utf8')
  assert.match(app, /if \(state\.host\.ready\) await state\.host\.ready/)
  assert.match(app, /诊断：attempts/)
})

test('t98 guard: preflight 不容忍 null model/defaults，角色数组防御', () => {
  const model = readFileSync(join(ROOT, '..', 'prototype', 'assets', 'model.js'), 'utf8')
  assert.match(model, /team\.defaults = team\.defaults \|\| \{\}/)
  assert.match(model, /if \(!team\.defaults\.model\) warnings\.push/)
  assert.match(model, /else if \(!findModel\(team\.defaults\.model\.provider/)
  assert.match(model, /const unknownTools = .*\(role\.tools \|\| \[\]\)/)
})

test('t100 guard: 不再依赖 data.stats，counts 本地返回，per-view safeView', () => {
  for (const root of [join(ROOT, '..', 'prototype'), join(ROOT, 'public')]) {
    const data = readFileSync(join(root, 'assets', 'views-data.js'), 'utf8')
    const teams = readFileSync(join(root, 'assets', 'views-teams.js'), 'utf8')
    const actions = readFileSync(join(root, 'assets', 'actions.js'), 'utf8')
    const host = readFileSync(join(root, 'assets', 'host.js'), 'utf8')
    assert.equal(data.includes('data.stats'), false)
    assert.equal(teams.includes('data.stats'), false)
    assert.equal(actions.includes('data.stats'), false)
    assert.match(data, /app\.host\.counts\(\)/)
    assert.match(host, /counts:function\(\)/)
    assert.match(host, /stale:true/)
  }
  const app = readFileSync(join(ROOT, '..', 'prototype', 'assets', 'app.js'), 'utf8')
  assert.match(app, /const safeView = fn =>/)
})

test('t101 guard: settingsTab 对 defaults/gates/budget 缺失安全', () => {
  const team = readFileSync(join(ROOT, '..', 'prototype', 'assets', 'views-team.js'), 'utf8')
  assert.match(team, /const defaults = team\.defaults \|\| \{\}/)
  assert.match(team, /const rp = defaults\.reviewPolicy \|\| \{\}/)
  assert.match(team, /const gates = team\.gates \|\| \{\}/)
  assert.match(team, /const budget = team\.budget \|\| \{\}/)
  assert.match(team, /value: rp\[key\] == null \? '' : String\(rp\[key\]\)/)
})

test('t106 guard: P0 桥方法白名单与三态文案', () => {
  const assembly = readFileSync(join(ROOT, 'ui', 'assembly.js'), 'utf8')
  for (const method of ['inbox.list', 'inbox.ack', 'inbox.markAll', 'approvals.list', 'approvals.answer', 'approvals.reject', 'usage.summary', 'budget.get', 'budget.set', 'tasks.gate']) {
    assert.equal(assembly.includes("'" + method + "'"), true)
  }
  const host = readFileSync(join(ROOT, 'public', 'assets', 'host.js'), 'utf8')
  assert.match(host, /inbox:safeProxy\('inbox'/)
  const app = readFileSync(join(ROOT, '..', 'prototype', 'assets', 'app.js'), 'utf8')
  assert.match(app, /收件箱通道未接入/)
  assert.match(app, /暂无新消息/)
})

test('t112 guard: tasks.gate/approvals/budget.set 接线', () => {
  const board = readFileSync(join(ROOT, '..', 'prototype', 'assets', 'views-board.js'), 'utf8')
  assert.match(board, /tasks\.gate/)
  assert.match(board, /gate\.unknown === true/)
  const app = readFileSync(join(ROOT, '..', 'prototype', 'assets', 'app.js'), 'utf8')
  assert.match(app, /approvals\.list/)
  assert.match(app, /审批通道未接入/)
  const data = readFileSync(join(ROOT, '..', 'prototype', 'assets', 'views-data.js'), 'utf8')
  assert.match(data, /budget\.set/)
})

test('t113 guard: 待审批异步计数 + options 渲染', () => {
  const app = readFileSync(join(ROOT, '..', 'prototype', 'assets', 'app.js'), 'utf8')
  assert.match(app, /pending-approval-count/)
  assert.match(app, /refreshPendingApprovals/)
  assert.match(app, /item\.options/)
  assert.match(app, /提交答案/)
  assert.match(app, /已回复/)
})

test('t114 guard: P0 调用统一 safeCall 降级不抛', () => {
  const host = readFileSync(join(ROOT, 'public', 'assets', 'host.js'), 'utf8')
  assert.match(host, /async function safeCall/)
  assert.match(host, /catch\(e\)\{console\.warn\('\[tc-optional\]'[\s\S]{0,160}unsupported:true/)
  assert.match(host, /inbox:safeProxy\('inbox'/)
  assert.match(host, /approvals:safeProxy\('approvals'/)
  assert.match(host, /tasks:safeProxy\('tasks'/)
  assert.match(host, /stats:function\(\)\{return safeCall\('data\.stats'/)
})

test('t118 guard: remote 去模拟 scrub + Host 文案', () => {
  const app = readFileSync(join(ROOT, '..', 'prototype', 'assets', 'app.js'), 'utf8')
  assert.match(app, /scrubRemoteSimulation/)
  assert.match(app, /window\.__TC_REMOTE__/)
  const data = readFileSync(join(ROOT, '..', 'prototype', 'assets', 'views-data.js'), 'utf8')
  assert.match(data, /启动 \/ 暂停 \/ 结束均调用 Host/)
  const html = readFileSync(join(ROOT, '..', 'prototype', 'index.html'), 'utf8')
  assert.equal(html.includes('phase-1 prototype'), false)
  assert.match(html, /Host teamConsole/)
})

test('t128 guard: 无 Run 看板空态，不读 info.run.ext', () => {
  const board = readFileSync(join(ROOT, '..', 'prototype', 'assets', 'views-board.js'), 'utf8')
  assert.match(board, /if \(!run\) \{/)
  assert.match(board, /该团队暂无运行/)
  assert.equal(board.includes('info.run.ext'), false)
})

test('t130 guard: stopped 状态兜底 + members.get 白名单 + 动态版本/状态数据', () => {
  const model = readFileSync(join(ROOT, '..', 'prototype', 'assets', 'model.js'), 'utf8')
  assert.match(model, /stopped: \{ label:/)
  assert.match(model, /RUN_STATE_META\[run\.state\] \|\| \{ label:/)
  const assembly = readFileSync(join(ROOT, 'ui', 'assembly.js'), 'utf8')
  assert.equal(assembly.includes("'members.get'"), true)
  const app = readFileSync(join(ROOT, '..', 'prototype', 'assets', 'app.js'), 'utf8')
  assert.match(app, /refreshStatusExtras/)
  assert.match(app, /Host teamConsole · /)
})

test('t131 guard: 父页永不悬挂 + 成员状态兜底 + health 版本', () => {
  const assembly = readFileSync(join(ROOT, 'ui', 'assembly.js'), 'utf8')
  assert.match(assembly, /tc\/timeout/)
  assert.match(assembly, /AbortSignal\.timeout/)
  assert.match(assembly, /\[tc-bridge\]/)
  const model = readFileSync(join(ROOT, '..', 'prototype', 'assets', 'model.js'), 'utf8')
  assert.match(model, /stopped: \{ label:/)
  const app = readFileSync(join(ROOT, '..', 'prototype', 'assets', 'app.js'), 'utf8')
  assert.match(app, /refreshHostVersion/)
})

test('t79 guard: main 面板必须是指向 Host 静态路由的 iframe', () => {
  assert.equal(client.includes("index.html?v="), true)
  assert.equal(client.includes("React.createElement('iframe'"), true)
  assert.equal(client.includes('tc-frame-error'), true)
})

test('t153/t155 guard: proxy 参数映射 + 两参 sendMessage 清零', () => {
  const host = readFileSync(join(ROOT, 'public', 'assets', 'host.js'), 'utf8')
  assert.match(host, /function mapPayload\(prefix,name,args\)/)
  assert.match(host, /prefix==='runs'[\s\S]{0,600}name==='sendMessage'/)
  assert.match(host, /prefix==='members'[\s\S]{0,400}name==='upsert'/)
  const collab = readFileSync(join(ROOT, '..', 'prototype', 'assets', 'views-collab.js'), 'utf8')
  assert.equal(/runs\.sendMessage\(run\.runId,/.test(collab), false)
  assert.equal(/runs\.sendMessage\(runId,/.test(collab), false)
  assert.match(collab, /runs\.sendMessage\(\{ runId:/)
})

test('t155 guard: 20+ 方法 payload 形状', () => {
  const host = readFileSync(join(ROOT, 'public', 'assets', 'host.js'), 'utf8')
  const line = host.split('\n').find(l => l.includes('function mapPayload('))
  const fn = new Function(line + '; return mapPayload')()
  assert.deepEqual(fn('members', 'get', ['t1', 'm1', { x: 1 }]), { teamId: 't1', memberId: 'm1', x: 1 })
  assert.deepEqual(fn('members', 'upsert', ['t1', 'm1', { displayName: 'a' }]), { teamId: 't1', memberId: 'm1', displayName: 'a' })
  assert.deepEqual(fn('members', 'upsert', ['t1', { displayName: 'a' }]), { teamId: 't1', displayName: 'a' })
  assert.deepEqual(fn('runs', 'get', ['p', 'r']), { projectKey: 'p', runId: 'r' })
  assert.deepEqual(fn('runs', 'sendMessage', ['r', { to: 'm', text: 'hi' }]), { runId: 'r', to: 'm', text: 'hi' })
  assert.deepEqual(fn('runs', 'memberMessages', ['r', 'm', { limit: 30 }]), { runId: 'r', memberId: 'm', limit: 30 })
  assert.deepEqual(fn('runs', 'events', ['r']), { runId: 'r' })
  assert.deepEqual(fn('runs', 'setGoal', ['r', { title: 'x' }]), { runId: 'r', title: 'x' })
  assert.deepEqual(fn('runs', 'getGoal', ['r']), { runId: 'r' })
  assert.deepEqual(fn('memory', 'list', ['member', { limit: 20 }]), { scope: 'member', limit: 20 })
  assert.deepEqual(fn('memory', 'delete', ['member', 'id1']), { scope: 'member', id: 'id1' })
  assert.deepEqual(fn('memory', 'export', ['team']), { scope: 'team' })
  assert.deepEqual(fn('roles', 'get', ['r1']), { roleId: 'r1' })
  assert.deepEqual(fn('roles', 'update', ['r1', { enabled: true }]), { roleId: 'r1', patch: { enabled: true } })
  assert.deepEqual(fn('roles', 'install', [['r1', 'r2']]), { roleIds: ['r1', 'r2'] })
  assert.deepEqual(fn('teams', 'create', [{ displayName: 'x' }]), { input: { displayName: 'x' } })
  assert.deepEqual(fn('teams', 'get', ['t1']), { teamId: 't1' })
  assert.deepEqual(fn('teams', 'archive', ['t1', { expectedRevision: 2 }]), { teamId: 't1', expectedRevision: 2 })
  assert.deepEqual(fn('members', 'chat', ['t1', 'm1', { text: 'hi' }]), { teamId: 't1', memberId: 'm1', text: 'hi' })
  assert.deepEqual(fn('members', 'rebuildSession', ['t1', 'm1']), { teamId: 't1', memberId: 'm1' })
})
