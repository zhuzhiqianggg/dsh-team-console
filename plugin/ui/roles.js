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
