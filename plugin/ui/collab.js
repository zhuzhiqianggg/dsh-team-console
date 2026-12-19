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
