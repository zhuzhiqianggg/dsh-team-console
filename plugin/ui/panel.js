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
