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
