/**
 * @local/dsh-team-console — Client half (M2-g).
 * Generated from ui/*.js; do not edit by hand.
 * Run node scripts/build-client.mjs after changing ui/*.js.
 * Host bridge: /api/team-console/api.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-team-console',
  factory(require) {
    const React = require('react')
    const VERSION = '0.10.41'
    const __defs = new Map()
    const __define = (id, fn) => __defs.set(id, fn)
    const __normalize = (value) => {
      const parts = []
      for (const part of String(value).split('/')) {
        if (!part || part === '.') continue
        if (part === '..') parts.pop()
        else parts.push(part)
      }
      return './' + parts.join('/')
    }
    const __resolve = (id, parent) => {
      if (!id.startsWith('.')) return id
      const base = String(parent || './ui/panel.js')
      const dir = base.includes('/') ? base.slice(0, base.lastIndexOf('/')) : ''
      return __normalize(dir + '/' + id)
    }
    const __cache = new Map()
    const __require = (id, parent) => {
      const key = __resolve(id, parent)
      if (__cache.has(key)) return __cache.get(key).exports
      const fn = __defs.get(key)
      if (!fn) throw new Error('team-console ui: module not found ' + key)
      const module = { exports: {} }
      __cache.set(key, module)
      fn(module, module.exports, (next) => __require(next, key), React)
      return module.exports
    }
__define("./ui/format.js", function(module, exports, require, React) {
/* Shared formatting for the read-only team console (plain CommonJS module). */
'use strict'

function fmtTime(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function relTime(value) {
  if (!value) return '—'
  const then = new Date(value).getTime()
  if (Number.isNaN(then)) return '—'
  const diff = Date.now() - then
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return Math.floor(diff / 60_000) + ' 分钟前'
  if (diff < 86_400_000) return Math.floor(diff / 3_600_000) + ' 小时前'
  return Math.floor(diff / 86_400_000) + ' 天前'
}

function fmtNum(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  if (Math.abs(value) >= 1000) {
    const k = value / 1000
    return (Math.abs(k) >= 100 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')) + 'k'
  }
  return String(Math.round(value))
}

function truncate(value, max) {
  const text = String(value ?? '')
  return text.length > max ? text.slice(0, max - 1) + '…' : text
}

const TASK_STATES = {
  done: '已完成', running: '执行中', blocked: '等待依赖', pending: '待派发',
  failed: '失败', cancelled: '已取消', deleted: '已删除', in_progress: '执行中',
  completed: '已完成', claimed: '已认领',
}

function stateLabel(state) {
  return TASK_STATES[state] ?? state ?? '—'
}

function stateTone(state) {
  if (state === 'completed' || state === 'done') return 'ok'
  if (state === 'in_progress' || state === 'running' || state === 'claimed') return 'accent'
  if (state === 'pending' || state === 'staged') return 'idle'
  if (state === 'failed') return 'danger'
  if (state === 'cancelled' || state === 'deleted') return 'muted'
  if (state === 'blocked') return 'warn'
  return 'muted'
}

function initial(name) {
  const text = String(name ?? '').trim()
  if (!text) return '?'
  return Array.from(text)[0].toUpperCase()
}

function modelName(model) {
  if (!model) return '跟随角色'
  if (typeof model === 'string') return model
  return model.model || model.provider || '—'
}

module.exports = { fmtTime, relTime, fmtNum, truncate, stateLabel, stateTone, initial, modelName }

});

__define("./ui/dag.js", function(module, exports, require, React) {
/* Pure DAG derivation for the read-only board. Copied from prototype/assets/dag.js. */
'use strict'

const STATE_ORDER = ['running', 'blocked', 'pending', 'failed', 'cancelled', 'done']
const STATE_RANK = Object.fromEntries(STATE_ORDER.map((state, index) => [state, index]))

function normalizeTask(task) {
  return {
    id: String(task.id ?? task.taskId ?? ''),
    title: String(task.title ?? task.subject ?? task.id ?? ''),
    status: String(task.status ?? 'pending'),
    dependencies: Array.isArray(task.dependencies) ? task.dependencies.map(String) : [],
    assignee: task.assignee ?? task.assigneeMemberId ?? null,
    attempt: task.attempt ?? 1,
  }
}

function deriveTaskStates(tasks) {
  const list = (Array.isArray(tasks) ? tasks : []).map(normalizeTask)
  const byId = new Map(list.map((task) => [task.id, task]))
  const completed = new Set(list.filter((task) => task.status === 'completed' || task.status === 'done').map((task) => task.id))
  const states = new Map()
  for (const task of list) {
    let state = task.status === 'in_progress' ? 'running' : task.status
    if (state === 'completed') state = 'done'
    if (state === 'claimed') state = 'running'
    if (state === 'pending' && task.dependencies.some((dep) => !completed.has(dep))) state = 'blocked'
    if (!STATE_RANK[state]) state = 'pending'
    states.set(task.id, { state, blockedBy: task.dependencies.filter((dep) => !completed.has(dep)) })
  }
  return { tasks: list, byId, states, completed }
}

function detectCycle(tasks) {
  const list = (Array.isArray(tasks) ? tasks : []).map(normalizeTask)
  const indegree = new Map(list.map((task) => [task.id, 0]))
  const outgoing = new Map(list.map((task) => [task.id, []]))
  for (const task of list) {
    for (const dep of task.dependencies) {
      if (!indegree.has(dep)) continue
      indegree.set(task.id, indegree.get(task.id) + 1)
      outgoing.get(dep).push(task.id)
    }
  }
  const queue = [...indegree.entries()].filter(([, n]) => n === 0).map(([id]) => id)
  let seen = 0
  while (queue.length) {
    const id = queue.shift()
    seen += 1
    for (const next of outgoing.get(id) ?? []) {
      indegree.set(next, indegree.get(next) - 1)
      if (indegree.get(next) === 0) queue.push(next)
    }
  }
  return seen !== list.length
}

function layerTasks(tasks) {
  const list = (Array.isArray(tasks) ? tasks : []).map(normalizeTask)
  if (detectCycle(list)) return { ok: false, reason: 'cycle', layers: [], tasks: list }
  const byId = new Map(list.map((task) => [task.id, task]))
  const remaining = new Set(list.map((task) => task.id))
  const layers = []
  while (remaining.size) {
    const ready = [...remaining].filter((id) => (byId.get(id).dependencies ?? []).every((dep) => !remaining.has(dep)))
    if (!ready.length) return { ok: false, reason: 'cycle', layers: [], tasks: list }
    ready.sort((a, b) => a.localeCompare(b))
    layers.push(ready.map((id) => byId.get(id)))
    ready.forEach((id) => remaining.delete(id))
  }
  return { ok: true, layers, tasks: list }
}

function edgesOf(tasks) {
  const list = (Array.isArray(tasks) ? tasks : []).map(normalizeTask)
  const derived = deriveTaskStates(list)
  const edges = []
  for (const task of list) {
    for (const dep of task.dependencies) {
      if (!derived.byId.has(dep)) continue
      edges.push({ from: dep, to: task.id, state: derived.states.get(dep).state === 'done' ? 'satisfied' : 'blocking' })
    }
  }
  return edges
}

module.exports = { STATE_ORDER, STATE_RANK, normalizeTask, deriveTaskStates, detectCycle, layerTasks, edgesOf }

});

__define("./ui/board.js", function(module, exports, require, React) {
/* Read-only run board: metrics, task strip, dependency graph. */
'use strict'

const format = require('./format.js')
const dag = require('./dag.js')

const NODE_W = 220
const NODE_H = 68
const GAP_X = 54
const GAP_Y = 28

function titleLines(title) {
  const text = String(title || '')
  return [format.truncate(text, 26), text.length > 26 ? format.truncate(text.slice(26), 26) : '']
}

function stateTone(state) {
  return format.stateTone(state)
}

function Metrics({ run, tasks }) {
  const members = run?.members ?? []
  const running = members.filter((member) => member.status === 'running').length
  const done = tasks.filter((task) => task.status === 'completed' || task.status === 'done').length
  const percent = tasks.length ? Math.round((done / tasks.length) * 100) : null
  const usage = run?.usage ?? run?.tokens ?? null
  return React.createElement('div', { className: 'tc-metrics' },
    metric('进度', percent == null ? '—' : percent + '%', tasks.length ? done + '/' + tasks.length + ' tasks' : '无 tasks[]，N/A'),
    metric('活跃成员', running + ' / ' + members.length, 'running / 总成员'),
    metric('Token 四桶', usage ? format.fmtNum(usage.input ?? 0) + ' / ' + format.fmtNum(usage.output ?? 0) : '—', usage ? '缓存 ' + format.fmtNum(usage.cacheRead ?? 0) + ' / 推理 ' + format.fmtNum(usage.reasoning ?? 0) : 'run.json 无 token 来源，N/A'),
    metric('缓存命中', run?.cache?.hitRate != null ? run.cache.hitRate + '%' : '—', 'derived；无来源显示 N/A'))
}

function metric(label, value, sub) {
  return React.createElement('div', { className: 'tc-metric' },
    React.createElement('span', { className: 'tc-metric-label' }, label),
    React.createElement('strong', { className: 'tc-metric-value' }, value),
    React.createElement('span', { className: 'tc-metric-sub' }, sub ?? ''))
}

function TaskStrip({ tasks }) {
  const counts = {}
  for (const task of tasks) counts[task.status] = (counts[task.status] || 0) + 1
  const legend = ['pending', 'in_progress', 'blocked', 'completed', 'failed', 'cancelled'].map((state) =>
    React.createElement('span', { key: state, className: 'tc-legend-item' },
      React.createElement('i', { className: 'tc-legend-dot tc-strip-cell--' + stateTone(state) }),
      format.stateLabel(state) + ' ' + (counts[state] || 0)))
  if (!tasks.length) return React.createElement('div', { className: 'tc-strip tc-strip--empty' },
    React.createElement('span', { className: 'tc-muted tc-small' }, '6 态任务条带（0 条；Host Run 无 tasks[]）'), legend)
  return React.createElement('div', { className: 'tc-strip', role: 'list', 'aria-label': '任务状态条带' },
    legend,
    tasks.map((task) => React.createElement('span', {
      key: task.id, role: 'listitem', className: 'tc-strip-cell tc-strip-cell--' + stateTone(task.status),
      title: task.id + ' · ' + task.title + ' · ' + format.stateLabel(task.status),
    }, React.createElement('b', null, task.id), React.createElement('span', null, task.title))))
}

function Graph({ tasks }) {
  const [scale, setScale] = React.useState(1)
  const [offset, setOffset] = React.useState({ x: 0, y: 0 })
  const [drag, setDrag] = React.useState(null)
  const [selected, setSelected] = React.useState(null)
  const [collapsed, setCollapsed] = React.useState(false)
  const [help, setHelp] = React.useState(false)
  const [narrow, setNarrow] = React.useState(false)
  React.useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined
    const query = window.matchMedia('(max-width: 900px)')
    const update = () => setNarrow(query.matches)
    update()
    query.addEventListener?.('change', update)
    return () => query.removeEventListener?.('change', update)
  }, [])
  const layout = dag.layerTasks(tasks)
  if (!layout.ok) {
    return React.createElement('div', { className: 'tc-callout tc-callout--warn' }, '任务依赖存在环（数据异常）；已降级为分组列表。')
  }
  const positions = new Map()
  layout.layers.forEach((layer, col) => layer.forEach((task, row) => {
    positions.set(task.id, { x: 24 + col * (NODE_W + GAP_X), y: 24 + row * (NODE_H + GAP_Y) })
  }))
  const width = Math.max(320, 24 + layout.layers.length * (NODE_W + GAP_X))
  const maxRows = Math.max(1, ...layout.layers.map((layer) => layer.length))
  const height = Math.max(120, 24 + maxRows * (NODE_H + GAP_Y))
  const states = dag.deriveTaskStates(tasks)
  const edges = dag.edgesOf(tasks)
  const nodes = []
  layout.layers.forEach((layer) => layer.forEach((task) => {
    const pos = positions.get(task.id)
    const state = states.states.get(task.id)?.state || 'pending'
    const compact = scale < 0.7
    const [line1, line2] = titleLines(task.title)
    nodes.push(React.createElement('g', { key: task.id, transform: `translate(${pos.x},${pos.y})`, onClick: () => setSelected(task), style: { cursor: 'pointer' } },
      React.createElement('title', null, task.id + ' · ' + task.title + ' · ' + format.stateLabel(state)),
      React.createElement('rect', { className: 'tc-dag-node tc-dag-node--' + state, width: NODE_W, height: NODE_H, rx: 8 }),
      React.createElement('text', { className: 'tc-dag-id', x: 10, y: 20 }, task.id),
      compact ? null : React.createElement('text', { className: 'tc-dag-title', x: 10, y: 37 }, line1),
      compact || !line2 ? null : React.createElement('text', { className: 'tc-dag-title', x: 10, y: 51 }, line2),
      React.createElement('text', { className: 'tc-dag-state', x: NODE_W - 10, y: NODE_H - 9, textAnchor: 'end' }, format.stateLabel(state))))
  }))
  const lines = edges.map((edge, index) => {
    const from = positions.get(edge.from)
    const to = positions.get(edge.to)
    if (!from || !to) return null
    const x1 = from.x + NODE_W
    const y1 = from.y + NODE_H / 2
    const x2 = to.x
    const y2 = to.y + NODE_H / 2
    const mid = (x1 + x2) / 2
    return React.createElement('path', {
      key: edge.from + '>' + edge.to + index,
      className: 'tc-dag-edge tc-dag-edge--' + edge.state,
      d: `M${x1},${y1} L${mid},${y1} L${mid},${y2} L${x2},${y2}`,
    })
  })
  const selectedTask = selected ? tasks.find((task) => task.id === selected.id) : null
  const legend = ['pending', 'in_progress', 'blocked', 'completed', 'failed', 'cancelled'].map((state) =>
    React.createElement('span', { key: state, className: 'tc-legend-item' }, React.createElement('i', { className: 'tc-legend-dot tc-strip-cell--' + stateTone(state) }), format.stateLabel(state)))
  const list = layout.layers.map((layer, index) => React.createElement('div', { key: index, className: 'tc-dag-layer' },
    React.createElement('h4', null, '依赖层 ' + (index + 1) + ' · ' + layer.length),
    layer.map((task) => {
      const state = states.states.get(task.id)?.state || 'pending'
      return React.createElement('button', { key: task.id, type: 'button', className: 'tc-dag-row', onClick: () => setSelected(task) },
        React.createElement('b', { className: 'tc-mono' }, task.id),
        React.createElement('span', { className: 'tc-dag-row-title' }, task.title),
        React.createElement('span', { className: 'tc-muted tc-small' }, task.assignee || '—'),
        React.createElement('span', { className: 'tc-badge tc-badge--' + stateTone(state) }, format.stateLabel(state)))
    })))
  return React.createElement('div', { className: 'tc-stack' },
    React.createElement('div', { className: 'tc-row-actions' },
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => setScale((s) => Math.min(1.5, s + 0.1)) }, '放大'),
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => setScale((s) => Math.max(0.6, s - 0.1)) }, '缩小'),
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => { setScale(1); setOffset({ x: 0, y: 0 }) } }, '适应'),
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => setCollapsed(!collapsed) }, collapsed ? '展开' : '收起'),
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => setHelp(!help), 'aria-label': 'DAG 帮助' }, '?'),
      React.createElement('span', { className: 'tc-muted tc-small' }, Math.round(scale * 100) + '% · 拖拽平移 · Ctrl+滚轮缩放 · 点节点看详情')),
    help ? React.createElement('div', { className: 'tc-callout tc-dag-help' },
      React.createElement('strong', null, '状态图例'), React.createElement('div', { className: 'tc-row-actions' }, legend),
      React.createElement('span', { className: 'tc-muted tc-small' }, 'hover 节点显示全文；拖拽平移不重置；适应恢复 100%。')) : null,
    collapsed ? React.createElement('div', { className: 'tc-callout' }, 'DAG 已收起：' + layout.layers.length + ' 层 / ' + tasks.length + ' 个节点') : null,
    !collapsed && narrow ? React.createElement('div', { className: 'tc-dag-list' }, list) : null,
    !collapsed && !narrow ? React.createElement('div', { className: 'tc-dag-wrap' },
      React.createElement('svg', {
        className: 'tc-dag' + (drag ? ' tc-dag--dragging' : ''), viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': '任务依赖图',
        onMouseDown: (event) => setDrag({ x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y }),
        onMouseMove: (event) => { if (drag) setOffset({ x: drag.ox + event.clientX - drag.x, y: drag.oy + event.clientY - drag.y }) },
        onMouseUp: () => setDrag(null),
        onMouseLeave: () => setDrag(null),
        onWheel: (event) => { if (!event.ctrlKey) return; event.preventDefault(); setScale((s) => Math.max(0.6, Math.min(1.5, s + (event.deltaY < 0 ? 0.1 : -0.1)))) },
      },
      React.createElement('g', { transform: `translate(${offset.x} ${offset.y}) scale(${scale})` }, lines, nodes))) : null,
    selectedTask ? React.createElement('div', { className: 'tc-panel tc-panel--tight' },
      React.createElement('h3', null, selectedTask.id + ' · ' + selectedTask.title),
      React.createElement('div', { className: 'tc-kv' },
        React.createElement('span', { className: 'tc-kv-key' }, '状态'), React.createElement('span', null, format.stateLabel(selectedTask.status)),
        React.createElement('span', { className: 'tc-kv-key' }, '依赖'), React.createElement('span', null, (selectedTask.dependencies || []).join(', ') || '—'),
        React.createElement('span', { className: 'tc-kv-key' }, '负责人'), React.createElement('span', null, selectedTask.assignee || '—'),
        React.createElement('span', { className: 'tc-kv-key' }, 'Token / 耗时'), React.createElement('span', null, 'N/A（run.json 无任务级 token/耗时）'))) : null)
}

function RunDetails({ run }) {
  if (!run) return null
  const memberStarts = (run.members ?? []).map((member) => member.startedAt).filter(Boolean).sort()
  const derivedStart = !run.startedAt ? (memberStarts[0] || null) : null
  const rows = [
    ['runId', React.createElement('span', { className: 'tc-mono' }, run.id || '—')],
    ['parentSessionId', React.createElement('span', { className: 'tc-mono tc-small' }, run.parentSessionId || '—')],
    ['createdAt', React.createElement('span', null, format.fmtTime(run.createdAt))],
    ['startedAt' + (derivedStart ? '（derived）' : ''), React.createElement('span', null, format.fmtTime(run.startedAt || derivedStart))],
    ['stoppedAt', React.createElement('span', null, format.fmtTime(run.stoppedAt))],
    ['错误原文', React.createElement('span', { className: 'tc-mono tc-small' }, run.error?.message || '—')],
  ]
  return React.createElement('div', { className: 'tc-panel tc-panel--tight' },
    React.createElement('h3', null, 'Run 详情'),
    React.createElement('div', { className: 'tc-kv' }, rows.map(([key, value]) =>
      React.createElement('div', { key, className: 'tc-kv-row' },
        React.createElement('span', { className: 'tc-kv-key' }, key), value))))
}

function RunControls({ run, onAction }) {
  const state = run?.state || null
  const buttons = []
  if (!run || state === 'stopped' || state === 'failed') buttons.push(['launch', '拉起（staged）'])
  if (state === 'staged') buttons.push(['approve', '批准（激活）'])
  if (state === 'running') buttons.push(['pause', '暂停'])
  if (state === 'paused') buttons.push(['resume', '恢复'])
  if (state === 'running' || state === 'paused') buttons.push(['stop', '停止'])
  const canArchive = state === 'staged' || state === 'running' || state === 'paused' || state === 'stopped' || state === 'failed'
  return React.createElement('div', { className: 'tc-row-actions' },
    React.createElement('span', { className: 'tc-badge tc-badge--' + format.stateTone(state || 'idle') }, 'run.state = ' + (state || '无 Run')),
    buttons.map(([id, label]) => React.createElement('button', {
      key: id, type: 'button', className: 'tc-button' + (id === 'stop' || id === 'archive' ? ' tc-danger' : ''),
      onClick: () => onAction(id),
    }, label)),
    canArchive ? React.createElement('details', { className: 'tc-menu' },
      React.createElement('summary', { className: 'tc-button' }, '…'),
      React.createElement('button', { type: 'button', className: 'tc-button tc-danger', onClick: () => onAction('archive') }, '归档团队')) : null)
}

function Board({ team, state, onRetry, onRunAction }) {
  const [query, setQuery] = React.useState('')
  const [taskStatus, setTaskStatus] = React.useState('all')
  const [sort, setSort] = React.useState('id')
  const [view, setView] = React.useState('graph')
  const s = state || {}
  if (s.loading) return React.createElement('div', { className: 'tc-loading', role: 'status' }, '正在读取运行…')
  if (s.error) return React.createElement('div', { className: 'tc-error', role: 'alert' },
    React.createElement('strong', null, '看板数据不可用'),
    React.createElement('p', null, s.error),
    onRetry ? React.createElement('button', { type: 'button', className: 'tc-button', onClick: onRetry }, '重试') : null)
  const run = s.run
    if (!run) {
    return React.createElement('div', { className: 'tc-stack' },
      React.createElement(RunControls, { run: null, onAction: onRunAction || (() => {}) }),
      React.createElement('div', { className: 'tc-empty', role: 'status' },
        React.createElement('div', { className: 'tc-empty-title' }, '还没有运行记录'),
        React.createElement('p', null, s.projectFilter === 'all'
          ? '全部项目暂无运行；可切换项目或点击「拉起」创建 staged Run。'
          : '当前项目暂无运行；切换项目或点击「拉起」创建 staged Run。')))
  }
  const tasks = Array.isArray(run.tasks) ? run.tasks : []
  const shownTasks = tasks.filter((task) => {
    if (query && !(task.id + ' ' + (task.title || '')).toLowerCase().includes(query.toLowerCase())) return false
    if (taskStatus !== 'all' && task.status !== taskStatus) return false
    return true
  }).sort((a, b) => sort === 'title' ? String(a.title).localeCompare(String(b.title)) : String(a.id).localeCompare(String(b.id)))
  const members = run.members ?? []
  const membersTable = members.length
    ? React.createElement('table', { className: 'tc-table' },
      React.createElement('thead', null,
        React.createElement('tr', null,
          React.createElement('th', null, '成员'),
          React.createElement('th', null, '状态'),
          React.createElement('th', null, '会话'))),
      React.createElement('tbody', null, members.map((member) =>
        React.createElement('tr', { key: member.memberId },
          React.createElement('td', null, member.displayName || member.memberId),
          React.createElement('td', null, format.stateLabel(member.status)),
          React.createElement('td', { className: 'tc-mono tc-small' }, member.sessionId || '—')))))
    : React.createElement('p', { className: 'tc-muted' }, '没有成员快照。')
  return React.createElement('div', { className: 'tc-stack' },
    React.createElement('div', { className: 'tc-panel tc-panel--tight' },
      React.createElement('div', { className: 'tc-run-head' },
        React.createElement('code', { className: 'tc-mono' }, run.id || run.runId || '—'),
        React.createElement('span', { className: 'tc-muted' }, run.projectKey || '—'),
        React.createElement('span', { className: 'tc-spacer' }),
        React.createElement('span', { className: 'tc-muted tc-small' }, 'Host run.json')),
      React.createElement(RunControls, { run, onAction: onRunAction || (() => {}) }),
      React.createElement('div', { className: 'tc-filterbar' },
        React.createElement('input', { className: 'tc-input', placeholder: '搜索任务', value: query, onChange: (e) => setQuery(e.target.value) }),
        React.createElement('select', { className: 'tc-input', value: run.projectKey || 'default', disabled: true }, React.createElement('option', null, run.projectKey || 'default')),
        React.createElement('select', { className: 'tc-input', value: taskStatus, onChange: (e) => setTaskStatus(e.target.value) },
          React.createElement('option', { value: 'all' }, '全部状态'), React.createElement('option', { value: 'pending' }, '待派发'), React.createElement('option', { value: 'in_progress' }, '执行中'), React.createElement('option', { value: 'completed' }, '已完成')),
        React.createElement('select', { className: 'tc-input', value: sort, onChange: (e) => setSort(e.target.value) }, React.createElement('option', { value: 'id' }, '按 id'), React.createElement('option', { value: 'title' }, '按标题')),
        React.createElement('select', { className: 'tc-input', value: view, onChange: (e) => setView(e.target.value) }, React.createElement('option', { value: 'graph' }, '依赖图'), React.createElement('option', { value: 'list' }, '列表'))),
      React.createElement(RunDetails, { run }),
      React.createElement(Metrics, { run, tasks: shownTasks })),
    (s.runs?.length ?? 0) > 1 ? React.createElement('div', { className: 'tc-callout tc-small' },
      '全部项目 Run：' + s.runs.map((item) => item.projectKey + ' · ' + item.state + ' · ' + (item.id || '')).join('  |  ')) : null,
    React.createElement(TaskStrip, { tasks: shownTasks }),
    shownTasks.length
      ? React.createElement('div', { className: 'tc-panel' },
        React.createElement('h3', null, view === 'graph' ? '任务依赖 DAG' : '任务列表'),
        view === 'graph' ? React.createElement(Graph, { tasks: shownTasks }) : React.createElement('div', { className: 'tc-events' }, shownTasks.map((task) => React.createElement('div', { key: task.id, className: 'tc-event' },
          React.createElement('span', { className: 'tc-mono tc-small' }, task.id), React.createElement('span', null, format.stateLabel(task.status)), React.createElement('span', { className: 'tc-muted' }, task.title)))))
      : React.createElement('div', { className: 'tc-callout' },
        '这个 Run 没有任务缓存（任务板未接入）：Host 只持久化 Run 与成员，任务板后续阶段接入。'),
    React.createElement('div', { className: 'tc-panel tc-panel--tight' },
      React.createElement('h3', null, '成员运行快照'),
      membersTable))
}

module.exports = { Board, Metrics, Graph, TaskStrip }

});

__define("./ui/teams.js", function(module, exports, require, React) {
/* Read-only team list / overview / members for the DSH client panel. */
'use strict'

const format = require('./format.js')
const board = require('./board.js')
const collab = require('./collab.js')

function avatar(name) {
  return React.createElement('span', { className: 'tc-avatar', 'aria-hidden': 'true' }, format.initial(name))
}

function Badge({ tone = 'muted', children }) {
  return React.createElement('span', { className: 'tc-badge tc-badge--' + tone }, children)
}

function Empty({ title, desc, action }) {
  return React.createElement('div', { className: 'tc-empty', role: 'status' },
    React.createElement('div', { className: 'tc-empty-title' }, title),
    desc ? React.createElement('p', null, desc) : null,
    React.createElement('p', { className: 'tc-muted tc-small' }, '下一步：确认 Host 数据或刷新后重试。'),
    action || null)
}

function ErrorCard({ error, onRetry, title = '读不到 Host 服务' }) {
  return React.createElement('div', { className: 'tc-error', role: 'alert' },
    React.createElement('strong', null, title),
    React.createElement('p', null, error || 'Host 未返回可读数据。'),
    React.createElement('p', { className: 'tc-muted tc-small' }, '原因已由 Host 返回；下一步：刷新或重试，仍失败请检查 Host 服务。'),
    onRetry ? React.createElement('button', { type: 'button', className: 'tc-button', onClick: onRetry }, '重试') : null)
}

function Loading({ label = '正在读取 Host…' }) {
  return React.createElement('div', { className: 'tc-loading', role: 'status' }, label)
}

function TeamList({ snapshot, loading, error, onRetry, onOpen, onCreate, onCommand, projects, projectFilter, onProjectFilter, runStates, teamMeta, onMenuAction }) {
  const [command, setCommand] = React.useState('')
  const [query, setQuery] = React.useState('')
  const [status, setStatus] = React.useState('all')
  const [sort, setSort] = React.useState('updated')
  const [view, setView] = React.useState('cards')
  if (loading) return React.createElement(Loading)
  if (error) return React.createElement(ErrorCard, { error, onRetry })
  const teams = snapshot?.teams ?? []
  if (!Array.isArray(teams)) return React.createElement(ErrorCard, { error: 'console.snapshot 没有 teams[]', onRetry })
  const shown = teams.filter((team) => {
    if (query && !(team.displayName + ' ' + (team.description || '')).toLowerCase().includes(query.toLowerCase())) return false
    if (status === 'active' && team.archived) return false
    if (status === 'archived' && !team.archived) return false
    return true
  }).sort((a, b) => sort === 'name' ? String(a.displayName).localeCompare(String(b.displayName)) : String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
  const cards = shown.map((team) => {
    const runState = runStates?.[team.id]?.state
    const runAt = runStates?.[team.id]?.createdAt
    const meta = teamMeta?.[team.id] || {}
    const members = meta.members || []
    const projectHint = meta.projectHint || team.projectHint || ''
    const mainLabel = runState === 'running' ? '看板' : '详情'
    const mainTab = runState === 'running' ? 'board' : 'overview'
    return React.createElement('div', {
    key: team.id,
    className: 'tc-team-card',
  },
    React.createElement('div', { className: 'tc-team-card-head' },
      avatar(team.displayName),
      React.createElement('span', { className: 'tc-team-card-name' }, team.displayName),
      team.archived ? React.createElement(Badge, { tone: 'muted' }, '已归档')
        : runState === 'running' ? React.createElement(Badge, { tone: 'accent' }, '运行中')
          : React.createElement(Badge, { tone: 'ok' }, '启用')),
    React.createElement('p', { className: 'tc-team-desc' }, team.description || '（无描述）'),
    React.createElement('div', { className: 'tc-member-chips' },
      members.slice(0, 4).map((member) => React.createElement('span', { key: member.id, className: 'tc-member-chip', title: member.roleName || member.roleId || '成员' }, member.displayName)),
      members.length > 4 ? React.createElement('span', { className: 'tc-member-chip tc-muted' }, '+' + (members.length - 4)) : null,
      !members.length ? React.createElement('span', { className: 'tc-muted tc-small' }, '暂无成员') : null),
    React.createElement('div', { className: 'tc-team-recent' },
      React.createElement('span', null, runState ? format.stateLabel(runState) + ' · ' + format.relTime(runAt) : '暂无运行'),
      React.createElement('span', { className: 'tc-spacer' }),
      React.createElement('span', { className: 'tc-muted tc-small' }, projectHint ? '工作区 ' + projectHint : '') ),
    React.createElement('div', { className: 'tc-team-card-meta' },
    React.createElement('span', null, 'r' + (team.revision ?? '—')),
    React.createElement('span', null, '更新 ' + format.relTime(team.updatedAt)),
    React.createElement('span', null, (team.memberCount ?? members.length) + ' 名成员')),
  React.createElement('div', { className: 'tc-team-card-actions' },
    React.createElement('button', { type: 'button', className: 'tc-button tc-button--primary', onClick: () => onOpen(team.id, mainTab) }, mainLabel),
    React.createElement('details', { className: 'tc-menu' },
      React.createElement('summary', { className: 'tc-button' }, '…'),
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => onOpen(team.id, 'overview') }, '打开详情'),
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => onOpen(team.id, 'board') }, '打开看板'),
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => onMenuAction?.(team, 'rename') }, '改名'),
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => onMenuAction?.(team, 'copy') }, '复制'),
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => onMenuAction?.(team, 'archive') }, '归档'),
      React.createElement('button', { type: 'button', className: 'tc-button tc-danger', onClick: () => onMenuAction?.(team, 'delete') }, '删除'))))
  })
  return React.createElement('div', { className: 'tc-stack' },
    React.createElement('div', { className: 'tc-section-head' },
      React.createElement('h2', null, '团队'),
      React.createElement(Badge, { tone: snapshot?.readOnly ? 'warn' : 'ok' }, snapshot?.readOnly ? '只读模式' : '已连接'),
      React.createElement('span', { className: 'tc-muted' }, (snapshot?.counts?.teams ?? teams.length) + ' 个团队 · ' + (snapshot?.counts?.members ?? 0) + ' 名成员'),
      React.createElement('span', { className: 'tc-spacer' }),
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: onCreate }, '新建团队'),
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: onRetry }, '刷新')),
    React.createElement('details', { className: 'tc-command-bar' },
      React.createElement('summary', null, '一句话拉起（可选）'),
      React.createElement('div', { className: 'tc-command-row' },
        React.createElement('input', { className: 'tc-input', value: command, placeholder: '例如：4 人研发团队，负责 Python 后端 + 前端管理页', onChange: (e) => setCommand(e.target.value) }),
        React.createElement('button', { type: 'button', className: 'tc-button tc-button--primary', onClick: () => onCommand(command) }, '生成草案'))),
    React.createElement('div', { className: 'tc-filterbar' },
      React.createElement('input', { className: 'tc-input', placeholder: '搜索团队', value: query, onChange: (e) => setQuery(e.target.value) }),
      React.createElement('select', { className: 'tc-input', value: projectFilter || 'all', onChange: (e) => onProjectFilter?.(e.target.value) },
        React.createElement('option', { value: 'all' }, '全部项目'),
        (projects || []).map((key) => React.createElement('option', { key, value: key }, key))),
      React.createElement('select', { className: 'tc-input', value: status, onChange: (e) => setStatus(e.target.value) },
        React.createElement('option', { value: 'all' }, '全部状态'), React.createElement('option', { value: 'active' }, '启用'), React.createElement('option', { value: 'archived' }, '已归档')),
      React.createElement('select', { className: 'tc-input', value: sort, onChange: (e) => setSort(e.target.value) },
        React.createElement('option', { value: 'updated' }, '按更新时间'), React.createElement('option', { value: 'name' }, '按名称')),
      React.createElement('select', { className: 'tc-input', value: view, onChange: (e) => setView(e.target.value) },
        React.createElement('option', { value: 'cards' }, '卡片'), React.createElement('option', { value: 'table' }, '表格'))),
    snapshot?.readOnly && snapshot?.readOnlyReason
      ? React.createElement('div', { className: 'tc-callout tc-callout--warn' }, snapshot.readOnlyReason)
      : null,
    teams.length === 0
      ? React.createElement(Empty, {
        title: '还没有团队',
        desc: 'Host 的 team-console 数据目录里没有团队。创建/导入属于写操作，M2-g 阶段暂不开放。',
      })
      : shown.length === 0
        ? React.createElement(Empty, { title: '筛选没有结果', desc: '当前搜索/项目/状态组合没有团队。' })
        : view === 'table'
          ? React.createElement('div', { className: 'tc-panel' }, React.createElement('table', { className: 'tc-table' },
            React.createElement('thead', null, React.createElement('tr', null,
              React.createElement('th', null, '团队'), React.createElement('th', null, '状态'),
              React.createElement('th', null, '成员'), React.createElement('th', null, '最近运行'),
              React.createElement('th', null, 'revision'), React.createElement('th', null, '更新'),
              React.createElement('th', null, '工作区'), React.createElement('th', null, '操作'))),
            React.createElement('tbody', null, shown.map((team) => React.createElement('tr', { key: team.id },
              React.createElement('td', null, React.createElement('button', { type: 'button', className: 'tc-button tc-button--quiet', onClick: () => onOpen(team.id) }, team.displayName)),
              React.createElement('td', null, team.archived ? '已归档' : runStates?.[team.id]?.state === 'running' ? '运行中' : '启用'),
              React.createElement('td', null, (teamMeta?.[team.id]?.members || []).slice(0, 3).map((m) => m.displayName).join('、') || (team.memberCount ?? 0) + ' 人'),
              React.createElement('td', null, runStates?.[team.id]?.state ? format.stateLabel(runStates[team.id].state) + ' · ' + format.relTime(runStates[team.id].createdAt) : '暂无运行'),
              React.createElement('td', null, 'r' + (team.revision ?? '—')),
              React.createElement('td', null, format.relTime(team.updatedAt)),
              React.createElement('td', null, teamMeta?.[team.id]?.projectHint || '—'),
              React.createElement('td', null, React.createElement('button', { type: 'button', className: 'tc-button tc-button--quiet', onClick: () => onOpen(team.id, runStates?.[team.id]?.state === 'running' ? 'board' : 'overview') }, runStates?.[team.id]?.state === 'running' ? '看板' : '详情')))))))
          : React.createElement('div', { className: 'tc-team-grid' }, cards))
}

function MetaRow({ label, value, mono }) {
  return React.createElement('div', { className: 'tc-kv-row' },
    React.createElement('span', { className: 'tc-kv-key' }, label),
    React.createElement('span', { className: 'tc-kv-value' + (mono ? ' tc-mono' : '') }, value ?? '—'))
}

function Overview({ team, revision }) {
  const defaults = team?.defaults ?? {}
  const members = team?.members ?? []
  const memberStrip = members.length
    ? React.createElement('div', { className: 'tc-member-strip' }, members.map((member) =>
      React.createElement('span', { key: member.id, className: 'tc-member-chip' },
        avatar(member.displayName),
        React.createElement('span', null, member.displayName),
        React.createElement('span', { className: 'tc-muted' }, member.roleName ?? member.roleId))))
    : React.createElement('p', { className: 'tc-muted' }, '没有成员。')
  return React.createElement('div', { className: 'tc-stack' },
    React.createElement('div', { className: 'tc-panel' },
      React.createElement('div', { className: 'tc-kv' },
        React.createElement(MetaRow, { label: '团队', value: team?.displayName }),
        React.createElement(MetaRow, { label: 'id', value: team?.id, mono: true }),
        React.createElement(MetaRow, { label: '状态', value: team?.archived ? '已归档' : '启用' }),
        React.createElement(MetaRow, { label: 'revision', value: revision ?? team?.revision ?? '—' }),
        React.createElement(MetaRow, { label: '成员', value: members.length + ' / ' + (defaults.maxMembers ?? '—') }),
        React.createElement(MetaRow, { label: '项目提示', value: defaults.projectHint || '—', mono: true }),
        React.createElement(MetaRow, { label: '默认模型', value: format.modelName(defaults.model) }),
        React.createElement(MetaRow, { label: '创建', value: format.fmtTime(team?.createdAt) }),
        React.createElement(MetaRow, { label: '更新', value: format.fmtTime(team?.updatedAt) }))),
    team?.goal ? React.createElement('div', { className: 'tc-panel' },
      React.createElement('h3', null, '目标'),
      React.createElement('p', { className: 'tc-pre' }, team.goal)) : null,
    React.createElement('div', { className: 'tc-panel' },
      React.createElement('h3', null, '成员 · ' + members.length),
      memberStrip),
    React.createElement('p', { className: 'tc-muted tc-small' }, '写操作按 Host 权限执行；只读模式会拒绝写入。'))
}

function Members({ team, onMemberAction, run }) {
  const members = team?.members ?? []
  const rows = members.map((member) => React.createElement('tr', { key: member.id },
    React.createElement('td', null, React.createElement('span', { className: 'tc-inline' }, avatar(member.displayName), member.displayName)),
    React.createElement('td', null, member.roleName ?? member.roleId ?? '—'),
    React.createElement('td', null, format.modelName(member.overrides?.model)),
    React.createElement('td', null, member.enabled === false ? '否' : '是'),
    React.createElement('td', null, (member.overrides?.tools?.allow?.length ?? 0) + ' 条'),
    React.createElement('td', null, React.createElement('span', { className: 'tc-inline' },
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => onMemberAction('edit', member) }, '编辑'),
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => onMemberAction(member.enabled === false ? 'enable' : 'disable', member) }, member.enabled === false ? '启用' : '停用'),
      React.createElement('button', { type: 'button', className: 'tc-button tc-danger', onClick: () => onMemberAction('remove', member) }, '删除')))))
  return React.createElement('div', { className: 'tc-stack' },
    React.createElement(collab.MemberCards, { team, run }),
    React.createElement('div', { className: 'tc-row-actions' },
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => onMemberAction('add') }, '添加成员')),
    React.createElement('div', { className: 'tc-panel' },
      React.createElement('table', { className: 'tc-table' },
        React.createElement('thead', null, React.createElement('tr', null,
          React.createElement('th', null, '成员'), React.createElement('th', null, '角色'),
          React.createElement('th', null, '模型'), React.createElement('th', null, '启用'),
          React.createElement('th', null, '工具'), React.createElement('th', null, '操作'))),
        React.createElement('tbody', null, rows))),
    React.createElement('p', { className: 'tc-muted tc-small' }, '成员写操作走 Host members.upsert/remove；角色绑定创建后不可变。'))
}

function AuditPanel({ audit, onLoadAudit, onData, onRoles, onModify }) {
  const entries = Array.isArray(audit?.entries) ? audit.entries : []
  return React.createElement('div', { className: 'tc-stack' },
    React.createElement('div', { className: 'tc-row-actions' },
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: onLoadAudit }, '刷新审计'),
      React.createElement('span', { className: 'tc-muted tc-small' }, audit?.total != null ? '共 ' + audit.total + ' 条 · 展示最近 ' + entries.length + ' 条' : '未加载')),
    React.createElement('div', { className: 'tc-panel' },
      React.createElement('h3', null, '审计（只读，最近 200 条）'),
      entries.length
        ? React.createElement('table', { className: 'tc-table' },
          React.createElement('thead', null, React.createElement('tr', null,
            React.createElement('th', null, '时间'), React.createElement('th', null, '操作者'),
            React.createElement('th', null, '操作'), React.createElement('th', null, '危险'),
            React.createElement('th', null, '摘要'))),
          React.createElement('tbody', null, entries.slice().reverse().map((entry) =>
            React.createElement('tr', { key: entry.id },
              React.createElement('td', { className: 'tc-mono tc-small' }, format.fmtTime(entry.at)),
              React.createElement('td', null, entry.actor || 'host'),
              React.createElement('td', null, entry.action || entry.intent || '—'),
              React.createElement('td', null, entry.dangerous || /remove|archive|delete/.test(entry.action || '') ? '是' : '否'),
              React.createElement('td', null, entry.summary || '—')))))
        : React.createElement('p', { className: 'tc-muted' }, '暂无审计记录。')),
    React.createElement('div', { className: 'tc-row-actions' },
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: onData }, '数据导出 / 导入'),
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: onRoles }, '角色库（只读镜像）'),
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: onModify }, '一句话修改')))
}

function TeamDetail({ team, revision, tab, onTab, onBack, boardState, onRetryBoard, onRunAction, onTeamAction, onMemberAction, audit, onLoadAudit, onData, onRoles, onModify, collabState, onCollab, onSend, onRetryCollab }) {
  const active = tab || 'overview'
  const actions = [
    ['rename', '重命名'], ['copy', '复制'], ['archive', team?.archived ? '已归档' : '归档'], ['delete', '删除'],
  ]
  return React.createElement('div', { className: 'tc-stack' },
    React.createElement('div', { className: 'tc-section-head' },
      React.createElement('button', { type: 'button', className: 'tc-button tc-button--quiet', onClick: onBack }, '← 团队列表'),
      React.createElement('h2', null, team?.displayName ?? '团队'),
      team?.archived ? React.createElement(Badge, { tone: 'muted' }, '已归档') : React.createElement(Badge, { tone: 'ok' }, '启用'),
      React.createElement('span', { className: 'tc-spacer' }),
      React.createElement('span', { className: 'tc-muted tc-small' }, 'Host teamConsole'),
      React.createElement('span', { className: 'tc-inline' }, actions.map(([id, label]) =>
        React.createElement('button', {
          key: id, type: 'button', className: 'tc-button' + (id === 'delete' ? ' tc-danger' : ''),
          disabled: id === 'archive' && team?.archived,
          onClick: () => onTeamAction(id),
        }, label)))),
    React.createElement('div', { className: 'tc-tabs', role: 'tablist' },
      [['overview', '概览'], ['members', '成员'], ['board', '看板'], ['messages', '沟通'], ['timeline', '时间线'], ['chat', '群聊'], ['settings', '设置']].map(([id, label]) =>
        React.createElement('button', {
          key: id, type: 'button', role: 'tab', className: 'tc-tab', 'aria-selected': active === id ? 'true' : 'false',
          onClick: () => onTab(id),
        }, label))),
    active === 'overview' ? React.createElement(Overview, { team, revision })
      : active === 'members' ? React.createElement(Members, { team, onMemberAction, run: collabState?.run })
        : active === 'settings' ? React.createElement(AuditPanel, { audit, onLoadAudit, onData, onRoles, onModify })
          : active === 'messages' ? React.createElement(collab.MessageList, { messages: collabState?.messages, runs: collabState?.runs, loading: collabState?.loading, error: collabState?.error, onRetry: onRetryCollab })
            : active === 'timeline' ? React.createElement(collab.Timeline, { events: collabState?.events, tasks: collabState?.run?.tasks, run: collabState?.run, runs: collabState?.runs, loading: collabState?.loading, error: collabState?.error, onRetry: onRetryCollab })
              : active === 'chat' ? React.createElement(collab.Chat, { team, messages: collabState?.messages, run: collabState?.run, loading: collabState?.loading, error: collabState?.error, sendError: collabState?.sendError, sendHint: collabState?.sendHint, sendResult: collabState?.sendResult, onRetry: onRetryCollab, onSend, onCommand: onSend })
                : React.createElement(board.Board, { team, state: boardState, onRetry: onRetryBoard, onRunAction }))
}

module.exports = { TeamList, TeamDetail, AuditPanel, Badge, ErrorCard, Empty, Loading, avatar }

});

__define("./ui/panel.css.js", function(module, exports, require, React) {
/* Read-only team console styles. All colors come from host --dsw-alias-* tokens. */
'use strict'

module.exports = `
.tc-page{display:flex;flex-direction:column;gap:16px;height:100%;box-sizing:border-box;padding:22px 26px;overflow:auto;color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5;background:var(--dsw-alias-bg-base)}
.tc-head{display:flex;align-items:flex-start;gap:10px;flex-wrap:wrap}
.tc-title{margin:0;font-size:16px;font-weight:600;letter-spacing:.01em}
.tc-sub{margin:3px 0 0;color:var(--dsw-alias-label-secondary);font-size:12px}
.tc-spacer{flex:1 1 auto}
.tc-muted{color:var(--dsw-alias-label-secondary)}
.tc-small{font-size:12px}
.tc-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px}
.tc-stack{display:flex;flex-direction:column;gap:12px;min-width:0}
.tc-section-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.tc-section-head h2{margin:0;font-size:15px}
.tc-team-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;align-items:stretch}
@media (max-width:1500px){.tc-team-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:900px){.tc-team-grid{grid-template-columns:1fr}}
.tc-team-card{appearance:none;text-align:left;display:flex;flex-direction:column;gap:8px;padding:12px 14px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);color:inherit;font:inherit;min-height:210px;height:100%;box-sizing:border-box}
.tc-team-card:hover{border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2)}
.tc-team-card:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.tc-team-card-head{display:flex;align-items:center;gap:8px;min-width:0}
.tc-team-card-name{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tc-team-desc{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;min-height:2.6em;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.tc-team-card-meta{display:flex;gap:10px;flex-wrap:wrap;color:var(--dsw-alias-label-secondary);font-size:11.5px}
.tc-team-card-actions{display:flex;align-items:center;gap:5px;margin-top:2px}
.tc-member-chips{display:flex;gap:3px;flex-wrap:wrap;min-height:22px}
.tc-team-recent{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--dsw-alias-label-secondary);border-top:1px solid var(--dsw-alias-border-l1);padding-top:5px}
.tc-avatar{width:26px;height:26px;border-radius:50%;display:inline-grid;place-items:center;flex:none;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.tc-inline{display:inline-flex;align-items:center;gap:6px}
.tc-badge{display:inline-flex;align-items:center;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;padding:1px 7px;font-size:11px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-1);white-space:nowrap}
.tc-badge--ok{color:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary)}
.tc-badge--warn{color:var(--dsw-alias-state-warn-primary);border-color:var(--dsw-alias-state-warn-primary)}
.tc-badge--danger{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
.tc-badge--accent{color:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}
.tc-button{appearance:none;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;padding:4px 9px;cursor:pointer}
.tc-button:hover{background:var(--dsw-alias-bg-layer-2)}
.tc-button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.tc-button:disabled{opacity:.45;cursor:not-allowed}
.tc-button--quiet{border-color:transparent;background:transparent;color:var(--dsw-alias-label-secondary);padding-inline:2px}
.tc-button--primary{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.tc-danger{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
.tc-row-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.tc-panel{border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);padding:12px 14px;min-width:0}
.tc-panel--tight{padding:10px 12px}
.tc-panel h3{margin:0 0 6px;font-size:13px}
.tc-kv{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:5px 14px}
.tc-kv-row{display:contents}
.tc-kv-key{color:var(--dsw-alias-label-secondary);font-size:12px}
.tc-kv-value{min-width:0;word-break:break-word}
.tc-member-strip{display:flex;gap:4px;flex-wrap:wrap}
.tc-member-chip{display:inline-flex;align-items:center;gap:5px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;padding:2px 7px;font-size:11.5px}
.tc-tabs{display:flex;gap:2px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.tc-tab{appearance:none;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12.5px;padding:7px 10px;cursor:pointer}
.tc-tab[aria-selected="true"]{color:var(--dsw-alias-label-primary);border-bottom-color:var(--dsw-alias-brand-primary)}
.tc-tab:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.tc-table{width:100%;border-collapse:collapse;font-size:12.5px}
.tc-table th{text-align:left;color:var(--dsw-alias-label-secondary);font-weight:500;padding:4px 6px;border-bottom:1px solid var(--dsw-alias-border-l1);white-space:nowrap}
.tc-table td{padding:6px;border-bottom:1px solid var(--dsw-alias-border-l1);vertical-align:top}
.tc-table tr:last-child td{border-bottom:0}
.tc-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.tc-metric{display:flex;flex-direction:column;gap:1px;padding:8px 9px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2);min-width:0}
.tc-metric-label{font-size:10.5px;color:var(--dsw-alias-label-secondary)}
.tc-metric-value{font-size:15px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tc-metric-sub{font-size:10.5px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tc-strip{display:flex;gap:4px;overflow-x:auto;padding:2px 0}
.tc-strip-cell{flex:0 0 auto;min-width:72px;max-width:150px;display:flex;flex-direction:column;gap:1px;border:1px solid var(--dsw-alias-border-l1);border-left-width:3px;border-radius:5px;padding:3px 6px;font-size:10.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tc-strip-cell b{font-size:10px;color:var(--dsw-alias-label-primary);font-weight:600}
.tc-strip-cell--ok{border-left-color:var(--dsw-alias-state-success-primary)}
.tc-strip-cell--danger{border-left-color:var(--dsw-alias-state-error-primary)}
.tc-strip-cell--warn{border-left-color:var(--dsw-alias-state-warn-primary)}
.tc-strip-cell--accent{border-left-color:var(--dsw-alias-brand-primary)}
.tc-strip-cell--idle{border-left-color:var(--dsw-alias-state-idle-primary)}
.tc-strip--empty{flex-wrap:wrap;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:5px 8px}
.tc-legend-item{display:inline-flex;align-items:center;gap:3px;font-size:10.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.tc-legend-dot{display:inline-block;width:7px;height:7px;border-radius:2px;border-left:3px solid var(--dsw-alias-state-idle-primary);background:var(--dsw-alias-bg-base)}
.tc-dag-wrap{overflow:auto;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2);padding:4px;cursor:grab;user-select:none;touch-action:none}
.tc-dag--dragging{cursor:grabbing}
.tc-dag-help{padding:9px 11px}
.tc-dag-list{display:flex;flex-direction:column;gap:7px}
.tc-dag-layer{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);padding:7px 9px}
.tc-dag-layer h4{margin:0 0 5px;font-size:11px;color:var(--dsw-alias-label-secondary);font-weight:500}
.tc-dag-row{display:grid;grid-template-columns:64px minmax(0,1fr) 90px auto;align-items:center;gap:7px;width:100%;border:0;border-top:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;text-align:left;padding:6px 2px;cursor:pointer}
.tc-dag-row:first-of-type{border-top:0}
.tc-dag-row:hover{background:var(--dsw-alias-bg-layer-2)}
.tc-dag-row-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tc-menu{position:relative;display:inline-block}
.tc-menu summary{list-style:none;cursor:pointer}
.tc-menu summary::-webkit-details-marker{display:none}
.tc-menu[open] summary{border-color:var(--dsw-alias-border-l2)}
.tc-menu > button{position:absolute;right:0;top:calc(100% + 3px);z-index:5;white-space:nowrap;box-shadow:0 6px 18px color-mix(in srgb,var(--dsw-alias-bg-base) 60%,transparent)}
.tc-dag{display:block;width:100%;height:auto;min-height:160px}
.tc-dag-node{fill:var(--dsw-alias-bg-layer-1);stroke:var(--dsw-alias-border-l2);stroke-width:1.5}
.tc-dag-node--done{stroke:var(--dsw-alias-state-success-primary)}
.tc-dag-node--running{stroke:var(--dsw-alias-brand-primary)}
.tc-dag-node--blocked,.tc-dag-node--pending{stroke:var(--dsw-alias-state-warn-primary)}
.tc-dag-node--failed{stroke:var(--dsw-alias-state-error-primary)}
.tc-dag-node--cancelled{stroke:var(--dsw-alias-state-idle-primary);stroke-dasharray:4 3}
.tc-dag-id{fill:var(--dsw-alias-label-secondary);font-size:10px;font-family:ui-monospace,monospace}
.tc-dag-title{fill:var(--dsw-alias-label-primary);font-size:10px}
.tc-dag-state{fill:var(--dsw-alias-label-secondary);font-size:9px}
.tc-dag-edge{fill:none;stroke:var(--dsw-alias-border-l2);stroke-width:1.6}
.tc-dag-edge--satisfied{stroke:var(--dsw-alias-state-success-primary);opacity:.75}
.tc-dag-edge--blocking{stroke:var(--dsw-alias-state-warn-primary)}
.tc-empty,.tc-error{padding:18px;border:1px dashed var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-1);display:flex;flex-direction:column;gap:5px}
.tc-empty-title{font-weight:600}
.tc-empty p,.tc-error p{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px}
.tc-error{border-style:solid;border-color:var(--dsw-alias-state-error-primary)}
.tc-error strong{color:var(--dsw-alias-state-error-primary)}
.tc-callout{padding:8px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:12px}
.tc-callout--warn{border-color:var(--dsw-alias-state-warn-primary);color:var(--dsw-alias-state-warn-primary)}
.tc-loading{padding:16px;color:var(--dsw-alias-label-secondary);font-size:12px}
.tc-run-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px}
.tc-pre{white-space:pre-wrap;margin:0;font-size:12.5px}
.tc-project-filter{min-width:150px;max-width:240px}
.tc-banner{padding:7px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:12px}
.tc-input{box-sizing:border-box;width:100%;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;padding:5px 7px}
.tc-input:focus{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-1px}
.tc-scroll-text{max-height:40vh;overflow:auto;resize:vertical}
.tc-field{display:flex;flex-direction:column;gap:3px;font-size:11.5px;color:var(--dsw-alias-label-secondary)}
.tc-check{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-primary)}
.tc-modal-backdrop{position:fixed;inset:0;z-index:80;display:grid;place-items:center;background:color-mix(in srgb,var(--dsw-alias-bg-base) 62%,transparent);animation:tc-fade 120ms ease-out}
.tc-modal{width:min(520px,calc(100vw - 28px));max-height:min(82vh,720px);overflow:auto;display:flex;flex-direction:column;gap:9px;padding:16px 18px;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-overlay);box-shadow:0 18px 50px color-mix(in srgb,var(--dsw-alias-bg-base) 60%,transparent);animation:tc-rise 160ms ease-out}
@keyframes tc-fade{from{opacity:0}to{opacity:1}}
@keyframes tc-rise{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}
.tc-modal h2{margin:0 0 2px;font-size:15px}
.tc-modal-actions{display:flex;justify-content:flex-end;gap:6px;margin-top:5px;padding-top:9px;border-top:1px solid var(--dsw-alias-border-l1)}
.tc-error-text{margin:0;color:var(--dsw-alias-state-error-primary);font-size:12px}
.tc-tab--active{color:var(--dsw-alias-label-primary);border-bottom-color:var(--dsw-alias-brand-primary)}
.tc-search{max-width:220px;margin-left:auto}
.tc-member-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:8px}
.tc-member-card{border:1px solid var(--dsw-alias-border-l1);border-radius:9px;background:var(--dsw-alias-bg-layer-1);padding:9px 11px}
.tc-member-card summary{display:flex;align-items:center;gap:6px;cursor:pointer;list-style:none}
.tc-member-card summary::-webkit-details-marker{display:none}
.tc-progress{position:relative;display:flex;align-items:center;height:16px;margin:7px 0 5px;border:1px solid var(--dsw-alias-border-l1);border-radius:5px;background:var(--dsw-alias-bg-base);overflow:hidden}
.tc-progress span{display:block;height:100%;background:var(--dsw-alias-brand-primary);opacity:.3}
.tc-progress em{position:absolute;inset:0;display:grid;place-items:center;font-size:10px;font-style:normal;color:var(--dsw-alias-label-secondary)}
.tc-member-counts{display:flex;gap:9px;flex-wrap:wrap;font-size:11px;color:var(--dsw-alias-label-secondary)}
.tc-member-detail{display:flex;flex-direction:column;gap:2px;margin-top:7px;padding-top:6px;border-top:1px solid var(--dsw-alias-border-l1);font-size:11px;color:var(--dsw-alias-label-secondary)}
.tc-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
.tc-command-bar{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.tc-command-bar summary{cursor:pointer;list-style:none;padding:5px 9px;font-size:11.5px;color:var(--dsw-alias-label-secondary)}
.tc-command-bar summary::-webkit-details-marker{display:none}
.tc-command-row{display:flex;gap:6px;align-items:center;padding:7px 9px;border-top:1px solid var(--dsw-alias-border-l1)}
.tc-filterbar{display:grid;grid-template-columns:minmax(150px,1fr) repeat(4,minmax(100px,150px));gap:6px;align-items:center}
@media (max-width:700px){.tc-filterbar{grid-template-columns:1fr 1fr}.tc-filterbar > :first-child{grid-column:1/-1}}
.tc-builder-members{display:flex;flex-direction:column;gap:6px}
.tc-builder-member{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);padding:6px 8px}
.tc-builder-member summary{display:flex;align-items:center;gap:7px;cursor:pointer;list-style:none;font-size:12px}
.tc-builder-member summary::-webkit-details-marker{display:none}
.tc-builder-member[open] summary{margin-bottom:7px;padding-bottom:5px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.tc-tool-group{display:flex;flex-direction:column;gap:3px;padding:4px 0;border-top:1px solid var(--dsw-alias-border-l1);font-size:11px;color:var(--dsw-alias-label-secondary)}
.tc-tool-group:first-of-type{border-top:0}
.tc-chip{display:inline-flex;align-items:center;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;padding:1px 6px;font-size:10.5px;color:var(--dsw-alias-label-secondary);cursor:pointer}
.tc-messages{display:flex;flex-direction:column;gap:6px}
.tc-message{border:1px solid var(--dsw-alias-border-l1);border-left:3px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-layer-1);padding:7px 9px;cursor:pointer}
.tc-message--unread{border-left-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2)}
.tc-message-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.tc-message p{margin:3px 0 0;font-size:12px;white-space:pre-wrap}
.tc-events{display:flex;flex-direction:column;gap:3px;margin-top:6px}
.tc-run-group{padding:4px 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-2);font-size:10.5px;color:var(--dsw-alias-label-secondary);font-family:ui-monospace,monospace}
.tc-event{display:grid;grid-template-columns:150px 130px 1fr;gap:6px;font-size:11.5px;border-bottom:1px solid var(--dsw-alias-border-l1);padding:3px 0}
.tc-chat{display:grid;grid-template-columns:150px minmax(0,1fr);gap:10px;align-items:start}
.tc-chat-members{display:flex;flex-direction:column;gap:4px;padding:8px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.tc-chat-members h3{margin:0 0 3px;font-size:12px}
.tc-chat-member{text-align:left;font-size:11.5px}
.tc-chat-main{display:flex;flex-direction:column;gap:7px;min-width:0}
.tc-chat-input{display:flex;flex-direction:column;gap:5px}
.tc-trigger-pop{display:flex;flex-direction:column;max-height:180px;overflow:auto;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-overlay);box-shadow:0 8px 20px color-mix(in srgb,var(--dsw-alias-bg-base) 55%,transparent);padding:3px}
.tc-trigger-item{text-align:left;border:0;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;padding:4px 6px;border-radius:5px;cursor:pointer}
.tc-trigger-item--active,.tc-trigger-item:hover{background:var(--dsw-alias-bg-layer-2)}
@media (max-width:700px){.tc-chat{grid-template-columns:1fr}.tc-member-cards{grid-template-columns:1fr}.tc-event{grid-template-columns:1fr}}

/* ===== prototype visual parity: app.css tokens/layout mapped to host aliases ===== */
.tc-page{max-width:1180px;margin:0 auto;padding:24px 20px 40px;gap:18px;font-size:14px;line-height:1.6;background:var(--dsw-alias-bg-base)}
.tc-frame-wrap{height:100%;min-height:0;background:var(--dsw-alias-bg-base)}
.tc-frame-error{max-width:640px;margin:48px auto;padding:24px;border:1px solid var(--dsw-alias-state-error-primary);border-radius:12px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:14px;line-height:1.7}
.tc-frame-error h2{margin:0 0 8px;font-size:18px;color:var(--dsw-alias-state-error-primary)}
.tc-frame-error p{margin:4px 0;color:var(--dsw-alias-label-secondary)}
.tc-head{gap:12px;align-items:center;padding-bottom:4px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.tc-brand-mark{width:32px;height:32px;display:grid;place-items:center;border-radius:9px;background:var(--dsw-alias-brand-primary);color:#fff;font-size:11px;font-weight:700;letter-spacing:.04em;flex:none}
.tc-title{font-size:24px;font-weight:650;letter-spacing:-.01em}
.tc-sub{margin-top:4px;color:var(--dsw-alias-label-secondary);font-size:12px}
.tc-section-head{padding-top:4px;margin-bottom:2px}
.tc-section-head h2{font-size:18px;font-weight:650;letter-spacing:-.01em}
.tc-team-grid{grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:14px}
.tc-team-card{padding:14px 16px;gap:10px;border-radius:10px;box-shadow:0 1px 2px color-mix(in srgb,var(--dsw-alias-bg-base) 8%,transparent),0 1px 3px color-mix(in srgb,var(--dsw-alias-bg-base) 8%,transparent);transition:box-shadow .15s,border-color .15s}
.tc-team-card:hover{box-shadow:0 6px 16px color-mix(in srgb,var(--dsw-alias-bg-base) 16%,transparent)}
.tc-team-card-actions{margin-top:auto;padding-top:2px}
.tc-team-recent{padding-top:7px}
.tc-panel{padding:16px 18px;border-radius:10px;box-shadow:0 1px 2px color-mix(in srgb,var(--dsw-alias-bg-base) 7%,transparent),0 1px 3px color-mix(in srgb,var(--dsw-alias-bg-base) 7%,transparent)}
.tc-panel--tight{padding:12px 14px}
.tc-button{min-height:32px;padding:5px 12px;border-radius:7px;font-size:12.5px;font-weight:550;box-shadow:none}
.tc-button--primary{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base)}
.tc-button--primary:hover{background:var(--dsw-alias-brand-primary);opacity:.9}
.tc-button--quiet{min-height:28px;padding:3px 4px}
.tc-badge{min-height:22px;padding:1px 8px;font-weight:550;border-radius:999px}
.tc-empty,.tc-error{padding:24px;border-radius:10px;box-shadow:0 1px 2px color-mix(in srgb,var(--dsw-alias-bg-base) 7%,transparent)}
.tc-empty-title{font-size:15px}
.tc-tabs{margin-top:3px}
.tc-tab{padding:8px 12px;font-weight:550}
.tc-member-chip{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l1)}
.tc-team-card-meta{font-size:12px;gap:12px}
.tc-team-desc{font-size:12.5px}
.tc-kv-key,.tc-muted{font-size:12px}
.tc-table th{font-size:11.5px;text-transform:none;letter-spacing:0}
.tc-table td{font-size:12.5px}
.tc-filterbar{gap:8px}
.tc-input{min-height:32px;border-radius:7px}
.tc-modal{border-radius:14px;box-shadow:0 18px 48px color-mix(in srgb,var(--dsw-alias-bg-base) 42%,transparent)}
@media (max-width:900px){.tc-page{padding:16px 12px 28px}.tc-team-grid{grid-template-columns:1fr}.tc-section-head h2{font-size:17px}}
@media (max-width:900px){.tc-page{padding:16px}.tc-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.tc-team-grid{grid-template-columns:1fr}.tc-table{display:block;overflow-x:auto}}
@media (max-width:600px){.tc-metrics{grid-template-columns:1fr}}
`

});

__define("./ui/collab.js", function(module, exports, require, React) {
/* Collaboration views: member cards, messages, timeline, chat. */
'use strict'

const format = require('./format.js')
const dag = require('./dag.js')

function Empty({ title, desc }) {
  return React.createElement('div', { className: 'tc-empty', role: 'status' },
    React.createElement('div', { className: 'tc-empty-title' }, title),
    desc ? React.createElement('p', null, desc) : null)
}

function MemberCards({ team, run }) {
  const members = team?.members ?? []
  const runMembers = new Map((run?.members ?? []).map((m) => [m.memberId, m]))
  const tasks = Array.isArray(run?.tasks) ? run.tasks : []
  return React.createElement('div', { className: 'tc-member-cards' },
    members.map((member) => {
      const live = runMembers.get(member.id) || {}
      const mine = tasks.filter((task) => task.assignee === member.id || task.assignee === member.memberId)
      const done = mine.filter((task) => task.status === 'completed' || task.status === 'done').length
      const failed = mine.filter((task) => task.status === 'failed').length
      const cancelled = mine.filter((task) => task.status === 'cancelled').length
      const running = mine.filter((task) => task.status === 'in_progress' || task.status === 'running').length
      const ratio = mine.length ? Math.round((done / mine.length) * 100) : null
      return React.createElement('details', { key: member.id, className: 'tc-member-card' },
        React.createElement('summary', null,
          React.createElement('strong', null, member.displayName),
          React.createElement('span', { className: 'tc-muted tc-small' }, member.roleId),
          React.createElement('span', { className: 'tc-spacer' }),
          React.createElement('span', { className: 'tc-badge tc-badge--' + (live.status === 'failed' ? 'danger' : live.status === 'running' ? 'accent' : 'muted') }, format.stateLabel(live.status || (member.enabled === false ? 'disabled' : 'pending')))),
        React.createElement('div', { className: 'tc-progress' },
          React.createElement('span', { style: { width: (ratio ?? 0) + '%' } }),
          React.createElement('em', null, ratio == null ? '暂无任务（—）' : ratio + '%（' + done + '/' + mine.length + '）')),
        React.createElement('div', { className: 'tc-member-counts' },
          React.createElement('span', null, '交付 ' + (mine.length ? done : '—')), React.createElement('span', null, '失败 ' + (mine.length ? failed : '—')),
          React.createElement('span', null, '取消 ' + (mine.length ? cancelled : '—')), React.createElement('span', null, '进行中 ' + (mine.length ? running : '—'))),
        React.createElement('div', { className: 'tc-row-actions' },
          mine.length ? mine.map((task) => React.createElement('span', { key: task.id, className: 'tc-chip', title: task.title }, task.id + ' ' + format.stateLabel(task.status))) : React.createElement('span', { className: 'tc-muted tc-small' }, '无任务 chips（Run 无 tasks[]）')),
        React.createElement('div', { className: 'tc-member-detail' },
          React.createElement('div', null, '模型：' + format.modelName(member.overrides?.model)),
          React.createElement('div', null, '工具：' + ((member.overrides?.tools?.allow || []).join(', ') || '—')),
          React.createElement('div', null, '写范围：' + ((member.overrides?.writeScopes || []).join(', ') || '—')),
          React.createElement('div', null, '会话：' + (live.sessionId || '—'))))
    }))
}

const FILTERS = [
  ['all', '全部'], ['assign', '指派'], ['report', '汇报'], ['direct', '成员直连'], ['system', '系统'],
]
function category(message) {
  const kind = String(message?.kind || message?.type || '')
  if (kind === 'prompt' || kind === 'assign' || kind === 'task') return 'assign'
  if (kind === 'result' || kind === 'report') return 'report'
  if (kind === 'system' || message?.from === 'system') return 'system'
  if (message?.to && message?.from && message.to !== 'host') return 'direct'
  return 'direct'
}

function MessageList({ messages, runs, loading, error, onRetry }) {
  const [filter, setFilter] = React.useState('all')
  const [query, setQuery] = React.useState('')
  const [read, setRead] = React.useState({})
  if (loading) return React.createElement('div', { className: 'tc-loading', role: 'status' }, '正在读取 Host 消息…')
  if (error) return React.createElement('div', { className: 'tc-error', role: 'alert' },
    React.createElement('strong', null, '沟通流不可用'), React.createElement('p', null, error),
    onRetry ? React.createElement('button', { type: 'button', className: 'tc-button', onClick: onRetry }, '重试') : null)
  if (!messages || !messages.length) return React.createElement(Empty, { title: '还没有沟通消息', desc: 'Host runs.messages 返回 0 条；不会显示示例消息。' })
  const filtered = messages.filter((m) => filter === 'all' || category(m) === filter).filter((m) => !query || JSON.stringify(m).toLowerCase().includes(query.toLowerCase()))
  const runList = Array.isArray(runs) ? runs : []
  let lastRunId = null
  const messageNodes = filtered.map((message, index) => {
    const key = message.id || message.at + ':' + index
    const isRead = read[key]
    const nodes = []
    if (runList.length > 1 && message.runId && message.runId !== lastRunId) {
      lastRunId = message.runId
      const run = runList.find((item) => item.id === message.runId)
      nodes.push(React.createElement('div', { key: 'run-' + message.runId + '-' + index, className: 'tc-run-group' },
        'Run ' + message.runId + ' · ' + (message.projectKey || run?.projectKey || '—') + ' · ' + format.fmtTime(run?.createdAt || message.at)))
    }
    nodes.push(React.createElement('div', { key, className: 'tc-message' + (isRead ? '' : ' tc-message--unread'), onClick: () => setRead(Object.assign({}, read, { [key]: true })) },
      React.createElement('div', { className: 'tc-message-head' },
        React.createElement('b', null, message.from || '—'),
        React.createElement('span', { className: 'tc-muted tc-small' }, '→ ' + (message.to || '—')),
        React.createElement('span', { className: 'tc-badge tc-badge--muted' }, category(message)),
        React.createElement('span', { className: 'tc-spacer' }),
        React.createElement('span', { className: 'tc-muted tc-small' }, format.fmtTime(message.at))),
      React.createElement('p', null, message.text || message.body || message.summary || '（无正文）')))
    return nodes
  })
  return React.createElement('div', { className: 'tc-stack' },
    React.createElement('p', { className: 'tc-muted tc-small' }, '时间均为 Host 事件流原始时间（无逐条「示例时间」徽章）。'),
    React.createElement('p', { className: 'tc-muted tc-small' }, '未读 ' + (messages.length - Object.keys(read).length) + ' / ' + messages.length),
    React.createElement('div', { className: 'tc-row-actions' },
      FILTERS.map(([id, label]) => React.createElement('button', {
        key: id, type: 'button', className: 'tc-tab' + (filter === id ? ' tc-tab--active' : ''),
        onClick: () => setFilter(id),
      }, label)),
      React.createElement('input', { className: 'tc-input tc-search', placeholder: '搜索消息', value: query, onChange: (e) => setQuery(e.target.value) })),
    filtered.length ? React.createElement('div', { className: 'tc-messages' }, messageNodes) : React.createElement('p', { className: 'tc-muted' }, '当前筛选没有消息。'))
}

function Timeline({ events, tasks, run, runs, loading, error, onRetry }) {
  if (loading) return React.createElement('div', { className: 'tc-loading', role: 'status' }, '正在读取 Host 事件…')
  if (error) return React.createElement('div', { className: 'tc-error', role: 'alert' },
    React.createElement('strong', null, '时间线不可用'), React.createElement('p', null, error),
    onRetry ? React.createElement('button', { type: 'button', className: 'tc-button', onClick: onRetry }, '重试') : null)
  const list = Array.isArray(events) ? events : []
  const derived = Array.isArray(tasks) ? tasks : []
  const total = derived.length
  const done = derived.filter((t) => t.status === 'completed' || t.status === 'done').length
  const groups = new Map()
  const runList = Array.isArray(runs) ? runs : []
  for (const event of list) {
    const key = String(event.phase || event.stage || event.type || event.kind || 'event')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(event)
  }
  const layout = derived.length ? dag.layerTasks(derived) : null
  const taskLayers = layout && layout.ok ? layout.layers.map((layer, index) => {
    const rows = layer.map((task) => {
      const unstarted = !task.startedAt && (task.status === 'pending' || task.status === 'blocked')
      return React.createElement('div', { key: task.id, className: 'tc-event' },
        React.createElement('span', { className: 'tc-mono tc-small' }, task.id),
        React.createElement('span', null, unstarted ? '未开始' : format.stateLabel(task.status)),
        React.createElement('span', { className: 'tc-muted' }, task.title))
    })
    return React.createElement('details', { key: 'layer-' + index, className: 'tc-panel' },
      React.createElement('summary', null, '依赖层 ' + (index + 1) + ' · ' + layer.length + ' 个任务'),
      React.createElement('div', { className: 'tc-events' }, rows))
  }) : []
  return React.createElement('div', { className: 'tc-stack' },
    runList.length > 1 ? React.createElement('div', { className: 'tc-stack' }, runList.map((item) => React.createElement('div', { key: item.id, className: 'tc-run-group' },
      'Run ' + item.id + ' · ' + (item.projectKey || '—') + ' · ' + format.fmtTime(item.createdAt) + ' · ' + item.state))) : null,
    React.createElement('div', { className: 'tc-panel tc-panel--tight' },
      React.createElement('div', { className: 'tc-row-actions' },
        React.createElement('strong', null, 'Run ' + (run?.id || '—')),
        React.createElement('span', { className: 'tc-muted' }, '事件 ' + list.length + ' 条'),
        React.createElement('span', { className: 'tc-spacer' }),
        React.createElement('span', null, total ? '任务 ' + done + '/' + total + '（' + Math.round((done / total) * 100) + '%）' : '任务进度 —（无 tasks[]）')),
      React.createElement('p', { className: 'tc-muted tc-small' }, 'derived 耗时缺失显示 —；阶段按 Host 事件 type/phase 分组。')),
    taskLayers,
    groups.size ? [...groups.entries()].map(([phase, items]) => React.createElement('details', { key: phase, className: 'tc-panel' },
      React.createElement('summary', null, phase + ' · ' + items.length + ' 条'),
      React.createElement('div', { className: 'tc-events' }, items.map((event, index) => React.createElement('div', { key: index, className: 'tc-event' },
        React.createElement('span', { className: 'tc-mono tc-small' }, format.fmtTime(event.at)),
        React.createElement('span', null, event.type || event.kind || '—'),
        React.createElement('span', { className: 'tc-muted' }, event.detail || event.summary || '—')))))) 
      : React.createElement(Empty, { title: '还没有事件', desc: 'Host runs.events 返回 0 条；不会显示示例事件。' }))
}

function Chat({ team, messages, run, loading, error, sendError, sendHint, sendResult, onRetry, onSend, onCommand }) {
  const [text, setText] = React.useState('')
  const [showCommands, setShowCommands] = React.useState(false)
  const [trigger, setTrigger] = React.useState(null)
  const [cursor, setCursor] = React.useState(0)
  const members = team?.members ?? []
  const suggestions = trigger === '@' ? members : trigger === '#' ? (run?.tasks ?? []) : []
  function send() {
    if (!text.trim()) return
    onSend(text)
  }
  function insert(token) { setText((value) => value + token); }
  function insertSuggestion(item) {
    const token = trigger === '@' ? '@' + (item.displayName || item.name) + ' ' : '#' + item.id + ' '
    setText((value) => value + token)
    setTrigger(null)
    setCursor(0)
  }
  function changeText(event) {
    const value = event.target.value
    setText(value)
    if (value.endsWith('@') || value.endsWith('#')) { setTrigger(value.slice(-1)); setCursor(0) }
    else setTrigger(null)
  }
  function keyDown(event) {
    if (!trigger) return
    if (event.key === 'Escape') { setTrigger(null); return }
    if (!suggestions.length) return
    if (event.key === 'ArrowDown') { event.preventDefault(); setCursor((cursor + 1) % suggestions.length) }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setCursor((cursor - 1 + suggestions.length) % suggestions.length) }
    else if (event.key === 'Enter') { event.preventDefault(); insertSuggestion(suggestions[cursor]) }
  }
  return React.createElement('div', { className: 'tc-chat' },
    React.createElement('aside', { className: 'tc-chat-members' },
      React.createElement('h3', null, '成员'),
      members.map((member) => React.createElement('button', { key: member.id, type: 'button', className: 'tc-button tc-chat-member', onClick: () => insert('@' + member.displayName + ' ') }, member.displayName))),
    React.createElement('section', { className: 'tc-chat-main' },
      React.createElement('div', { className: 'tc-row-actions' },
        React.createElement('strong', null, '群聊'),
        React.createElement('span', { className: 'tc-badge tc-badge--ok' }, 'Host runs.sendMessage 已接通'),
        React.createElement('span', { className: 'tc-muted tc-small' }, '发送到 captain 或 @成员/@all；结果以 Host 投递回执为准。')),
      (loading || error) ? null : messages?.length
        ? React.createElement('div', { className: 'tc-messages' }, messages.map((message, index) => React.createElement('div', { key: message.id || index, className: 'tc-message' },
          React.createElement('b', null, message.from || '—'), React.createElement('p', null, message.text || message.body || '（无正文）'))))
        : React.createElement(Empty, { title: '群聊没有消息', desc: 'Host runs.messages 返回 0 条；发送接口未接通。' }),
      sendError ? React.createElement('p', { className: 'tc-error-text', role: 'alert' }, sendError) : null,
      sendHint ? React.createElement('div', { className: 'tc-callout tc-callout--warn' }, sendHint) : null,
      sendResult ? React.createElement('div', { className: 'tc-callout' },
        '投递结果：成功 ' + (sendResult.delivered?.length ?? 0) + ' / 失败 ' + (sendResult.failed?.length ?? 0) +
        ((sendResult.failed?.length ?? 0) ? '；失败：' + sendResult.failed.map((item) => (item.name || item.memberId || item.to) + '（' + (item.error || '—') + '）').join('、') : '')) : null,
      React.createElement('div', { className: 'tc-chat-input' },
        React.createElement('textarea', { className: 'tc-input', rows: 2, value: text, placeholder: '输入消息；输入 @ 选择成员、# 引用任务、/team 命令', onChange: changeText, onKeyDown: keyDown }),
        trigger ? React.createElement('div', { className: 'tc-trigger-pop', role: 'listbox' },
          suggestions.length ? suggestions.slice(0, 8).map((item, index) => React.createElement('button', {
            key: item.id || item.memberId || index, type: 'button', role: 'option', 'aria-selected': index === cursor ? 'true' : 'false',
            className: 'tc-trigger-item' + (index === cursor ? ' tc-trigger-item--active' : ''),
            onClick: () => insertSuggestion(item),
          }, trigger === '@' ? (item.displayName || item.name) : (item.id + ' · ' + item.title))) : React.createElement('span', { className: 'tc-muted tc-small' }, '没有可插入的' + (trigger === '@' ? '成员' : '任务'))) : null,
        React.createElement('div', { className: 'tc-row-actions' },
          React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => setShowCommands(!showCommands) }, '/team'),
          React.createElement('span', { className: 'tc-spacer' }),
          React.createElement('button', { type: 'button', className: 'tc-button tc-button--primary', onClick: send }, '发送'))),
      showCommands ? React.createElement('div', { className: 'tc-callout' }, '命令：/team status · /team pause · /team resume（本阶段仅提供命令面板；执行需 Host 服务）') : null,
      onRetry ? React.createElement('button', { type: 'button', className: 'tc-button', onClick: onRetry }, '重试读取') : null))
}

module.exports = { MemberCards, MessageList, Timeline, Chat }

});

__define("./ui/roles.js", function(module, exports, require, React) {
/* Role library: list/detail/create/edit/delete/duplicate/bind (Host t51). */
'use strict'

const format = require('./format.js')

function splitPrompt(prompt) {
  const text = String(prompt || '')
  const parts = text.split(/\n(?=你的职责[：:]|工作原则[：:]|交付格式[：:])/)
  const find = (label) => parts.find((part) => part.startsWith(label)) || ''
  const lead = parts[0] && !/^你的职责|^工作原则|^交付格式/.test(parts[0]) ? parts[0].trim() : ''
  return {
    role: lead,
    duty: find('你的职责').replace(/^你的职责[：:]\s*/, '').trim(),
    rules: find('工作原则').replace(/^工作原则[：:]\s*/, '').trim(),
    output: find('交付格式').replace(/^交付格式[：:]\s*/, '').trim(),
  }
}

function joinPrompt(sections) {
  return [
    sections.role.trim(),
    sections.duty.trim() ? '你的职责：\n' + sections.duty.trim() : '',
    sections.rules.trim() ? '工作原则：\n' + sections.rules.trim() : '',
    sections.output.trim() ? '交付格式：\n' + sections.output.trim() : '',
  ].filter(Boolean).join('\n\n')
}

function RoleEditor({ role, onCancel, onSave }) {
  const sections = splitPrompt(role?.prompt)
  const [displayName, setDisplayName] = React.useState(role?.displayName || role?.roleName || '')
  const [description, setDescription] = React.useState(role?.description || '')
  const [provider, setProvider] = React.useState(role?.provider || 'skyze')
  const [model, setModel] = React.useState(role?.model || '')
  const [tools, setTools] = React.useState((role?.tools || []).join(','))
  const [enabled, setEnabled] = React.useState(role?.enabled === true)
  const [promptRole, setPromptRole] = React.useState(sections.role)
  const [duty, setDuty] = React.useState(sections.duty)
  const [rules, setRules] = React.useState(sections.rules)
  const [output, setOutput] = React.useState(sections.output)
  const [error, setError] = React.useState('')
  function submit(event) {
    event.preventDefault()
    setError('')
    const prompt = joinPrompt({ role: promptRole, duty, rules, output })
    try {
      onSave({
        displayName, description, provider, model, prompt,
        tools: tools.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
        enabled,
      })
    } catch (err) { setError(err?.message ?? String(err)) }
  }
  return React.createElement('form', { className: 'tc-panel tc-stack', onSubmit: submit },
    React.createElement('h3', null, role ? '编辑角色 · ' + (role.id || '') : '新建角色'),
    React.createElement('div', { className: 'tc-form-grid' },
      React.createElement('label', { className: 'tc-field' }, '显示名', React.createElement('input', { className: 'tc-input', value: displayName, onChange: (e) => setDisplayName(e.target.value) })),
      React.createElement('label', { className: 'tc-field' }, '描述', React.createElement('input', { className: 'tc-input', value: description, onChange: (e) => setDescription(e.target.value) })),
      React.createElement('label', { className: 'tc-field' }, 'provider', React.createElement('input', { className: 'tc-input', value: provider, onChange: (e) => setProvider(e.target.value) })),
      React.createElement('label', { className: 'tc-field' }, 'model', React.createElement('input', { className: 'tc-input', value: model, onChange: (e) => setModel(e.target.value) })),
      React.createElement('label', { className: 'tc-field' }, '工具（逗号）', React.createElement('input', { className: 'tc-input', value: tools, onChange: (e) => setTools(e.target.value) })),
      React.createElement('label', { className: 'tc-check' }, React.createElement('input', { type: 'checkbox', checked: enabled, onChange: (e) => setEnabled(e.target.checked) }), '启用')),
    React.createElement('label', { className: 'tc-field' }, '① 角色定位', React.createElement('textarea', { className: 'tc-input tc-scroll-text', rows: 3, value: promptRole, onChange: (e) => setPromptRole(e.target.value) })),
    React.createElement('label', { className: 'tc-field' }, '② 职责', React.createElement('textarea', { className: 'tc-input tc-scroll-text', rows: 5, value: duty, onChange: (e) => setDuty(e.target.value) })),
    React.createElement('label', { className: 'tc-field' }, '③ 工作原则', React.createElement('textarea', { className: 'tc-input tc-scroll-text', rows: 4, value: rules, onChange: (e) => setRules(e.target.value) })),
    React.createElement('label', { className: 'tc-field' }, '④ 交付格式', React.createElement('textarea', { className: 'tc-input tc-scroll-text', rows: 4, value: output, onChange: (e) => setOutput(e.target.value) })),
    error ? React.createElement('p', { className: 'tc-error-text' }, error) : null,
    React.createElement('div', { className: 'tc-row-actions' },
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: onCancel }, '取消'),
      React.createElement('button', { type: 'submit', className: 'tc-button tc-button--primary' }, '保存角色')))
}

function RolesPage({ call, teams, onBack, onChanged }) {
  const [list, setList] = React.useState(null)
  const [selected, setSelected] = React.useState(null)
  const [editing, setEditing] = React.useState(null)
  const [bind, setBind] = React.useState(null)
  const [error, setError] = React.useState('')
  const [loading, setLoading] = React.useState(true)
  const [query, setQuery] = React.useState('')
  const [status, setStatus] = React.useState('all')
  const [sort, setSort] = React.useState('name')
  const [view, setView] = React.useState('table')
  async function load(preferred) {
    setLoading(true); setError('')
    try {
      const data = await call('roles.list')
      setList(data)
      const id = preferred || selected?.id
      if (id) setSelected(await call('roles.get', { roleId: id }))
    } catch (err) { setError(err?.message ?? String(err)) } finally { setLoading(false) }
  }
  React.useEffect(() => { void load() }, [])
  async function save(input) {
    try {
      if (editing?.id) await call('roles.update', { roleId: editing.id, patch: input })
      else await call('roles.create', { input })
      setEditing(null); await load(); onChanged?.()
    } catch (err) { setError(err?.message ?? String(err)) }
  }
  async function duplicate(role) {
    try { await call('roles.duplicate', { roleId: role.id }); await load(); onChanged?.() }
    catch (err) { setError(err?.message ?? String(err)) }
  }
  async function edit(role) {
    try { setEditing(await call('roles.get', { roleId: role.id })) }
    catch (err) { setError(err?.message ?? String(err)) }
  }
  async function remove(role) {
    try { await call('roles.delete', { roleId: role.id }); setSelected(null); await load(); onChanged?.() }
    catch (err) {
      const refs = err?.details?.members
      setError((err?.message || String(err)) + (Array.isArray(refs) && refs.length ? ' 引用成员：' + refs.map((m) => m.displayName || m.memberId || m.id).join('、') : ''))
    }
  }
  async function openBind(role) {
    setBind({ roleId: role.id, teamId: teams?.[0]?.id || '', memberId: '', members: [] })
    if (teams?.[0]?.id) {
      try { const t = await call('teams.get', { teamId: teams[0].id }); setBind({ roleId: role.id, teamId: teams[0].id, memberId: '', members: t.team.members || [] }) } catch { /* list still usable */ }
    }
  }
  async function changeBindTeam(teamId) {
    try { const t = await call('teams.get', { teamId }); setBind(Object.assign({}, bind, { teamId, memberId: '', members: t.team.members || [] })) }
    catch (err) { setError(err?.message ?? String(err)) }
  }
  async function applyBind() {
    try {
      await call('roles.bind', { teamId: bind.teamId, memberId: bind.memberId, roleId: bind.roleId })
      setBind(null); setError(''); await load(); onChanged?.()
    } catch (err) { setError(err?.message ?? String(err)) }
  }
  async function selectRole(role) {
    setSelected(role)
    try { setSelected(await call('roles.get', { roleId: role.id })) }
    catch (err) { setError(err?.message ?? String(err)) }
  }
  const roles = (list?.roles ?? []).filter((role) => {
    if (query && !((role.displayName || '') + ' ' + role.id + ' ' + (role.description || '')).toLowerCase().includes(query.toLowerCase())) return false
    if (status === 'enabled' && role.enabled !== true) return false
    if (status === 'disabled' && role.enabled === true) return false
    return true
  }).sort((a, b) => sort === 'name' ? String(a.id).localeCompare(String(b.id)) : String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
  const roleRows = roles.map((role) => {
    const actions = React.createElement('span', { className: 'tc-inline' },
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => void edit(role) }, role.readOnly ? '复制并编辑' : '编辑'),
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => void duplicate(role) }, '副本'),
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => void openBind(role) }, '绑定'),
      React.createElement('button', { type: 'button', className: 'tc-button tc-danger', onClick: () => void remove(role) }, '删除'))
    return React.createElement('tr', { key: role.id },
      React.createElement('td', null, React.createElement('button', { type: 'button', className: 'tc-button tc-button--quiet', onClick: () => void selectRole(role) }, role.displayName || role.roleName)),
      React.createElement('td', { className: 'tc-mono tc-small' }, role.id),
      React.createElement('td', null, role.source + (role.readOnly ? ' · 只读镜像' : '')),
      React.createElement('td', null, format.modelName(role.model)),
      React.createElement('td', null, format.fmtTime(role.updatedAt)),
      React.createElement('td', null, actions))
  })
  return React.createElement('div', { className: 'tc-stack' },
    React.createElement('div', { className: 'tc-section-head' },
      React.createElement('button', { type: 'button', className: 'tc-button tc-button--quiet', onClick: onBack }, '← 团队列表'),
      React.createElement('h2', null, '角色库'),
      React.createElement('span', { className: 'tc-muted tc-small' }, list ? list.total + ' 个角色' : ''),
      React.createElement('span', { className: 'tc-spacer' }),
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => setEditing({}) }, '新建角色'),
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => void load() }, '刷新')),
    React.createElement('div', { className: 'tc-filterbar' },
      React.createElement('input', { className: 'tc-input', placeholder: '搜索角色', value: query, onChange: (e) => setQuery(e.target.value) }),
      React.createElement('select', { className: 'tc-input', value: 'all', disabled: true }, React.createElement('option', null, '全部项目')),
      React.createElement('select', { className: 'tc-input', value: status, onChange: (e) => setStatus(e.target.value) }, React.createElement('option', { value: 'all' }, '全部状态'), React.createElement('option', { value: 'enabled' }, '已启用'), React.createElement('option', { value: 'disabled' }, '未启用')),
      React.createElement('select', { className: 'tc-input', value: sort, onChange: (e) => setSort(e.target.value) }, React.createElement('option', { value: 'name' }, '按 id'), React.createElement('option', { value: 'updated' }, '按更新')),
      React.createElement('select', { className: 'tc-input', value: view, onChange: (e) => setView(e.target.value) }, React.createElement('option', { value: 'table' }, '表格'), React.createElement('option', { value: 'cards' }, '卡片'))),
    error ? React.createElement('div', { className: 'tc-error', role: 'alert' }, React.createElement('strong', null, '角色操作失败'), React.createElement('p', null, error)) : null,
    editing ? React.createElement(RoleEditor, { role: editing, onCancel: () => setEditing(null), onSave: save }) : null,
    bind ? React.createElement('div', { className: 'tc-panel tc-stack' },
      React.createElement('h3', null, '绑定成员换角色 · ' + bind.roleId),
      React.createElement('label', { className: 'tc-field' }, '团队', React.createElement('select', { className: 'tc-input', value: bind.teamId, onChange: (e) => void changeBindTeam(e.target.value) }, (teams || []).map((t) => React.createElement('option', { key: t.id, value: t.id }, t.displayName)))),
      React.createElement('label', { className: 'tc-field' }, '成员', React.createElement('select', { className: 'tc-input', value: bind.memberId, onChange: (e) => setBind(Object.assign({}, bind, { memberId: e.target.value })) }, React.createElement('option', { value: '' }, '选择成员'), (bind.members || []).map((m) => React.createElement('option', { key: m.id, value: m.id }, m.displayName + ' · ' + m.roleId)))),
      React.createElement('div', { className: 'tc-row-actions' },
        React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => setBind(null) }, '取消'),
        React.createElement('button', { type: 'button', className: 'tc-button tc-button--primary', disabled: !bind.teamId || !bind.memberId, onClick: applyBind }, '确认绑定'))) : null,
    React.createElement('div', { className: 'tc-panel' },
      loading ? React.createElement('p', { className: 'tc-muted' }, '正在读取角色…') : roleRows.length
        ? React.createElement('table', { className: 'tc-table' },
          React.createElement('thead', null, React.createElement('tr', null,
            React.createElement('th', null, '显示名'), React.createElement('th', null, 'id'),
            React.createElement('th', null, '来源'), React.createElement('th', null, '模型'),
            React.createElement('th', null, '更新'), React.createElement('th', null, '操作'))),
          React.createElement('tbody', null, roleRows))
        : React.createElement('p', { className: 'tc-muted' }, '角色库为空。')),
    selected ? React.createElement('div', { className: 'tc-panel' },
      React.createElement('h3', null, '角色详情 · ' + (selected.displayName || selected.id)),
      React.createElement('div', { className: 'tc-kv' },
        React.createElement('span', { className: 'tc-kv-key' }, 'id'), React.createElement('span', { className: 'tc-mono' }, selected.id),
        React.createElement('span', { className: 'tc-kv-key' }, 'provenance'), React.createElement('span', null, selected.source + (selected.copiedFrom ? ' ← ' + selected.copiedFrom : '') + (selected.readOnly ? '（镜像只读；编辑会复制）' : '')),
        React.createElement('span', { className: 'tc-kv-key' }, 'promptSha256'), React.createElement('span', { className: 'tc-mono tc-small' }, selected.promptSha256 || '—'),
        React.createElement('span', { className: 'tc-kv-key' }, 'prompt'), React.createElement('pre', { className: 'tc-pre' }, selected.prompt || '—'))) : null)
}

module.exports = { RolesPage, splitPrompt, joinPrompt }

});

__define("./ui/panel.js", function(module, exports, require, React) {
/* Panel assembly for the team console（t65：DSH connection 只派发 /api 前缀的 exact Fetch 路由）。 */
'use strict'

const format = require('./format.js')
const teams = require('./teams.js')
const board = require('./board.js')
const roles = require('./roles.js')

const API_PATH = '/api/team-console/api'
const ROLE_OPTIONS = [
  ['architect', '系统架构师'], ['requirements', '需求分析师'], ['quant-researcher', '量化研究员'],
  ['data-engineer', '数据工程师'], ['backend-engineer', '后端工程师'], ['frontend-engineer', '前端工程师'],
  ['qa-engineer', '测试工程师'], ['code-reviewer', '代码评审员'],
]
const TOOL_GROUPS = {
  文件: ['read', 'write', 'edit', 'patch'],
  执行: ['exec', 'bash'],
  网络: ['web_fetch', 'web_search'],
  协作: ['team_task_create', 'team_task_list', 'team_task_get', 'team_task_update'],
}
const BUILDER_KEY = 'team-console.builder.draft'
function readBuilderDraft() {
  try {
    const raw = globalThis.localStorage?.getItem(BUILDER_KEY)
    return raw ? JSON.parse(raw) : null
  } catch { return null }
}

async function callHost(method, args) {
  let response
  try {
    response = await fetch(API_PATH, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ method, args: args || {} }),
    })
  } catch (error) {
    throw new Error('Host 桥不可达（' + API_PATH + '）：' + (error?.message ?? error))
  }
  if (!response.ok) throw new Error('Host 桥返回 HTTP ' + response.status + '（' + API_PATH + '）')
  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error('Host 桥返回的不是 JSON')
  }
  if (!payload?.ok) {
    const code = payload?.error?.code ? payload.error.code + ' ' : ''
    const hint = payload?.error?.code === 'tc/conflict' ? '数据已变更，请刷新后重试。' : ''
    const error = new Error(code + hint + (payload?.error?.message || 'Host 返回错误'))
    error.code = payload?.error?.code
    error.details = payload?.error?.details
    throw error
  }
  return payload.result
}

function parseCommand(text) {
  const raw = String(text || '').trim()
  if (!raw) throw new Error('请输入一句话描述')
  if (raw.length > 2000) throw new Error('描述最多 2000 字符')
  if (/(AKIA|sk-[A-Za-z0-9_-]{16,}|ghp_|PRIVATE KEY|api[_-]?key|password|Bearer\s+)/i.test(raw)) {
    throw new Error('检测到疑似密钥，已拒绝')
  }
  const nameMatch = raw.match(/(?:一个|个)?\s*([\u4e00-\u9fa5A-Za-z0-9+· ]{2,18}?团队)/)
  const name = (nameMatch ? nameMatch[1] : '新建团队').replace(/\s+/g, '')
  const picked = []
  const cues = [
    ['architect', /架构|设计|重构/], ['requirements', /需求|产品/], ['quant-researcher', /量化|回测|因子/],
    ['data-engineer', /数据|管线|行情/], ['backend-engineer', /后端|Python|API|服务/],
    ['frontend-engineer', /前端|页面|管理页|React/], ['qa-engineer', /测试|QA|验收/], ['code-reviewer', /评审|review|只读/],
  ]
  cues.forEach(([id, re]) => { if (re.test(raw)) picked.push(id) })
  if (!picked.length) picked.push('architect', 'backend-engineer', 'qa-engineer')
  while (picked.length < 3) {
    const add = ['architect', 'backend-engineer', 'qa-engineer'].find((id) => !picked.includes(id))
    if (!add) break
    picked.push(add)
  }
  return { name, roleIds: picked.slice(0, 5).map((id) => ({ id, name: (ROLE_OPTIONS.find(([x]) => x === id) || [id, id])[1] })) }
}

function BuilderMember({ member, index, onUpdate, onRemove }) {
  const field = (label, node) => React.createElement('label', { className: 'tc-field' }, label, node)
  return React.createElement('details', { className: 'tc-builder-member' },
    React.createElement('summary', null,
      React.createElement('strong', null, member.name || '（未命名）'),
      React.createElement('span', { className: 'tc-muted tc-small' }, member.roleId || '—'),
      React.createElement('span', { className: 'tc-muted tc-small' }, member.model || '角色默认模型'),
      React.createElement('span', { className: 'tc-spacer' }),
      React.createElement('button', { type: 'button', className: 'tc-button tc-danger', onClick: onRemove }, '删')),
    React.createElement('div', { className: 'tc-form-grid' },
      field('名字', React.createElement('input', { className: 'tc-input', value: member.name, onChange: (e) => onUpdate({ name: e.target.value }) })),
      field('角色', React.createElement('select', { className: 'tc-input', value: member.roleId, onChange: (e) => onUpdate({ roleId: e.target.value }) },
        ROLE_OPTIONS.map(([id, label]) => React.createElement('option', { key: id, value: id }, label)))),
      field('模型', React.createElement('input', { className: 'tc-input', value: member.model || '', placeholder: 'provider/model', onChange: (e) => onUpdate({ model: e.target.value }) })),
      field('工具', React.createElement('input', { className: 'tc-input', value: member.tools || '', onChange: (e) => onUpdate({ tools: e.target.value }) })),
      field('写范围', React.createElement('input', { className: 'tc-input', value: member.scopes || '', onChange: (e) => onUpdate({ scopes: e.target.value }) })),
      field('追加提示词', React.createElement('textarea', { className: 'tc-input tc-scroll-text', rows: 3, value: member.prompt || '', onChange: (e) => onUpdate({ prompt: e.target.value }) }))))
}

function Modal({ state, onClose, onSubmit }) {
  const s = state || {}
  const kind = state?.kind
  const savedDraft = readBuilderDraft()
  const [name, setName] = React.useState(s.name || '')
  const [description, setDescription] = React.useState(s.description || '')
  const [goal, setGoal] = React.useState(s.goal || '')
  const [roleId, setRoleId] = React.useState(s.roleId || ROLE_OPTIONS[0][0])
  const [model, setModel] = React.useState(s.model || '')
  const [tools, setTools] = React.useState(s.tools || '')
  const [scopes, setScopes] = React.useState(s.scopes || '')
  const [prompt, setPrompt] = React.useState(s.prompt || '')
  const [checked, setChecked] = React.useState(false)
  const [dataText, setDataText] = React.useState('')
  const [importMode, setImportMode] = React.useState('merge')
  const [command, setCommand] = React.useState(s.command || savedDraft?.command || '')
  const [draftMembers, setDraftMembers] = React.useState(Array.isArray(savedDraft?.members) ? savedDraft.members : [])
  const [projectRoot, setProjectRoot] = React.useState(s.projectRoot || '')
  const [rolePicks, setRolePicks] = React.useState([])
  const [interview, setInterview] = React.useState(Array.isArray(savedDraft?.interview) ? savedDraft.interview : ['', '', '', '', '', ''])
  const [advanced, setAdvanced] = React.useState(false)
  const [roleHint, setRoleHint] = React.useState('')
  const [modifyAction, setModifyAction] = React.useState('goal')
  React.useEffect(() => {
    if (kind !== 'team-command' || !command.trim()) return
    try {
      const parsedDraft = parseCommand(command)
      setDraftMembers(parsedDraft.roleIds.map((role) => ({ name: role.name, roleId: role.id, model: '', tools: '', scopes: '', prompt: '' })))
    } catch { /* parse error shown in callout */ }
  }, [command, kind])
  React.useEffect(() => {
    try { globalThis.localStorage?.setItem(BUILDER_KEY, JSON.stringify({ command, members: draftMembers, interview })) } catch { /* quota */ }
  }, [command, draftMembers, interview])
  React.useEffect(() => {
    if (!state || typeof document === 'undefined') return
    const input = document.querySelector('.tc-modal input, .tc-modal textarea, .tc-modal select')
    input?.focus?.()
  }, [state])
  const [error, setError] = React.useState('')
  if (!state) return null
  const isTeam = kind === 'team-create' || kind === 'team-rename' || kind === 'team-copy' || kind === 'team-command'
  const isMember = kind === 'member-add' || kind === 'member-edit'
  const isDelete = kind === 'team-delete' || kind === 'member-remove'
  const needsConfirm = isDelete || (kind === 'team-modify' && modifyAction === 'remove-member')
  let parsed = null
  if (kind === 'team-command' && command.trim()) {
    try { parsed = parseCommand(command) } catch { parsed = null }
  }
  let dataPreview = null
  if (kind === 'data' && dataText.trim()) {
    try {
      const payload = JSON.parse(dataText)
      const incoming = Array.isArray(payload?.teams) ? payload.teams : []
      const existing = new Set(state.existingTeamIds || [])
      const conflicts = incoming.filter((team) => existing.has(team.id)).map((team) => team.displayName || team.id)
      dataPreview = { total: incoming.length, conflicts, schemaVersion: payload?.schemaVersion }
    } catch { dataPreview = { invalid: true } }
  }
  function submit(event) {
    event.preventDefault()
    setError('')
    if (needsConfirm && !checked) { setError('请勾选「我理解不可恢复」'); return }
    try {
      onSubmit(kind, { name, description, goal, roleId, model, tools, scopes, prompt, dataText, command, projectRoot, importMode, roleIds: rolePicks, interview, draftMembers, modifyAction })
    } catch (err) { setError(err?.message ?? String(err)) }
  }
  const selectedTools = tools.split(/[,，]/).map((s) => s.trim()).filter(Boolean)
  function toggleTool(name) {
    setTools(selectedTools.includes(name) ? selectedTools.filter((tool) => tool !== name).join(',') : [...selectedTools, name].join(','))
  }
  const builderMembers = draftMembers.map((member, index) => React.createElement(BuilderMember, { key: index, member, index, onUpdate: (patch) => setDraftMembers((current) => current.map((item, i) => i === index ? Object.assign({}, item, patch) : item)), onRemove: () => setDraftMembers((current) => current.filter((_, i) => i !== index)) }))
  return React.createElement('div', { className: 'tc-modal-backdrop', role: 'presentation' },
    React.createElement('form', {
      className: 'tc-modal', onSubmit: submit, role: 'dialog', 'aria-modal': 'true',
      onKeyDown: (event) => {
        if (event.key === 'Escape') { onClose(); return }
        if (event.key !== 'Tab') return
        const nodes = [...event.currentTarget.querySelectorAll('input, textarea, select, button')].filter((node) => !node.disabled)
        if (!nodes.length) return
        const first = nodes[0]
        const last = nodes[nodes.length - 1]
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
      },
    },
      React.createElement('h2', null, state.title || '操作'),
      isTeam ? React.createElement('label', { className: 'tc-field' }, '团队名',
        React.createElement('input', { className: 'tc-input', value: name, onChange: (e) => setName(e.target.value), autoFocus: true })) : null,
      isTeam ? React.createElement('label', { className: 'tc-field' }, '描述',
        React.createElement('input', { className: 'tc-input', value: description, onChange: (e) => setDescription(e.target.value) })) : null,
      isTeam ? React.createElement('label', { className: 'tc-field' }, '目标',
        React.createElement('textarea', { className: 'tc-input', rows: 3, value: goal, onChange: (e) => setGoal(e.target.value) })) : null,
      (kind === 'team-command' || kind === 'team-modify') ? React.createElement('label', { className: 'tc-field' }, '一句话描述',
        React.createElement('textarea', { className: 'tc-input', rows: 3, value: command, autoFocus: true, placeholder: '例如：4 人研发团队，负责 Python 后端 + 前端管理页，能跑测试', onChange: (e) => setCommand(e.target.value) })) : null,
      kind === 'run-launch' ? React.createElement('label', { className: 'tc-field' }, '项目根目录（projectRoot）',
        React.createElement('input', { className: 'tc-input', value: projectRoot, onChange: (e) => setProjectRoot(e.target.value), placeholder: '例如 D:/Projects/demo；留空为 default' })) : null,
      kind === 'team-command' ? React.createElement('div', { className: 'tc-callout' },
        'T0/T1 草案可逐项编辑；T2 LLM 生成保持关闭（不调用）。访谈答案只存本机 localStorage，不进 Host；确认后走 builder.apply（原子）。') : null,
      kind === 'team-command' ? React.createElement('div', { className: 'tc-panel tc-panel--tight' },
        React.createElement('p', { className: 'tc-muted tc-small' }, '访谈 ≤6 问（可留空；留空项按场景默认并在 assumptions 标注）'),
        ['目标', '交付物', '验收标准', '工具边界', '写范围', '禁止项'].map((label, index) => React.createElement('label', { key: label, className: 'tc-field' }, label,
          React.createElement('input', { className: 'tc-input', value: interview[index], onChange: (e) => setInterview((current) => current.map((value, i) => i === index ? e.target.value : value)) }))),
        React.createElement('div', { className: 'tc-row-actions' },
          React.createElement('strong', null, '成员草案（' + draftMembers.length + '）'),
          React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => setDraftMembers((current) => [...current, { name: 'member' + (current.length + 1), roleId: ROLE_OPTIONS[0][0], model: '', tools: '', scopes: '', prompt: '' }]) }, '增加成员')),
        builderMembers) : null,
      kind === 'team-modify' ? React.createElement('div', { className: 'tc-callout' },
        'Diff 预览：' + ({ goal: '目标', rename: '团队名', 'add-member': '加成员', prompt: '改提示词', 'remove-member': '删成员' }[modifyAction] || '修改') + ' → ' + (command || '（请输入）') + '；应用后走 teams.update / members.* + 审计。') : null,
      kind === 'team-modify' ? React.createElement('label', { className: 'tc-field' }, '修改类型',
        React.createElement('select', { className: 'tc-input', value: modifyAction, onChange: (e) => setModifyAction(e.target.value) },
          React.createElement('option', { value: 'goal' }, '改目标（teams.update）'),
          React.createElement('option', { value: 'rename' }, '改名（teams.update）'),
          React.createElement('option', { value: 'add-member' }, '加成员（members.upsert）'),
          React.createElement('option', { value: 'prompt' }, '改提示词（members.upsert）'),
          React.createElement('option', { value: 'remove-member' }, '删成员（members.remove，二次确认）'))) : null,
      kind === 'team-modify' && (modifyAction === 'add-member' || modifyAction === 'prompt' || modifyAction === 'remove-member') ? React.createElement('label', { className: 'tc-field' }, '成员',
        React.createElement('select', { className: 'tc-input', value: name, onChange: (e) => setName(e.target.value) },
          React.createElement('option', { value: '' }, modifyAction === 'add-member' ? '新成员名（在下方输入）' : '选择成员'),
          (state.members || []).map((member) => React.createElement('option', { key: member.id, value: member.displayName }, member.displayName + ' · ' + member.roleId)))) : null,
      kind === 'team-modify' && modifyAction === 'add-member' ? React.createElement('label', { className: 'tc-field' }, '角色',
        React.createElement('select', { className: 'tc-input', value: roleId, onChange: (e) => setRoleId(e.target.value) }, ROLE_OPTIONS.map(([id, label]) => React.createElement('option', { key: id, value: id }, label + ' · ' + id)))) : null,
      isMember ? React.createElement('label', { className: 'tc-field' }, '成员名',
        React.createElement('input', { className: 'tc-input', value: name, onChange: (e) => setName(e.target.value), autoFocus: true })) : null,
      isMember && kind === 'member-edit' ? React.createElement('div', { className: 'tc-field' }, '角色（创建后不可变）',
        React.createElement('div', { className: 'tc-inline' }, React.createElement('span', { className: 'tc-mono' }, roleId),
          React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => setRoleHint('角色绑定创建后不可变；请先删除该成员，再按新角色重新添加。') }, '换角色'))) : null,
      roleHint ? React.createElement('p', { className: 'tc-callout tc-callout--warn' }, roleHint) : null,
      isMember && kind === 'member-add' ? React.createElement('label', { className: 'tc-field' }, '角色',
        React.createElement('select', { className: 'tc-input', value: roleId, onChange: (e) => setRoleId(e.target.value) },
          ROLE_OPTIONS.map(([id, label]) => React.createElement('option', { key: id, value: id }, label + ' · ' + id)))) : null,
      isMember ? React.createElement('label', { className: 'tc-field' }, '模型（可空）',
        React.createElement('input', { className: 'tc-input', value: model, onChange: (e) => setModel(e.target.value), placeholder: 'provider/model 或空' })) : null,
      isMember ? React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => setAdvanced(!advanced) }, advanced ? '收起高级（工具/写范围/提示词）' : '展开高级（工具/写范围/提示词）') : null,
      isMember && advanced ? React.createElement('details', { className: 'tc-builder-member' },
        React.createElement('summary', null, '工具白名单（已选 ' + selectedTools.length + '）'),
        Object.entries(TOOL_GROUPS).map(([group, names]) => React.createElement('div', { key: group, className: 'tc-tool-group' },
          React.createElement('strong', null, group),
          React.createElement('div', { className: 'tc-row-actions' }, names.map((name) => React.createElement('label', { key: name, className: 'tc-check' },
            React.createElement('input', { type: 'checkbox', checked: selectedTools.includes(name), onChange: () => toggleTool(name) }), name)))))) : null,
      isMember && advanced ? React.createElement('label', { className: 'tc-field' }, '写范围（逗号）',
        React.createElement('input', { className: 'tc-input', value: scopes, onChange: (e) => setScopes(e.target.value) })) : null,
      isMember && advanced ? React.createElement('label', { className: 'tc-field' }, '追加提示词',
        React.createElement('textarea', { className: 'tc-input', rows: 4, value: prompt, onChange: (e) => setPrompt(e.target.value) })) : null,
      kind === 'data' ? React.createElement('div', { className: 'tc-stack' },
        React.createElement('p', { className: 'tc-muted' }, '导出 Host 快照（teams + roles + schemaVersion/sha256）；导入可选择 merge/overwrite，校验失败整体回滚；导入不写运行数据。'),
        React.createElement('label', { className: 'tc-field' }, '导入模式',
          React.createElement('select', { className: 'tc-input', value: importMode, onChange: (e) => setImportMode(e.target.value) },
            React.createElement('option', { value: 'merge' }, 'merge（已存在跳过）'),
            React.createElement('option', { value: 'overwrite' }, 'overwrite（覆盖并 revision+1）'))),
        React.createElement('textarea', { className: 'tc-input', rows: 8, value: dataText, placeholder: '粘贴导出 JSON 后导入（覆盖同名团队需先删除/归档）', onChange: (e) => setDataText(e.target.value) }),
        dataPreview ? React.createElement('div', { className: 'tc-callout' },
          dataPreview.invalid ? 'JSON 解析失败，无法预览冲突。'
            : '冲突预览：导入 ' + dataPreview.total + ' 个团队 · schema ' + (dataPreview.schemaVersion ?? '—') + ' · 已存在 ' + dataPreview.conflicts.length + ' 个' + (dataPreview.conflicts.length ? '（' + dataPreview.conflicts.slice(0, 5).join('、') + '）' : '')) : null,
        React.createElement('div', { className: 'tc-row-actions' },
          React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => state.onExport && state.onExport() }, '下载导出 JSON'),
          React.createElement('button', { type: 'button', className: 'tc-button tc-danger', onClick: () => state.onClearSample && state.onClearSample() }, '清空示例（仅 ext.sample）'))) : null,
      kind === 'roles' ? React.createElement('div', { className: 'tc-stack' },
        React.createElement('pre', { className: 'tc-pre' }, state.roleText || '角色镜像未加载'),
        React.createElement('p', { className: 'tc-muted tc-small' }, 'Host 当前只提供 roles.mirrorPreview；角色 CRUD 服务未实现，已记 03 让 be 补。')) : null,
      needsConfirm ? React.createElement('label', { className: 'tc-check' },
        React.createElement('input', { type: 'checkbox', checked, onChange: (e) => setChecked(e.target.checked) }),
        '我理解此操作不可恢复') : null,
      kind === 'team-delete' ? React.createElement('p', { className: 'tc-muted tc-small' }, '团队未归档时会先自动归档，再调用 teams.remove 物理删除；两步都写入审计。') : null,
      error ? React.createElement('p', { className: 'tc-error-text', role: 'alert' }, error) : null,
      React.createElement('div', { className: 'tc-modal-actions' },
        React.createElement('button', { type: 'button', className: 'tc-button', onClick: onClose }, '取消'),
        kind === 'roles' ? null : React.createElement('button', { type: 'submit', className: 'tc-button tc-button--primary' },
          kind === 'data' ? '导入' : isDelete ? '确认删除' : '保存')))
  )
}

function Panel({ t }) {
  const [snapshot, setSnapshot] = React.useState(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState('')
  const [route, setRoute] = React.useState({ name: 'list' })
  const [team, setTeam] = React.useState(null)
  const [teamRevision, setTeamRevision] = React.useState(null)
  const [teamLoading, setTeamLoading] = React.useState(false)
  const [teamError, setTeamError] = React.useState('')
  const [boardState, setBoardState] = React.useState({})
  const [audit, setAudit] = React.useState(null)
  const [collabState, setCollabState] = React.useState({})
  const [modal, setModal] = React.useState(null)
  const [projects, setProjects] = React.useState([])
  const [projectMap, setProjectMap] = React.useState({})
  const [runStates, setRunStates] = React.useState({})
  const [teamMeta, setTeamMeta] = React.useState({})
  const [projectFilter, setProjectFilter] = React.useState('all')
  const [banner, setBanner] = React.useState('')

  async function loadSnapshot() {
    setLoading(true); setError('')
    try {
      const data = await callHost('console.snapshot')
      setSnapshot(data)
      const metas = {}
      await Promise.all((data.teams || []).map(async (team) => {
        try {
          const detail = await callHost('teams.get', { teamId: team.id })
          metas[team.id] = { members: detail.team.members || [], projectHint: detail.team.defaults?.projectHint || '', revision: detail.revision }
        } catch { metas[team.id] = { members: [], projectHint: '', revision: team.revision } }
      }))
      setTeamMeta(metas)
      try {
        const keys = await callHost('projects.list')
        setProjects(Array.isArray(keys) ? keys : [])
        const map = {}
        const states = {}
        for (const key of (Array.isArray(keys) ? keys : [])) {
          const list = await callHost('runs.list', { projectKey: String(key) })
          if (Array.isArray(list)) list.forEach((run) => {
            (map[key] = map[key] || new Set()).add(run.teamId)
            if (!states[run.teamId] || String(run.createdAt || '') > String(states[run.teamId].createdAt || '')) states[run.teamId] = { state: run.state, createdAt: run.createdAt }
          })
        }
        setProjectMap(map)
        setRunStates(states)
      } catch { /* project index is optional */ }
    } catch (err) { setError(err?.message ?? String(err)) } finally { setLoading(false) }
  }
  React.useEffect(() => { void loadSnapshot() }, [])
  React.useEffect(() => {
    if (route.name !== 'team' || boardState.run?.state !== 'running' || !route.teamId) return undefined
    const timer = setInterval(() => { void loadBoard(route.teamId, true) }, 2000)
    return () => clearInterval(timer)
  }, [route.name, route.teamId, boardState.run?.state])

  async function loadTeam(teamId, tab) {
    setTeamLoading(true); setTeamError('')
    try {
      const data = await callHost('teams.get', { teamId })
      setTeam(data?.team ?? data); setTeamRevision(data?.revision ?? null)
      setRoute({ name: 'team', teamId, tab: tab || 'overview' })
      if ((tab || 'overview') === 'board') void loadBoard(teamId)
      if ((tab || 'overview') === 'settings') void loadAudit(teamId)
      if (['members', 'messages', 'timeline', 'chat'].includes(tab)) void loadCollab(teamId)
    } catch (err) { setTeamError(err?.message ?? String(err)) } finally { setTeamLoading(false) }
  }
  function openTeam(teamId, tab) { setTeam(null); setBoardState({}); setAudit(null); void loadTeam(teamId, tab || 'overview') }
  async function teamMenu(team, action) {
    try {
      const data = await callHost('teams.get', { teamId: team.id })
      setTeam(data.team); setTeamRevision(data.revision)
      setRoute({ name: 'team', teamId: team.id, tab: 'overview' })
      if (action === 'rename') setModal({ kind: 'team-rename', title: '重命名团队', name: data.team.displayName })
      else if (action === 'copy') setModal({ kind: 'team-copy', title: '复制团队', name: data.team.displayName + '（副本）' })
      else if (action === 'archive') setModal({ kind: 'team-archive', title: '归档团队' })
      else if (action === 'delete') setModal({ kind: 'team-delete', title: '删除团队（不可恢复）' })
    } catch (err) { fail(err) }
  }
  function onTab(tab) {
    if (!route.teamId) return
    setRoute({ ...route, tab })
    if (tab === 'board') void loadBoard(route.teamId)
    if (tab === 'settings') void loadAudit(route.teamId)
    if (['members', 'messages', 'timeline', 'chat'].includes(tab)) void loadCollab(route.teamId)
  }
  async function loadBoard(teamId, silent) {
    setBoardState((previous) => Object.assign({}, previous, { loading: !silent, error: '' }))
    try {
      const keys = await callHost('projects.list')
      const runs = []
      for (const key of (Array.isArray(keys) ? keys : [])) {
        const list = await callHost('runs.list', { projectKey: String(key) })
        if (Array.isArray(list)) runs.push(...list.filter((run) => run.teamId === teamId))
      }
      const scoped = projectFilter === 'all' ? runs : runs.filter((run) => run.projectKey === projectFilter)
      scoped.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))
      setBoardState({ loading: false, error: '', run: scoped[0] ?? null, runs: scoped, projectFilter })
    } catch (err) { setBoardState({ loading: false, error: err?.message ?? String(err) }) }
  }
  async function runAction(id) {
    const run = boardState.run
    if (id === 'launch') {
      setModal({ kind: 'run-launch', title: '拉起 Run（staged）', projectRoot: team?.defaults?.projectHint || '' })
      return
    }
    if (!run) { setBanner('没有 Run，先拉起。'); return }
    try {
      if (id === 'approve') await callHost('runs.approve', { projectKey: run.projectKey, runId: run.id })
      else if (id === 'pause') await callHost('runs.pause', { projectKey: run.projectKey, runId: run.id })
      else if (id === 'resume') await callHost('runs.resume', { projectKey: run.projectKey, runId: run.id })
      else if (id === 'stop') await callHost('runs.stop', { projectKey: run.projectKey, runId: run.id })
      else if (id === 'archive') {
        await callHost('teams.archive', { teamId: route.teamId, expectedRevision: teamRevision })
        await refreshAfterWrite(route.teamId)
        setBanner('团队已归档')
        return
      }
      setBanner('运行操作完成：' + id)
      await loadBoard(route.teamId)
    } catch (err) { fail(err) }
  }
  async function loadAudit(teamId) {
    try { setAudit(await callHost('audit.read', { teamId, limit: 200 })) }
    catch (err) { setAudit({ entries: [], error: err?.message ?? String(err) }) }
  }
  async function loadCollab(teamId) {
    setCollabState({ loading: true, error: '', sendError: '' })
    try {
      const keys = await callHost('projects.list')
      const runs = []
      for (const key of (Array.isArray(keys) ? keys : [])) {
        const list = await callHost('runs.list', { projectKey: String(key) })
        if (Array.isArray(list)) runs.push(...list.filter((run) => run.teamId === teamId))
      }
      const scoped = (projectFilter === 'all' ? runs : runs.filter((run) => run.projectKey === projectFilter))
        .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))
      if (!scoped.length) { setCollabState({ loading: false, run: null, runs: [], messages: [], events: [], projectFilter }); return }
      const pairs = await Promise.all(scoped.map(async (run) => {
        const [messages, events] = await Promise.all([
          callHost('runs.messages', { projectKey: run.projectKey, runId: run.id }),
          callHost('runs.events', { projectKey: run.projectKey, runId: run.id }),
        ])
        return {
          messages: (Array.isArray(messages) ? messages : []).map((message) => ({ ...message, projectKey: run.projectKey, runId: run.id })),
          events: (Array.isArray(events) ? events : []).map((event) => ({ ...event, projectKey: run.projectKey, runId: run.id })),
        }
      }))
      setCollabState({ loading: false, run: scoped[0], runs: scoped, projectFilter, messages: pairs.flatMap((pair) => pair.messages), events: pairs.flatMap((pair) => pair.events) })
    } catch (err) { setCollabState({ loading: false, error: err?.message ?? String(err) }) }
  }
  async function sendChat(text) {
    const run = collabState.run
    if (!run) { setCollabState(Object.assign({}, collabState, { sendError: '没有可用的 Run；无法发送消息。' })); return }
    const mention = String(text).trim().match(/^@(\S+)/)
    const to = mention ? (mention[1] === 'all' ? '@all' : mention[1]) : 'captain'
    setCollabState(Object.assign({}, collabState, { sendError: '', sendResult: null }))
    try {
      const result = await callHost('runs.sendMessage', { projectKey: run.projectKey, runId: run.id, text, to })
      setBanner('消息已投递：成功 ' + (result?.delivered?.length ?? 0) + ' / 失败 ' + (result?.failed?.length ?? 0))
      await loadCollab(route.teamId)
      setCollabState((previous) => Object.assign({}, previous, { sendError: '', sendResult: result }))
    } catch (err) {
      const message = err?.message ?? String(err)
      setCollabState(Object.assign({}, collabState, {
        sendError: message,
        sendHint: /tc\/no-session|no-session|会话/.test(message)
          ? '成员会话可能已结束：请重新拉起成员，或检查 run.members[].sessionId 是否为空。'
          : '投递未完成：可重试；仍失败请检查 Host run 与会话状态。',
        sendResult: { delivered: [], failed: [{ name: mention ? mention[1] : 'captain', error: message }] },
      }))
    }
  }
  function backToList() { setRoute({ name: 'list' }); setTeam(null); setTeamError(''); setAudit(null) }
  async function refreshAfterWrite(teamId) {
    await loadSnapshot()
    if (teamId) await loadTeam(teamId, route.tab || 'overview')
  }
  function fail(err) { setBanner(err?.message ?? String(err)); setModal(null) }

  async function submitModal(kind, values) {
    try {
      if (kind === 'team-create') {
        const res = await callHost('teams.create', { input: { displayName: values.name, description: values.description, goal: values.goal, members: [] } })
        setModal(null); await refreshAfterWrite(); openTeam(res.team.id); setBanner('团队已创建')
      } else if (kind === 'team-command') {
        const base = parseCommand(values.command)
        const members = (values.draftMembers || []).map((member) => {
          const [provider, model] = String(member.model || '').split('/')
          const out = { name: member.name, roleId: member.roleId, tools: String(member.tools || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean), writeScopes: String(member.scopes || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean), promptAppend: member.prompt || '' }
          if (provider && model) out.model = { provider, model }
          return out
        })
        const goal = [values.command, ...((values.interview || []).filter(Boolean))].join('\n')
        const res = await callHost('builder.apply', { draft: { teamName: (values.name && values.name.trim()) || base.name, description: values.description || '', goal, members } })
        setModal(null); await refreshAfterWrite(); openTeam(res.teamId); setBanner('Builder 已原子创建团队（' + (res.members?.length ?? members.length) + ' 名成员）')
      } else if (kind === 'team-rename') {
        await callHost('teams.update', { teamId: route.teamId, patch: { displayName: values.name }, expectedRevision: teamRevision })
        setModal(null); await refreshAfterWrite(route.teamId); setBanner('团队已重命名')
      } else if (kind === 'team-copy') {
        const source = await callHost('teams.get', { teamId: route.teamId })
        const src = source.team
        const res = await callHost('teams.create', { input: { displayName: values.name, description: src.description, goal: src.goal, tags: src.tags, members: (src.members || []).map((m) => ({ displayName: m.displayName, roleId: m.roleId, enabled: m.enabled, overrides: m.overrides })) } })
        setModal(null); await refreshAfterWrite(); openTeam(res.team.id); setBanner('团队副本已创建')
      } else if (kind === 'team-archive') {
        await callHost('teams.archive', { teamId: route.teamId, expectedRevision: teamRevision })
        setModal(null); await refreshAfterWrite(route.teamId); setBanner('团队已归档')
      } else if (kind === 'team-modify') {
        if (values.modifyAction === 'rename') {
          await callHost('teams.update', { teamId: route.teamId, patch: { displayName: values.command }, expectedRevision: teamRevision })
          setModal(null); await refreshAfterWrite(route.teamId); setBanner('一句话修改：团队已改名（审计已写）')
        } else if (values.modifyAction === 'add-member') {
          await callHost('members.upsert', { teamId: route.teamId, member: { displayName: values.command || values.name, roleId: values.roleId }, expectedRevision: teamRevision })
          setModal(null); await refreshAfterWrite(route.teamId); setBanner('一句话修改：成员已添加（审计已写）')
        } else if (values.modifyAction === 'prompt' || values.modifyAction === 'remove-member') {
          const member = (modal.members || []).find((item) => item.displayName === values.name)
          if (!member) throw new Error('请选择要修改的成员')
          if (values.modifyAction === 'remove-member') {
            await callHost('members.remove', { teamId: route.teamId, memberId: member.id })
            setModal(null); await refreshAfterWrite(route.teamId); setBanner('一句话修改：成员已删除（审计已写）')
          } else {
            await callHost('members.upsert', { teamId: route.teamId, member: Object.assign({}, member, { overrides: Object.assign({}, member.overrides, { promptAppend: values.command }) }), expectedRevision: teamRevision })
            setModal(null); await refreshAfterWrite(route.teamId); setBanner('一句话修改：提示词已更新（审计已写）')
          }
        } else {
          await callHost('teams.update', { teamId: route.teamId, patch: { goal: values.command }, expectedRevision: teamRevision })
          setModal(null); await refreshAfterWrite(route.teamId); setBanner('一句话修改：目标已应用（审计已写）')
        }
      } else if (kind === 'run-launch') {
        const input = { teamId: route.teamId }
        if (values.projectRoot && values.projectRoot.trim()) input.projectRoot = values.projectRoot.trim()
        await callHost('runs.launch', { input })
        setModal(null); await loadBoard(route.teamId); setBanner('已创建 staged Run；批准后才激活成员')
      } else if (kind === 'member-add' || kind === 'member-edit') {
        const current = kind === 'member-edit' ? modal.member : null
        const member = {
          id: current?.id, displayName: values.name, roleId: values.roleId,
          overrides: {
            model: values.model ? parseModel(values.model) : (current?.overrides?.model ?? null),
            tools: { allow: values.tools.split(/[,，]/).map((s) => s.trim()).filter(Boolean), deny: [] },
            writeScopes: values.scopes.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
            promptAppend: values.prompt,
          },
        }
        await callHost('members.upsert', { teamId: route.teamId, member, expectedRevision: teamRevision })
        setModal(null); await refreshAfterWrite(route.teamId); setBanner(kind === 'member-add' ? '成员已添加' : '成员已保存')
      } else if (kind === 'member-disable' || kind === 'member-enable') {
        const member = modal.member
        await callHost('members.upsert', { teamId: route.teamId, member: { id: member.id, displayName: member.displayName, roleId: member.roleId, enabled: kind === 'member-enable', overrides: member.overrides }, expectedRevision: teamRevision })
        setModal(null); await refreshAfterWrite(route.teamId); setBanner(kind === 'member-enable' ? '成员已启用' : '成员已停用')
      } else if (kind === 'member-remove') {
        await callHost('members.remove', { teamId: route.teamId, memberId: modal.member.id })
        setModal(null); await refreshAfterWrite(route.teamId); setBanner('成员已删除')
      } else if (kind === 'data') {
        const parsed = JSON.parse(values.dataText)
        const result = await callHost('data.import', { payload: parsed, mode: values.importMode || 'merge' })
        setModal(null); await refreshAfterWrite(); setBanner('导入完成：' + JSON.stringify(result).slice(0, 180))
      } else if (kind === 'team-delete') {
        const current = await callHost('teams.get', { teamId: route.teamId })
        if (!current.team.archived) {
          await callHost('teams.archive', { teamId: route.teamId, expectedRevision: current.revision })
        }
        const archived = await callHost('teams.get', { teamId: route.teamId })
        await callHost('teams.remove', { teamId: route.teamId, expectedRevision: archived.revision })
        setModal(null); await refreshAfterWrite(); backToList(); setBanner('团队已物理删除（不可恢复）')
      }
    } catch (err) { fail(err) }
  }

  function parseModel(value) {
    const [provider, model] = String(value).split('/')
    return provider && model ? { provider, model, reasoningEffort: 'high', fast: false } : null
  }

  async function exportData() {
    try {
      const payload = await callHost('data.export')
      const text = JSON.stringify(payload, null, 2)
      const blob = new Blob([text], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a'); a.href = url; a.download = 'team-console-export.json'; a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      setBanner('已导出 schemaVersion=' + payload.schemaVersion + ' · ' + payload.counts.teams + ' 团队 / ' + payload.counts.roles + ' 角色 · sha256=' + String(payload.sha256).slice(0, 12))
    } catch (err) { fail(err) }
  }
  async function clearSample() {
    try {
      const result = await callHost('data.clearSample')
      await refreshAfterWrite(); setBanner('已清空示例团队 ' + result.count + ' 个')
    } catch (err) { fail(err) }
  }

  async function openRoles() {
    setModal(null)
    setTeam(null)
    setRoute({ name: 'roles' })
  }

  const filteredSnapshot = snapshot && projectFilter !== 'all'
    ? Object.assign({}, snapshot, {
      teams: snapshot.teams.filter((team) => (projectMap[projectFilter] || new Set()).has(team.id)),
    })
    : snapshot
  const body = route.name === 'roles'
    ? React.createElement(roles.RolesPage, {
      call: callHost,
      teams: snapshot?.teams ?? [],
      onBack: backToList,
      onChanged: () => void loadSnapshot(),
    })
    : route.name === 'list'
    ? React.createElement(teams.TeamList, {
      snapshot: filteredSnapshot, loading, error, onRetry: () => void loadSnapshot(),
      onOpen: openTeam,
      runStates,
      teamMeta,
      onMenuAction: (team, action) => void teamMenu(team, action),
      onCreate: () => setModal({ kind: 'team-create', title: '新建团队' }),
      onCommand: (text) => setModal({ kind: 'team-command', title: '一句话建团队', command: text || '', draft: null }),
      projects, projectFilter, onProjectFilter: setProjectFilter,
    })
    : React.createElement('div', { className: 'tc-stack' },
      teamError ? React.createElement(teams.ErrorCard, { error: teamError, onRetry: () => void loadTeam(route.teamId, route.tab), title: '团队读取失败' }) : null,
      teamLoading && !team ? React.createElement(teams.Loading, { label: '正在读取团队…' }) : null,
      team ? React.createElement(teams.TeamDetail, {
        team, revision: teamRevision, tab: route.tab || 'overview',
        onTab, onBack: backToList, boardState,
        onRetryBoard: () => void loadBoard(route.teamId),
        onRunAction: (id) => void runAction(id),
        audit,
        onLoadAudit: () => void loadAudit(route.teamId),
        onData: () => setModal({ kind: 'data', title: '数据导出 / 导入', existingTeamIds: (snapshot?.teams ?? []).map((team) => team.id) }),
        onRoles: () => void openRoles(),
        onModify: () => setModal({ kind: 'team-modify', title: '一句话修改（diff 预览）', current: team.goal || '—', members: team.members || [] }),
        collabState,
        onCollab: () => void loadCollab(route.teamId),
        onRetryCollab: () => void loadCollab(route.teamId),
        onSend: (text) => void sendChat(text),
        onTeamAction: (id) => {
          if (id === 'rename') setModal({ kind: 'team-rename', title: '重命名团队', name: team.displayName })
          else if (id === 'copy') setModal({ kind: 'team-copy', title: '复制团队', name: team.displayName + '（副本）' })
          else if (id === 'archive') setModal({ kind: 'team-archive', title: '归档团队' })
          else if (id === 'delete') setModal({ kind: 'team-delete', title: '删除团队（不可恢复）' })
        },
        onMemberAction: (action, member) => {
          if (action === 'add') setModal({ kind: 'member-add', title: '添加成员' })
          else if (action === 'edit') setModal({ kind: 'member-edit', title: '编辑成员', member, name: member.displayName, roleId: member.roleId, model: member.overrides?.model ? member.overrides.model.provider + '/' + member.overrides.model.model : '', tools: (member.overrides?.tools?.allow || []).join(','), scopes: (member.overrides?.writeScopes || []).join(','), prompt: member.overrides?.promptAppend || '' })
          else if (action === 'disable' || action === 'enable') setModal({ kind: action === 'disable' ? 'member-disable' : 'member-enable', title: action === 'disable' ? '停用成员' : '启用成员', member })
          else if (action === 'remove') setModal({ kind: 'member-remove', title: '删除成员', member })
        },
      }) : null)

  return React.createElement('div', { className: 'tc-page', 'data-plugin': '@local/dsh-team-console' },
    React.createElement('style', null, require('./panel.css.js')),
    React.createElement('header', { className: 'tc-head' },
      React.createElement('span', { className: 'tc-brand-mark', 'aria-hidden': 'true' }, 'TC'),
      React.createElement('div', null,
        React.createElement('h1', { className: 'tc-title' }, t('title')),
        React.createElement('p', { className: 'tc-sub' }, t('subtitle'))),
      React.createElement('span', { className: 'tc-spacer' }),
      React.createElement('select', { className: 'tc-input tc-project-filter', value: projectFilter, 'aria-label': '项目筛选', onChange: (e) => setProjectFilter(e.target.value) },
        React.createElement('option', { value: 'all' }, '全部项目'),
        projects.map((key) => React.createElement('option', { key, value: key }, key))),
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: () => setModal({ kind: 'data', title: '数据导出 / 导入', existingTeamIds: (snapshot?.teams ?? []).map((team) => team.id) }) }, '数据'),
      React.createElement('button', { type: 'button', className: 'tc-button', onClick: openRoles }, '角色'),
      snapshot?.counts ? React.createElement('span', { className: 'tc-muted tc-small' }, snapshot.counts.teams + ' 团队 · ' + snapshot.counts.members + ' 成员') : null),
    banner ? React.createElement('div', { className: 'tc-banner', role: 'status' }, banner) : null,
    body,
    React.createElement(Modal, {
      key: modal ? [modal.kind, modal.member?.id, modal.name, modal.roleId].filter(Boolean).join(':') : 'closed',
      state: modal ? Object.assign({}, modal, { onExport: () => void exportData(), onClearSample: () => void clearSample() }) : modal,
      onClose: () => setModal(null), onSubmit: submitModal,
    }))
}

module.exports = { Panel, Modal, callHost, format, parseCommand }

});

__define("./ui/assembly.js", function(module, exports, require, React) {
/* Client half assembly: locale + sidebar/main slot registration. */
'use strict'

const PKG = '@local/dsh-team-console'
const PANEL_ID = 'team-console'
const NS = 'teamConsole'

const ZH = {
  nav: '团队控制台', title: '团队控制台', subtitle: 'Host teamConsole · 写操作按权限执行',
}
const EN = {
  nav: 'Team console', title: 'Team console', subtitle: 'Host teamConsole · writes follow permissions',
}

function Icon(props) {
  const size = typeof props?.size === 'number' && props.size > 0 ? props.size : 18
  const stroke = 'currentColor'
  return React.createElement('svg', {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true',
    style: { display: 'block' },
  },
  React.createElement('rect', { x: 2.6, y: 3.4, width: 18.8, height: 17.2, rx: 4.2, stroke, strokeWidth: 1.6 }),
  React.createElement('path', { d: 'M7.2 9h9.6M7.2 12.4h9.6M7.2 15.8h5.6', stroke, strokeWidth: 1.6, strokeLinecap: 'round' }))
}

function createPlugin(Panel) {
  const useIframe = () => typeof globalThis === 'undefined' || globalThis.__TC_USE_IFRAME__ !== false
  function FramePanel() {
    const [theme, setTheme] = React.useState(() => {
      const attr = typeof document !== 'undefined' ? document.documentElement.getAttribute('data-theme') : null
      return attr === 'light' ? 'light' : 'dark'
    })
    const [error, setError] = React.useState('')
    const [frame, setFrame] = React.useState(null)
    const [loaded, setLoaded] = React.useState(false)
    const [activeSrc, setActiveSrc] = React.useState('')
    const WHITELIST = new Set([
      'console.snapshot', 'health', 'teams.list', 'teams.get', 'teams.create', 'teams.update', 'teams.archive', 'teams.remove', 'teams.templates',
      'members.upsert', 'members.remove', 'members.get', 'roles.list', 'roles.get', 'roles.create', 'roles.update', 'roles.delete', 'roles.duplicate', 'roles.bind',
      'data.export', 'data.import', 'data.clearSample', 'data.stats', 'inbox.list', 'inbox.ack', 'inbox.markAll',
      'approvals.list', 'approvals.answer', 'approvals.reject', 'usage.summary', 'budget.get', 'budget.set', 'tasks.gate',
      'members.setRole', 'templates.list', 'templates.save', 'templates.apply', 'templates.delete', 'data.exportCsv', 'context.summary',
      'runs.setGoal', 'runs.getGoal', 'memory.list', 'memory.delete', 'memory.export', 'memory.audit',
      'health.lights', 'scheduler.status',
      'members.chat', 'members.chatHistory', 'members.session', 'tree.list',
      'roles.catalog', 'roles.catalogItem', 'roles.install',
      'roles.skills.catalog', 'roles.skills.import', 'roles.skills.delete',
      'projects.create', 'projects.list', 'projects.get', 'projects.setTeam', 'sessions.list',
      'projects.workflow.get', 'projects.workflow.set', 'runs.proof', 'runs.resolveBlock', 'runs.gc',
      'projects.brief.get', 'projects.brief.set', 'projects.brief.append', 'projects.brief.summary', 'runs.reconcileTasks',
      'console.attention',
      'usage.timeseries',
      'data.pricing.get', 'data.pricing.set',
      'agents.live', 'agents.summary',
'projects.list', 'runs.list', 'runs.listAll', 'runs.get', 'runs.launch', 'runs.approve',
      'runs.pause', 'runs.resume', 'runs.stop', 'runs.sendMessage', 'runs.messages', 'runs.memberMessages', 'runs.events', 'builder.apply',
      // t159：兼容方法（UI 已在调用、Host 补齐）
      'teams.duplicate', 'teams.unarchive', 'members.list', 'members.rename', 'members.setEnabled',
      'members.summary', 'members.rebuildSession', 'audit.recent', 'console.teamCount',
      'runs.snapshot', 'runs.timeline', 'runs.retryMessage', 'runs.abort',
      'teams.appendAudit',
      'runs.delete',
    ])
    React.useEffect(() => {
      if (typeof window === 'undefined' || !window.matchMedia) return undefined
      const query = window.matchMedia('(prefers-color-scheme: light)')
      const update = () => setTheme(query.matches ? 'light' : 'dark')
      update()
      query.addEventListener?.('change', update)
      return () => query.removeEventListener?.('change', update)
    }, [])
    // 语言：父页 ?lang=en 透传给 iframe（否则只有 after 点击「中 / EN」写 localStorage 才生效）
    const parentLang = (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('lang')) || ''
    const src = '/api/team-console/ui/index.html?v=' + encodeURIComponent((typeof VERSION !== 'undefined' ? VERSION : '0.9.1') + '-t293')
      + '&theme=' + theme + (parentLang === '' ? '' : '&lang=' + encodeURIComponent(parentLang))
    React.useEffect(() => {
      if (!frame || typeof window === 'undefined') return undefined
      let pongTimer = null
      const onMessage = async (event) => {
        if (event.origin !== window.location.origin || event.source !== frame.contentWindow) return
        const data = event.data || {}
        if (data.type === 'tc:pong') { if (pongTimer) clearTimeout(pongTimer); setError(''); return }
        if (data.type === 'tc:ping') { if (pongTimer) { clearTimeout(pongTimer); pongTimer = null } frame.contentWindow?.postMessage({ type: 'tc:pong' }, window.location.origin); return }
        // Any authenticated iframe traffic proves the bridge is alive; the iframe pings us,
        // so our timer must also clear on tc:req/tc:ping (not only on a parent-initiated pong).
        if (pongTimer) { clearTimeout(pongTimer); pongTimer = null }
        if (data.type !== 'tc:req') return
        const started = Date.now()
        let replied = false
        const reply = (payload) => {
          if (replied) return
          replied = true
          console.debug('[tc-bridge]', 'father', data.id, data.method, payload.ok ? 'ok' : (payload.error?.code || 'error'), Date.now() - started + 'ms')
          try {
            frame.contentWindow?.postMessage(Object.assign({ type: 'tc:res', id: data.id }, payload), window.location.origin)
          } catch (err) {
            console.debug('[tc-bridge]', 'father', data.id, data.method, 'postMessage-error', err?.message ?? String(err))
          }
        }
        const timer = setTimeout(() => reply({ ok: false, error: { code: 'tc/timeout', message: '父页请求超时（10s）：' + data.method } }), 10000)
        if (!WHITELIST.has(data.method)) { reply({ ok: false, error: { code: 'tc/forbidden', message: '方法不在父页白名单：' + data.method } }); return }
        try {
          const response = await fetch('/api/team-console/api', {
            method: 'POST', credentials: 'same-origin', cache: 'no-store',
            headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method: data.method, args: data.params || {} }),
            signal: AbortSignal.timeout ? AbortSignal.timeout(9000) : undefined,
          })
          const body = await response.json()
          if (!body.ok) reply({ ok: false, error: body.error || { code: 'tc/error', message: 'Host error' } })
          else reply({ ok: true, result: body.result })
        } catch (err) {
          reply({ ok: false, error: { code: 'tc/network', message: err?.message ?? String(err) } })
        } finally {
          clearTimeout(timer)
        }
      }
      window.addEventListener('message', onMessage)
      // Register the listener before assigning src; the first iframe packet can race the load event.
      setActiveSrc(src)
      pongTimer = setTimeout(() => setError('tc/timeout：iframe 未完成 tc:ping/tc:pong 握手'), 6000)
      return () => { window.removeEventListener('message', onMessage); if (pongTimer) clearTimeout(pongTimer) }
    }, [frame, src])
    React.useEffect(() => {
      let cancelled = false
      fetch(src, { credentials: 'same-origin', cache: 'no-store' })
        .then((response) => { if (!response.ok) throw new Error('HTTP ' + response.status) })
        .catch((err) => { if (!cancelled) setError(err?.message ?? String(err)) })
      return () => { cancelled = true }
    }, [src])
    // iframe 未获焦时 keydown 只到父页：转发给 iframe（如 g t / g a / ? 快捷键）
    React.useEffect(() => {
      if (!frame) return undefined
      const onKey = (event) => {
        const target = event.target
        if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)) return
        try {
          frame.contentWindow?.postMessage({
            type: 'tc:key', key: event.key, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey,
          }, window.location.origin)
        } catch { /* iframe 未就绪时忽略 */ }
      }
      window.addEventListener('keydown', onKey)
      return () => window.removeEventListener('keydown', onKey)
    }, [frame])
    if (error) {
      return React.createElement('div', { className: 'tc-frame-wrap' },
        React.createElement('style', null, require('./panel.css.js')),
        React.createElement('div', { className: 'tc-frame-error' },
          React.createElement('h2', null, '团队控制台 UI 未加载'),
          React.createElement('p', null, '静态路由 /api/team-console/ui/index.html 不可用：' + error),
          React.createElement('p', null, '请确认插件 public 已同步并重载（自检：GET /api/team-console/ui/index.html）。')))
    }
    return React.createElement('div', { className: 'tc-frame-wrap' },
      React.createElement('style', null, require('./panel.css.js')),
      React.createElement('iframe', {
        className: 'tc-frame', title: '团队控制台', src: activeSrc,
        onLoad: () => setLoaded(true),
        ref: setFrame,
        style: { width: '100%', height: '100%', border: '0', display: 'block' },
      }))
  }
  function RootPanel(props) {
    return useIframe() ? React.createElement(FramePanel, props) : React.createElement(Panel, props)
  }
  return {
    inject: ['slots', 'locale'],
    apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), PKG + ': locale')
      const t = (key) => ctx.locale.bind(NS)(key)
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist', id: PANEL_ID, order: 30,
        label: () => ctx.locale.bind(NS)('nav'),
      }, Icon))
      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main', key: PANEL_ID,
      }, () => React.createElement(RootPanel, { t })))
    },
  }
}

module.exports = createPlugin

});
    return __require('./ui/assembly.js', '.')(__require('./ui/panel.js', '.').Panel)
  },
})
