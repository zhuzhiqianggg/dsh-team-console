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
