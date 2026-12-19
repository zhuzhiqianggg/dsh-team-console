/* 团队控制台 · phase-1 原型 —— L0 团队列表 + 一句话拉起 */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});
  const M = TC.model;
  const U = TC.ui;
  const A = TC.actions;
  const F = TC.fixtures;
  const h = U.h;

  const STATE_FILTERS = [
    { value: 'all', label: '全部状态' },
    { value: 'active', label: '启用中（定义）' },
    { value: 'running', label: '运行中' },
    { value: 'staged', label: '待审批' },
    { value: 'paused', label: '已暂停' },
    { value: 'not-run', label: '未运行' },
    { value: 'ended', label: '已结束' },
    { value: 'archived', label: '已归档' }
  ];
  const SORTS = [
    { value: 'updated-desc', label: '最近更新' },
    { value: 'name-asc', label: '名称 A→Z' },
    { value: 'members-desc', label: '成员数多→少' }
  ];

  function teamRunInfo(app, team) {
    const snapshot = app.snapshot();
    const allRuns = M.runsForTeam(snapshot, team.id);
    const currentKey = snapshot.project.key;
    const currentRun = M.latestRunForTeam(snapshot, team.id, currentKey);
    const anyRun = allRuns[0] || null;
    const otherRuns = allRuns.filter(r => (r.projectKey || r.projectKey) !== currentKey).length;
    if (team.state === 'archived') return { key: 'archived', run: anyRun, currentRun: currentRun, other: false, otherRuns: otherRuns };
    if (currentRun) return { key: currentRun.state, run: currentRun, currentRun: currentRun, other: false, otherRuns: otherRuns };
    if (anyRun) return { key: anyRun.state, run: anyRun, currentRun: null, other: true, otherRuns: otherRuns };
    return { key: 'not-run', run: null, currentRun: null, other: false, otherRuns: 0 };
  }

  function filterKey(app, team) {
    const info = teamRunInfo(app, team);
    if (info.key === 'archived') return 'archived';
    if (info.key === 'completed' || info.key === 'aborted' || info.key === 'failed') return 'ended';
    if (info.key === 'partial') return 'running';
    return info.key;
  }

  /** 项目筛选：按 Run.projectKey 过滤团队；@current 跟随当前项目。 */
    function filteredTeams(app) {
    const snapshot = app.snapshot();
    const ui = app.ui.list;
    const query = M.trim(ui.query).toLowerCase();
    let teams = snapshot.teams.slice();
    if (ui.state !== 'all') {
      if (ui.state === 'active') teams = teams.filter(t => t.state === 'active');
      else teams = teams.filter(t => filterKey(app, t) === ui.state);
    }
    if (query) {
      teams = teams.filter(team => {
        const haystack = [
          team.displayName, team.description, team.goal, (team.tags || []).join(' '),
          (team.members || []).map(m => m.displayName + ' ' + m.roleName).join(' ')
        ].join(' ').toLowerCase();
        return haystack.includes(query);
      });
    }
    teams.sort((a, b) => {
      if (ui.sort === 'name-asc') return a.displayName.localeCompare(b.displayName, 'zh-Hans-CN');
      if (ui.sort === 'members-desc') return b.members.length - a.members.length;
      return M.timeValue(b.updatedAt) - M.timeValue(a.updatedAt);
    });
    return teams;
  }

  function runBadge(app, team, info) {
    if (info.key === 'archived') return U.badge('已归档', 'muted', { dot: true });
    if (info.key === 'not-run') return U.badge('未运行', 'muted', { dot: true });
    const meta = M.RUN_STATE_META[info.run.state] || M.RUN_STATE_META.staged;
    return U.badge(meta.label, meta.tone, {
      dot: true,
      title: (info.other ? '其他项目最近运行：' : '当前项目最近运行：') + info.run.runId + ' · ' + info.run.projectRoot
    });
  }

  function launchButton(app, team, info, size) {
    if (team.state === 'archived') return null;
    const run = info.currentRun;
    if (!run) {
      return U.btn('拉起团队', { icon: 'play', kind: 'primary', size: size, title: '模拟：创建 Run 并启动', action: 'runs.launch', onClick: () => A.launchWizard(app, team) });
    }
    if (run.state === 'staged') {
      return U.btn('批准并启动', { icon: 'play', kind: 'primary', size: size, action: 'runs.approve', onClick: () => A.approveRun(app, run) });
    }
    if (run.state === 'running') {
      return U.btn('暂停', { icon: 'pause', size: size, action: 'runs.pause', onClick: () => A.pauseRun(app, run) });
    }
    if (run.state === 'paused' || run.state === 'partial') {
      return U.btn('恢复', { icon: 'play', size: size, action: 'runs.resume', onClick: () => A.resumeRun(app, run) });
    }
    return U.btn('再次拉起', { icon: 'play', size: size, action: 'runs.launch', onClick: () => A.launchWizard(app, team) });
  }

  function teamMenu(app, team) {
    const items = [
      { label: '重命名', icon: 'edit', action: 'teams.update', onClick: () => A.renameTeam(app, team) },
      { label: '复制团队', icon: 'copy', action: 'teams.create', onClick: () => A.duplicateTeam(app, team) }
    ];
    if (team.state === 'archived') {
      items.push({ label: '恢复为启用', icon: 'refresh', action: 'teams.update', onClick: () => A.unarchiveTeam(app, team) });
      items.push({ label: '删除（清理归档）', icon: 'trash', danger: true, action: 'teams.remove', onClick: () => A.removeTeam(app, team) });
    } else {
      items.push({ label: '归档', icon: 'stop', action: 'teams.archive', onClick: () => A.archiveTeam(app, team) });
    }
    items.push({ label: '打开详情', icon: 'external', action: 'ui.openConsole', onClick: () => A.nav(app, A.teamPath(team.id)) });
    return U.detailsMenu('团队「' + team.displayName + '」更多操作', items);
  }

  function projectSummary(app, team) {
    const runs = M.runsForTeam(app.snapshot(), team.id)
    const byKey = new Map()
    runs.forEach(run => {
      const key = run.projectKey || 'default'
      const prev = byKey.get(key) || { key, count: 0, lastAt: null, root: run.projectRoot || key }
      prev.count += 1
      if (!prev.lastAt || M.timeValue(run.startedAt) > M.timeValue(prev.lastAt)) { prev.lastAt = run.startedAt; prev.root = run.projectRoot || prev.root }
      byKey.set(key, prev)
    })
    return [...byKey.values()].sort((a, b) => M.timeValue(b.lastAt) - M.timeValue(a.lastAt))
  }

  function teamCard(app, team) {
    const info = teamRunInfo(app, team);
    const run = info.run;
    const card = h('article', { class: 'team-card' + (team.state === 'archived' ? ' is-archived' : ''), 'aria-labelledby': 'team-title-' + team.id, title: '团队 id：' + team.id + ' · revision ' + team.revision });
    const head = h('div', { class: 'team-card-head' },
      U.avatar(team.displayName, { large: true }),
      h('div', { class: 'team-card-title' },
        h('h3', { id: 'team-title-' + team.id },
          h('a', { href: A.teamPath(team.id), 'data-action': 'ui.openConsole' }, team.displayName),
      team.ext && team.ext.sample && !window.__TC_REMOTE__ ? U.badge('示例', 'warn', { title: '示例数据，可在数据与设置一键清空' }) : null,
          runBadge(app, team, info)
        ),
        h('p', { class: 'team-card-desc' }, team.description || '（无描述）')
      ),
      teamMenu(app, team)
    );
    card.appendChild(head);

    const meta = h('div', { class: 'team-card-meta' },
      h('span', null, '成员 ', h('b', null, String(team.members.length)), ' / ' + team.defaults.maxMembers),
      h('span', null, '更新于 ', U.relTime(team.updatedAt)),
      run
        ? h('span', { class: 'mono', title: (info.other ? '其他项目：' : '当前项目：') + run.projectRoot }, run.projectKey + (info.other ? ' · 其他项目' : ''))
        : h('span', null, '当前项目：', h('b', null, app.snapshot().project.title))
    );
    if (info.otherRuns > 0) meta.appendChild(U.badge('其他项目 ' + info.otherRuns + ' 次运行', 'muted', { title: '运行记录按项目隔离；当前项目是 ' + app.snapshot().project.path }));

    const chips = h('div', { class: 'team-card-members' });
    team.members.slice(0, 4).forEach(member => {
      const role = M.findRole(app.snapshot(), member.roleId);
      chips.appendChild(h('span', { class: 'member-chip' }, U.avatar(member.displayName),
        h('span', null, member.displayName + (role ? ' · ' + role.displayName : ' · 角色缺失'))
      ));
    });
    if (team.members.length > 4) chips.appendChild(h('span', { class: 'member-chip more' }, '+' + (team.members.length - 4)));
    if (!team.members.length) chips.appendChild(h('span', { class: 'faint small' }, '还没有成员'));
    card.appendChild(chips);

    const projects = projectSummary(app, team);
    if (projects.length) {
      card.appendChild(h('details', { class: 'team-card-projects' },
        h('summary', null, '在 ' + projects.length + ' 个项目运行过'),
        h('ul', null, projects.map(project => h('li', { class: 'small' },
          h('code', { class: 'mono' }, project.key), ' · ', project.root,
          h('span', { class: 'muted' }, ' · ' + project.count + ' 次 · ' + U.relTime(project.lastAt)))))))
    }

    if (run) {
      const running = run.members.filter(m => m.status === 'running').length;
      const progressBox = h('div', { class: 'team-card-run' },
        h('div', { class: 'progress-label' },
          h('span', null, '成员运行 ' + running + ' / ' + run.members.length + ' · ' + M.workspaceTitle(run.projectRoot)),
          h('span', null, U.relTime(run.startedAt))
        ),
        U.progress(run.members.length ? Math.round((running / run.members.length) * 100) : 0, '', { ariaLabel: '成员运行进度' })
      );
      card.appendChild(progressBox);
    }

    card.appendChild(meta);
    card.appendChild(h('button', { type: 'button', class: 'link-btn small faint team-project-count', 'data-team-count': team.id, onClick: () => A.nav(app, '#/projects?team=' + team.id) }, '正在接管 — 个项目'));
    if (app.host.scheduler) {
      const queue = h('div', { class: 'small faint' }, '排队检查…');
      card.appendChild(queue);
      (async () => {
        try {
          const st = await app.host.scheduler.status({});
          if (st && (st.unsupported || st.available === false)) { queue.textContent = '排队状态不可用 · ' + (st.reason || '未接通'); return; }
          const queued = st && (st.queued != null ? st.queued : (st.items || []).length);
          queue.textContent = queued ? '排队中 ' + queued + ' · 位置 ' + (st.position || '—') : '当前无排队';
        } catch (err) { queue.textContent = '排队状态不可用 · ' + (err.message || err.code || '未接通'); }
      })();
    }

    const foot = h('div', { class: 'team-card-foot' },
      h('a', { class: 'btn btn-sm', href: A.teamPath(team.id), 'data-action': 'ui.openConsole' }, '打开详情'),
      h('a', { class: 'btn btn-sm', href: A.teamPath(team.id, 'board'), 'data-action': 'ui.openConsole', title: '运行看板：任务 DAG / 指标 / 暂停归档' }, '看板'),
      h('span', { class: 'spacer' }),
      launchButton(app, team, info)
    );
    card.appendChild(foot);
    return card;
  }

  function teamTable(app, teams) {
    const table = h('table', { class: 'data' },
      h('thead', null, h('tr', null,
        h('th', { scope: 'col' }, '团队'),
        h('th', { scope: 'col' }, '状态'),
        h('th', { scope: 'col' }, '成员'),
        h('th', { scope: 'col' }, '当前项目运行'),
        h('th', { scope: 'col' }, '更新'),
        h('th', { scope: 'col' }, '操作')
      ))
    );
    const tbody = h('tbody');
    teams.forEach(team => {
      const info = teamRunInfo(app, team);
      const run = info.run;
      tbody.appendChild(h('tr', null,
        h('td', null, h('div', { class: 'table-title' },
          U.avatar(team.displayName),
          h('span', null,
            h('a', { class: 'name', href: A.teamPath(team.id), 'data-action': 'ui.openConsole' }, team.displayName),
    team.ext && team.ext.sample && !window.__TC_REMOTE__ ? U.badge('示例', 'warn') : null,
            h('span', { class: 'cell-sub' }, team.description || '（无描述）')
          )
        )),
        h('td', null, runBadge(app, team, info), team.state === 'archived' ? h('span', { class: 'cell-sub' }, '定义已归档') : null),
        h('td', null, '成员 ' + team.members.length + ' / ' + team.defaults.maxMembers,
          h('span', { class: 'cell-sub' }, team.members.slice(0, 3).map(m => m.displayName).join('、') || '—')),
        h('td', null, run ? M.RUN_STATE_META[run.state].label : '未运行',
          h('span', { class: 'cell-sub mono' }, run ? run.projectKey + (info.other ? '（其他项目）' : '') + ' · ' + U.relTime(run.startedAt) : app.snapshot().project.title)),
        h('td', { class: 'nowrap' }, U.relTime(team.updatedAt)),
        h('td', { class: 'actions' }, h('div', { class: 'row-tight' },
          h('a', { class: 'btn btn-sm', href: A.teamPath(team.id), 'data-action': 'ui.openConsole' }, '打开'),
          h('a', { class: 'btn btn-sm', href: A.teamPath(team.id, 'board'), 'data-action': 'ui.openConsole' }, '看板'),
          launchButton(app, team, info, 'sm'),
          teamMenu(app, team)
        ))
      ));
    });
    table.appendChild(tbody);
    return h('div', { class: 'table-wrap' }, table);
  }

  function renderCollection(app) {
    const teams = filteredTeams(app);
    const snapshot = app.snapshot();
    const container = h('div', { id: 'team-collection' });
    const count = h('span', { class: 'muted small' }, '共 ' + teams.length + ' 个团队');
    const head = h('div', { class: 'section-head' },
      h('h2', null, '团队列表'),
      count,
      h('span', { class: 'spacer' }),
      h('span', { class: 'faint small' }, '当前项目：' + snapshot.project.path + '（' + snapshot.project.key + '）')
    );
    if (!teams.length) {
      if (!snapshot.teams.length) {
        container.appendChild(U.emptyState({
          icon: 'users',
          title: '还没有团队',
          desc: '团队是可复用的资产：建一次，可以在任意项目 / 项目拉起。也可以先载入示例看看完整交互。',
          actions: [
            U.btn('用一句话建团队', { icon: 'search', action: 'builder.parseIntent', onClick: () => TC.views.builder.openWizard(app) }),
        U.btn('新建团队', { kind: 'primary', icon: 'plus', onClick: () => openNewTeam(app) }),
        window.__TC_REMOTE__ ? null : U.btn('载入示例数据', { icon: 'sparkle', action: 'data.loadSample', onClick: () => A.loadSample(app) })
        ,U.btn('从模板新建', { icon: 'copy', onClick: () => openTemplates(app) })
          ]
        }));
      } else {
        container.appendChild(U.emptyState({
          icon: 'search',
          title: '没有匹配的团队',
          desc: '当前筛选 / 搜索没有结果；清理条件即可看到全部团队。',
          actions: [
            U.btn('清除筛选', { onClick: () => {
              app.ui.list.query = '';
              app.ui.list.state = 'all';
              app.render();
            } })
          ]
        }));
      }
    } else {
      container.appendChild(app.ui.list.view === 'table'
        ? teamTable(app, teams)
        : h('div', { class: 'team-grid' }, teams.map(team => teamCard(app, team))));
    }
    return { head: head, container: container };
  }

  // ---------------------------------------------------------------- command bar
  function commandBar(app) {
    const input = U.input({
      id: 'launch-command',
      class: 'input command-input',
      value: app.ui.commandText || '',
      placeholder: '例如：拉起团队 量化系统重构',
      'aria-label': '一句话拉起命令',
      autocomplete: 'off',
      spellcheck: 'false'
    });
    const resultBox = h('div', { class: 'command-result', id: 'command-result', 'aria-live': 'polite' });
    const examples = [
      '拉起团队 量化系统重构',
      '新建团队 前端原型评审，成员：frontend-engineer、code-reviewer',
      '给 前端原型评审 添加 qa-engineer',
      '暂停 量化系统重构'
    ];
    const chipRow = h('div', { class: 'examples' }, h('span', { class: 'faint small' }, '示例命令：'),
      examples.map(text => h('button', {
        type: 'button', class: 'example-chip', onClick: () => { input.value = text; renderPreview(); input.focus(); }
      }, text))
    );

    function execButton(label, onClick, kind, action) {
      return U.btn(label, { kind: kind || 'primary', size: 'sm', action: action, onClick: onClick });
    }

    function renderPreview() {
      const text = input.value;
      app.ui.commandText = text;
      resultBox.textContent = '';
      if (!M.trim(text)) return;
      const parsed = M.parseCommand(text, app.snapshot(), app.snapshot().project.key);
      const echo = h('div', { class: 'command-echo' });
      echo.appendChild(h('div', { class: 'dim' }, '> ' + text));
      if (!parsed.ok) {
        echo.appendChild(h('div', { class: 'err' }, '✗ ' + (parsed.message || '无法解析')));
        resultBox.appendChild(echo);
        return;
      }
      echo.appendChild(h('div', { class: 'ok' }, '✓ 意图：' + parsed.label));
      if (parsed.team) echo.appendChild(h('div', null, '→ 团队：' + parsed.team.displayName + '（' + parsed.team.id + '，' + parsed.team.state + '）'));
      if (parsed.teamName) echo.appendChild(h('div', null, '→ 新团队名：' + parsed.teamName));
      if (parsed.role) echo.appendChild(h('div', null, '→ 角色：' + parsed.role.displayName + '（' + parsed.role.roleName + '）'));
      if (parsed.members && parsed.members.length) echo.appendChild(h('div', null, '→ 成员：' + parsed.members.map(r => r.displayName).join('、')));
      if (parsed.intent === 'create-launch') echo.appendChild(h('div', { class: 'dim' }, '→ 创建后打开启动向导（模拟，需再确认）'));
      if (parsed.memberName) echo.appendChild(h('div', null, '→ 新成员名：' + parsed.memberName));
      if (parsed.run) echo.appendChild(h('div', null, '→ 当前运行：' + parsed.run.runId + '（' + M.RUN_STATE_META[parsed.run.state].label + '）'));
      (parsed.warnings || []).forEach(w => echo.appendChild(h('div', { class: 'warn' }, '⚠ ' + w)));
      if (parsed.missingRoles && parsed.missingRoles.length) echo.appendChild(h('div', { class: 'warn' }, '⚠ 未匹配角色：' + parsed.missingRoles.join('、')));
      echo.appendChild(h('div', { class: 'dim' }, '（原型通过 host.runs.* / members.* 执行；执行前会再次交互确认）'));
      resultBox.appendChild(echo);

      const actions = h('div', { class: 'row', style: { marginTop: '8px' } });
      if (parsed.intent === 'launch' && parsed.team) {
        actions.appendChild(execButton('打开拉起向导', () => A.launchWizard(app, parsed.team), 'primary', 'runs.launch'));
      } else if (parsed.intent === 'create-launch') {
        actions.appendChild(execButton('新建团队（含 ' + (parsed.members || []).length + ' 成员）…', () => A.runCommand(app, parsed), 'primary', 'teams.create'));
      } else if (parsed.intent === 'add-member') {
        actions.appendChild(execButton('添加成员', () => A.runCommand(app, parsed), 'primary', 'members.upsert'));
      } else if (parsed.intent === 'pause' || parsed.intent === 'stop') {
        actions.appendChild(execButton(parsed.intent === 'pause' ? '暂停运行' : '结束运行', () => A.runCommand(app, parsed), parsed.intent === 'stop' ? 'danger' : 'primary', parsed.intent === 'pause' ? 'runs.pause' : 'runs.abort'));
      }
      if (parsed.suggestNew) {
        actions.appendChild(execButton('按该名称新建团队…', () => A.createTeamDialog(app, { displayName: parsed.teamName }), 'primary', 'teams.create'));
      }
      resultBox.appendChild(actions);
    }

    input.addEventListener('input', () => { app.ui.commandText = input.value; });
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); renderPreview(); }
    });
    const box = h('section', { class: 'command-bar', 'aria-labelledby': 'command-title' },
      h('h2', { id: 'command-title' }, U.icon('terminal', 16), 'agent 一句话拉起'),
      h('p', { class: 'small muted' }, '输入自然语言命令，先解析成结构化动作并展示预检，再执行 —— 不会直接启动真实会话。'),
      h('div', { class: 'command-row' },
        input,
        U.btn('解析', { kind: 'primary', icon: 'search', action: 'command.parse', onClick: renderPreview })
      ),
      chipRow,
      resultBox
    );
    if (M.trim(app.ui.commandText || '')) setTimeout(renderPreview, 0);
    return box;
  }

  // ---------------------------------------------------------------- page
  function flowCanvas(app, snapshot) {
    const stages = [
      { label: '建团队', hint: '定义资产', action: 'teams.create' },
      { label: '配角色', hint: '提示词/模型/工具' },
      { label: '加成员', hint: '绑定角色' },
      { label: '选项目', hint: '按 projectKey 隔离' },
      { label: '拉起', hint: 'staged → running' },
      { label: '协作', hint: '消息/审批/收件箱' },
      { label: '复盘', hint: '质量闸/归因' }
    ];
    const current = snapshot.teams.length ? 4 : 0;
    return h('section', { class: 'flow-canvas panel', 'aria-label': '日流程' },
      h('div', { class: 'panel-head' }, h('h2', null, '日流程'), U.badge('当前：' + stages[current].label, 'accent'), h('span', { class: 'spacer' }), h('span', { class: 'small faint' }, '状态点 + 当前阶段高亮；下一步：' + (stages[current + 1] ? stages[current + 1].label : '复盘'))),
      h('div', { class: 'flow-nodes' }, stages.map((stage, index) => h('div', { class: 'flow-node ' + (index < current ? 'done' : index === current ? 'active' : '') },
        h('span', { class: 'status-dot ' + (index < current ? 'ok' : index === current ? 'warn' : '') }),
        h('b', null, stage.label), h('span', { class: 'small muted' }, stage.hint),
        index === 0 ? U.btn('新建团队', { size: 'sm', kind: 'primary', onClick: () => A.createTeamDialog(app) }) : null)))
    );
  }

  function demandPanel(app, snapshot) {
    const needs = h('div', { class: 'stack', style: { flex: '1', minWidth: '240px' } }, h('h3', null, '需求 / 请求'), h('p', { class: 'small faint' }, '读取 inbox…'));
    const tasks = h('div', { class: 'stack', style: { flex: '1', minWidth: '240px' } }, h('h3', null, '执行中'), h('p', { class: 'small faint' }, '读取运行任务…'));
    const panel = h('section', { class: 'panel', style: { marginBottom: '16px' } }, h('div', { class: 'panel-head' }, h('h2', null, '需求看板'), h('span', { class: 'spacer' }), h('span', { class: 'small faint' }, 'need / task')), h('div', { class: 'panel-body row', style: { alignItems: 'flex-start', gap: '24px', flexWrap: 'wrap' } }, needs, tasks));
    (async () => {
      try {
        if (!app.host.inbox) throw new Error('inbox 未接通');
        const res = await app.host.inbox.list({});
        const items = (res && (res.items || res.messages)) || [];
        needs.textContent = ''; needs.appendChild(h('h3', null, '需求 / 请求'));
        if (!items.length) needs.appendChild(h('p', { class: 'small muted' }, '还没有请求 · 在成员对话里直接说'));
        else items.slice(0, 8).forEach(item => needs.appendChild(h('button', { type: 'button', class: 'chat-tree-item', onClick: () => { if (item.teamId && item.memberId) A.nav(app, '#/chat/' + item.teamId + '/' + item.memberId); else if (item.runId) A.nav(app, '#/teams'); } },
          U.badge(item.severity || 'info', item.severity === 'high' ? 'warn' : 'muted'), h('span', null, item.title || item.summary || '请求'), h('span', { class: 'small faint' }, item.createdAt ? U.fmtTime(item.createdAt) : ''))));
      } catch (err) { needs.textContent = ''; needs.appendChild(h('p', { class: 'small muted' }, '请求不可用 · ' + (err.message || err.code))); }
      try {
        const runs = snapshot.runs || [];
        const open = runs.filter(r => ['running', 'staged', 'paused', 'resuming'].includes(r.state));
        tasks.textContent = ''; tasks.appendChild(h('h3', null, '执行中'));
        if (!open.length) tasks.appendChild(h('p', { class: 'small muted' }, '暂无执行中的运行'));
        else open.slice(0, 8).forEach(run => tasks.appendChild(h('button', { type: 'button', class: 'chat-tree-item', onClick: () => A.nav(app, A.teamPath(run.teamId || '', 'board')) },
          U.badge(run.state || '—', 'muted'), h('span', null, run.runId), h('span', { class: 'small faint' }, run.projectKey || ''))));
      } catch (err) { tasks.textContent = ''; tasks.appendChild(h('p', { class: 'small muted' }, '任务不可用 · ' + (err.message || err.code))); }
    })();
    return panel;
  }

  function hydrateTeamProjects(app) {
    if (!app.host.projects || typeof app.host.projects.list !== 'function') return;
    app.host.projects.list({}).then(res => {
      const items = Array.isArray(res) ? res : ((res && (res.items || res.projects)) || []);
      const counts = {};
      items.forEach(p => { const id = p.takeoverTeamId || p.teamId; if (id) counts[id] = (counts[id] || 0) + 1; });
      document.querySelectorAll('[data-team-count]').forEach(node => {
        const id = node.getAttribute('data-team-count');
        node.textContent = '正在接管 ' + (counts[id] || 0) + ' 个项目';
      });
    }).catch(() => {});
  }

  function openTemplates(app) {
    const body = h('div', { class: 'stack' }, h('p', { class: 'small faint' }, '读取 templates.list…'));
    const dlg = U.dialog({ title: '模板库', subtitle: '从团队保存的定义快照；用模板新建会复制成员/角色/设置。', content: body, actions: [{ label: '关闭', kind: 'ghost', onClick: () => dlg.close() }] });
    (async () => {
      try {
        if (!app.host.templates || typeof app.host.templates.list !== 'function') throw new Error('templates.list 未接通');
        const res = await app.host.templates.list({});
        body.textContent = '';
        if (res && res.unsupported) { body.appendChild(h('div', { class: 'notice notice-warn' }, '模板库未接通：' + (res.reason || 'unsupported'))); return; }
        const list = (res && (res.items || res.templates)) || [];
        if (!list.length) { body.appendChild(U.emptyState({ icon: 'copy', title: '还没有模板', desc: '选一个团队，在「设置」里保存为模板。' })); return; }
        list.forEach(tpl => body.appendChild(h('div', { class: 'panel' },
          h('div', { class: 'panel-head' }, h('b', null, tpl.name || tpl.id), U.badge((tpl.members || tpl.memberCount || 0) + ' 成员', 'muted')),
          h('div', { class: 'panel-body' }, h('p', { class: 'small muted' }, tpl.description || '—'),
            h('p', { class: 'small faint' }, '来源 ' + (tpl.sourceTeamName || tpl.sourceTeamId || '—') + ' · ' + (tpl.createdAt ? U.fmtTime(tpl.createdAt) : '—')),
            h('div', { class: 'row' },
              U.btn('用模板新建', { size: 'sm', kind: 'primary', onClick: () => applyTemplate(app, tpl, dlg) }),
              U.btn('删除', { size: 'sm', kind: 'danger', onClick: async () => {
                const ok = await U.confirmDialog({ title: '删除模板', message: '删除后不可恢复：' + (tpl.name || tpl.id), confirmLabel: '删除', danger: true });
                if (!ok) return;
                try { await app.host.templates.delete({ id: tpl.id }); U.toast('模板已删除', { tone: 'ok' }); dlg.close(); openTemplates(app); } catch (err) { U.hostErrorToast(err); }
              } }))))));
      } catch (err) {
        body.textContent = '';
        body.appendChild(h('div', { class: 'notice notice-warn' }, '模板库未接通：' + (err.message || err.code || 'unsupported')));
      }
    })();
  }

  function applyTemplate(app, tpl, parentDlg) {
    const nameInput = U.input({ value: tpl.name || '' });
    const err = h('p', { class: 'small', style: { color: 'var(--danger)' } });
    const dlg = U.dialog({ title: '用模板新建', content: h('div', { class: 'stack' }, U.field({ label: '新团队名', control: nameInput }), err), actions: [
      { label: '取消', kind: 'ghost', onClick: () => dlg.close() },
      { label: '创建', kind: 'primary', onClick: async () => {
        try {
          const res = await app.host.templates.apply({ templateId: tpl.id, teamName: nameInput.value.trim() });
          const teamId = res && (res.teamId || (res.team && res.team.id));
          parentDlg.close(); dlg.close();
          U.toast('已从模板创建', { tone: 'ok' });
          if (teamId) app.navigate(A.teamPath(teamId, 'overview'));
          else app.render();
        } catch (e) { err.textContent = (e.code || 'tc/validation') + ' ' + (e.message || '创建失败'); }
      } }
    ] });
  }

  async function openTemplatePicker(app, onPick) {
    let items = [];
    let reason = '';
    try {
      if (!app.host.teams || typeof app.host.teams.templates !== 'function') throw new Error('teams.templates 未接通');
      const res = await app.host.teams.templates({});
      items = (res && (res.items || res.templates)) || [];
    } catch (e) { reason = (e.code || 'tc/unsupported') + ' ' + (e.message || '模板不可用'); }
    const body = h('div', { class: 'stack' });
    const search = U.input({ placeholder: '搜索模板名 / 描述…' });
    const category = U.select({}, [{ value: 'all', label: '全部分类' }].concat(Array.from(new Set(items.map(i => i.category || '通用'))).map(c => ({ value: c, label: c }))));
    const list = h('div', { class: 'stack' });
    const draw = () => {
      list.textContent = '';
      const q = String(search.value || '').toLowerCase();
      const visible = items.filter(i => (category.value === 'all' || (i.category || '通用') === category.value) && (!q || ((i.displayName || '') + ' ' + (i.description || '')).toLowerCase().includes(q)));
      if (!visible.length) list.appendChild(h('p', { class: 'small muted' }, reason || '没有匹配模板'));
      visible.forEach(tpl => {
        const card = h('button', { type: 'button', class: 'panel', style: { textAlign: 'left' }, onClick: () => { dlg.close(); onPick(tpl); } },
          h('div', { class: 'panel-body stack' },
            h('div', { class: 'row' },
              h('b', null, tpl.displayName), U.badge(tpl.category || '通用', 'muted'), h('span', { class: 'spacer' }),
              h('span', { class: 'small faint' }, (tpl.toolCount != null ? tpl.toolCount : (tpl.tools || []).length) + ' 工具 · ' + (tpl.skillCount != null ? tpl.skillCount : (tpl.skills || []).length) + ' 技能')),
            h('p', { class: 'small muted' }, tpl.description || '（无描述）')));
        list.appendChild(card);
      });
    };
    search.addEventListener('input', draw); category.addEventListener('change', draw);
    body.appendChild(h('div', { class: 'row' }, search, category));
    body.appendChild(list); draw();
    const dlg = U.dialog({ title: '从模板创建', subtitle: '选中后生成 1 名队长成员；模板只作初始配置', size: 'wide', content: body, actions: [{ label: '关闭', kind: 'ghost', onClick: () => dlg.close() }] });
  }

  function openNewTeam(app) {
    const name = U.input({ placeholder: '团队名' });
    const err = h('p', { class: 'small danger' });
    const dlg = U.dialog({ title: '新建团队', content: h('div', { class: 'stack' }, U.field({ label: '团队名', control: name }), h('p', { class: 'small faint' }, '空白团队需要手动添加成员；从模板会生成 1 名队长成员。'), err), actions: [
      { label: '空白团队', onClick: async () => {
        if (!name.value.trim()) { err.textContent = '团队名必填'; return; }
        try { const team = await app.host.teams.create({ displayName: name.value.trim() }); dlg.close(); app.ui.treeTeamId = team.id; app.render(true); } catch (e) { err.textContent = (e.code || 'tc/validation') + ' ' + (e.message); }
      } },
      { label: '从模板…', kind: 'primary', onClick: () => { dlg.close(); openTemplatePicker(app, async tpl => {
        try { const team = await app.host.teams.create({ displayName: (tpl.displayName || '团队') + ' 团队', fromRole: tpl.roleId || tpl.id }); app.ui.treeTeamId = team.id; app.ui.treeMemberId = null; U.toast('已从模板创建团队', { tone: 'ok' }); app.render(true); } catch (e) { U.hostErrorToast(e); }
      }); } }
    ] });
  }

  const CATEGORY_LABELS = {
    software: '软件研发',
    'solo-company': '一人公司',
    media: '自媒体',
    quant: '量化炒股',
    ops: '运维',
    general: '通用',
  };
  const categoryLabel = (id) => CATEGORY_LABELS[String(id ?? '')] || (id ? String(id) : '自定义');

  function teamTreePage(app, snapshot) {
    const query = String(app.ui.treeQuery || '').toLowerCase();
    const teams = (snapshot.teams || []).filter(t => !query || (t.displayName + ' ' + (t.description || '') + ' ' + (t.members || []).map(m => m.displayName).join(' ')).toLowerCase().includes(query));
    // 团队"接管项目数"：snapshot.teams 没有 projectCount，用 projects.list 统计一次并缓存
    const projectCounts = app.ui.teamProjectCounts || null;
    if (projectCounts === null && app.host.projects && typeof app.host.projects.list === 'function') {
      app.host.projects.list({}).then(list => {
        const counts = {};
        (Array.isArray(list) ? list : []).forEach(project => { if (project.teamId) counts[project.teamId] = (counts[project.teamId] || 0) + 1; });
        app.ui.teamProjectCounts = counts;
        app.render(true);
      }).catch(() => { app.ui.teamProjectCounts = {}; });
    }
    let selected = teams.find(t => t.id === app.ui.treeTeamId) || teams[0] || null;
    if (selected) app.ui.treeTeamId = selected.id;
    const selectedMember = selected && (selected.members || []).find(m => m.id === app.ui.treeMemberId) || null;
    const left = h('aside', { class: 'panel team-tree', style: { minWidth: '280px', maxWidth: '340px' } },
      h('div', { class: 'panel-head tree-head' }, h('h2', null, '团队'), U.badge(String(teams.length), 'muted')),
      h('div', { class: 'tree-search' }, U.input({ class: 'tree-search-input', placeholder: '搜索团队 / 成员…', value: app.ui.treeQuery || '', onInput: e => {
        app.ui.treeQuery = e.target.value;
        const caret = e.target.selectionStart;
        app.render();
        requestAnimationFrame(() => { const inp = document.querySelector('.tree-search-input'); if (inp) { inp.focus(); try { inp.setSelectionRange(caret, caret); } catch (err) { /* ignore */ } } });
      } })),
      h('div', { class: 'tree-mobile' },
        U.select({ value: selected ? selected.id : '', onChange: e => { app.ui.treeTeamId = e.target.value; app.ui.treeMemberId = null; app.render(); } }, teams.map(t => ({ value: t.id, label: t.displayName }))),
        selected ? U.select({ value: selectedMember ? selectedMember.id : '', onChange: e => { app.ui.treeMemberId = e.target.value || null; app.render(); } }, [{ value: '', label: '团队配置' }].concat((selected.members || []).map(m => ({ value: m.id, label: '成员：' + m.displayName })))) : null),
      h('div', { class: 'tree-scroll' },
        teams.map(team => h('div', { class: 'tree-group' },
          h('button', { type: 'button', class: 'tree-team-btn' + (selected && team.id === selected.id && !selectedMember ? ' active' : ''), onClick: () => { app.ui.treeTeamId = team.id; app.ui.treeMemberId = null; app.render(); } },
            h('div', { class: 'tree-team-name' }, h('b', null, team.displayName), team.builtin ? U.badge('内置', 'muted') : null, team.leaderId ? U.badge('队长已设', 'accent') : null),
            h('span', { class: 'tree-team-meta' }, (team.members || []).length + ' 成员 · ' + (projectCounts === null ? '…' : (projectCounts[team.id] || 0)) + ' 项目 · ' + categoryLabel(team.category))),
          (team.members || []).map(member => h('button', { type: 'button', class: 'tree-member-btn' + (selectedMember && selectedMember.id === member.id ? ' active' : ''), onClick: () => { app.ui.treeTeamId = team.id; app.ui.treeMemberId = member.id; app.render(); } },
            U.avatar(member.displayName, { seed: member.id, size: 20 }),
            h('span', { class: 'tree-member-name' }, member.displayName),
            h('span', { class: 'tree-member-meta' }, '· ' + (member.profile
              ? (Array.isArray(member.profile.tools) ? member.profile.tools.length : ((member.profile.tools && Array.isArray(member.profile.tools.allow)) ? member.profile.tools.allow.length : 0))
              : 0) + ' 工具 · ' + ((member.profile && member.profile.persona && member.profile.persona.tone) || '—')),
            member.id === team.leaderId ? U.badge('队长', 'accent') : null))))),
      null);
    const right = h('div', { class: 'stack', style: { flex: '1', minWidth: '0' } });
    if (!selected) right.appendChild(U.emptyState({ icon: 'users', title: '还没有团队', desc: '新建团队，配置队长与成员。', actions: [U.btn('新建团队', { kind: 'primary', onClick: () => openNewTeam(app) })] }));
    else if (selectedMember) {
      const memberActions = h('div', { class: 'page-actions team-header-actions' });
      right.appendChild(h('div', { class: 'page-head' }, U.avatar(selectedMember.displayName, { seed: selectedMember.id, size: 40 }), h('div', { class: 'page-head-text' }, h('h1', { tabindex: '-1' }, selectedMember.displayName), h('p', { class: 'page-sub' }, selected.displayName + ' · 成员配置；模板只作初始填充。')), memberActions));
      if (selectedMember.profile && selectedMember.profile.fromRole) right.appendChild(h('div', { class: 'notice notice-info' }, '当前配置来自角色模板；保存后会固化为成员自己的 profile，模板后续变化不再影响。'));
      const form = TC.views.team.profileForm ? TC.views.team.profileForm(app, selected, selectedMember) : h('p', null, '编辑器未加载');
      const saveBtn = form.querySelector('[data-profile-save]');
      if (saveBtn) memberActions.appendChild(saveBtn);
      const delBtn = U.btn('删除成员', { kind: 'danger', size: 'sm', onClick: () => A.removeMember(app, selected, selectedMember) });
      delBtn.setAttribute('data-member-delete', '1');
      memberActions.appendChild(delBtn);
      right.appendChild(form);
    } else {
      const headerActions = h('div', { class: 'page-actions team-header-actions' });
      right.appendChild(h('div', { class: 'page-head' }, h('div', { class: 'page-head-text' }, h('h1', { tabindex: '-1' }, selected.displayName), h('p', { class: 'page-sub' }, (selected.members || []).length + ' 成员 · ' + (selected.projectCount != null ? selected.projectCount : 0) + ' 项目 · 队长 ' + (((selected.members || []).find(m => m.id === selected.leaderId) || {}).displayName || '未设'))), headerActions));
      const name = U.input({ value: selected.displayName || '' });
      const leader = U.select({ value: selected.leaderId || '' }, [{ value: '', label: '未指定队长' }].concat((selected.members || []).map(m => ({ value: m.id, label: m.displayName }))));
      const sharedPrompt = U.textarea({ rows: '6', value: selected.sharedPrompt || '', maxlength: '4000' });
      const sharedNotes = U.textarea({ rows: '4', value: selected.sharedNotes || '', maxlength: '2000' });
      const err = h('p', { class: 'small danger' });
      const projects = Array.from(new Set((snapshot.runs || []).filter(r => r.teamId === selected.id && r.projectKey).map(r => r.projectKey)));
      const saveBtn = U.btn('保存团队配置', { kind: 'primary', onClick: async () => {
        if (sharedPrompt.value.length > 4000 || sharedNotes.value.length > 2000) { err.textContent = 'tc/validation 共享上下文超长'; return; }
        if (leader.value && !(selected.members || []).some(m => m.id === leader.value)) { err.textContent = 'tc/validation 队长必须是成员'; return; }
        try {
          const patch = { displayName: name.value.trim(), leaderId: leader.value || null, sharedPrompt: sharedPrompt.value, sharedNotes: sharedNotes.value };
          if (window.__TC_REMOTE__) await app.host.teams.update({ teamId: selected.id, patch, expectedRevision: selected.revision });
          else await app.host.teams.update(selected.id, patch, selected.revision);
          U.toast('团队配置已保存', { tone: 'ok' }); app.render();
        } catch (e) { err.textContent = (e.code || 'tc/validation') + ' ' + (e.message || '保存失败'); }
      } });
      headerActions.appendChild(saveBtn);
      headerActions.appendChild(U.btn('添加成员', { onClick: () => addMemberDialog(app, selected) }));
      headerActions.appendChild(U.btn('复制为模板', { onClick: () => A.duplicateTeam(app, selected) }));
      right.appendChild(h('div', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', null, '团队配置')), h('div', { class: 'panel-body stack' },
        h('div', { class: 'form-grid' }, U.field({ label: '团队名', control: name }), U.field({ label: '状态', control: h('span', { class: 'small' }, selected.state === 'archived' ? '已归档（下方可恢复）' : '启用') })),
        U.field({ label: '队长（必须是成员）', control: leader }),
        h('div', { class: 'section-head' }, h('h3', null, '共享上下文')),
        U.field({ label: '共享提示词 sharedPrompt（≤4000）', control: sharedPrompt }),
        U.field({ label: '共享备注 sharedNotes（≤2000）', control: sharedNotes }), err,
        h('div', { class: 'section-head' }, h('h3', null, '危险区')),
        h('div', { class: 'row' },
        U.btn(selected.state === 'archived' ? '恢复' : '归档', { onClick: () => selected.state === 'archived' ? A.unarchiveTeam(app, selected) : A.archiveTeam(app, selected) }),
        U.btn('删除团队', { kind: 'danger', onClick: () => A.removeTeam(app, selected) })))));
      right.appendChild(h('div', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', null, '接管项目 (' + projects.length + ')')), h('div', { class: 'panel-body stack' },
        projects.length ? projects.map(key => h('button', { type: 'button', class: 'link-btn', onClick: () => app.navigate('#/projects/' + key) }, key)) : h('p', { class: 'small muted' }, '尚未接管项目'))));
    }
    return h('div', { class: 'row', style: { alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap' } }, left, right);
  }

  function addMemberDialog(app, team) {
    const name = U.input({ placeholder: '成员名' });
    const promptInput = U.textarea({ rows: '4', placeholder: '空成员需要填写提示词；选择模板时以模板为准' });
    const templates = (app.snapshot().roles || []).filter(r => r.displayName);
    const template = U.select({}, [{ value: '', label: '空成员' }].concat(templates.map(r => ({ value: r.id, label: '从模板：' + r.displayName }))));
    const err = h('p', { class: 'small danger' });
    const dlg = U.dialog({ title: '添加成员', content: h('div', { class: 'stack' }, U.field({ label: '成员名', control: name }), U.field({ label: '起点', control: template }), U.field({ label: '提示词（空成员必填）', control: promptInput }), h('p', { class: 'small faint' }, '选模板会用模板提示词；空成员必须填写，否则无法创建。'), err), actions: [
      { label: '从模板…', onClick: () => { dlg.close(); openTemplatePicker(app, async tpl => {
        try {
          const got = await app.host.roles.get({ roleId: tpl.roleId || tpl.id });
          const role = (got && (got.role || got.item)) || got || {};
          if (!String(role.prompt || '').trim()) throw new Error('该模板没有提示词，无法创建成员');
          const profile = {
            prompt: role.prompt || '',
            model: role.provider || role.model ? { provider: role.provider || M.ROUTE_DEFAULT.provider, model: role.model || M.ROUTE_DEFAULT.model, reasoningEffort: role.reasoningEffort || 'high', fast: !!role.fast } : null,
            tools: role.tools || [],
            skills: role.skills || [],
            persona: role.persona || null,
            fromRole: true,
          };
          const next = { displayName: tpl.displayName || role.displayName || '新成员', enabled: true, profile };
          const created = window.__TC_REMOTE__ ? await app.host.members.upsert({ teamId: team.id, member: next, expectedRevision: team.revision }) : await app.host.members.upsert(team.id, next, team.revision);
          const createdId = (created && (created.member || created))?.id;
          if (createdId) app.ui.treeMemberId = createdId;
          U.toast('已按模板添加成员，可继续编辑', { tone: 'ok' }); app.render(true);
        } catch (e) { U.hostErrorToast(e); }
      }); } },
      { label: '取消', kind: 'ghost', onClick: () => dlg.close() },
      { label: '添加', kind: 'primary', onClick: async () => {
        if (!name.value.trim()) { err.textContent = '成员名必填'; return false; }
        let role = templates.find(r => r.id === template.value) || null;
        // 快照里的角色只有摘要（无 prompt/模型），必须取详情，否则 profile.prompt 为空被 Host 拒绝
        if (role !== null && (!role.prompt || !role.model)) {
          try {
            const got = await app.host.roles.get({ roleId: role.id });
            const full = (got && (got.role || got.item)) || got || null;
            if (full) role = Object.assign({}, role, full);
          } catch (e) {
            err.textContent = (e.code || 'tc/validation') + ' ' + (e.message || '读取模板失败');
            return false;
          }
        }
        const model = role && (role.provider || role.model)
          ? { provider: role.provider || M.ROUTE_DEFAULT.provider, model: role.model || M.ROUTE_DEFAULT.model, reasoningEffort: role.reasoningEffort || 'high', fast: !!role.fast }
          : null;
        const profile = role
          ? { prompt: role.prompt || '', model, tools: role.tools || [], skills: role.skills || [], persona: role.persona || null }
          : { prompt: promptInput.value.trim(), model: { provider: M.ROUTE_DEFAULT.provider, model: M.ROUTE_DEFAULT.model, reasoningEffort: 'high', fast: false }, tools: [], skills: [], persona: null };
        if (!String(profile.prompt).trim()) { err.textContent = '提示词必填：空成员请填写，或选择模板'; return false; }
        // 记录模板来源（roleId 仅溯源，不作为运行依赖）；profile 自包含
        const next = { displayName: name.value.trim(), enabled: true, profile, ...(role ? { roleId: role.id, roleName: role.roleName ?? null } : {}) };
        try {
          if (window.__TC_REMOTE__) await app.host.members.upsert({ teamId: team.id, member: next, expectedRevision: team.revision });
          else await app.host.members.upsert(team.id, next, team.revision);
          U.toast('成员已添加', { tone: 'ok' }); dlg.close(); app.render();
        } catch (e) { err.textContent = (e.code || 'tc/validation') + ' ' + (e.message || '添加失败'); U.hostErrorToast(e); return false; }
      } }
    ] });
  }

  function render(app) {
    setTimeout(() => hydrateTeamProjects(app), 0);
    const snapshot = app.snapshot();
    const stats = app.host.counts();
    const page = h('div');
    const head = h('div', { class: 'page-head' },
      h('div', { class: 'page-head-text' },
        h('h1', { tabindex: '-1' }, '团队 ', U.badge(String(snapshot.teams.length) + ' 个', 'accent')),
        h('p', { class: 'page-sub' }, '团队 = 队长 + 成员 + 共享上下文；成员自带提示词/模型/工具/技能/人格。团队由项目选择执行。')
      ),
      h('div', { class: 'page-actions' },
        U.btn('从模板建团队', { icon: 'copy', onClick: () => openTemplatePicker(app, async tpl => {
          try { const team = await app.host.teams.create({ displayName: (tpl.displayName || '团队') + ' 团队', fromRole: tpl.roleId || tpl.id }); app.ui.treeTeamId = team.id; app.ui.treeMemberId = null; U.toast('已从模板创建团队', { tone: 'ok' }); app.render(true); } catch (e) { U.hostErrorToast(e); }
        }) }),
        U.btn('用一句话建团队', { icon: 'search', action: 'builder.parseIntent', onClick: () => TC.views.builder.openWizard(app) }),
        U.btn('新建团队', { kind: 'primary', icon: 'plus', onClick: () => openNewTeam(app) })
      )
    );
    page.appendChild(head);
    page.appendChild(teamTreePage(app, snapshot));
    return page;
    page.appendChild(flowCanvas(app, snapshot));
    page.appendChild(demandPanel(app, snapshot));
    page.appendChild(commandBar(app));

    if (stats.sampleTeams > 0) {
      page.appendChild(h('div', { class: 'notice notice-info', style: { marginTop: '14px' } },
        h('div', { class: 'notice-body' },
          h('strong', null, '当前含 ' + stats.sampleTeams + ' 个示例团队'),
          h('span', null, '（卡片带「示例」标记；示例运行记录按项目隔离）'),
          h('p', { class: 'small muted' }, '示例只用于演示交互，不是真实运行；可随时一键清空，真实角色库（8 个 roles.json 角色）不受影响。')
        ),
        h('div', { class: 'notice-actions' },
          U.btn('清空示例', { size: 'sm', action: 'data.clearSample', onClick: () => A.clearSample(app) }),
          window.__TC_REMOTE__ ? null : U.btn('重新载入示例', { size: 'sm', kind: 'ghost', action: 'data.loadSample', onClick: () => A.loadSample(app) })
        )
      ));
    }

    page.appendChild(h('div', { class: 'toolbar', role: 'search', style: { marginTop: '16px' } },
      h('div', { class: 'search-wrap' },
        U.icon('search', 15),
        U.input({
          id: 'team-search', class: 'input', type: 'search', placeholder: '搜索团队名 / 描述 / 标签 / 成员…',
          value: app.ui.list.query, 'aria-label': '搜索团队', autocomplete: 'off',
          onInput: e => { app.ui.list.query = e.target.value; repaint(); }
        })
      ),
      U.select({ id: 'state-filter', 'aria-label': '按状态筛选', value: app.ui.list.state, onChange: e => { app.ui.list.state = e.target.value; repaint(); } },
        STATE_FILTERS.map(f => ({ value: f.value, label: f.label }))),
      U.select({ id: 'sort-select', 'aria-label': '排序', value: app.ui.list.sort, onChange: e => { app.ui.list.sort = e.target.value; app.render(); } },
        SORTS.map(s => ({ value: s.value, label: s.label }))),
      h('div', { class: 'segmented', role: 'group', 'aria-label': '视图切换' },
        h('button', { type: 'button', 'aria-pressed': app.ui.list.view === 'cards' ? 'true' : 'false', onClick: () => { app.ui.list.view = 'cards'; app.render(); } }, '卡片'),
        h('button', { type: 'button', 'aria-pressed': app.ui.list.view === 'table' ? 'true' : 'false', onClick: () => { app.ui.list.view = 'table'; app.render(); } }, '表格')
      ),
      h('button', {
        type: 'button', class: 'btn btn-sm' + ((app.ui.list.query || app.ui.list.state !== 'all' || app.ui.list.sort !== 'updated-desc') ? ' btn-primary' : ''),
        title: '清除搜索 / 状态 / 排序，恢复默认视图', onClick: () => {
          app.ui.list.query = ''; app.ui.list.state = 'all'; app.ui.list.sort = 'updated-desc'; app.ui.list.view = 'cards'; app.render();
        }
      }, '重置')
    ));

    const collection = renderCollection(app);
    page.appendChild(collection.head);
    page.appendChild(collection.container);
    function repaint() {
      const next = renderCollection(app);
      const oldHead = page.querySelector('.section-head');
      const oldCollection = document.getElementById('team-collection');
      if (oldHead && oldCollection) {
        oldHead.replaceWith(next.head);
        oldCollection.replaceWith(next.container);
      }
      // 保持搜索框焦点
      const search = document.getElementById('team-search');
      if (search && app.ui.list.query) {
        search.focus();
        search.setSelectionRange(search.value.length, search.value.length);
      }
    }
    return page;
  }

  TC.views = TC.views || {};
  TC.views.teams = { render, filteredTeams, teamRunInfo };
  TC.views.demand = { render(app) {
    return h('div', { class: 'stack' },
      h('div', { class: 'page-head' }, h('div', { class: 'page-head-text' }, h('h1', { tabindex: '-1' }, '需求'), h('p', { class: 'page-sub' }, 'need 来自收件箱请求，task 来自执行中的运行。'))),
      demandPanel(app, app.snapshot()));
  } };
  TC.views.activity = { render(app) {
    const box = h('div', { class: 'stack' }, h('p', { class: 'small faint' }, '读取 agents.live…'));
    const counts = h('div', { class: 'stat-row' });
    const page = h('div', { class: 'stack' },
      h('div', { class: 'page-head' }, h('div', { class: 'page-head-text' }, h('h1', { tabindex: '-1' }, '活动'), h('p', { class: 'page-sub' }, '成员会话实时状态；3 秒刷新，页面隐藏暂停。'))),
      counts,
      box);
    (async () => {
      try {
        if (!app.host.console || !app.host.console.attention) return;
        const res = await app.host.console.attention({});
        const g = (res && (res.groups || res)) || {};
        [['待批准', 'approvals'], ['被阻塞', 'blocked'], ['待回答', 'questions'], ['失败', 'failed']].forEach(([label, key]) => {
          counts.appendChild(h('div', { class: 'stat' }, h('b', null, String((g[key] || []).length)), h('span', null, label)));
        });
      } catch (e) { counts.appendChild(h('p', { class: 'small muted' }, '注意力计数不可用 · ' + (e.message || e.code))); }
    })();
    const load = async (force) => {
      if (document.hidden) return;
      try {
        if (!app.host.agents) throw new Error('agents.live 未接通');
        const res = await (app.liveAgents ? app.liveAgents(Boolean(force)) : app.host.agents.live({}));
        const items = (res && (res.items || res.agents)) || [];
        box.textContent = '';
        if (res && res.unsupported) { box.appendChild(h('p', { class: 'small muted' }, '活动不可用 · ' + (res.reason || 'unsupported'))); return; }
        if (!items.length) { box.appendChild(U.emptyState({ icon: 'users', title: '当前没有 agent 在运行', desc: '拉起团队或与成员对话后会出现在这里。' })); return; }
        const groups = {};
        // Host 字段：displayName / state / lastEventAt / currentTask{...}（qa 截图显示"未知/?"即字段读错）
        items.forEach(a => { const s = a.state || a.status || 'idle'; (groups[s] = groups[s] || []).push(a); });
        Object.keys(groups).forEach(status => {
          box.appendChild(h('div', { class: 'section-head' }, h('h3', null, status), U.badge(String(groups[status].length), 'muted')));
          groups[status].forEach(a => box.appendChild(h('div', { class: 'activity-row' + (a.needsAttention ? ' attention' : '') },
            U.avatar(a.displayName || a.name || a.memberName, { seed: a.memberId || a.sessionId || a.displayName, size: 24 }),
            h('div', null, h('b', null, a.displayName || a.name || a.memberName || '—'), h('span', { class: 'small faint' }, ' · ' + (a.roleName || '') + ' · ' + (a.teamName || '') + (a.currentTask ? ' · ' + (a.currentTask.subject || a.currentTask.title || a.currentTask) : ''))),
            U.agentStatus(a.state || a.status, { at: a.lastEventAt || a.lastActivityAt, source: a.activitySource }),
            h('span', { class: 'small faint' }, (a.lastEventAt || a.lastActivityAt) ? U.fmtTime(a.lastEventAt || a.lastActivityAt) : '—'),
            h('span', { class: 'small faint' }, a.durationMs != null ? Math.round(a.durationMs / 60000) + ' 分钟' : '—'))));
        });
      } catch (err) { box.textContent = ''; box.appendChild(h('p', { class: 'small muted' }, '活动不可用 · ' + (err.message || err.code))); }
    };
    load(false);
    // 3 秒刷新：页面级定时器（qa 复测发现只有一次性 load）；离开页面时自动清理
    if (app.ui.activityTimer) { clearInterval(app.ui.activityTimer); app.ui.activityTimer = null; }
    app.ui.activityTimer = setInterval(() => {
      if (!document.body.contains(box)) { clearInterval(app.ui.activityTimer); app.ui.activityTimer = null; return; }
      load(true);
    }, 3000);
    return page;
  } };
})();
