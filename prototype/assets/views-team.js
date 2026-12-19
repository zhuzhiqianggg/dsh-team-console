/* 团队控制台 · phase-1 原型 —— L1 团队详情（概览 / 成员 / 运行 / 设置） */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});
  const M = TC.model;
  const U = TC.ui;
  const A = TC.actions;
  const F = TC.fixtures;
  const h = U.h;

  const TABS = [
    { id: 'overview', label: '概览' },
    { id: 'members', label: '成员' },
    { id: 'roles', label: '角色' },
    { id: 'templates', label: '模板' },
    { id: 'settings', label: '设置' }
  ];

  function runBadge(run) {
    if (!run) return U.badge('未运行', 'muted', { dot: true });
    const meta = M.RUN_STATE_META[run.state] || M.RUN_STATE_META.staged;
    return U.badge(meta.label, meta.tone, { dot: true });
  }

  function latestRun(app, team) {
    return M.latestRunForTeam(app.snapshot(), team.id, app.snapshot().project.key);
  }

  function primaryAction(app, team) {
    if (team.state === 'archived') {
      return U.btn('恢复为启用', { icon: 'refresh', action: 'teams.update', onClick: () => A.unarchiveTeam(app, team) });
    }
    const run = latestRun(app, team);
    if (!run) return U.btn('拉起团队', { kind: 'primary', icon: 'play', action: 'runs.launch', onClick: () => A.launchWizard(app, team) });
    if (run.state === 'staged') return U.btn('批准并启动', { kind: 'primary', icon: 'play', action: 'runs.approve', onClick: () => A.approveRun(app, run) });
    if (run.state === 'running') return U.btn('暂停', { icon: 'pause', action: 'runs.pause', onClick: () => A.pauseRun(app, run) });
    if (run.state === 'paused' || run.state === 'partial') return U.btn('恢复', { icon: 'play', kind: 'primary', action: 'runs.resume', onClick: () => A.resumeRun(app, run) });
    return U.btn('再次拉起', { icon: 'play', action: 'runs.launch', onClick: () => A.launchWizard(app, team) });
  }

  function header(app, team) {
    const run = latestRun(app, team);
    const otherRuns = M.runsForTeam(app.snapshot(), team.id).filter(r => r.projectKey !== app.snapshot().project.key).length;
    const menuItems = [
      { label: '复制团队', icon: 'copy', action: 'teams.create', onClick: () => A.duplicateTeam(app, team) },
      { label: '重命名', icon: 'edit', action: 'teams.update', onClick: () => A.renameTeam(app, team) }
    ];
    if (team.state === 'archived') {
    menuItems.push({ label: '恢复为启用', icon: 'refresh', action: 'teams.update', onClick: () => A.unarchiveTeam(app, team) });
    menuItems.push({ label: '删除（清理归档）', icon: 'trash', danger: true, action: 'teams.remove', onClick: () => A.removeTeam(app, team) });
    } else {
    menuItems.push({ label: '归档', icon: 'stop', action: 'teams.archive', onClick: () => A.archiveTeam(app, team) });
    }
    const actions = h('div', { class: 'page-actions' },
      primaryAction(app, team),
      run && ['running', 'paused', 'partial'].includes(run.state)
        ? U.btn('结束运行', { kind: 'danger', icon: 'stop', action: 'runs.abort', onClick: () => A.abortRun(app, run) })
        : null,
      U.detailsMenu('团队「' + team.displayName + '」更多操作', menuItems)
    );

    return h('div', { class: 'page-head' },
      h('div', { class: 'page-head-text' },
        h('nav', { class: 'breadcrumb', 'aria-label': '面包屑导航' },
          h('a', { href: '#/teams' }, '团队'),
          h('span', { 'aria-hidden': 'true' }, '/'),
          h('span', null, team.displayName)
        ),
        h('h1', { tabindex: '-1' },
          U.avatar(team.displayName, { large: true }),
          team.displayName,
          team.ext && team.ext.sample ? U.badge('示例', 'warn') : null,
          U.badge(M.TEAM_STATE_META[team.state].label, M.TEAM_STATE_META[team.state].tone),
          runBadge(run),
      !run && otherRuns ? U.badge('其他项目 ' + otherRuns + ' 次运行', 'info', { title: '运行记录按项目隔离；可在「运行」页查看全部' }) : null
        ),
        h('p', { class: 'page-sub' }, team.description || '（还没有描述）'),
        h('p', { class: 'small muted' }, '团队可跨项目复用，运行按项目隔离。'),
        h('div', { class: 'row small muted' },
          h('span', null, 'id ', h('code', { class: 'mono' }, team.id)),
          h('span', null, 'revision ', h('b', null, String(team.revision))),
          h('span', null, '更新于 ', U.relTime(team.updatedAt)),
          (team.defaults || {}).projectHint ? h('span', null, '项目提示 ', h('code', { class: 'mono' }, (team.defaults || {}).projectHint)) : null,
          h('span', null, '当前项目 ', h('code', { class: 'mono' }, app.snapshot().project.key))
        )
      ),
      actions
    );
  }

  // ---------------------------------------------------------------- overview
  function overview(app, team) {
    const snapshot = app.snapshot();
    const defaults = team.defaults || {};
    const rp = defaults.reviewPolicy || {};
    const run = latestRun(app, team);
    const issues = M.healthIssues(team, snapshot, snapshot.project.key);
    const wrap = h('div', { class: 'stack' });

    const health = h('div', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, '健康检查'), h('span', { class: 'spacer' }),
        U.badge(issues.some(i => i.severity === 'error') ? '有阻断项' : (issues.some(i => i.severity === 'warn') ? '有提醒' : '通过'),
          issues.some(i => i.severity === 'error') ? 'danger' : (issues.some(i => i.severity === 'warn') ? 'warn' : 'ok'), { dot: true })),
      h('div', { class: 'panel-body' }, h('div', { class: 'issue-list' }, issues.map(issue =>
        h('div', { class: 'issue issue-' + (issue.severity === 'error' ? 'error' : issue.severity === 'warn' ? 'warn' : issue.severity === 'ok' ? 'ok' : 'info') },
          h('div', { class: 'issue-body' }, h('strong', null, issue.title), issue.detail ? h('p', null, issue.detail) : null)
        )
      )))
    );

    const runPanel = h('div', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, '当前项目运行'), h('span', { class: 'spacer' }), runBadge(run)),
      h('div', { class: 'panel-body' },
        run ? h('div', { class: 'stack' },
          h('dl', { class: 'kv' },
            h('dt', null, 'runId'), h('dd', { class: 'mono' }, run.runId),
            h('dt', null, '项目'), h('dd', { class: 'mono' }, run.projectKey + ' · ' + run.projectRoot),
            h('dt', null, '开始时间'), h('dd', null, U.fmtTime(run.startedAt)),
            h('dt', null, '成员'), h('dd', null, (run.members || []).filter(m => m.status === 'running').length + ' 运行 / ' + (run.members || []).length + ' 总数'),
            h('dt', null, '队长会话'), h('dd', { class: 'mono' }, run.captainSessionId || '（未创建）')
          ),
          h('div', { class: 'row' },
            U.btn('查看运行详情', { size: 'sm', icon: 'external', onClick: () => A.nav(app, A.teamPath(team.id, 'runs')) })
          )
        ) : h('div', { class: 'stack' },
          h('p', { class: 'muted' }, '当前项目还没有这个团队的运行记录。团队定义可以跨项目复用，运行记录按 projectKey 隔离。'),
          U.btn('拉起团队', { kind: 'primary', icon: 'play', onClick: () => A.launchWizard(app, team) })
        )
      )
    );

    const mini = h('div', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, '成员速览'), h('span', { class: 'spacer' }),
        U.btn('管理成员', { size: 'sm', onClick: () => A.nav(app, A.teamPath(team.id, 'members')) })),
      h('div', { class: 'panel-body' },
        (team.members || []).length ? h('div', { class: 'member-mini-grid' }, (team.members || []).map(member => {
          const role = M.findRole(snapshot, member.roleId);
          const model = M.teamMemberModel(snapshot, team, member);
          const status = run ? ((run.members || []).find(m => m.memberId === member.id) || {}).status : null;
          const task = run && (run.tasks || []).find(t => t.assigneeMemberId === member.id);
          return h('div', { class: 'member-mini', 'data-live-member': member.id },
            U.avatar(member.displayName, { seed: member.id, size: 24 }),
            h('div', { class: 'grow' },
              h('div', { class: 'name' }, member.displayName, member.enabled ? null : U.badge('已停用', 'muted')),
              h('div', { class: 'small muted' }, role ? role.displayName : '角色缺失（' + member.roleId + '）'),
              h('div', { class: 'small faint' }, M.modelLabel(model.route) + ' · ' + model.source),
              h('div', { class: 'small faint' }, '当前任务：' + (task ? (task.title || task.id) : '—')),
              h('div', { class: 'member-live small faint' }, status || '—')
            ),
            h('div', { class: 'stack', style: { alignItems: 'flex-end', gap: '4px' } },
              status ? U.badge((M.MEMBER_RUN_STATUS_META[status] || { label: status || '未知', tone: 'muted' }).label, (M.MEMBER_RUN_STATUS_META[status] || { tone: 'muted' }).tone) : null,
              U.btn('详情', { size: 'sm', onClick: () => openMemberThread(app, team, member) }))
          );
        })) : U.emptyState({ icon: 'users', title: '还没有成员', desc: '添加成员并绑定角色后才能拉起。', actions: [U.btn('添加成员', { kind: 'primary', icon: 'plus', onClick: () => A.addMemberDialog(app, team) })] })
      )
    );

    const config = h('div', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, '团队配置'), h('span', { class: 'spacer' }),
        U.btn('编辑设置', { size: 'sm', onClick: () => A.nav(app, A.teamPath(team.id, 'settings')) })),
      h('div', { class: 'panel-body' },
        h('dl', { class: 'kv' },
          h('dt', null, '默认模型'), h('dd', null, defaults.model ? M.modelLabel(defaults.model) + ' · ' + (defaults.model.reasoningEffort || 'medium') : '未配置（跟随角色）'),
          h('dt', null, '成员上限'), h('dd', null, String(defaults.maxMembers || 8)),
          h('dt', null, '先审后跑'), h('dd', null, defaults.requireApproval === true ? '是（拉起创建 staged 运行）' : '否（立即启动）'),
          h('dt', null, '质量闸'), h('dd', null, rp.requirementsMinRounds == null && rp.requirementsMaxRounds == null && rp.codeMaxRounds == null && rp.maxRepairAttempts == null ? '未配置' : '需求 ' + (rp.requirementsMinRounds ?? '—') + '–' + (rp.requirementsMaxRounds ?? '—') + ' 轮 · 代码 ≤ ' + (rp.codeMaxRounds ?? '—') + ' 轮 · 返工 ≤ ' + (rp.maxRepairAttempts ?? '—')),
          h('dt', null, '目标'), h('dd', null, team.goal || '—'),
          h('dt', null, '标签'), h('dd', null, (team.tags || []).length ? team.tags.join('、') : '—')
        )
      )
    );

    const rolesUsed = Array.from(new Set((team.members || []).map(m => m.roleId))).map(id => M.findRole(snapshot, id)).filter(Boolean);
    const rolesPanel = h('div', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, '使用中的角色'), h('span', { class: 'spacer' }),
        U.btn('打开角色库', { size: 'sm', icon: 'external', onClick: () => A.nav(app, '#/roles') })),
      h('div', { class: 'panel-body' },
        rolesUsed.length ? h('div', { class: 'stack' }, rolesUsed.map(role =>
          h('div', { class: 'row' },
            h('a', { href: A.rolePath(role.id), class: 'grow' }, role.displayName + '（' + role.roleName + '）'),
            role.enabled ? U.badge('启用', 'ok') : U.badge('已停用', 'muted'),
      U.badge((role.tools || []).length + ' 工具', 'muted'),
      U.badge((role.skills || []).length + ' 技能', 'muted')
          )
        )) : h('p', { class: 'muted small' }, '成员尚未绑定角色。')
      )
    );

    wrap.appendChild(h('div', { class: 'grid-2' }, health, runPanel));
    wrap.appendChild(h('div', { class: 'grid-2' }, mini, config));
    wrap.appendChild(h('div', { class: 'grid-2' }, rolesPanel, h('div', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, '定义与运行态')),
      h('div', { class: 'panel-body small muted' },
        h('p', null, '团队定义（Team / Member / Role）是全局资产，不带 projectKey；一次登录可以跨项目复用。'),
        h('p', { style: { marginTop: '6px' } }, '运行记录（Run）冻结 projectKey、projectRoot、成员会话与角色快照，按项目隔离；同一团队可在不同项目各跑一次。'),
        h('p', { style: { marginTop: '6px' } }, '原型中的启动、暂停、结束均为模拟：不会创建真实会话（见「数据与设置」的对照表）。')
      )
    )));
    return wrap;
  }

  // ---------------------------------------------------------------- members
  function memberStatusBadge(run, member) {
    if (!member.enabled) return U.badge('已停用', 'muted');
    if (!run) return U.badge('未启动', 'muted');
    const row = (run.members || []).find(m => m.memberId === member.id);
    if (!row) return U.badge('未包含', 'muted');
    const meta = M.MEMBER_RUN_STATUS_META[row.status] || M.MEMBER_RUN_STATUS_META.idle;
    return U.badge(meta.label, meta.tone, { dot: true });
  }

  function toolPicker(role, member) {
    const deny = new Set((member.overrides.tools && member.overrides.tools.deny) || []);
    const wrap = h('div');
    if (!role) return h('p', { class: 'small muted' }, '先绑定角色，才能配置工具白名单。');
    const groups = {};
    (role.tools || []).forEach(name => {
      const tool = F.TOOL_BY_NAME[name];
      const key = tool ? tool.group : '其它';
      (groups[key] = groups[key] || []).push(tool || { name: name, desc: '' });
    });
    Object.keys(groups).forEach(group => {
      const fs = h('fieldset', { class: 'tool-group' }, h('legend', null, group));
      const grid = h('div', { class: 'checkbox-grid' });
      groups[group].forEach(tool => {
        const box = h('input', { type: 'checkbox', value: tool.name, checked: !deny.has(tool.name) });
        grid.appendChild(h('label', { class: 'check-item' }, box, h('span', null, tool.name, h('span', { class: 'check-desc' }, tool.desc || ''))));
      });
      fs.appendChild(grid);
      wrap.appendChild(fs);
    });
    const locked = h('fieldset', { class: 'tool-group' }, h('legend', null, '团队协作工具（平台注入，不可禁用）'));
    const lockedGrid = h('div', { class: 'checkbox-grid' });
    M.TEAM_TOOLS.forEach(name => {
      lockedGrid.appendChild(h('label', { class: 'check-item is-locked' },
        h('input', { type: 'checkbox', checked: true, disabled: true }),
        h('span', null, name, h('span', { class: 'check-desc' }, '团队任务 / 消息必需'))
      ));
    });
    locked.appendChild(lockedGrid);
    wrap.appendChild(locked);
    wrap.appendChild(h('p', { class: 'field-hint' }, '成员只能在角色白名单内收窄（取消勾选 = 加入 deny）；不能扩权、不能禁用团队协作工具（02 §9.2）。'));
    return wrap;
  }

    function profileForm(app, team, member) {
    const snapshot = app.snapshot();
    const roleFallback = M.findRole(snapshot, member.roleId) || {};
    const profile = member.profile || {
      prompt: roleFallback.prompt || '',
      model: { provider: roleFallback.provider || M.ROUTE_DEFAULT.provider, model: roleFallback.model || M.ROUTE_DEFAULT.model, reasoningEffort: roleFallback.reasoningEffort || 'high', fast: !!roleFallback.fast },
      tools: roleFallback.tools || [],
      skills: roleFallback.skills || [],
      persona: roleFallback.persona || {},
      fromRole: true
    };
    const model = profile.model || { provider: M.ROUTE_DEFAULT.provider, model: M.ROUTE_DEFAULT.model, reasoningEffort: 'high', fast: false };
    const persona = profile.persona || {};
    const profileTools = Array.isArray(profile.tools) ? profile.tools : (profile.tools && Array.isArray(profile.tools.allow) ? profile.tools.allow : []);
    const form = h('div', { class: 'stack member-profile' }, h('p', { class: 'small faint' }, '成员自带配置；团队模板只用于初始填充。'), profile.fromRole ? h('div', { class: 'notice notice-info' }, '当前配置来自模板（只读回退）；保存后固化为成员自己的 profile。') : null);
    const name = U.input({ value: member.displayName || '', maxlength: '32' });
    const enabled = h('input', { type: 'checkbox', checked: member.enabled !== false });
    const modelSelect = U.select({}, A.defaultRouteOptions(model));
    const entry = M.findModel(model.provider, model.model);
    const effort = U.select({}, A.effortOptions(entry, model.reasoningEffort || 'high'));
    const prompt = U.textarea({ rows: '10', value: profile.prompt || '', style: { fontFamily: 'var(--mono)', fontSize: '12.5px' } });
    const promptCount = h('span', { class: 'field-hint' }, (profile.prompt || '').length + ' 字符');
    prompt.addEventListener('input', () => { promptCount.textContent = prompt.value.length + ' 字符'; });
    const toolsGrid = h('div', { class: 'checkbox-grid' });
    const toolBoxes = {};
    F.TOOLS.filter(t => !t.required).forEach(tool => {
      const box = h('input', { type: 'checkbox', value: tool.name, checked: profileTools.includes(tool.name) });
      toolBoxes[tool.name] = box;
      toolsGrid.appendChild(h('label', { class: 'check-item' }, box, h('span', null, tool.name, h('span', { class: 'check-desc' }, tool.desc || ''))));
    });
    const skillGrid = h('div', { class: 'checkbox-grid' });
    const skillBoxes = {};
    const addSkill = name => {
      if (skillBoxes[name]) return;
      const box = h('input', { type: 'checkbox', value: name, checked: (profile.skills || []).includes(name) });
      skillBoxes[name] = box;
      skillGrid.appendChild(h('label', { class: 'check-item' }, box, h('span', null, name, h('span', { class: 'check-desc' }, '来自团队模板/技能目录'))));
    };
    ((profile.skills || []).length ? profile.skills : F.SKILLS.map(s => s.name)).forEach(addSkill);
    // 与角色页一致：技能来自真实目录（DSH/插件/自定义），而不是静态 fixture
    if (app.host.optional) {
      Promise.resolve(app.host.optional('roles.skills.catalog', {})).then(res => {
        const items = (res && (res.items || res.skills)) || [];
        items.forEach(skill => addSkill(skill.id || skill.name));
      }).catch(() => { /* 目录不可用就保留 fixture 列表 */ });
    }
    const personaSelects = {
      tone: U.select({ value: persona.tone || '严谨' }, ['严谨', '直接', '温和', '简洁'].map(v => ({ value: v, label: v }))),
      risk: U.select({ value: persona.risk || '平衡' }, ['保守', '平衡', '激进'].map(v => ({ value: v, label: v }))),
      autonomy: U.select({ value: persona.autonomy || '中' }, ['低', '中', '高'].map(v => ({ value: v, label: v }))),
      verification: U.select({ value: persona.verification || '中' }, ['强', '中', '弱'].map(v => ({ value: v, label: v }))),
      collaboration: U.select({ value: persona.collaboration || '协作' }, ['独立', '协作', '主导'].map(v => ({ value: v, label: v })))
    };
    const outputFormat = U.input({ value: persona.outputFormat || '', maxlength: '200', placeholder: '例如：先结论后证据' });
    const summary = h('span', { class: 'small faint' });
    const refreshSummary = () => {
      summary.textContent = [personaSelects.tone.value, personaSelects.risk.value, personaSelects.verification.value + '验证', personaSelects.collaboration.value].join(' · ') +
        ' · ' + Object.values(toolBoxes).filter(b => b.checked).length + ' 工具 · ' + Object.values(skillBoxes).filter(b => b.checked).length + ' 技能';
    };
    Object.values(personaSelects).forEach(sel => sel.addEventListener('change', refreshSummary));
    toolsGrid.addEventListener('change', refreshSummary);
    skillGrid.addEventListener('change', refreshSummary);
    refreshSummary();

    const panels = { basic: h('div', { class: 'stack' }), prompt: h('div', { class: 'stack' }), tools: h('div', { class: 'stack' }), skills: h('div', { class: 'stack' }), persona: h('div', { class: 'stack' }) };
    const show = id => Object.entries(panels).forEach(([k, node]) => { node.style.display = k === id ? '' : 'none'; });
    const tabBar = U.tabs({ label: '成员配置页签', active: app.ui.memberTab || 'basic', onChange: id => { app.ui.memberTab = id; show(id); }, items: [
      { id: 'basic', label: '基本' }, { id: 'prompt', label: '提示词' }, { id: 'tools', label: '工具' }, { id: 'skills', label: '技能' }, { id: 'persona', label: '人格' }
    ] });

    panels.basic.appendChild(h('div', { class: 'form-grid' }, U.field({ label: '成员名', required: true, control: name }), U.field({ label: '启用', control: h('label', { class: 'switch' }, enabled, h('span', null, '参与项目执行')) })));
    panels.basic.appendChild(h('div', { class: 'form-grid' }, U.field({ label: '首选模型', control: modelSelect }), U.field({ label: '思考强度', control: effort })));
    panels.prompt.appendChild(U.field({ label: '成员提示词', control: prompt, hint: '保存后直接作为该成员的 systemPrompt 基础。' }));
    panels.prompt.appendChild(promptCount);
    panels.tools.appendChild(toolsGrid);
    panels.skills.appendChild(skillGrid);
    const skillSearch = U.input({ placeholder: '搜索后回车添加技能名…', onKeydown: e => { if (e.key === 'Enter' && e.target.value.trim()) { addSkill(e.target.value.trim()); e.target.value = ''; } } });
    panels.skills.insertBefore(skillSearch, panels.skills.firstChild);
    panels.persona.appendChild(h('div', { class: 'form-grid' },
      U.field({ label: '沟通风格', control: personaSelects.tone }), U.field({ label: '风险偏好', control: personaSelects.risk }),
      U.field({ label: '自主度', control: personaSelects.autonomy }), U.field({ label: '验证强度', control: personaSelects.verification }),
      U.field({ label: '协作方式', control: personaSelects.collaboration })));
    panels.persona.appendChild(U.field({ label: '输出格式（≤200 字）', control: outputFormat }));

    const templates = (snapshot.roles || []).filter(r => r && r.displayName);
    const templateSelect = U.select({}, [{ value: '', label: '选择团队模板…' }].concat(templates.map(r => ({ value: r.id, label: r.displayName + ' · ' + (r.roleName || '') }))));
    const fillBtn = U.btn('从模板填充', { size: 'sm', onClick: () => {
      const role = templates.find(r => r.id === templateSelect.value);
      if (!role) return;
      if (prompt.value.trim() && !confirm('用模板覆盖当前提示词？')) return;
      prompt.value = role.prompt || '';
      promptCount.textContent = prompt.value.length + ' 字符';
      modelSelect.value = (role.provider || M.ROUTE_DEFAULT.provider) + '::' + (role.model || M.ROUTE_DEFAULT.model);
      (role.tools || []).forEach(name => { if (toolBoxes[name]) toolBoxes[name].checked = true; });
      (role.skills || []).forEach(addSkill);
      (role.skills || []).forEach(name => { if (skillBoxes[name]) skillBoxes[name].checked = true; });
      if (role.persona) Object.entries(personaSelects).forEach(([key, sel]) => { if (role.persona[key]) sel.value = role.persona[key]; });
      if (role.persona && role.persona.outputFormat) outputFormat.value = role.persona.outputFormat;
      refreshSummary(); U.toast('已从模板填充，可继续修改', { tone: 'ok' });
    } });
    const save = U.btn('保存成员', { kind: 'primary', onClick: async () => {
      if (!name.value.trim()) { U.toast('成员名必填', { tone: 'warn' }); return; }
      if (!prompt.value.trim()) { U.toast('提示词必填；可从模板填充', { tone: 'warn' }); return; }
      const parts = modelSelect.value.split('::');
      const profile = {
        prompt: prompt.value,
        model: { provider: parts[0], model: parts[1], reasoningEffort: effort.value, fast: !!(M.findModel(parts[0], parts[1]) || {}).fast && false },
        tools: Object.values(toolBoxes).filter(b => b.checked).map(b => b.value),
        skills: Object.values(skillBoxes).filter(b => b.checked).map(b => b.value),
        persona: { tone: personaSelects.tone.value, risk: personaSelects.risk.value, autonomy: personaSelects.autonomy.value, verification: personaSelects.verification.value, collaboration: personaSelects.collaboration.value, outputFormat: outputFormat.value.trim() },
        writeScopes: []
      };
      const next = { id: member.id, displayName: name.value.trim(), enabled: enabled.checked, profile };
      try {
        if (window.__TC_REMOTE__) await app.host.members.upsert({ teamId: team.id, member: next, expectedRevision: team.revision });
        else await app.host.members.upsert(team.id, next, team.revision);
        U.toast('成员已保存', { tone: 'ok' }); app.render();
      } catch (e) { U.hostErrorToast(e); }
    } });
    save.setAttribute('data-profile-save', '1');
    form.appendChild(h('div', { class: 'row', style: { flexWrap: 'wrap' } }, h('b', null, member.displayName || '新成员'), h('span', { class: 'spacer' }), templateSelect, fillBtn, save));
    form.appendChild(summary);
    form.appendChild(tabBar);
    Object.values(panels).forEach(node => form.appendChild(node));
    show(app.ui.memberTab || 'basic');
    return form;
  }

  function membersTab(app, team) {
    if (window.__TC_REMOTE__) return memberMasterDetail(app, team);
    setTimeout(() => hydrateMemberLive(app), 0);
    const snapshot = app.snapshot();
    const run = latestRun(app, team);
    const memberView = app.ui.membersView || 'cards';
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(h('div', { class: 'section-head' },
      h('h2', null, '成员 (' + (team.members || []).length + ' / ' + (team.defaults || {}).maxMembers + ')'),
      h('span', { class: 'faint small' }, '角色决定提示词 / 模型 / 工具 / 技能；成员只做覆盖与收窄'),
      h('span', { class: 'spacer' }),
      h('div', { class: 'segmented', role: 'group', 'aria-label': '成员视图' },
        h('button', { type: 'button', 'aria-pressed': memberView === 'cards' ? 'true' : 'false', onClick: () => { app.ui.membersView = 'cards'; app.render(); } }, '卡片'),
        h('button', { type: 'button', 'aria-pressed': memberView === 'table' ? 'true' : 'false', onClick: () => { app.ui.membersView = 'table'; app.render(); } }, '表格')
      ),
      U.btn('添加成员', { kind: 'primary', icon: 'plus', action: 'members.upsert', disabled: (team.members || []).length >= (team.defaults || {}).maxMembers, onClick: () => A.addMemberDialog(app, team) })
    ));
    if (!(team.members || []).length) {
      wrap.appendChild(U.emptyState({
        icon: 'users', title: '还没有成员',
        desc: '成员 = 团队内的一行编制，引用角色库里的角色。添加后才能拉起团队。',
        actions: [U.btn('添加成员', { kind: 'primary', icon: 'plus', action: 'members.upsert', onClick: () => A.addMemberDialog(app, team) })]
      }));
      return wrap;
    }
    if (memberView === 'cards') {
      wrap.appendChild(TC.views.collab.memberCards(app, team));
      wrap.appendChild(h('p', { class: 'small faint' }, '卡片视图只读概览；切到「表格」可编辑成员、配置工具 / 技能 / 模型。'));
      return wrap;
    }
    const table = h('table', { class: 'data' },
      h('thead', null, h('tr', null,
        h('th', { scope: 'col', class: 'member-expand-cell' }, h('span', { class: 'sr-only' }, '展开')),
        h('th', { scope: 'col' }, '成员'),
        h('th', { scope: 'col' }, '角色'),
        h('th', { scope: 'col' }, '模型'),
        h('th', { scope: 'col' }, '运行状态'),
        h('th', { scope: 'col' }, '启用'),
        h('th', { scope: 'col' }, '操作')
      ))
    );
    async function setExpandedMember(targetId) {
      const currentId = app.ui.expandedMemberId;
      if (currentId) {
        const form = document.getElementById('member-editor-' + currentId);
        if (form && form.dataset.dirty === '1') {
          const ok = await U.confirmDialog({
            title: '放弃未保存的修改？',
            message: '当前成员编辑尚未保存' + (currentId === targetId ? '。' : '，切换后会丢失修改。'),
            confirmLabel: currentId === targetId ? '放弃并收起' : '放弃并切换',
            danger: true
          });
          if (!ok) return;
        }
      }
      app.ui.expandedMemberId = currentId === targetId ? null : targetId;
      app.render();
    }
    const tbody = h('tbody');
    (team.members || []).slice().sort((a, b) => a.order - b.order).forEach(member => {
      const role = M.findRole(snapshot, member.roleId);
      const model = M.teamMemberModel(snapshot, team, member);
      const expanded = app.ui.expandedMemberId === member.id;
      const expandBtn = h('button', {
        type: 'button', class: 'expand-btn', 'aria-expanded': expanded ? 'true' : 'false',
        'aria-controls': 'member-editor-' + member.id,
        'aria-label': (expanded ? '收起' : '展开') + '成员「' + member.displayName + '」的配置',
        onClick: () => setExpandedMember(member.id)
      }, U.icon('chevron', 14));
      tbody.appendChild(h('tr', { class: member.enabled ? '' : 'is-disabled', 'data-live-member': member.id },
        h('td', { class: 'member-expand-cell' }, expandBtn),
        h('td', null, h('div', { class: 'table-title' }, U.avatar(member.displayName, { seed: member.id, size: 24 }),
          h('span', null, h('span', { class: 'name' }, member.displayName), h('span', { class: 'cell-sub mono' }, member.id)))),
        h('td', null, role ? role.displayName : U.badge('角色缺失', 'danger'),
          h('span', { class: 'cell-sub' }, member.roleName || '—')),
        h('td', null, M.modelLabel(model.route), h('span', { class: 'cell-sub' }, model.source)),
        h('td', null, memberStatusBadge(run, member)),
        h('td', null, member.enabled ? U.badge('启用', 'ok') : U.badge('停用', 'muted')),
        h('td', { class: 'actions' },
          h('div', { class: 'row-tight' },
            U.btn('详情', { size: 'sm', onClick: () => openMemberThread(app, team, member) }),
            U.btn(expanded ? '收起' : '编辑', {
              size: 'sm',
              title: expanded ? '收起前会检查未保存的修改' : '打开成员编辑器；切换 / 收起时会检查未保存的修改',
              onClick: () => setExpandedMember(member.id)
            }),
            U.detailsMenu('成员「' + member.displayName + '」更多操作', [
              { label: '重命名', icon: 'edit', action: 'members.rename', onClick: () => A.renameMember(app, team, member) },
              { label: member.enabled ? '停用' : '启用', icon: member.enabled ? 'pause' : 'play', action: 'members.setEnabled', onClick: () => A.toggleMember(app, team, member) },
              { label: '移除成员', icon: 'trash', danger: true, action: 'members.remove', onClick: () => A.removeMember(app, team, member) }
            ])
          )
        )
      ));
      if (expanded) {
        tbody.appendChild(h('tr', { class: 'detail-row' }, h('td', { colspan: '7' }, profileForm(app, team, member))));
      }
    });
    table.appendChild(tbody);
    wrap.appendChild(h('div', { class: 'table-wrap' }, table));
    wrap.appendChild(h('p', { class: 'small muted' },
      '说明：修改角色会影响「之后的启动」，已启动成员持有启动快照（Run.members[].roleSnapshot），不会被回改。'));
    return wrap;
  }

  function memberMasterDetail(app, team) {
    const allMembers = (team.members || []).slice().sort((a, b) => a.order - b.order);
    const query = String(app.ui.profQuery || '').trim().toLowerCase();
    const members = allMembers.filter(m => !query || (m.displayName + ' ' + (m.roleName || '')).toLowerCase().includes(query));
    const selectedId = app.ui.profMemberId && members.some(m => m.id === app.ui.profMemberId) ? app.ui.profMemberId : (members[0] && members[0].id);
    app.ui.profMemberId = selectedId;
    const list = h('aside', { class: 'panel', style: { minWidth: '220px' } },
      h('div', { class: 'panel-head' }, h('h2', null, '成员'), U.badge(String(members.length), 'muted')),
      h('div', { class: 'stack', style: { padding: '8px' } },
        U.input({ placeholder: '搜索成员…', value: app.ui.profQuery || '', onInput: event => { app.ui.profQuery = event.target.value; app.render(); } }),
        members.map(member =>
        h('button', { type: 'button', class: 'command-item' + (member.id === selectedId ? ' active' : ''), onClick: async () => {
          if (window.__tcMemberDirty && member.id !== selectedId) {
            const ok = await U.confirmDialog({ title: '放弃未保存的修改？', message: '当前成员配置尚未保存。', confirmLabel: '放弃并切换', danger: true });
            if (!ok) return;
            window.__tcMemberDirty = false;
          }
          app.ui.profMemberId = member.id; app.render();
        } },
          h('b', null, member.displayName), h('span', { class: 'small faint' }, ' · ' + (member.roleName || '角色缺失')))))
    );
    const main = h('div', { class: 'panel', style: { flex: '1', minWidth: '0' } },
      h('div', { class: 'panel-head' }, h('h2', null, selectedId ? '专业配置' : '选择成员'), h('span', { class: 'spacer' }), h('span', { class: 'small faint' }, 'members.get / members.upsert')),
      h('div', { class: 'panel-body stack', id: 'member-prof-body' }, h('p', { class: 'small faint' }, selectedId ? '读取 members.get…' : '左侧选择成员')));
    if (selectedId) loadMemberProfile(app, team, selectedId, main.querySelector('#member-prof-body'));
    return h('div', { class: 'row', style: { alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap' } }, list, main);
  }

  async function loadMemberProfile(app, team, memberId, host) {
    try {
      const fallbackMember = (team.members || []).find(m => m.id === memberId) || {};
      const fallbackRole = M.findRole(app.snapshot(), fallbackMember.roleId) || {};
      let data;
      try {
        if (!app.host.members || typeof app.host.members.get !== 'function') throw Object.assign(new Error('members.get 未接通'), { code: 'tc/unsupported' });
        data = await app.host.members.get({ teamId: team.id, memberId });
      } catch (memberErr) {
        data = { member: fallbackMember, role: fallbackRole, memory: {}, audit: [], lastRun: {}, __degraded: (memberErr.code || 'tc/timeout') + ' ' + (memberErr.message || 'members.get 失败') };
      }
      const member = data.member || {};
      const role = data.role || {};
      const overrides = member.overrides || {};
      const limits = member.limits || {};
      const memory = data.memory || {};
      const lastRun = data.lastRun || {};
      const degraded = data.__degraded || '';
      host.textContent = '';
      if (degraded) host.appendChild(h('div', { class: 'notice notice-warn small' }, 'members.get 降级：' + degraded + '；基本/模型/工具/技能/写范围/提示词仍可编辑，记忆/审计/会话显示 —。'));
      const name = U.input({ value: member.displayName || '' });
      const enabled = h('input', { type: 'checkbox', checked: member.enabled !== false });
      const skills = U.input({ value: (member.skills || []).join(', '), placeholder: '角色允许集：' + ((role.skills || []).join(', ') || '—') });
      const scopes = U.input({ value: (overrides.writeScopes || []).join(', ') });
      const prompt = U.textarea({ rows: '4', value: overrides.promptAppend || '' });
      const maxConcurrent = U.input({ type: 'number', value: String(limits.maxConcurrent == null ? '' : limits.maxConcurrent) });
      const retry = U.input({ type: 'number', value: String(limits.retry == null ? '' : limits.retry) });
      const timeoutSec = U.input({ type: 'number', value: String(limits.timeoutSec == null ? '' : limits.timeoutSec) });
      const notes = U.textarea({ rows: '2', value: member.notes || '' });
      const err = h('p', { class: 'small', style: { color: 'var(--danger)' } });
      const status = h('p', { class: 'small faint' });
      const group = (title, body) => h('section', { class: 'panel', style: { marginBottom: '10px' } }, h('div', { class: 'panel-head' }, h('h3', null, title)), h('div', { class: 'panel-body stack' }, body));
      host.appendChild(group('1 基本', h('div', { class: 'row' }, U.field({ label: '显示名', control: name }), U.field({ label: '启用', control: h('label', { class: 'switch' }, enabled, h('span', null, '参与拉起')) }))));
      host.appendChild(group('2 模型', h('dl', { class: 'kv' }, h('dt', null, '角色默认'), h('dd', null, role.provider ? role.provider + '/' + role.model : '—'), h('dt', null, '覆盖'), h('dd', null, overrides.model ? M.modelLabel(overrides.model) : '跟随角色'), h('dt', null, '降级链'), h('dd', null, (role.fallbacks || []).length ? (role.fallbacks || []).map(r => r.provider + '/' + r.model).join(' → ') : '—'))));
      const markDirty = () => { window.__tcMemberDirty = true; };
      const selectedTools = new Set((overrides.tools && overrides.tools.allow) || role.tools || []);
      const groups = {
        '文件': t => /^(read|write|edit|glob|grep|apply_patch|notebook)/.test(t),
        '执行': t => /^(exec|bash|shell|task|run)/.test(t),
        '网络': t => /^(web|fetch|http)/.test(t),
        '协作': t => /^(agent_teams|subagent|send|team)/.test(t)
      };
      const toolBox = h('div', { class: 'stack' });
      Object.entries(groups).forEach(([label, match]) => {
        const tools = (role.tools || []).filter(match);
        if (!tools.length) return;
        const selected = tools.filter(t => selectedTools.has(t)).length;
        toolBox.appendChild(h('div', { class: 'field' }, h('span', { class: 'field-label' }, label + ' · 已选 ' + selected + '/' + tools.length),
          h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '8px' } }, tools.map(tool => h('label', { class: 'small' },
            h('input', { type: 'checkbox', checked: selectedTools.has(tool), onChange: event => { if (event.target.checked) selectedTools.add(tool); else selectedTools.delete(tool); markDirty(); } }), ' ' + tool)))));
      });
      host.appendChild(group('3 工具', toolBox));
      const selectedSkills = new Set(member.skills || []);
      const skillBox = h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '8px' } },
        (role.skills || []).length ? (role.skills || []).map(skill => h('label', { class: 'small' },
          h('input', { type: 'checkbox', checked: selectedSkills.has(skill), onChange: event => { if (event.target.checked) selectedSkills.add(skill); else selectedSkills.delete(skill); markDirty(); } }), ' ' + skill)) : h('p', { class: 'small muted' }, '角色未限制技能（不受限）'));
      host.appendChild(group('4 技能', skillBox));
      const scopeRows = [];
      const scopeBox = h('div', { class: 'stack' });
      const renderScopes = () => { scopeBox.textContent = ''; (overrides.writeScopes || []).forEach((scope, index) => { const input = U.input({ value: scope, onInput: markDirty }); scopeRows[index] = input; scopeBox.appendChild(h('div', { class: 'row' }, input, U.btn('删除', { size: 'sm', onClick: () => { overrides.writeScopes.splice(index, 1); renderScopes(); markDirty(); } }))); }); };
      (overrides.writeScopes || []).slice(); renderScopes();
      scopeBox.appendChild(U.btn('+ 添加路径', { size: 'sm', onClick: () => { overrides.writeScopes = overrides.writeScopes || []; overrides.writeScopes.push(''); renderScopes(); markDirty(); } }));
      host.appendChild(group('5 写范围', scopeBox));
      const promptCount = h('span', { class: 'field-hint' }, (prompt.value || '').length + ' / 20000');
      prompt.addEventListener('input', () => { promptCount.textContent = prompt.value.length + ' / 20000'; markDirty(); });
      host.appendChild(group('6 提示词', h('div', { class: 'stack' },
        h('details', null, h('summary', { class: 'small' }, '角色提示词（只读，点击展开）'), h('pre', { class: 'small', style: { whiteSpace: 'pre-wrap' } }, role.prompt || '—')),
        U.field({ label: '追加提示词', control: prompt }), promptCount)));
      host.appendChild(group('7 运行参数', h('div', { class: 'row' }, U.field({ label: 'maxConcurrent', control: maxConcurrent }), U.field({ label: 'retry', control: retry }), U.field({ label: 'timeoutSec', control: timeoutSec }))));
      host.appendChild(group('8 记忆', h('dl', { class: 'kv' }, h('dt', null, '项目'), h('dd', null, String(memory.project != null ? memory.project : '—')), h('dt', null, '成员'), h('dd', null, String(memory.member != null ? memory.member : '—')), h('dt', null, '审计'), h('dd', null, String(memory.audit != null ? memory.audit : '—')))));
      const sessionText = h('p', { class: 'small muted' }, lastRun.sessionId ? 'sessionId ' + lastRun.sessionId + ' · ' + (lastRun.state || '—') : '成员会话已结束/未激活，需重新拉起');
      host.appendChild(group('9 会话', h('div', { class: 'stack' }, sessionText,
        U.btn('打开会话/历史', { size: 'sm', onClick: () => openMemberThread(app, team, member) }))));
      host.appendChild(group('10 审计', (data.audit || []).length ? h('div', { class: 'stack' }, data.audit.slice(0, 5).map(a => h('div', { class: 'row small' }, h('span', { class: 'mono faint' }, a.at ? U.fmtTime(a.at) : '—'), h('span', { class: 'mono' }, a.actor || a.by || '—'), h('span', null, a.field || a.action || '—'), h('span', { class: 'muted' }, a.summary || '')))) : h('p', { class: 'small faint' }, '暂无审计（Host 未返回或版本过旧）')));
      const saveBtn = U.btn('保存配置', { kind: 'primary', onClick: async () => {
        const scopeValues = scopeRows.map(input => input && input.value.trim()).filter(Boolean);
        const bad = scopeValues.find(scope => scope.startsWith('/') || scope.includes('..') || /(^|\/)(\.env|credentials|\.dsh|agent-roles)/.test(scope) || scopeValues.filter(x => x === scope).length > 1);
        if (bad) { err.textContent = '写范围非法或重复：' + bad; return; }
        if (prompt.value.length > 20000) { err.textContent = '追加提示词超过 20000 字符'; return; }
        const patch = { teamId: team.id, memberId };
        if (name.value.trim() !== (member.displayName || '')) patch.displayName = name.value.trim();
        if (enabled.checked !== (member.enabled !== false)) patch.enabled = enabled.checked;
        const skillsNow = Array.from(selectedSkills).sort();
        if (JSON.stringify(skillsNow) !== JSON.stringify((member.skills || []).slice().sort())) patch.skills = skillsNow;
        const limitsNow = { maxConcurrent: maxConcurrent.value === '' ? null : Number(maxConcurrent.value), retry: retry.value === '' ? null : Number(retry.value), timeoutSec: timeoutSec.value === '' ? null : Number(timeoutSec.value) };
        if (JSON.stringify(limitsNow) !== JSON.stringify(member.limits || {})) patch.limits = limitsNow;
        if (notes.value !== (member.notes || '')) patch.notes = notes.value;
        const overridesNow = { writeScopes: scopeValues, promptAppend: prompt.value };
        if (JSON.stringify(overridesNow) !== JSON.stringify({ writeScopes: overrides.writeScopes || [], promptAppend: overrides.promptAppend || '' })) patch.overrides = overridesNow;
        if (Object.keys(patch).length <= 2) { status.textContent = '没有变更'; return; }
        try {
          await app.host.members.upsert(patch);
          U.toast('成员配置已保存', { tone: 'ok' });
          window.__tcMemberDirty = false;
          loadMemberProfile(app, team, memberId, host);
        } catch (e) { err.textContent = (e.code || 'tc/validation') + ' ' + (e.message || '保存失败'); }
      } });
      prompt.addEventListener('input', () => { if (prompt.value.length > 20000) { saveBtn.disabled = true; promptCount.style.color = 'var(--danger)'; } else { saveBtn.disabled = false; promptCount.style.color = ''; } });
      host.appendChild(h('div', { class: 'row' }, saveBtn, U.btn('换角色', { onClick: () => changeMemberRole(app, team, member) }), status, err));
    } catch (err) {
      host.textContent = '';
      host.appendChild(h('div', { class: 'notice notice-warn' }, '成员配置未接通：' + (err.message || err.code || 'members.get 不可用')));
    }
  }

  function changeMemberRole(app, team, member) {
    const roles = M.roleOptions(app.snapshot()).filter(role => role.enabled && role.id !== member.roleId);
    if (!roles.length) { U.toast('没有其他已启用角色', { tone: 'warn' }); return; }
    const select = U.select({}, roles.map(role => ({ value: role.id, label: role.displayName + ' · ' + role.roleName })));
    const dlg = U.dialog({
      title: '换角色：' + member.displayName,
      subtitle: '只影响后续启动；历史运行的 roleSnapshot 保持原样。',
      content: U.h('div', { class: 'stack' }, U.field({ label: '新角色', control: select })),
      actions: [
        { label: '取消', kind: 'ghost', onClick: () => dlg.close() },
        { label: '确认换角色', kind: 'primary', onClick: async () => {
          try {
            if (!app.host.members || typeof app.host.members.setRole !== 'function') throw new Error('members.setRole 未接通');
            await app.host.members.setRole({ teamId: team.id, memberId: member.id, roleId: select.value });
            U.toast('角色已更新（历史运行不变）', { tone: 'ok' });
            dlg.close();
            app.render();
          } catch (err) { U.hostErrorToast(err); }
        } }
      ]
    });
  }

  function openMemberThread(app, team, member) {
    const runs = M.runsForTeam(app.snapshot(), team.id).slice().sort((a, b) => M.timeValue(b.startedAt) - M.timeValue(a.startedAt));
    const run = runs[0];
    const row = run && (run.members || []).find(m => m.memberId === member.id);
    const sessionId = (row && (row.sessionId || row.captainSessionId)) || member.sessionId || null;
    const role = M.findRole(app.snapshot(), member.roleId);
    const log = h('div', { class: 'stack chat-messages', style: { maxHeight: '280px', overflow: 'auto' } });
    const status = h('p', { class: 'small faint' });
    const input = U.textarea({ rows: '3', placeholder: sessionId ? '输入消息，发往该成员会话…' : '成员会话已结束，需重新拉起' });
    const send = U.btn('发送', { kind: 'primary', disabled: !sessionId, onClick: async () => {
      const text = input.value.trim();
      if (!text) return;
      status.textContent = '投递中…';
      try {
        const res = await app.host.runs.sendMessage({ runId: run.runId, to: member.id, text });
        input.value = '';
        log.appendChild(h('div', { class: 'chat-bubble' }, h('b', null, '我 → ' + member.displayName), h('p', null, text)));
        const delivery = res && (res.delivered || [])[0];
        status.textContent = '已投递' + (delivery && delivery.sessionId ? ' · session ' + delivery.sessionId : (res && res.sessionId ? ' · session ' + res.sessionId : '')) +
          (delivery && delivery.deliveredAt ? ' · ' + U.fmtTime(delivery.deliveredAt) : '') + '；上下文由该成员会话保持。';
      } catch (err) {
        status.textContent = '投递失败：' + (err.code || 'tc/error') + ' ' + (err.message || '');
        status.style.color = 'var(--danger)';
      }
    } });
    log.appendChild(h('p', { class: 'small faint' }, '读取成员历史…'));
    (async () => {
      log.textContent = '';
      let related = [];
      let note = '';
      try {
        if (run && app.host.runs.memberMessages) {
          const res = await app.host.runs.memberMessages({ runId: run.runId, memberId: member.id, limit: 50 });
          related = (res && res.items) || [];
          note = res && (res.partial ? '仅运行内消息 · ' + (res.reason || '子会话转录不在本地') : '');
        }
        if (!related.length) {
          const history = run ? (app.host.runs.messages(run.runId) || []) : [];
          related = history.filter(msg => msg.from === member.id || msg.to === member.id || msg.memberId === member.id);
          note = note || '仅运行内消息';
        }
      } catch (err) {
        note = '历史不可用 · ' + (err.message || err.code || 'unknown');
      }
      if (!related.length) { log.appendChild(h('p', { class: 'small faint' }, '暂无历史（' + (note || '仅运行内消息') + '）。')); return; }
      if (note) log.appendChild(h('p', { class: 'small faint' }, note));
      related.slice(-50).forEach(msg => log.appendChild(h('div', { class: 'chat-bubble' },
        h('b', null, (msg.from || '—') + ' · ' + (msg.ts ? U.fmtTime(msg.ts) : '—')),
        h('p', null, msg.text || '（无正文）'))));
    })();
    const dlg = U.dialog({
      title: '与 ' + member.displayName + ' 对话',
      subtitle: '消息发往该成员会话，上下文由该会话保持；历史当前仅运行内消息。',
      size: 'wide',
      content: h('div', { class: 'stack' },
        h('dl', { class: 'kv' },
          h('dt', null, 'sessionId'), h('dd', { class: 'mono small' }, sessionId || '—（未创建）'),
          h('dt', null, '角色'), h('dd', null, role ? role.displayName : '角色缺失'),
          h('dt', null, '模型'), h('dd', null, M.modelLabel(M.teamMemberModel(app.snapshot(), team, member).route)),
          h('dt', null, '启动时间'), h('dd', null, run && run.startedAt ? U.fmtTime(run.startedAt) : '—')),
        sessionId ? null : h('div', { class: 'notice notice-warn' }, '成员会话已结束，需重新拉起；消息不会静默发送。'),
        log, input, h('div', { class: 'row' }, send, status)),
      actions: [{ label: '关闭', kind: 'ghost', onClick: () => dlg.close() }]
    });
  }

  // ---------------------------------------------------------------- runs
  function openMemberDialog(app, run, row) {
    U.dialog({
      title: '成员会话 ' + row.displayName,
      subtitle: 'run ' + run.runId + ' · ' + row.memberId,
      size: 'wide',
      content: h('div', { class: 'stack' },
        h('p', null, '真实实现会在侧栏 / 主面板打开该成员的 DSH 会话（ui.openMember）。本原型没有会话通道，只展示冻结在运行记录里的快照。'),
        h('dl', { class: 'kv' },
          h('dt', null, 'sessionId'), h('dd', { class: 'mono' }, row.sessionId || '（未创建）'),
          h('dt', null, '角色'), h('dd', null, row.roleName || row.roleId),
          h('dt', null, '模型'), h('dd', null, row.selection ? M.routeText(row.selection) : '—'),
          h('dt', null, '工具'), h('dd', { class: 'mono small' }, (row.roleSnapshot.tools || []).join(', ') || '—'),
          h('dt', null, '技能'), h('dd', { class: 'mono small' }, (row.roleSnapshot.skills || []).join(', ') || '—'),
          h('dt', null, '提示词 sha256'), h('dd', { class: 'mono small' }, row.roleSnapshot.promptSha256 || '—')
        ),
        row.audit ? h('div', { class: 'panel-note' }, h('strong', null, '请求详情（audit，模拟）'), h('pre', { class: 'mono small', style: { whiteSpace: 'pre-wrap' } }, JSON.stringify(row.audit, null, 2))) : null
      ),
      actions: [{ label: '关闭' }]
    });
  }

  function runDetail(app, team, run) {
    const progress = app.host.progressFor(run.runId);
    const provisioning = progress && progress.state === 'provisioning';
    const wrap = h('div', { class: 'stack' });
    const actions = h('div', { class: 'row' });
    if (run.state === 'staged') {
      actions.appendChild(U.btn('批准并启动', { kind: 'primary', icon: 'play', action: 'runs.approve', onClick: () => A.approveRun(app, run) }));
    }
    if (run.state === 'running') actions.appendChild(U.btn('暂停', { icon: 'pause', action: 'runs.pause', onClick: () => A.pauseRun(app, run) }));
    if (run.state === 'paused' || run.state === 'partial') actions.appendChild(U.btn('恢复', { icon: 'play', action: 'runs.resume', onClick: () => A.resumeRun(app, run) }));
    if (['staged', 'running', 'paused', 'partial'].includes(run.state)) {
      actions.appendChild(U.btn('结束运行', { kind: 'danger', icon: 'stop', action: 'runs.abort', onClick: () => A.abortRun(app, run) }));
    }
    actions.appendChild(U.btn('打开看板', { size: 'sm', icon: 'external', action: 'ui.openConsole', onClick: () => A.nav(app, A.teamPath(team.id, 'board')) }));

    const panel = h('div', { class: 'panel' },
      h('div', { class: 'panel-head' },
        h('h2', null, '运行 ' + run.runId),
        runBadge(run),
        h('span', { class: 'spacer' }),
        h('span', { class: 'small muted mono' }, run.projectKey)
      ),
      h('div', { class: 'panel-body stack' },
        h('dl', { class: 'kv' },
          h('dt', null, '项目'), h('dd', { class: 'mono' }, run.projectRoot),
          h('dt', null, '开始'), h('dd', null, U.fmtTime(run.startedAt)),
          h('dt', null, '结束'), h('dd', null, run.endedAt ? U.fmtTime(run.endedAt) : '—'),
          h('dt', null, '队长会话'), h('dd', { class: 'mono' }, run.captainSessionId || '（未创建）'),
          h('dt', null, '任务板'), h('dd', null, (run.tasks && (run.tasks || []).length)
            ? '示例 / 模拟任务 ' + (run.tasks || []).length + ' 个（详见「看板」页签；真实任务板未接入）'
            : '由官方 ctx.agentTeams 提供（原型未接入，tasks=[]）')
        ),
        actions
      )
    );
    wrap.appendChild(panel);

    if (provisioning || (progress && progress.percent > 0)) {
      const progressBox = h('div', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', null, '启动进度'), h('span', { class: 'spacer' }), progress ? U.badge(progress.state === 'done' ? '已完成' : '进行中', progress.state === 'done' ? 'ok' : 'warn') : null),
        h('div', { class: 'panel-body' }, h('div', { class: 'run-panel', id: 'run-progress-' + run.runId }))
      );
      wrap.appendChild(progressBox);
      A.renderProgressInto(progressBox.querySelector('.run-panel'), progress || { percent: 0, steps: [], logs: [] });
    }

    const table = h('table', { class: 'data' },
      h('thead', null, h('tr', null,
        h('th', { scope: 'col' }, '成员'),
        h('th', { scope: 'col' }, '状态'),
        h('th', { scope: 'col' }, '模型（选择）'),
        h('th', { scope: 'col' }, '工具 / 技能'),
        h('th', { scope: 'col' }, '会话'),
        h('th', { scope: 'col' }, '快照')
      ))
    );
    const tbody = h('tbody');
    (run.members || []).forEach(row => {
      const role = M.findRole(app.snapshot(), row.roleId);
      tbody.appendChild(h('tr', null,
        h('td', null, h('div', { class: 'table-title' }, U.avatar(row.displayName),
          h('span', null, h('span', { class: 'name' }, row.displayName), h('span', { class: 'cell-sub' }, row.roleName || '—')))),
        h('td', null, (M.MEMBER_RUN_STATUS_META[row.status] || M.MEMBER_RUN_STATUS_META.idle).label),
        h('td', null, row.selection ? M.modelLabel(row.selection) : '—',
          h('span', { class: 'cell-sub' }, row.selection ? (row.selection.reasoningEffort + (row.selection.fast ? ' · fast' : '')) : '')),
        h('td', null, ((row.roleSnapshot && row.roleSnapshot.tools) || []).length + ' 工具',
          h('span', { class: 'cell-sub' }, ((row.roleSnapshot && row.roleSnapshot.skills) || []).join('、') || '无技能')),
        h('td', null, row.sessionId ? h('code', { class: 'mono small' }, row.sessionId.slice(0, 18) + '…') : '—'),
        h('td', { class: 'actions' }, h('div', { class: 'row-tight' },
          U.btn('请求详情', { size: 'sm', action: 'ui.openMember', onClick: () => openMemberDialog(app, run, row) })
        ))
      ));
    });
    table.appendChild(tbody);
    wrap.appendChild(h('div', { class: 'section-head' }, h('h2', null, '成员运行快照 (' + (run.members || []).length + ')'), h('span', { class: 'spacer' }),
      h('span', { class: 'small muted' }, '角色 / 提示词 / 工具在启动时冻结，改角色不会回改这里')));
    wrap.appendChild(h('div', { class: 'table-wrap' }, table));

    wrap.appendChild(h('div', { class: 'panel-note' },
      h('strong', null, '模拟说明：'),
      (window.__TC_REMOTE__ ? '会话由 Host 创建，sessionId 见上方；运行日志由 Host 持久化。' : '本原型不调用 subagents.startActivation，sessionId 为占位；运行日志只在本次页面会话内保存。真实实现见 02 §4.3 / §10.3。')
    ));
    return wrap;
  }

  async function openReplay(app, run) {
    // remote 下 runs.events / runs.messages 都是 Promise：必须 await 并归一化，
    // 否则会把 Promise 当数组（qa 复测：msgs.map is not a function / 标题 undefined）。
    const runId = run.runId || run.id;
    let events = [];
    let derived = false;
    let reason = '';
    try {
      const res = await app.host.runs.events(runId);
      events = Array.isArray(res) ? res : ((res && (res.events || res.items)) || []);
      if (!events.length) {
        const msgsRes = await app.host.runs.messages(runId);
        const msgs = Array.isArray(msgsRes) ? msgsRes : ((msgsRes && (msgsRes.items || msgsRes.messages)) || []);
        events = msgs.map(m => ({ type: 'message', at: m.ts || m.createdAt || m.at, text: m.text || '', from: m.from, data: m }));
        derived = true;
        reason = 'events.jsonl 为空，用 runs.messages 合成';
      }
    } catch (err) { reason = err.message || err.code || 'events 不可用'; }
    const body = h('div', { class: 'stack replay' });
    const timeline = h('div', { class: 'stack', style: { maxHeight: '320px', overflow: 'auto', minWidth: '220px' } });
    const detail = h('pre', { class: 'small', style: { whiteSpace: 'pre-wrap', minHeight: '120px', flex: '1' } });
    let index = 0;
    let playing = false;
    let speed = 1;
    const progress = h('input', { type: 'range', min: '0', max: String(Math.max(0, events.length - 1)), value: '0', style: { flex: '1' } });
    const playBtn = U.btn('播放', { size: 'sm', kind: 'primary', disabled: !events.length, onClick: () => {
      if (playing) { TC.poll.clear('team:replay'); playing = false; playBtn.textContent = '播放'; return; }
      playBtn.textContent = '暂停';
      playing = true;
      TC.poll.set('team:replay', () => { if (index >= events.length - 1) { TC.poll.clear('team:replay'); playing = false; playBtn.textContent = '播放'; return; } index += 1; show(index); }, 900 / speed);
    } });
    function show(i) {
      index = Math.max(0, Math.min(events.length - 1, i));
      progress.value = String(index);
      timeline.querySelectorAll('button').forEach((node, n) => node.classList.toggle('active', n === index));
      const ev = events[index] || {};
      detail.textContent = JSON.stringify({ type: ev.type || ev.kind, at: ev.at || ev.ts || ev.time, text: ev.text || ev.message || '', data: ev.data || ev }, null, 2);
    }
    let filter = 'all';
    const applyFilter = () => {
      timeline.querySelectorAll('button').forEach(btn => {
        const type = String(btn.dataset.type || '').toLowerCase();
        const match = filter === 'all' || (filter === 'error' && (type.includes('error') || type.includes('fail'))) || (filter === 'task' && type.includes('task')) || (filter === 'goal' && type.includes('goal'));
        btn.hidden = !match;
      });
    };
    events.forEach((ev, i) => timeline.appendChild(h('button', { type: 'button', class: 'command-item', 'data-type': ev.type || ev.kind || '', onClick: () => show(i) },
      h('span', { class: 'mono faint' }, ev.at || ev.ts ? U.fmtTime(ev.at || ev.ts) : String(i + 1)),
      h('span', null, ' ' + (ev.type || ev.kind || 'event')))));
    if (!events.length) body.appendChild(h('p', { class: 'small muted' }, '本次运行暂无事件，回放不可用' + (reason ? '（' + reason + '）' : '')));
    else {
      if (derived) body.appendChild(h('p', { class: 'small warn' }, 'derived：events 缺失，用 messages 合成（' + reason + '）'));
      const matchEv = (ev, value) => {
        const type = String(ev.type || ev.kind || '').toLowerCase();
        return value === 'all' || (value === 'error' && (type.includes('error') || type.includes('fail'))) || (value === 'task' && type.includes('task')) || (value === 'goal' && type.includes('goal'));
      };
      body.appendChild(h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } }, [['all', '全部'], ['error', '错误'], ['task', '任务状态'], ['goal', '目标']].map(([value, label]) =>
        U.btn(label + ' ' + events.filter(ev => matchEv(ev, value)).length, { size: 'sm', onClick: () => { filter = value; applyFilter(); } }))));
      body.appendChild(h('div', { class: 'row', style: { alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' } }, timeline, detail));
    }
    const speedSelect = U.select({ value: '1', onChange: e => { speed = Number(e.target.value); if (playing) { TC.poll.clear('team:replay'); TC.poll.set('team:replay', () => { if (index >= events.length - 1) { TC.poll.clear('team:replay'); playing = false; playBtn.textContent = '播放'; return; } index += 1; show(index); }, 900 / speed); } } }, [{ value: '1', label: '1x' }, { value: '2', label: '2x' }, { value: '4', label: '4x' }]);
    body.appendChild(h('div', { class: 'row', style: { alignItems: 'center', gap: '8px' } },
      U.btn('跳到首', { size: 'sm', onClick: () => show(0) }), U.btn('跳到末', { size: 'sm', onClick: () => show(events.length - 1) }),
      playBtn, speedSelect, progress));
    progress.addEventListener('input', () => show(Number(progress.value)));
    const dlg = U.dialog({ title: '运行回放 · ' + (runId || '—'), subtitle: '只读；不触发任何写操作', size: 'wide', content: body,
      actions: [{ label: '关闭', kind: 'ghost', onClick: () => { TC.poll.clear('team:replay'); playing = false; dlg.close(); } }] });
    show(0);
    applyFilter();
  }

  function runsTab(app, team, sub) {
    // Replay is read-only: it only calls runs.events/messages and never writes.
    const snapshot = app.snapshot();
    const runs = M.runsForTeam(snapshot, team.id).slice().sort((a, b) => M.timeValue(b.startedAt) - M.timeValue(a.startedAt));
    const currentKey = snapshot.project.key;
    const otherRuns = runs.filter(run => (run.projectKey || run.projectKey) !== currentKey);
    const wrap = h('div', { class: 'stack' });
    wrap.appendChild(h('div', { class: 'section-head' },
      h('h2', null, '运行记录 (' + runs.length + ')'),
      h('span', { class: 'faint small' }, '按 projectKey 隔离：同一团队可在不同项目各跑一次'),
      otherRuns.length ? U.badge('其他项目 ' + otherRuns.length + ' 次运行', 'info', { title: '切换项目后列表随之变化；不跨项目合并数值' }) : null,
      h('span', { class: 'spacer' }),
      runs.length ? U.btn('回放', { size: 'sm', icon: 'play', onClick: () => openReplay(app, runs[0]) }) : null,
      team.state === 'archived'
        ? U.badge('已归档：不可拉起', 'muted')
        : U.btn('拉起团队', { kind: 'primary', icon: 'play', onClick: () => A.launchWizard(app, team) })
    ));
    if (!runs.length) {
      wrap.appendChild(U.emptyState({
        icon: 'play', title: '还没有运行记录',
        desc: '拉起团队会创建一条 Run（默认 staged），批准后进入模拟启动。运行记录会冻结项目、角色快照与会话。',
        actions: [U.btn('拉起团队', { kind: 'primary', icon: 'play', onClick: () => A.launchWizard(app, team) })]
      }));
      return wrap;
    }
    const selectedId = app.ui.selectedRunId && runs.some(r => r.runId === app.ui.selectedRunId)
      ? app.ui.selectedRunId
      : (runs.find(r => (r.projectKey || r.projectKey) === currentKey) || runs[0]).runId;
    const selectedRun = runs.find(run => run.runId === selectedId) || runs[0];
    // 视图由路由子段决定（#/teams/<id>/runs[/timeline]），避免只改内存状态导致不重渲染
    const runsView = sub === 'timeline' ? 'timeline' : (app.ui.runsView || 'detail');
    wrap.appendChild(h('div', { class: 'row', style: { marginBottom: '10px' } },
      h('div', { class: 'segmented', role: 'group', 'aria-label': '运行视图' },
        h('button', { type: 'button', 'aria-pressed': runsView === 'detail' ? 'true' : 'false', onClick: () => { app.ui.runsView = 'detail'; A.nav(app, A.teamPath(team.id, 'runs')); } }, '运行详情'),
        h('button', { type: 'button', 'aria-pressed': runsView === 'timeline' ? 'true' : 'false', onClick: () => { app.ui.runsView = 'timeline'; A.nav(app, A.teamPath(team.id, 'runs') + '/timeline'); } }, '任务时间线'),
        h('button', { type: 'button', 'aria-pressed': 'false', onClick: () => openReplay(app, selectedRun) }, '回放'),
        h('button', { type: 'button', 'aria-pressed': 'false', action: 'ui.openConsole', onClick: () => A.nav(app, A.teamPath(team.id, 'board')) }, 'DAG 视图')
      ),
      h('span', { class: 'small faint' }, '时间线时间来自事件流（derived）；缺失显示 —')
    ));
    if (runsView === 'timeline') {
      wrap.appendChild(TC.views.collab.timeline(app, team, selectedRun));
      return wrap;
    }
    const list = h('div', { class: 'stack' });
    const ordered = runs.slice().sort((a, b) => {
      const ac = (a.projectKey || a.projectKey) === currentKey ? 0 : 1;
      const bc = (b.projectKey || b.projectKey) === currentKey ? 0 : 1;
      return ac - bc || M.timeValue(b.startedAt) - M.timeValue(a.startedAt);
    });
    let lastProject = null;
    ordered.forEach(run => {
      const key = run.projectKey || run.projectKey;
      const current = key === currentKey;
      if (key !== lastProject) {
        lastProject = key;
        list.appendChild(h('div', { class: 'project-run-group' },
          h('span', { class: 'field-label' }, '项目 ' + key),
          current ? U.badge('当前项目', 'accent') : U.badge('其他项目', 'info'),
          h('span', { class: 'small faint mono' }, run.projectRoot || run.projectRoot)
        ));
      }
      list.appendChild(h('button', {
        type: 'button',
        class: 'role-list button-like',
        style: {
          display: 'block', width: '100%', textAlign: 'left', border: '1px solid ' + (run.runId === selectedId ? 'var(--accent)' : 'var(--border)'),
          background: run.runId === selectedId ? 'var(--accent-weak)' : 'var(--surface)', borderRadius: 'var(--radius)',
          padding: '10px 12px', cursor: 'pointer', color: 'inherit', font: 'inherit'
        },
        'aria-pressed': run.runId === selectedId ? 'true' : 'false',
        onClick: () => { app.ui.selectedRunId = run.runId; app.render(); }
      },
        h('div', { class: 'row' },
          runBadge(run),
          h('code', { class: 'mono small' }, run.runId),
          current ? U.badge('当前项目', 'accent') : null,
          h('span', { class: 'spacer' }),
          h('span', { class: 'small muted' }, U.relTime(run.startedAt))
        ),
        h('div', { class: 'small muted mono', style: { marginTop: '4px' } }, run.projectRoot || run.projectRoot),
        h('div', { class: 'small faint', style: { marginTop: '2px' } }, (run.members || []).length + ' 个成员快照 · ' + (run.tasks || []).length + ' 个任务引用')
      ));
    });
    wrap.appendChild(h('div', { class: 'grid-2' }, h('div', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', null, '全部运行')), h('div', { class: 'panel-body stack' }, list)), h('div', null, runDetail(app, team, runs.find(r => r.runId === selectedId)))));
    return wrap;
  }

  // ---------------------------------------------------------------- settings
  function settingsTab(app, team) {
    const snapshot = app.snapshot();
    const defaults = team.defaults || {};
    const rp = defaults.reviewPolicy || {};
    const gates = team.gates || {};
    const budget = team.budget || {};
    const nameInput = U.input({ value: team.displayName, maxlength: '64' });
    const descInput = U.input({ value: team.description });
    const goalInput = U.textarea({ rows: '3', value: team.goal });
    const tagsInput = U.input({ value: (team.tags || []).join(', ') });
    const hintInput = U.input({ value: defaults.projectHint || '', placeholder: 'D:\\Projects（仅提示）' });
    const maxInput = U.input({ type: 'number', min: '1', max: String(M.LIMITS.maxMembers), value: String(defaults.maxMembers || 8) });
    const approval = h('input', { type: 'checkbox', checked: defaults.requireApproval === true });
    const modelSelect = U.select({}, A.defaultRouteOptions(defaults.model || null));
    const rpInputs = {};
    [['requirementsMinRounds', '需求最小轮次'], ['requirementsMaxRounds', '需求最大轮次'], ['codeMaxRounds', '代码评审最大轮次'], ['maxRepairAttempts', '最大返工次数']].forEach(([key, label]) => {
      rpInputs[key] = U.input({ type: 'number', min: '1', max: '20', value: rp[key] == null ? '' : String(rp[key]) });
    });
    const roleNames = Array.from(new Set((team.members || []).map(m => m.roleName).filter(Boolean)));
    const reviewers = h('select', { class: 'select', multiple: true, size: String(Math.min(4, Math.max(2, roleNames.length))), 'aria-label': '必需评审角色' },
      roleNames.map(name => h('option', { value: name, selected: (rp.requiredReviewers || []).includes(name) }, name)));
    const errorBox = h('div', { class: 'callout callout-danger', style: { display: 'none' }, role: 'alert' });
    const form = h('div', { class: 'stack' });
    form.appendChild(errorBox);

    function showErrors(errors) {
      const list = Object.keys(errors).map(k => errors[k]);
      if (!list.length) { errorBox.style.display = 'none'; errorBox.textContent = ''; return; }
      errorBox.style.display = '';
      errorBox.textContent = '';
      errorBox.appendChild(h('strong', null, '保存失败：'));
      errorBox.appendChild(h('ul', null, list.map(msg => h('li', null, msg))));
    }

    form.appendChild(h('div', { class: 'form-grid' },
      U.field({ label: '团队名', required: true, control: nameInput, hint: '只改 displayName，id 不变' }),
      U.field({ label: '标签', control: tagsInput, hint: '逗号分隔，最多 16 个' })
    ));
    form.appendChild(U.field({ label: '描述', control: descInput }));
    form.appendChild(U.field({ label: '目标', control: goalInput }));
    form.appendChild(h('div', { class: 'form-grid' },
      U.field({ label: '项目提示', control: hintInput, hint: '仅提示，不参与任何 join；拉起时单独选择项目根目录' }),
      U.field({ label: '成员上限', control: maxInput, hint: '1–32；不能低于当前成员数' })
    ));
    form.appendChild(h('div', { class: 'form-grid' },
      U.field({ label: '默认模型', control: modelSelect }),
      U.field({ label: '先审后跑', control: h('label', { class: 'switch' }, approval, h('span', null, '拉起时创建 staged 运行')) })
    ));
    form.appendChild(h('div', { class: 'field' },
      h('span', { class: 'field-label' }, '质量闸轮次'),
      h('div', { class: 'form-grid' },
        Object.keys(rpInputs).map(key => U.field({ label: key, control: rpInputs[key] }))
      ),
      h('span', { class: 'field-hint' }, '默认 1/4/3/2（与 02 §9.3 一致）；需求最大轮次不能小于最小轮次。')
    ));
    form.appendChild(U.field({ label: '必需评审角色', control: reviewers, hint: '只能从当前成员的 roleName 中选择（02 §9.3）' }));

    const saveBtn = U.btn('保存设置', { kind: 'primary', icon: 'check', action: 'teams.update', onClick: async (event) => {
      const button = event.currentTarget;
      const route = A.readRouteFromSelect(modelSelect.value, (defaults.model || {}).reasoningEffort);
      const patch = {
        displayName: nameInput.value,
        description: descInput.value,
        goal: goalInput.value,
        tags: tagsInput.value.split(/[,，]/).map(s => s.trim()).filter(Boolean),
        defaults: {
          model: route,
          projectHint: hintInput.value.trim(),
          maxMembers: Number(maxInput.value),
          requireApproval: approval.checked,
          reviewPolicy: {
            requirementsMinRounds: Number(rpInputs.requirementsMinRounds.value),
            requirementsMaxRounds: Number(rpInputs.requirementsMaxRounds.value),
            codeMaxRounds: Number(rpInputs.codeMaxRounds.value),
            maxRepairAttempts: Number(rpInputs.maxRepairAttempts.value),
            requiredReviewers: Array.from(reviewers.selectedOptions).map(o => o.value)
          }
        }
      };
      const errors = M.validateTeamDraft(patch, app.snapshot(), team);
      if (M.hasErrors(errors)) { showErrors(errors); return; }
      await U.withBusy(button, async () => {
        try {
          await app.host.teams.update(team.id, patch, team.revision);
          U.toast('团队设置已保存', { tone: 'ok' });
          app.render();
        } catch (err) {
          U.hostErrorToast(err);
          if (err.details && err.details.errors) showErrors(err.details.errors);
        }
      });
    } });

    form.appendChild(h('div', { class: 'row' }, saveBtn,
      U.btn('保存为模板', { icon: 'copy', onClick: () => saveAsTemplate(app, team) }),
      U.btn('放弃修改', { onClick: () => app.render() }),
      h('span', { class: 'small faint' }, 'revision ' + team.revision + ' · 保存成功后 revision +1')));

    const danger = h('div', { class: 'panel', style: { borderColor: 'var(--danger-border)' } },
      h('div', { class: 'panel-head' }, h('h2', null, '危险操作')),
      h('div', { class: 'panel-body stack' },
        h('p', { class: 'small muted' }, '归档是软删除（保留运行记录）；删除只对已归档团队开放（清理归档），会连同运行记录一起删除。'),
        h('div', { class: 'row' },
          team.state === 'archived'
            ? U.btn('恢复为启用', { icon: 'refresh', action: 'teams.update', onClick: () => A.unarchiveTeam(app, team) })
            : U.btn('归档团队', { icon: 'stop', action: 'teams.archive', onClick: () => A.archiveTeam(app, team) }),
          U.btn('删除团队（清理归档）', { kind: 'danger', icon: 'trash', action: 'teams.remove', disabled: team.state !== 'archived', onClick: () => A.removeTeam(app, team) })
        )
      )
    );

    return h('div', { class: 'stack' },
      TC.views.builder.modifyPanel(app, team),
      h('div', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', null, '团队设置')), h('div', { class: 'panel-body' }, form)),
      contextPanel(app, team),
      memoryPanel(app, team),
      danger
    );
  }

  function contextPanel(app, team) {
    const body = h('div', { class: 'panel-body' }, h('p', { class: 'small faint' }, '读取 context.summary…'));
    const panel = h('div', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', null, '上下文与注入'), h('span', { class: 'spacer' }), h('span', { class: 'small faint' }, '来源 Host context.summary')), body);
    (async () => {
      try {
        if (!app.host.context || typeof app.host.context.summary !== 'function') throw new Error('context.summary 未接通');
        const ctx = await app.host.context.summary({ teamId: team.id });
        body.textContent = '';
        if (ctx && (ctx.unknown || ctx.unsupported)) {
          body.appendChild(h('p', { class: 'small muted' }, '不可用 · ' + (ctx.reason || 'unknown')));
          return;
        }
        body.appendChild(h('dl', { class: 'kv' },
          h('dt', null, '项目根'), h('dd', { class: 'mono' }, ctx.projectRoot || '—'),
          h('dt', null, '项目提示'), h('dd', null, ctx.projectHint || '—'),
          h('dt', null, '注入段'), h('dd', null, String((ctx.injectedSections || []).length)),
          h('dt', null, '项目记忆'), h('dd', null, String(ctx.memory && ctx.memory.project != null ? ctx.memory.project : '—')),
          h('dt', null, '成员记忆'), h('dd', null, String(ctx.memory && ctx.memory.members != null ? ctx.memory.members : '—'))));
        (ctx.injectedSections || []).forEach(sec => body.appendChild(h('p', { class: 'small faint' }, (sec.order ?? '—') + ' · ' + (sec.name || '—') + ' · ' + (sec.chars ?? '—') + ' 字 · ' + (sec.preview || ''))));
      } catch (err) {
        body.textContent = '';
        body.appendChild(h('p', { class: 'small muted' }, '不可用 · ' + (err.message || err.code || 'context.summary 未接通')));
      }
    })();
    return panel;
  }

  function saveAsTemplate(app, team) {
    const name = U.input({ value: team.displayName + ' 模板' });
    const desc = U.input({ value: team.description || '' });
    const err = h('p', { class: 'small', style: { color: 'var(--danger)' } });
    const dlg = U.dialog({
      title: '保存为模板',
      subtitle: '保存团队定义快照（成员/角色/设置），不含运行记录。',
      content: h('div', { class: 'stack' }, U.field({ label: '模板名称', control: name }), U.field({ label: '描述', control: desc }), err),
      actions: [
        { label: '取消', kind: 'ghost', onClick: () => dlg.close() },
        { label: '保存', kind: 'primary', onClick: async () => {
          try {
            if (!app.host.templates || typeof app.host.templates.save !== 'function') throw new Error('templates.save 未接通');
            await app.host.templates.save({ teamId: team.id, name: name.value.trim(), description: desc.value.trim() });
            U.toast('已保存为模板', { tone: 'ok' });
            dlg.close();
          } catch (e) { err.textContent = (e.code || 'tc/validation') + ' ' + (e.message || '保存失败'); }
        } }
      ]
    });
  }

  function memoryPanel(app, team) {
    const state = app.ui.memory || (app.ui.memory = { scope: 'team', query: '', page: 0 });
    const body = h('div', { class: 'panel-body stack' });
    const panel = h('div', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', null, '记忆治理'), h('span', { class: 'spacer' }), h('span', { class: 'small faint' }, 'memory.list / delete / export')), body);
    const search = U.input({ placeholder: '搜索记忆…', value: state.query, onInput: event => { state.query = event.target.value; state.page = 0; load(); } });
    async function load() {
      body.textContent = '';
      body.appendChild(h('div', { class: 'row' }, U.select({ value: state.scope, onChange: event => { state.scope = event.target.value; state.page = 0; load(); } }, [{ value: 'team', label: '团队' }, { value: 'member', label: '成员' }, { value: 'project', label: '项目' }]), search,
        U.btn('导出 Markdown', { size: 'sm', onClick: async () => { try { const res = await app.host.memory.export({ scope: state.scope }); const text = res && (res.markdown || res.content || ''); U.download('memory-' + state.scope + '.md', text); } catch (e) { U.hostErrorToast(e); } } })));
      const listBox = h('div', { class: 'stack' }, h('p', { class: 'small faint' }, '读取 memory.list…'));
      body.appendChild(listBox);
      try {
        if (!app.host.memory || typeof app.host.memory.list !== 'function') throw new Error('memory 未接通');
        const res = await app.host.memory.list({ scope: state.scope, query: state.query || undefined, offset: state.page * 20, limit: 20 });
        listBox.textContent = '';
        if (res && res.unsupported) { listBox.appendChild(h('div', { class: 'notice notice-warn' }, '记忆未接通：' + (res.reason || 'unsupported'))); return; }
        const items = (res && res.items) || [];
        if (!items.length) { listBox.appendChild(h('p', { class: 'small muted' }, '暂无记忆条目（scope=' + state.scope + '）。')); return; }
        items.forEach(item => listBox.appendChild(h('div', { class: 'row small' }, h('span', { class: 'mono faint' }, item.at ? U.fmtTime(item.at) : item.createdAt ? U.fmtTime(item.createdAt) : '—'), h('span', { class: 'mono' }, item.kind || '—'), h('span', { class: 'grow' }, item.text || item.summary || '—'), h('span', { class: 'faint' }, item.source || '—'),
          U.btn('删除', { size: 'sm', onClick: async () => {
            const ok = await U.confirmDialog({ title: '删除记忆', message: '删除后审计仍保留记录；确定删除该条？', confirmLabel: '删除', danger: true });
            if (!ok) return;
            try { await app.host.memory.delete({ scope: state.scope, id: item.id }); U.toast('已删除（审计保留）', { tone: 'ok' }); load(); } catch (e) { U.hostErrorToast(e); }
          } }))));
        const total = (res && res.total) || items.length;
        body.appendChild(h('div', { class: 'row' }, U.btn('上一页', { size: 'sm', disabled: state.page === 0, onClick: () => { state.page = Math.max(0, state.page - 1); load(); } }), h('span', { class: 'small faint' }, '第 ' + (state.page + 1) + ' 页 · ' + total + ' 条'), U.btn('下一页', { size: 'sm', disabled: items.length < 20, onClick: () => { state.page += 1; load(); } })));
      } catch (err) { listBox.textContent = ''; listBox.appendChild(h('p', { class: 'small muted' }, '记忆不可用 · ' + (err.message || err.code || 'unsupported'))); }
    }
    load();
    return panel;
  }

  function projectsTab(app, team) {
    const runs = M.runsForTeam(app.snapshot(), team.id)
    const byKey = new Map()
    runs.forEach(run => {
      const key = run.projectKey || 'default'
      const prev = byKey.get(key) || { key, root: run.projectRoot || key, count: 0, last: null, states: {} }
      prev.count += 1
      prev.states[run.state] = (prev.states[run.state] || 0) + 1
      if (!prev.last || M.timeValue(run.startedAt) > M.timeValue(prev.last.startedAt)) prev.last = run
      byKey.set(key, prev)
    })
    const projects = [...byKey.values()].sort((a, b) => M.timeValue(b.last && b.last.startedAt) - M.timeValue(a.last && a.last.startedAt))
    return h('div', { class: 'stack' },
      h('div', { class: 'callout callout-accent small' }, '团队定义跨项目复用；Run 按 projectKey 隔离。项目筛选只影响运行/看板/协作，团队列表始终展示全部团队。'),
      projects.length
        ? h('div', { class: 'panel panel-pad' }, h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
          h('thead', null, h('tr', null, h('th', null, 'projectKey'), h('th', null, '项目根'), h('th', null, 'Run 数'), h('th', null, '最近运行'), h('th', null, '操作'))),
          h('tbody', null, projects.map(project => h('tr', null,
            h('td', null, h('code', { class: 'mono' }, project.key)),
            h('td', null, project.root),
            h('td', null, String(project.count)),
            h('td', null, project.last ? U.relTime(project.last.startedAt) + ' · ' + project.last.state : '—'),
            h('td', null, U.btn('在此项目拉起', { size: 'sm', icon: 'play', action: 'runs.launch', onClick: () => A.launchWizard(app, team, project.root) }))))))))
        : U.emptyState({ icon: 'play', title: '该团队还没有项目运行记录', desc: '团队可跨项目复用；在某个项目根目录拉起后会出现在这里。' }))
  }

  // ---------------------------------------------------------------- page
  function render(app, teamId, tab, sub) {
    const oldPanel = document.querySelector('[role="tabpanel"]');
    const oldTab = app.__tcLastTab;
    if (oldPanel && oldTab) {
      app.__tcTabScroll = app.__tcTabScroll || {};
      app.__tcTabScroll[oldTab] = oldPanel.scrollTop || 0;
    }
    const snapshot = app.snapshot();
    const team = M.findTeam(snapshot, teamId);
    if (!team) {
      return h('div', { class: 'stack' },
        h('div', { class: 'error-box' },
          h('h3', null, '团队不存在'),
          h('p', null, '可能已被删除，或链接里的 id 不正确：', h('code', { class: 'mono' }, teamId)),
          h('div', { class: 'row', style: { marginTop: '10px' } }, U.btn('返回团队列表', { kind: 'primary', onClick: () => A.nav(app, '#/teams') }))
        )
      );
    }
    const active = TABS.some(t => t.id === tab) ? tab : 'overview';
    const runs = M.runsForTeam(snapshot, team.id);
    const boardRun = M.latestRunForTeam(snapshot, team.id, snapshot.project.key) || runs[0] || null;
    const page = h('div');
    page.appendChild(header(app, team));
    page.appendChild(U.tabs({
      label: '团队详情页签',
      active: active,
      items: TABS.map(t => {
        let count = null;
        if (t.id === 'members') count = (team.members || []).length;
        else if (t.id === 'runs') count = runs.length;
        else if ((t.id === 'messages' || t.id === 'chat') && boardRun) count = (boardRun.messages || []).length;
        else if (t.id === 'board' && boardRun && boardRun.tasks) count = boardRun.tasks.length;
        return { id: t.id, label: t.label, count: count };
      }),
      onChange: async id => {
        const openForm = app.ui.expandedMemberId ? document.getElementById('member-editor-' + app.ui.expandedMemberId) : null;
        if (openForm && openForm.dataset.dirty === '1') {
          const ok = await U.confirmDialog({ title: '放弃未保存的修改？', message: '成员编辑尚未保存，切换页签会丢失修改。', confirmLabel: '放弃并切换', danger: true });
          if (!ok) return;
          app.ui.expandedMemberId = null;
        }
        A.nav(app, A.teamPath(team.id, id));
      }
    }));
    const panel = h('div', { role: 'tabpanel', id: 'panel-' + active, 'aria-labelledby': 'tab-' + active, tabindex: '0' });
    if (active === 'members') panel.appendChild(membersTab(app, team));
    else if (active === 'messages') panel.appendChild(TC.views.collab.renderMessages(app, team.id));
    else if (active === 'chat') panel.appendChild(TC.views.collab.renderChat(app, team.id));
    else if (active === 'runs') panel.appendChild(runsTab(app, team, sub));
    else if (active === 'board') panel.appendChild(TC.views.board.render(app, team.id));
    else if (active === 'roles') panel.appendChild(h('div', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', null, '角色定义')), h('div', { class: 'panel-body stack' }, Array.from(new Set((team.members || []).map(m => m.roleId))).map(id => { const r = M.findRole(snapshot, id); return h('p', { class: 'small' }, r ? r.displayName + ' · ' + (r.roleName || '') : '角色缺失 ' + id); }))));
    else if (active === 'templates') panel.appendChild(h('div', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', null, '模板')), h('div', { class: 'panel-body stack' }, h('p', { class: 'small muted' }, '从模板创建团队或把当前团队保存为模板。'), h('div', { class: 'row' }, U.btn('模板库', { size: 'sm', onClick: () => A.nav(app, '#/teams') }), U.btn('保存为模板', { size: 'sm', onClick: () => saveAsTemplate(app, team) })))));
    else if (active === 'projects') panel.appendChild(projectsTab(app, team));
    else if (active === 'settings') panel.appendChild(settingsTab(app, team));
    else panel.appendChild(overview(app, team));
    page.appendChild(panel);
    page.appendChild(h('footer', { class: 'page-foot small faint' },
      '来源：Host snapshot / run.events / roles.json · 契约：02-data-model（' + active + '）· 已知缺口：质量闸/成本/收件箱未接通时显示 — 或未配置。'));
    app.__tcLastTab = active;
    app.__tcTabScroll = app.__tcTabScroll || {};
    const restore = app.__tcTabScroll[active] || 0;
    requestAnimationFrame(() => { panel.scrollTop = restore; });
    return page;
  }

  TC.views = TC.views || {};
  TC.views.team = { render, profileForm, openReplay };

  function hydrateMemberLive(app) {
    if (!app.liveAgents) return;
    app.liveAgents().then(res => {
      const items = (res && (res.items || res.agents)) || [];
      if (!items.length) return;
      document.querySelectorAll('[data-live-member]').forEach(node => {
        const id = node.getAttribute('data-live-member');
        const item = items.find(a => a.memberId === id);
        if (!item) return;
        const slot = node.querySelector('.member-live');
        if (slot) slot.textContent = (slot.textContent.split(' · ')[0]) + ' · ' + (item.status || '') + (item.lastActivityAt ? ' · ' + U.relTime(item.lastActivityAt) : '');
        node.title = 'session ' + (item.sessionId || '—') + ' · ' + (item.activitySource || '') + (item.needsAttention ? ' · 需关注：' + (item.attentionReason || '') : '');
        if (item.status === 'running' && !node.querySelector('.live-dot')) node.insertBefore(h('i', { class: 'status-dot ok pulse live-dot' }), node.firstChild);
      });
    }).catch(() => {});
  }

  TC.views.chat = {
    render(app, teamId, memberId, projectKey) {
      const snapshot = app.snapshot();
      const teams = snapshot.teams || [];
      const selectedTeam = teams.find(t => t.id === teamId) || teams[0];
      const members = selectedTeam ? (selectedTeam.members || []) : [];
      const selected = members.find(m => m.id === memberId) || members[0];
      const treeBox = h('div', { class: 'stack', style: { padding: '8px' } });
      const search = U.input({ placeholder: '搜索成员/团队/项目…', value: app.ui.chatQuery || '', onInput: event => { app.ui.chatQuery = event.target.value; drawTree(); } });
      const left = h('aside', { class: 'chat-tree panel' },
        h('div', { class: 'panel-head' }, h('h2', null, '对话'), h('span', { class: 'spacer' }), projectKey ? U.btn('返回项目', { size: 'sm', onClick: () => A.nav(app, '#/projects/' + projectKey) }) : null),
        h('div', { class: 'stack', style: { padding: '8px' } }, search, treeBox)
      );
      const renderTeam = team => h('details', { open: team.id === selectedTeam?.id },
        h('summary', { class: 'small' }, (team.displayName || team.name || '团队') + ' · ' + ((team.members || []).length) + ' 人'),
        (team.members || []).map(member => h('button', { type: 'button', class: 'chat-tree-item' + (selected && member.id === selected.id ? ' active' : ''), 'data-live-member': member.id, onClick: () => A.nav(app, projectKey ? '#/projects/' + projectKey + '/sessions/' + member.id : '#/chat/' + team.id + '/' + member.id) },
          U.avatar(member.displayName, { seed: member.id, size: 20 }), h('span', null, member.displayName), h('span', { class: 'member-live small faint' }, member.roleName || ''))));
      function drawTree(treeData) {
        const q = String(app.ui.chatQuery || '').toLowerCase();
        treeBox.textContent = '';
        const projects = (treeData && treeData.projects) || null;
        if (projects) {
          projects.forEach(project => treeBox.appendChild(h('div', { class: 'small muted' }, '项目 · ' + (project.projectRoot || project.name || '—'))));
          projects.forEach(project => (project.teams || []).forEach(team => { if (!q || (team.displayName || '').toLowerCase().includes(q) || (team.members || []).some(m => ((m.displayName || '') + (m.roleName || '')).toLowerCase().includes(q))) treeBox.appendChild(renderTeam(team)); }));
          const un = treeData.unassigned || [];
          if (un.length) { treeBox.appendChild(h('div', { class: 'small muted' }, '未分配')); un.forEach(team => treeBox.appendChild(renderTeam(team))); }
        } else {
          treeBox.appendChild(h('div', { class: 'small muted' }, '项目 · ' + (snapshot.project && snapshot.project.path || '—')));
          const listTeams = projectKey ? (selectedTeam ? [selectedTeam] : []) : teams;
          listTeams.forEach(team => { if (!q || (team.displayName || '').toLowerCase().includes(q) || (team.members || []).some(m => ((m.displayName || '') + (m.roleName || '')).toLowerCase().includes(q))) treeBox.appendChild(renderTeam(team)); });
        }
        if (!treeBox.children.length) treeBox.appendChild(h('p', { class: 'small faint' }, '没有匹配；试试清空搜索或先建团队。'));
      }
      drawTree();
      hydrateMemberLive(app);
      if (!projectKey && app.host.tree && typeof app.host.tree.list === 'function') {
        app.host.tree.list({}).then(treeData => { drawTree(treeData); hydrateMemberLive(app); }).catch(() => {});
      }
      const body = h('div', { class: 'chat-main panel' });
      const rightBody = h('div', { class: 'panel-body small faint' }, '读取信息…');
      const right = h('aside', { class: 'chat-info panel' }, h('div', { class: 'panel-head' }, h('h2', null, '信息')), rightBody);
      if (selected) {
        (async () => {
          try {
            const latest = (M.runsForTeam(snapshot, selectedTeam.id) || [])[0];
            const task = latest && (latest.tasks || []).find(t => t.assigneeMemberId === selected.id);
            let memCount = '—';
            try { if (app.host.memory) { const m = await app.host.memory.list({ scope: 'member', memberId: selected.id, limit: 1 }); memCount = m && m.total != null ? m.total : ((m && m.items || []).length); } } catch (e) { memCount = '—'; }
            let audit = [];
            try { if (app.host.members && app.host.members.get) { const d = await app.host.members.get({ teamId: selectedTeam.id, memberId: selected.id }); audit = (d && d.audit) || []; } } catch (e) { audit = []; }
            rightBody.textContent = '';
            rightBody.appendChild(h('dl', { class: 'kv' },
              h('dt', null, '当前任务'), h('dd', null, task ? (task.title || task.id) : '—'),
              h('dt', null, '最近运行'), h('dd', null, latest ? latest.runId + ' · ' + (latest.state || '—') : '—'),
              h('dt', null, '记忆'), h('dd', null, String(memCount)),
              h('dt', null, '审计'), h('dd', null, audit.length ? audit.slice(0, 3).map(a => a.summary || a.action || a.field || '—').join('；') : '—')));
          } catch (err) { rightBody.textContent = '信息不可用 · ' + (err.message || err.code || 'unknown'); }
        })();
      }
      if (!selected) {
        body.appendChild(h('div', { class: 'panel-body' }, U.emptyState({ icon: 'users', title: '选择成员开始会话', desc: '左侧树按项目→团队→成员展开。' })));
      } else {
        const messages = h('div', { class: 'chat-messages stack' }, h('p', { class: 'small faint' }, '读取会话…'));
        const input = U.textarea({ rows: '2', placeholder: 'Enter 发送，Shift+Enter 换行；@ 提及， # 引用任务' });
        const status = h('p', { class: 'small faint' }, '');
        const sessionLine = h('span', { class: 'mono small faint' }, '读取 session…');
        const send = U.btn('发送', { type: 'button', kind: 'primary', onClick: async () => {
          const text = input.value.trim(); if (!text) return;
          const bubble = h('div', { class: 'chat-bubble' }, h('b', null, '我'), h('p', null, text));
          messages.appendChild(bubble); input.value = ''; status.textContent = '发送中…';
          try {
            if (!app.host.members || typeof app.host.members.chat !== 'function') throw new Error('members.chat 未接通');
            const res = await app.host.members.chat({ teamId: selectedTeam.id, memberId: selected.id, text, ...(projectKey ? { projectKey } : {}) });
            status.textContent = '已发送' + (res && res.sessionId ? ' · ' + res.sessionId : '');
          } catch (err) {
            status.textContent = '发送失败：' + (err.code || 'tc/error') + ' ' + (err.message || '');
            status.style.color = 'var(--danger)';
            input.value = text;
          }
        } });
        body.appendChild(h('div', { class: 'panel-head' }, U.avatar(selected.displayName, { seed: selected.id, size: 32 }), h('h2', null, selected.displayName), U.badge(selected.roleName || '成员', 'muted'), h('span', { class: 'spacer' }), sessionLine, U.btn('团队视图', { size: 'sm', onClick: () => A.nav(app, A.teamPath(selectedTeam.id, 'board')) })));
        body.appendChild(messages);
        const latestRun = (M.runsForTeam(snapshot, selectedTeam.id) || [])[0];
        const insertText = text => { input.value = (input.value ? input.value + ' ' : '') + text; input.focus(); };
        body.appendChild(h('div', { class: 'panel-body stack' }, input,
          h('div', { class: 'row' }, U.btn('@ 成员', { size: 'sm', onClick: () => insertText('@' + ((selectedTeam.members || []).find(m => m.id !== selected.id)?.displayName || '成员')) }),
            U.btn('# 任务', { size: 'sm', onClick: () => { const task = latestRun && (latestRun.tasks || [])[0]; insertText('#' + (task ? (task.id || task.title) : '任务')); } }),
            U.btn('附件', { size: 'sm', onClick: () => U.toast('附件未接通（Host 暂无上传通道）', { tone: 'warn' }) }), h('span', { class: 'spacer' }), send, status)));
        (async () => {
          try {
            if (app.host.members && app.host.members.session) {
              const ses = await app.host.members.session({ teamId: selectedTeam.id, memberId: selected.id });
              sessionLine.textContent = ses && ses.sessionId ? 'session ' + ses.sessionId + ' · ' + (ses.status || '—') : '无会话';
              if (!ses || !ses.sessionId || ses.status === 'ended') {
                const rebuild = U.btn('重建会话', { size: 'sm', onClick: async () => {
                  try {
                    if (app.host.members.rebuildSession) await app.host.members.rebuildSession({ teamId: selectedTeam.id, memberId: selected.id });
                    else await app.host.members.chat({ teamId: selectedTeam.id, memberId: selected.id, text: '（重建会话）' });
                    U.toast('已请求重建；下次发送会创建新会话', { tone: 'ok' });
                  } catch (err) { U.hostErrorToast(err); }
                } });
                body.insertBefore(h('div', { class: 'notice notice-warn row' }, h('span', null, '会话已结束，重建后上下文将重置'), h('span', { class: 'spacer' }), rebuild), body.children[1]);
              }
            }
            if (app.host.members && app.host.members.chatHistory) {
              const hist = await app.host.members.chatHistory({ teamId: selectedTeam.id, memberId: selected.id, limit: 30 });
              messages.textContent = '';
              const items = (hist && (hist.messages || hist.items)) || [];
              const renderMsg = msg => h('div', { class: 'chat-bubble' }, h('b', null, (msg.from || (msg.role === 'user' ? '我' : selected.displayName))), h('p', null, msg.text || msg.content || ''));
              if (items.length >= 30) {
                messages.appendChild(U.btn('向上加载更早', { size: 'sm', onClick: async () => {
                  try {
                    const older = await app.host.members.chatHistory({ teamId: selectedTeam.id, memberId: selected.id, before: items[0].id, limit: 30 });
                    const oldItems = (older && (older.messages || older.items)) || [];
                    if (!oldItems.length) { U.toast('没有更多了', { tone: 'warn' }); return; }
                    oldItems.slice().reverse().forEach(msg => messages.insertBefore(renderMsg(msg), messages.firstChild));
                  } catch (err) { U.hostErrorToast(err); }
                } }));
              }
              items.forEach(msg => messages.appendChild(renderMsg(msg)));
              if (!messages.children.length) messages.appendChild(h('p', { class: 'small faint' }, '暂无历史消息'));
            } else { messages.textContent = ''; messages.appendChild(h('p', { class: 'small faint' }, 'chatHistory 未接通')); }
          } catch (err) { messages.textContent = ''; messages.appendChild(h('p', { class: 'small faint' }, '会话不可用 · ' + (err.message || err.code))); }
        })();
      }
      return h('div', { class: 'chat-shell' }, left, body, right);
    }
  };
})();
