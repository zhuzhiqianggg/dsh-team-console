/* 团队控制台 · phase-1 原型 —— 外壳、路由、主题、通知、快捷键、启动 */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});
  const M = TC.model;
  const U = TC.ui;
  const A = TC.actions;

  const state = {
    host: null,
    booted: false,
    route: null,
    theme: 'light',
    externalChange: false,
    lastRouteKey: '',
    ui: {
      list: { query: '', state: 'all', sort: 'updated-desc', view: 'cards', project: 'all' },
      commandText: '',
      expandedMemberId: null,
      selectedRunId: null,
      roleQuery: '',
      firstRunDismissed: false,
      boardRunId: null,
      boardSelectedTaskId: null,
      boardAuto: false,
      boardCollapsed: false,
      boardZoom: 1,
      membersView: 'cards',
      runsView: 'detail',
      feed: { filter: 'all', query: '', unreadOnly: false },
      chat: { text: '', taskId: null, commandText: '', follow: true, scope: 'run' }
    }
  };

  function loadUI() {
    try {
      const raw = window.localStorage.getItem(M.UI_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved && typeof saved === 'object') {
        if (saved.list) Object.assign(state.ui.list, saved.list);
        if (typeof saved.firstRunDismissed === 'boolean') state.ui.firstRunDismissed = saved.firstRunDismissed;
      }
    } catch (err) { /* 忽略 UI 偏好损坏 */ }
  }
  function saveUI() {
    try {
      window.localStorage.setItem(M.UI_KEY, JSON.stringify({ list: state.ui.list, firstRunDismissed: state.ui.firstRunDismissed }));
    } catch (err) { /* ignore */ }
  }

  const app = {
    get host() { return state.host; },
    get route() { return state.route; },
    ui: state.ui,
    snapshot() { return state.host && state.host.booted ? state.host.snapshot() : null; },
    navigate(path) {
      if (location.hash === path) { render(true); return; }
      location.hash = path;
    },
    // 交互后调用 app.render() 必须真正重建：默认 force=true。
    // 只有 hashchange 订阅走 render() 的节流分支（key 未变时保留滚动位置）。
    render(opts) { render(opts === undefined ? true : opts); },
    setTheme(theme) { applyTheme(theme); },
    liveAgents(force) {
      const now = Date.now();
      if (!force && liveCache.data && now - liveCache.at < 3000) return Promise.resolve(liveCache.data);
      if (document.hidden) return Promise.resolve(liveCache.data || null);
      if (liveCache.promise) return liveCache.promise;
      liveCache.promise = (async () => {
        try {
          const res = await state.host.agents.live({});
          liveCache = { at: Date.now(), data: res, promise: null };
          return res;
        } catch (err) {
          liveCache = { at: Date.now(), data: { available: false, unsupported: true, reason: err.message || err.code, items: [] }, promise: null };
          return liveCache.data;
        }
      })();
      return liveCache.promise;
    }
  };
  // 注意：liveAgents 内部会整体替换 liveCache（不是只改字段），所以必须是 let
  let liveCache = { at: 0, data: null, promise: null };

  // -------------------------------------------------------------- theme
  function currentTheme() {
    const attr = document.documentElement.dataset.theme;
    if (attr === 'dark' || attr === 'light') return attr;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  function applyTheme(theme) {
    state.theme = theme;
    document.documentElement.dataset.theme = theme;
    const button = document.getElementById('theme-btn');
    if (button) {
      button.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
      const label = button.querySelector('.theme-btn-label');
      if (label) label.textContent = theme === 'dark' ? '浅色' : '深色';
      button.title = theme === 'dark' ? '切换到浅色（Alt + T）' : '切换到深色（Alt + T）';
    }
    try { TC.storage.setTheme(theme); } catch (err) { /* ignore */ }
  }
  function toggleTheme() {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
  }

  // -------------------------------------------------------------- router
  function parseHash() {
    const rawFull = String(location.hash || '').replace(/^#\/?/, '');
    // 支持 #/projects?team=t_x 这类带查询的路由（qa 复测：旧路由落到默认团队页即因 '?' 混进 path）
    const [rawPath, rawQuery] = rawFull.split('?');
    const query = Object.fromEntries(new URLSearchParams(rawQuery || ''));
    const parts = rawPath.split('/').filter(Boolean).map(part => {
      try { return decodeURIComponent(part); } catch (err) { return part; }
    });
    if (parts[0] === 'chat') return { name: 'chat', teamId: parts[1], memberId: parts[2] };
    if (parts[0] === 'activity') return { name: 'activity' };
    if (parts[0] === 'usage') return { name: 'usage' };
    if (parts[0] === 'demand') return { name: 'demand' };
    if (parts[0] === 'sessions') return { name: 'projects' };
    if (parts[0] === 'projects') {
      // 会话归属项目：/projects/:key/sessions/:memberId
      if (parts[1] && parts[1] !== 'new' && parts[2] === 'sessions' && parts[3]) {
        return { name: 'chat', projectKey: parts[1], memberId: parts[3] };
      }
      return {
        name: parts[1] === 'new' ? 'project-new' : parts[1] ? 'project' : 'projects',
        projectKey: parts[1],
        tab: parts[2] || 'overview',
        query,
      };
    }
    if (parts[0] === 'architecture') return { name: 'architecture' };
    if (parts[0] === 'teams') {
      // 团队页是左树：/teams/:id 直接选中该团队（不再有独立团队详情页）
      return { name: 'teams', selectTeamId: parts[1] || null };
    }
    if (parts[0] === 'roles') return { name: 'roles', roleId: parts[1] || null };
    if (parts[0] === 'data') return { name: 'data' };
    return { name: 'teams' };
  }
    function titleFor(route) {
    if (route.name === 'team') return '团队详情';
    if (route.name === 'chat') return '成员会话';
    if (route.name === 'activity') return '活动';
    if (route.name === 'usage') return '用量';
    if (route.name === 'demand') return '需求';
    if (route.name === 'projects') return '项目';
    if (route.name === 'project-new') return '新建项目';
    if (route.name === 'project') return '项目工作区';
    if (route.name === 'sessions') return '对话';
    if (route.name === 'roles') return '角色模板';
    if (route.name === 'data') return '数据';
    if (route.name === 'architecture') return '架构';
    return '团队';
  }
  // 语言：唯一判定入口（updateNav 与 applyLanguage 共用）
  function isEnglish() {
    return ((new URLSearchParams(location.search).get('lang')) || localStorage.getItem('team-console:lang') || 'zh') === 'en';
  }
  function updateNav(route) {
    const en = isEnglish();
    // team 详情归属「团队」，其余按路由名对齐导航项（chat / roles / data / teams）
    const active = route.name === 'team' || route.name === 'chat' ? 'teams'
      : route.name === 'project' || route.name === 'projects' || route.name === 'project-new' ? 'projects'
        : (route.name === 'sessions' ? 'sessions' : (route.name || 'teams'));
    document.querySelectorAll('.main-nav a').forEach(link => {
      if (link.dataset.nav === active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    const pageTitles = { '活动': 'Activity', '用量': 'Usage', '需求': 'Demand' };
    document.querySelectorAll('main h1').forEach(node => {
      if (!node.dataset.zh) node.dataset.zh = node.textContent;
      node.textContent = en && pageTitles[node.dataset.zh] ? pageTitles[node.dataset.zh] : node.dataset.zh;
    });
    document.querySelectorAll('main .page-sub').forEach(node => {
      if (!node.dataset.zh) node.dataset.zh = node.textContent;
      node.textContent = en ? node.dataset.zh + ' [zh]' : node.dataset.zh;
    });
    const thMap = { '名称': 'Name', '次数': 'Count', 'token': 'Tokens', '成本': 'Cost', '时间': 'Time', '操作': 'Actions', '状态': 'Status' };
    document.querySelectorAll('main th').forEach(node => {
      if (!node.dataset.zh) node.dataset.zh = node.textContent;
      node.textContent = en && thMap[node.dataset.zh] ? thMap[node.dataset.zh] : (en ? node.dataset.zh + ' [zh]' : node.dataset.zh);
    });
    document.querySelectorAll('main .empty-state h3').forEach(node => {
      if (!node.dataset.zh) node.dataset.zh = node.textContent;
      node.textContent = en ? node.dataset.zh + ' [zh]' : node.dataset.zh;
    });
    const uiMap = { '运行中': 'Running', '待审批': 'Awaiting approval', '待回答': 'Awaiting answer', '排队中': 'Queued', '空闲': 'Idle', '已结束': 'Ended', '失败': 'Failed', '全部': 'All', '错误': 'Errors', '任务状态': 'Task status', '目标': 'Goal', '播放': 'Play', '暂停': 'Pause', '关闭': 'Close', '保存': 'Save' };
    document.querySelectorAll('main button, main .agent-status span').forEach(node => {
      if (!node.dataset.zh) node.dataset.zh = node.textContent;
      const base = node.dataset.zh.replace(/\s+\d+$/, '');
      node.textContent = en && uiMap[base] ? node.dataset.zh.replace(base, uiMap[base]) : node.dataset.zh;
    });
  }

  async function projectsPage(app, query = {}) {
    const page = U.h('div', { class: 'stack' },
      U.h('div', { class: 'page-head' }, U.h('div', { class: 'page-head-text' }, U.h('h1', { tabindex: '-1' }, '项目'), U.h('p', { class: 'page-sub' }, '哪些项目被谁接管、现在怎么样。')),
        U.h('div', { class: 'page-actions' }, U.btn('新建项目', { kind: 'primary', icon: 'plus', onClick: () => app.navigate('#/projects/new') }))),
      U.h('div', { class: 'stack', id: 'projects-list' }, U.h('p', { class: 'small faint' }, '读取 projects.list…')));
    const box = page.querySelector('#projects-list');
    try {
      const res = state.host && state.host.projects && state.host.projects.list ? await state.host.projects.list({}) : null;
      // Host projects.list 返回**数组**（qa 复测：读 res.items 导致永远走 snapshot 回退）
      let items = Array.isArray(res) ? res : ((res && (res.items || res.projects)) || []);
      const teamFilter = new URLSearchParams(location.search).get('team');
      if (teamFilter) items = items.filter(project => (project.takeoverTeamId || project.teamId) === teamFilter);
      const filtered = query && query.team ? items.filter(project => project.teamId === query.team) : items;
      box.textContent = '';
      if (res && res.unsupported) { box.appendChild(U.h('p', { class: 'small muted' }, '项目接口未接通 · ' + (res.reason || 'unsupported'))); return page; }
      if (!filtered.length) {
        const snapshot = state.host.snapshot();
        const groups = {};
        (snapshot.runs || []).forEach(run => { (groups[run.projectKey || 'unbound'] = groups[run.projectKey || 'unbound'] || []).push(run); });
        Object.keys(groups).forEach(key => box.appendChild(U.h('button', { type: 'button', class: 'panel', style: { textAlign: 'left' }, onClick: () => app.navigate('#/projects/' + key) },
          U.h('div', { class: 'panel-body' }, U.h('b', null, key === 'unbound' ? '未关联项目' : key), U.h('p', { class: 'small muted' }, key === 'unbound' ? '仅历史 run，未绑定 project.json' : (groups[key][0].projectRoot || '—') + ' · ' + groups[key].length + ' 次运行')))));
        if (!Object.keys(groups).length) box.appendChild(U.emptyState({ icon: 'folder', title: '还没有项目', desc: '新建项目并选择接管团队。', actions: [U.btn('新建项目', { kind: 'primary', onClick: () => app.navigate('#/projects/new') })] }));
        return page;
      }
      filtered.forEach(project => box.appendChild(U.h('button', { type: 'button', class: 'panel', style: { textAlign: 'left' }, onClick: () => app.navigate('#/projects/' + (project.projectKey || project.key)) },
        U.h('div', { class: 'panel-body' }, U.h('div', { class: 'row' },
          U.h('b', null, project.displayName || project.projectKey),
          U.badge(project.runState || 'no-run', project.runState === 'running' ? 'ok' : 'muted'),
          project.tasksCount != null ? U.badge(project.tasksCount + ' 任务', 'muted') : null,
          project.blocked ? U.badge('阻塞', 'danger', { title: project.blocked.reason || 'blocked' }) : null,
          U.h('span', { class: 'spacer' }),
          U.h('span', { class: 'small faint' }, project.teamName ? '接管 ' + project.teamName : (project.teamId ? '接管 ' + project.teamId : '未选团队'))),
          U.h('p', { class: 'small muted' }, (project.rootPath || project.normalizedRoot || project.root || '—') + (project.activeMembers ? ' · ' + project.activeMembers + ' 活跃成员' : ''))))));
    } catch (err) { box.textContent = ''; box.appendChild(U.h('p', { class: 'small muted' }, '项目不可用 · ' + (err.message || err.code))); }
    return page;
  }

    function renderMarkdown(text) {
      const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const inline = (s) => esc(s)
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\*([^*]+)\*/g, '<em>$1</em>');
      const lines = String(text ?? '').split(/\r?\n/);
      let html = '';
      let inCode = false;
      let inList = false;
      for (const raw of lines) {
        const line = raw.replace(/\s+$/, '');
        if (/^```/.test(line)) {
          if (inList) { html += '</ul>'; inList = false; }
          html += inCode ? '</code></pre>' : '<pre><code>';
          inCode = !inCode;
          continue;
        }
        if (inCode) { html += esc(raw) + '\n'; continue; }
        const heading = /^(#{1,4})\s+(.*)$/.exec(line);
        if (heading) {
          if (inList) { html += '</ul>'; inList = false; }
          const level = Math.min(heading[1].length + 2, 6);
          html += '<h' + level + '>' + inline(heading[2]) + '</h' + level + '>';
          continue;
        }
        const item = /^\s*[-*]\s+(.*)$/.exec(line);
        if (item) {
          if (!inList) { html += '<ul>'; inList = true; }
          html += '<li>' + inline(item[1]) + '</li>';
          continue;
        }
        if (inList) { html += '</ul>'; inList = false; }
        if (line.trim() === '') { html += '<p></p>'; continue; }
        html += '<p>' + inline(line) + '</p>';
      }
      if (inList) html += '</ul>';
      if (inCode) html += '</code></pre>';
      return html || '<p class="small muted">还没有内容</p>';
  function newProjectPage(app) {
    }
    const name = U.input({ placeholder: '项目显示名' });
    const root = U.input({ placeholder: 'D:\\Projects\\my-project' });
    const teams = (state.host && state.host.snapshot().teams) || [];
    const team = U.select({}, [{ value: '', label: '稍后选择团队' }].concat(teams.map(t => ({ value: t.id, label: t.displayName }))));
    const err = U.h('p', { class: 'small', style: { color: 'var(--danger)' } });
    return U.h('div', { class: 'stack' },
      U.h('div', { class: 'page-head' }, U.h('div', { class: 'page-head-text' }, U.h('h1', { tabindex: '-1' }, '新建项目'), U.h('p', { class: 'page-sub' }, '名称 → 目录 → 选团队 → 自动 staged run。'))),
      U.h('div', { class: 'panel' }, U.h('div', { class: 'panel-body stack' }, U.field({ label: '显示名', control: name }), U.field({ label: '根目录', control: root }), U.field({ label: '接管团队', control: team }), err,
        U.h('div', { class: 'row' }, U.btn('创建项目', { kind: 'primary', onClick: async () => {
          try {
            const res = await state.host.projects.create({ displayName: name.value.trim(), rootPath: root.value.trim(), teamId: team.value || undefined });
            const project = res && (res.project || res);
            U.toast('项目已创建' + (team.value ? '，已创建 staged run 等待批准' : ''), { tone: 'ok' });
            app.navigate('#/projects/' + (project.projectKey || project.key || ''));
          } catch (e) { err.textContent = (e.code || 'tc/validation') + ' ' + (e.message || '创建失败'); }
        } })))));
  }

  function projectWorkspace(app, key, tab) {
    const page = U.h('div', { class: 'stack' });
    const header = U.h('div', { class: 'page-head' }, U.h('div', { class: 'page-head-text' }, U.h('h1', { tabindex: '-1' }, key || '项目'), U.h('p', { class: 'page-sub' }, '项目工作区：运行控制在这里，不在团队页。')));
    page.appendChild(header);
    page.appendChild(U.tabs({ label: '项目工作区页签', active: tab || 'overview', onChange: id => app.navigate('#/projects/' + key + '/' + id), items: [
      { id: 'overview', label: '概览' }, { id: 'plan', label: '计划' }, { id: 'board', label: '看板' }, { id: 'members', label: '成员' }, { id: 'sessions', label: '对话' }, { id: 'timeline', label: '时间线' }, { id: 'settings', label: '设置' }
    ] }));
    const body = U.h('div', { class: 'stack' }, U.h('p', { class: 'small faint' }, '读取 projects.get…'));
    page.appendChild(body);
    (async () => {
      try {
        const res = state.host.projects && state.host.projects.get ? await state.host.projects.get({ projectKey: key }) : null;
        // Host projects.get 形状：{ project, team, runs[] }（qa 复测：此前按平铺对象读 → no-run/未选团队）
        const project = (res && (res.project || res)) || {};
        const team = (res && res.team) || null;
        let runs = (res && Array.isArray(res.runs) ? res.runs : [])
          .slice()
          .sort((a, b) => M.timeValue(b.startedAt || b.createdAt) - M.timeValue(a.startedAt || a.createdAt));
        if (!runs.length && state.host.runs && state.host.runs.list) {
          try { const rl = await state.host.runs.list({ projectKey: key }); const list = (rl && (rl.items || rl.runs)) || rl || []; runs = (Array.isArray(list) ? list : []).slice().sort((a, b) => M.timeValue(b.startedAt || b.createdAt) - M.timeValue(a.startedAt || a.createdAt)); } catch (e) { /* ignore */ }
        }
        // 统一 run 标识：projects.get 摘要用 runId，runs.list 用 id（qa 复测：混用导致 runId 必填）
        runs = runs.map(item => Object.assign({}, item, { runId: item.runId || item.id }));
        const run = runs[0] || null;
        const aggMembers = (res && res.members) || project.members || null;
        const aggTasksCount = (res && res.tasksCount != null) ? res.tasksCount : (run && run.tasksCount != null ? run.tasksCount : (run && Array.isArray(run.tasks) ? run.tasks.length : null));
        const aggNextAction = (res && res.nextAction) || project.nextAction || 'none';
        body.textContent = '';
        const teamId = (team && (team.id || team.teamId)) || project.takeoverTeamId || project.teamId;
        // 头部用真实项目/团队/运行状态（此前只显示项目 key，用户感觉"不知道自己站在哪"）
        header.textContent = '';
        const runStateLabel = run ? (run.state || 'unknown') : 'no-run';
        const headerTeamId = (team && (team.id || team.teamId)) || project.teamId || (run && run.teamId) || null;
        const headerTeamName = (team && (team.displayName || team.id))
          || ((state.host.snapshot().teams || []).find(t => t.id === headerTeamId) || {}).displayName
          || headerTeamId || '未选';
        const headerLead = (team && (team.members || []).find(m => m.id === team.leaderId)) || null;
        header.appendChild(U.h('div', { class: 'page-head-text' },
          U.h('h1', { tabindex: '-1' }, project.displayName || key),
          U.h('p', { class: 'page-sub' },
            (project.rootPath || project.normalizedRoot || '—')
            + ' · 执行团队 ' + headerTeamName
            + ' · 总负责人 ' + (headerLead ? headerLead.displayName : '未设（团队需有队长）')
            + ' · 运行 ' + runStateLabel
            + (run && run.teamSharedPrompt ? ' · 团队约定：' + String(run.teamSharedPrompt).slice(0, 40) : ''))));
        if (tab === 'plan') {
          const briefApi = {
            get: (args) => state.host.optional('projects.brief.get', args),
            set: (args) => state.host.optional('projects.brief.set', args),
            append: (args) => state.host.optional('projects.brief.append', args),
          };
          const panel = U.h('div', { class: 'panel' });
          body.appendChild(panel);
          const brief = await briefApi.get({ projectKey: key }).catch(() => null);
          if (!brief) { panel.appendChild(U.h('div', { class: 'panel-body' }, U.h('p', { class: 'small muted' }, '读取项目计划失败'))); return; }
          const docs = Object.assign({ goal: '', scope: '', requirements: '', design: '', constraints: '', acceptance: '', decisions: '' }, brief.docs || {});
          const sections = [['goal', '目标'], ['scope', '范围'], ['requirements', '需求'], ['design', '设计'], ['constraints', '约束'], ['acceptance', '验收'], ['decisions', '决策']];
          let active = 'goal';
          const title = U.h('h3', null, '目标');
          const dirty = U.badge('未保存', 'warn');
          dirty.style.display = 'none';
          const versionBadge = U.badge('v' + (brief.version || 1), 'muted');
          const editor = U.textarea({ rows: '18', placeholder: '用 Markdown 写文档：# 标题、- 列表、**重点**、代码块', style: { fontFamily: 'var(--mono)', fontSize: '12.5px', minHeight: '320px' } });
          const preview = document.createElement('div');
          preview.className = 'md-preview panel-body';
          const nav = U.h('div', { class: 'doc-nav' });
          const buttons = {};
          const err = U.h('p', { class: 'small danger' });
          function show() {
            editor.value = docs[active] || '';
            title.textContent = (sections.find(s => s[0] === active) || [, ''])[1];
            preview.innerHTML = renderMarkdown(docs[active] || '');
            Object.entries(buttons).forEach(([id, btn]) => btn.classList.toggle('active', id === active));
          }
          sections.forEach(([id, label]) => {
            const btn = U.btn(label, { size: 'sm', onClick: () => { active = id; show(); } });
            buttons[id] = btn;
            nav.appendChild(btn);
          });
          editor.addEventListener('input', () => {
            docs[active] = editor.value;
            preview.innerHTML = renderMarkdown(editor.value);
            dirty.style.display = '';
          });
          const saveBtn = U.btn('保存文档', { kind: 'primary', size: 'sm', onClick: async () => {
            try {
              const saved = await briefApi.set({ projectKey: key, brief: Object.assign({}, brief, { docs }) });
              brief.version = saved.version;
              brief.updatedAt = saved.updatedAt;
              versionBadge.textContent = 'v' + saved.version;
              versionBadge.title = '保存于 ' + String(saved.updatedAt || '').slice(0, 19).replace('T', ' ');
              dirty.style.display = 'none';
              U.toast('计划文档已保存 v' + saved.version + '（成员下一轮收到新版摘要）', { tone: 'ok' });
            } catch (e) { err.textContent = (e.code || 'tc/validation') + ' ' + (e.message || '保存失败'); }
          } });
          const templateBtn = U.btn('重构模板', { size: 'sm', onClick: () => {
            docs.goal = '## 目标\n\n把现有项目重构成可维护、可测试的结构，**行为保持不变**。\n\n- 为什么要重构：\n- 成功后希望得到：\n';
            docs.scope = '## 范围\n\n### 做\n- 模块边界与目录结构\n- 关键接口抽象\n- 测试补齐与回归\n\n### 不做\n- 不改对外 API / 数据格式\n- 不引入新框架（除非计划批准）\n';
            docs.requirements = '## 需求（重构专项）\n\n- [ ] R1 建立基线：现有构建/测试命令必须全绿\n- [ ] R2 明确模块边界与依赖方向\n- [ ] R3 为关键路径补回归测试\n- [ ] R4 小步重构，每步可运行、可回滚\n- [ ] R5 删除死代码/重复实现\n';
            docs.design = '## 设计\n\n### 现状\n- 入口：\n- 核心模块：\n- 数据流：\n\n### 目标结构\n```\nsrc/\n  ...\n```\n\n### 重构步骤\n1. 加测试锁行为\n2. 抽接口/移文件（不改行为）\n3. 替换实现\n4. 删除旧代码\n';
            docs.constraints = '## 约束\n\n- 不改变对外行为与数据格式\n- 每步必须通过现有测试\n- 不引入未批准的新依赖\n- 不删除用户数据\n';
            docs.acceptance = '## 验收\n\n- [ ] 构建通过\n- [ ] 现有测试全绿 + 新增回归测试\n- [ ] 关键路径手工验证\n- [ ] diff 可逐步回滚\n';
            docs.decisions = '## 决策记录\n\n- 决定：先补测试再重构；原因：没有回归保护的重构等于赌博。\n';
            active = 'goal';
            show();
            dirty.style.display = '';
          } });
          panel.appendChild(U.h('div', { class: 'panel-head' }, U.h('h2', null, '项目计划 · 文档'), versionBadge, dirty, U.h('span', { class: 'spacer' }), templateBtn, saveBtn));
          panel.appendChild(U.h('div', { class: 'panel-body stack' },
            nav,
            U.h('div', { class: 'doc-grid' },
              U.h('div', { class: 'doc-pane' }, title, editor),
              U.h('div', { class: 'doc-pane' }, U.h('h3', null, '预览'), preview)),
            U.h('p', { class: 'small faint' }, '文档会进入成员上下文（摘要 ≤1600 字）。需求/设计请写背景、约束、验收，不要只写一行。'),
            err));
          show();
          return;
        }
        if (tab === 'board') {
          if (run) {
            const boardTeamId = run.teamId || teamId || project.teamId || null;
            if (!boardTeamId) {
              body.appendChild(U.emptyState({ icon: 'users', title: '项目还没有接管团队', desc: '到「设置」选择接管团队后再看板；旧数据可从运行记录里回填团队。', actions: [U.btn('去设置', { kind: 'primary', onClick: () => app.navigate('#/projects/' + key + '/settings') })] }));
              return;
            }
            // 预取 run 快照（remote 是 Promise），交给 board 的 runInfo 使用
            let runInfo = null;
            if (!Array.isArray(run.tasks)) {
              try { runInfo = await state.host.runs.snapshot({ runId: run.runId }); } catch (e) { runInfo = null; }
            }
            body.appendChild(TC.views.board.render(app, boardTeamId, {
              projectKey: key,
              runs: runs,
              projectName: project.displayName || project.name || key,
              skipGate: true,
              skipGoal: true,
              runInfo: runInfo ? { [run.runId]: runInfo } : {},
            }));
          }
          else body.appendChild(U.emptyState({ icon: 'play', title: '还没有运行', desc: '先在概览批准一次接管。' }));
          return;
        }
        if (tab === 'members') {
          const members = aggMembers || [];
          body.appendChild(U.h('div', { class: 'panel' },
            U.h('div', { class: 'panel-head' }, U.h('h2', null, '成员 (' + members.length + ')')),
            U.h('div', { class: 'panel-body stack' }, aggMembers === null
              ? U.h('p', { class: 'small muted' }, '成员聚合不可用 · ' + ((res && (res.reasons || []).join('；')) || 'projects.get.members 缺失'))
              : (members.length ? members.map(m => U.h('button', { type: 'button', class: 'member-row', onClick: () => app.navigate('#/projects/' + key + '/sessions/' + m.id) },
                U.avatar(m.displayName, { seed: m.id, size: 28 }),
                U.h('span', { class: 'member-row-main' },
                  U.h('b', null, m.displayName),
                  U.h('span', { class: 'member-row-sub' }, (m.roleName || '成员') + (m.status ? ' · ' + m.status : ''))),
                U.h('span', { class: 'spacer' }),
                m.unread ? U.badge(m.unread + ' 未读', 'warn') : null,
                U.h('span', { class: 'member-row-time small faint' }, m.lastMessageAt ? U.fmtTime(m.lastMessageAt) : '—')))
                : U.emptyState({ icon: 'users', title: '项目还没有成员', desc: '先让执行团队接管并拉起该项目。' })))));
          return;
        }
        if (tab === 'messages') {
          let messages = null;
          if (run) {
            try {
              const raw = await state.host.runs.messages({ runId: run.runId });
              messages = Array.isArray(raw) ? raw : ((raw && (raw.items || raw.messages)) || null);
            } catch (e) { messages = null; }
          }
          body.appendChild(TC.views.collab.renderMessages(app, teamId, {
            projectKey: key,
            runs: runs,
            ...(messages ? { messages } : {}),
          }));
          return;
        }
        if (tab === 'timeline') {
          if (run && team) body.appendChild(TC.views.collab.timeline(app, team, run));
          else body.appendChild(U.h('p', { class: 'small muted' }, '暂无运行，无法生成时间线'));
          return;
        }
        if (tab === 'sessions') {
          const members = aggMembers || [];
          const list = U.h('div', { class: 'stack' });
          members.forEach(member => {
            const unread = member.unread || 0;
            const last = member.lastMessageAt ? U.fmtTime(member.lastMessageAt) : '—';
            list.appendChild(U.h('button', { type: 'button', class: 'chat-tree-item', onClick: () => app.navigate('#/projects/' + key + '/sessions/' + member.id) },
              U.avatar(member.displayName, { seed: member.id, size: 24 }),
              U.h('span', null, member.displayName), U.h('span', { class: 'small faint' }, (member.roleName || '') + ' · ' + (member.status || 'idle') + ' · 最近 ' + last + (member.hasProjectSession ? ' · 会话' : '')),
              U.h('span', { class: 'spacer' }), unread ? U.badge(unread + ' 未读', 'warn') : null));
          });
          body.appendChild(U.h('div', { class: 'panel' }, U.h('div', { class: 'panel-head' }, U.h('h2', null, '本项目的成员对话（每个 agent 一条）')), U.h('div', { class: 'panel-body stack' }, aggMembers === null ? U.h('p', { class: 'small muted' }, '成员聚合不可用 · ' + ((res && (res.reasons || []).join('；')) || 'projects.get.members 缺失')) : (members.length ? list : U.emptyState({ icon: 'users', title: '项目还没有成员对话', desc: '先让团队接管并拉起该项目。' })))));
          return;
        }
        if (tab === 'settings') {
          const projectsApi = state.host.projects;
          const teams = state.host.snapshot().teams || [];
          const select = U.select({ value: teamId || '' }, teams.map(t => ({ value: t.id, label: t.displayName })));
          const err = U.h('p', { class: 'small', style: { color: 'var(--danger)' } });
          body.appendChild(U.h('div', { class: 'panel' }, U.h('div', { class: 'panel-head' }, U.h('h2', null, '项目设置')), U.h('div', { class: 'panel-body stack' },
            U.field({ label: '接管团队', control: select }), U.h('p', { class: 'small faint' }, run && ['running', 'staged', 'paused', 'resuming', 'pausing'].includes(run.state) ? '有活跃 run：换团队需先停止当前运行（tc/conflict）' : '无活跃 run，可立即切换接管团队。'), err,
            U.btn('保存接管团队', { kind: 'primary', size: 'sm', onClick: async () => { try { await state.host.projects.setTeam({ projectKey: key, teamId: select.value }); U.toast('接管团队已更新', { tone: 'ok' }); app.render(true); } catch (e) { err.textContent = (e.code || 'tc/conflict') + ' ' + (e.message || '保存失败'); } } }))));
          const wf = project.workflow || project.workflowConfig || {};
          const wfKind = U.input({ value: wf.trackerKind || wf.tracker && wf.tracker.kind || 'local' });
          const wfRoot = U.input({ value: wf.workspaceRoot || wf.workspace && wf.workspace.root || '' });
          const wfTurns = U.input({ type: 'number', value: String(wf.maxTurns == null ? 12 : wf.maxTurns) });
          const wfAgents = U.input({ type: 'number', value: String(wf.maxConcurrentAgents == null ? 1 : wf.maxConcurrentAgents) });
          const wfHook = U.input({ value: wf.hooksAfterCreate || wf.hooks && wf.hooks.after_create || '' });
          const wfPrompt = U.textarea({ rows: '4', value: wf.body || wf.prompt || '' });
          const wfErr = U.h('p', { class: 'small', style: { color: 'var(--danger)' } });
          const wfStatus = U.h('span', { class: 'small faint' }, '');
          const workflowApi = projectsApi.workflow;
          // 初值：Host 的 workflow.get（project.workflow 不保证携带）
          if (workflowApi && typeof workflowApi.get === 'function') {
            workflowApi.get({ projectKey: key }).then(res => {
              const saved = (res && (res.workflow || res)) || {};
              wfKind.value = (saved.tracker && saved.tracker.kind) || saved.trackerKind || wfKind.value;
              wfRoot.value = (saved.workspace && saved.workspace.root) || saved.workspaceRoot || wfRoot.value;
              if (saved.agent) {
                wfTurns.value = String(saved.agent.maxTurns != null ? saved.agent.maxTurns : wfTurns.value);
                wfAgents.value = String(saved.agent.maxConcurrentAgents != null ? saved.agent.maxConcurrentAgents : wfAgents.value);
              } else {
                wfTurns.value = String(saved.maxTurns != null ? saved.maxTurns : wfTurns.value);
                wfAgents.value = String(saved.maxConcurrentAgents != null ? saved.maxConcurrentAgents : wfAgents.value);
              }
              wfHook.value = (saved.hooks && saved.hooks.after_create) || saved.hooksAfterCreate || wfHook.value;
              wfPrompt.value = saved.body != null ? saved.body : (saved.prompt != null ? saved.prompt : wfPrompt.value);
            }).catch(() => { /* 读取失败保留默认，保存时由 Host 校验 */ });
          }
          body.appendChild(U.h('div', { class: 'panel' }, U.h('div', { class: 'panel-head' }, U.h('h2', null, 'WORKFLOW.md'), U.h('span', { class: 'spacer' }), U.h('span', { class: 'small faint' }, 'projects.workflow.set')),
            U.h('div', { class: 'panel-body stack' },
              U.h('div', { class: 'form-grid' }, U.field({ label: 'tracker kind', control: wfKind }), U.field({ label: 'workspace.root', control: wfRoot })),
              U.h('div', { class: 'form-grid' }, U.field({ label: 'maxTurns', control: wfTurns }), U.field({ label: 'maxConcurrentAgents', control: wfAgents }), U.field({ label: 'hooks.after_create', control: wfHook })),
              U.field({ label: '正文 prompt', control: wfPrompt }), wfErr, wfStatus,
              U.h('div', { class: 'row' },
              U.btn('保存 WORKFLOW', { kind: 'primary', size: 'sm', onClick: async () => {
                try {
                  // Host 契约是嵌套结构：{tracker:{kind}, workspace:{root}, agent:{maxTurns,maxConcurrentAgents}, hooks, prompt}
                  const workflow = {
                    tracker: { kind: wfKind.value.trim() },
                    workspace: { root: wfRoot.value.trim() },
                    agent: { maxTurns: Number(wfTurns.value), maxConcurrentAgents: Number(wfAgents.value) },
                    hooks: { after_create: wfHook.value.trim() },
                    body: wfPrompt.value,
                  };
                  await workflowApi.set({ projectKey: key, workflow });
                  const back = await workflowApi.get({ projectKey: key });
                  const saved = (back && (back.workflow || back)) || {};
                  wfKind.value = (saved.tracker && saved.tracker.kind) || saved.trackerKind || wfKind.value;
                  wfRoot.value = saved.workspaceRoot || (saved.workspace && saved.workspace.root) || wfRoot.value;
                  wfTurns.value = String(saved.agent && saved.agent.maxTurns != null ? saved.agent.maxTurns : (saved.maxTurns != null ? saved.maxTurns : wfTurns.value));
                  wfAgents.value = String(saved.agent && saved.agent.maxConcurrentAgents != null ? saved.agent.maxConcurrentAgents : (saved.maxConcurrentAgents != null ? saved.maxConcurrentAgents : wfAgents.value));
                  wfHook.value = saved.hooksAfterCreate || (saved.hooks && saved.hooks.after_create) || wfHook.value;
                  wfPrompt.value = saved.body != null ? saved.body : (saved.prompt != null ? saved.prompt : wfPrompt.value);
                  wfStatus.textContent = '已保存并回读 · ' + U.fmtClock(new Date());
                  U.toast('WORKFLOW 已保存并回读', { tone: 'ok' });
                } catch (e) { wfErr.textContent = (e.code || 'tc/validation') + ' ' + (e.message || '保存失败'); }
              } }),
              U.btn('重置为默认', { size: 'sm', onClick: async () => {
                const ok = await U.confirmDialog({ title: '重置 WORKFLOW', message: '恢复默认 tracker/workspace/maxTurns/maxConcurrentAgents/hooks/prompt？', confirmLabel: '重置', danger: true });
                if (!ok) return;
                try { await workflowApi.set({ projectKey: key, workflow: { tracker: { kind: 'local' }, workspace: { root: wfRoot.value.trim() }, agent: { maxTurns: 20, maxConcurrentAgents: 1 }, hooks: { after_create: '' }, body: '' } }); U.toast('已重置为默认', { tone: 'ok' }); app.render(true); } catch (e) { wfErr.textContent = (e.code || 'tc/validation') + ' ' + (e.message || '重置失败'); }
              } })))));
          return;
        }
        const nextActionBtn = aggNextAction === 'approve'
          ? U.btn('批准并启动', { kind: 'primary', size: 'sm', onClick: async () => { try { await state.host.runs.approve({ runId: run && (run.id || run.runId), projectKey: key }); app.render(true); } catch (e) { U.hostErrorToast(e); } } })
          : aggNextAction === 'resume'
            ? U.btn('恢复运行', { kind: 'primary', size: 'sm', onClick: async () => { try { await state.host.runs.resume({ runId: run && (run.id || run.runId), projectKey: key }); app.render(); } catch (e) { U.hostErrorToast(e); } } })
            : aggNextAction === 'open-board'
              ? U.btn('打开看板', { size: 'sm', onClick: () => app.navigate('#/projects/' + key + '/board') })
              : U.btn('去团队', { size: 'sm', onClick: () => app.navigate('#/teams' + (teamId ? '/' + teamId : '')) });
        // 概览只回答"下一步做什么"，不重复头部已展示的项目名/团队/主按钮
        const nextHint = run == null
          ? '还没有运行：到「设置」选接管团队并拉起，或从项目列表重新创建。'
          : run.state === 'staged'
            ? '待批准：点右上角「批准并启动」，成员会被拉起并各自建立会话。'
            : run.state === 'running'
              ? '运行中：到「看板」看任务与证据，或到「对话」跟某个成员对话。'
              : run.state === 'paused'
                ? '已暂停：右上角「恢复运行」继续；有 blocked 时先解决。'
                : '已结束：可查看历史、清理工作区，或换团队后重新运行。';
        // 成员地图：一眼看出谁空闲/等待/在工作/卡住；任务闭环也需要它
        const runTasks = (run && Array.isArray(run.tasks)) ? run.tasks : [];
        const runMembers = (run && Array.isArray(run.members) && run.members.length ? run.members : (team && team.members) || []);
        if (runMembers.length) {
          const cards = runMembers.map(member => {
            const owned = runTasks.filter(task => task.owner === member.id || task.memberId === member.id);
            const doing = owned.find(task => task.status === 'doing');
            const pending = owned.filter(task => task.status === 'todo' || task.status === 'pending' || task.status == null);
            const done = owned.filter(task => task.status === 'done');
            const stalled = owned.some(task => task.stalled === true);
            const state = stalled ? 'stalled' : doing ? 'working' : pending.length ? 'waiting' : 'idle';
            const label = stalled ? '需催促' : doing ? '工作中' : pending.length ? '等待中' : '空闲';
            const bar = U.h('span', { class: 'member-card-bar' }, U.h('span', { style: { width: owned.length ? Math.round(done.length / owned.length * 100) + '%' : '0%' } }));
            const main = U.h('div', { class: 'member-card-main' },
              U.h('b', null, member.displayName),
              U.h('span', { class: 'small faint' }, label + (doing ? ' · ' + (doing.subject || doing.title || doing.id) : pending.length ? ' · ' + pending.length + ' 待办' : '')),
              bar);
            const tail = stalled
              ? U.btn('催促', { size: 'sm', kind: 'warn', onClick: async () => {
                try { await state.host.optional('runs.sendMessage', { runId: run && (run.id || run.runId), to: member.id, text: '请汇报当前任务进展；如已完成，请在任务板把状态更新为 completed 并说明结果。' }); U.toast('已催促 ' + member.displayName, { tone: 'ok' }); } catch (e) { U.hostErrorToast(e); }
              } })
              : U.h('span', { class: 'small faint' }, done.length + '/' + owned.length);
            return U.h('div', { class: 'member-card ' + state },
              U.avatar(member.displayName, { seed: member.id, size: 28 }), main, tail);
          });
          body.appendChild(U.h('div', { class: 'panel' },
            U.h('div', { class: 'panel-head' },
              U.h('h2', null, '团队地图'),
              U.h('span', { class: 'small faint' }, runTasks.filter(t => t.status === 'done').length + '/' + runTasks.length + ' 任务已闭环'),
              U.h('span', { class: 'spacer' }),
              U.btn('同步任务状态', { size: 'sm', onClick: async () => {
                try { const out = await state.host.optional('runs.reconcileTasks', { runId: run && (run.id || run.runId), projectKey: key }); U.toast(out && out.unsupported ? '官方任务板不可用：' + out.reason : '已同步：闭环 ' + (out.closed || 0) + '，卡住 ' + (out.stalled || 0), { tone: out && out.unsupported ? 'warn' : 'ok' }); app.render(true); } catch (e) { U.hostErrorToast(e); }
              } })),
            U.h('div', { class: 'panel-body member-map' }, cards)));
        }
        body.appendChild(U.h('div', { class: 'panel project-next' }, U.h('div', { class: 'panel-body stack' },
          U.h('div', { class: 'row' }, U.h('b', null, '下一步'), U.h('span', { class: 'spacer' }),
            aggTasksCount != null ? U.badge(aggTasksCount + ' 任务', 'muted') : null,
            run && run.blocked ? U.badge('blocked', 'danger') : null,
            run ? U.badge(run.state, 'muted') : null,
            nextActionBtn))));
        if (!run) body.appendChild(U.emptyState({ icon: 'play', title: '还没有运行', desc: '在项目设置选择团队并拉起。' }));
      } catch (err) { body.textContent = ''; body.appendChild(U.h('p', { class: 'small muted' }, '项目不可用 · ' + (err.message || err.code || 'projects.get 未接通'))); }
    })();
    return page;
  }

  /** 系统架构：关系链 + 全流程 + 页面地图（系统的"说明文档"在界面里的入口） */
  function architecturePage(app) {
    const chain = [
      ['项目', '名称 + 目录 + 目标', ''],
      ['团队', '队长 + 成员 + 共享上下文', '绑定'],
      ['成员', 'agent，自带 profile', '包含'],
      ['模板', '43 个内置角色 / 自定义', '来源'],
    ];
    const steps = [
      ['提需求', '用户只说目标，不搭脚手架。'],
      ['建项目', '项目总负责人创建项目（名称 + 目录）。'],
      ['搭团队', '用现成团队 / 从模板建 / 自定义成员。'],
      ['写计划', '目标、范围、需求、设计、约束、验收（Markdown 文档）。'],
      ['批准运行', '队长拆任务为 DAG，成员带计划摘要执行。'],
      ['执行取证', '命令、退出码、diff、测试作为证据。'],
      ['验收交付', '按验收标准核对，不通过回计划/修复。'],
      ['需求变更', '随时追加 → 写回计划 → 成员下一轮自动收到。'],
    ];
    const pages = [
      ['项目 → 计划', '目标/需求/设计/验收（Living Spec 文档）'],
      ['项目 → 概览', '状态、团队地图、下一步'],
      ['项目 → 看板', '任务 DAG、证据、blocked'],
      ['项目 → 成员 / 对话', '成员列表、逐成员对话'],
      ['项目 → 设置', '绑定团队、WORKFLOW、危险区'],
      ['团队', '建团队、招人、成员 profile'],
      ['数据', '导出/导入、用量与成本'],
    ];
    return U.h('div', { class: 'stack' },
      U.h('div', { class: 'page-head' }, U.h('div', { class: 'page-head-text' },
        U.h('h1', { tabindex: '-1' }, '系统架构'),
        U.h('p', { class: 'page-sub' }, '一张图看懂：谁负责什么、从需求到交付怎么流、每个页面在哪一步。'))),
      U.h('div', { class: 'panel' }, U.h('div', { class: 'panel-head' }, U.h('h2', null, '关系链')),
        U.h('div', { class: 'panel-body stack' },
          U.h('div', { class: 'arch-chain' }, chain.map(([name, desc, label], index) => U.h('span', { class: 'arch-chain' },
            index > 0 ? U.h('span', { class: 'arch-arrow' }, '→') : null,
            U.h('span', { class: 'arch-node' }, U.h('b', null, name), U.h('span', { class: 'small faint' }, desc)))),
          U.h('p', { class: 'small muted' }, '项目只绑定一个执行团队；团队包含成员；成员来自模板（角色）。模板只是招聘模板，成员保存后配置固化。'))),
      U.h('div', { class: 'panel' }, U.h('div', { class: 'panel-head' }, U.h('h2', null, '全流程')),
        U.h('div', { class: 'panel-body' }, U.h('div', { class: 'arch-flow' },
          steps.map(([title, desc]) => U.h('div', { class: 'arch-step' }, U.h('b', null, title), U.h('span', { class: 'small faint' }, desc)))))),
      U.h('div', { class: 'panel' }, U.h('div', { class: 'panel-head' }, U.h('h2', null, '页面地图')),
        U.h('div', { class: 'panel-body' }, U.h('div', { class: 'table-wrap' }, U.h('table', { class: 'data' },
          U.h('thead', null, U.h('tr', null, U.h('th', null, '页面'), U.h('th', null, '在流程里的位置'))),
          U.h('tbody', null, pages.map(([page, role]) => U.h('tr', null, U.h('td', null, page), U.h('td', null, role))))))))));
  }

  async function sessionsPage(app) {
    const page = U.h('div', { class: 'stack' },
      U.h('div', { class: 'page-head' }, U.h('div', { class: 'page-head-text' }, U.h('h1', { tabindex: '-1' }, '会话'), U.h('p', { class: 'page-sub' }, '正在进行的项目接管；一行 = 项目 × 团队 × active run。'))),
      U.h('div', { class: 'stack', id: 'sessions-list' }, U.h('p', { class: 'small faint' }, '读取 sessions.list…')));
    const box = page.querySelector('#sessions-list');
    try {
      // 优先 sessions.list（Host 聚合：项目 × 团队 × active run）；未接通回退 snapshot
      let items = [];
      if (state.host.sessions && typeof state.host.sessions.list === 'function') {
        const res = await state.host.sessions.list({});
        items = Array.isArray(res) ? res : ((res && res.items) || []);
      }
      if (!items.length) {
        const snapshot = state.host.snapshot();
        const activeStates = ['staged', 'running', 'pausing', 'paused', 'resuming', 'partial'];
        items = (snapshot.runs || []).filter(r => activeStates.includes(r.state)).map(r => ({
          projectKey: r.projectKey, projectName: r.projectRoot || r.projectKey,
          teamId: r.teamId, teamName: (snapshot.teams || []).find(t => t.id === r.teamId)?.displayName || r.teamId,
          runState: r.state, lastActivityAt: r.updatedAt || r.startedAt,
        }));
      }
      box.textContent = '';
      if (!items.length) { box.appendChild(U.emptyState({ icon: 'users', title: '当前没有进行中的项目接管', desc: '去项目页选择团队接管。', actions: [U.btn('去项目', { kind: 'primary', onClick: () => app.navigate('#/projects') })] })); return page; }
      items.forEach(item => box.appendChild(U.h('button', { type: 'button', class: 'chat-tree-item', onClick: () => app.navigate('#/projects/' + (item.projectKey || item.key) + '/sessions') },
        U.badge(item.runState || item.state || 'running', 'muted'), U.h('span', null, (item.projectName || item.displayName || item.projectKey) + ' · ' + (item.teamName || item.teamId)), U.h('span', { class: 'small faint' }, '最近 ' + (item.lastActivityAt ? U.fmtTime(item.lastActivityAt) : '—')))));
    } catch (err) { box.textContent = ''; box.appendChild(U.h('p', { class: 'small muted' }, '会话不可用 · ' + (err.message || err.code))); }
    return page;
  }

  function render(force) {
    if (!state.host || !state.host.booted) return;
    if (TC.views && TC.views.board && TC.views.board.stopAuto) TC.views.board.stopAuto();
    if (TC.views && TC.views.collab && TC.views.collab.closeDrawer) TC.views.collab.closeDrawer();
    const main = document.getElementById('main');
    if (!main) return;
    const route = parseHash();
    // 项目内对话：路由只带 projectKey + memberId，团队从项目解析
    if (route.name === 'chat' && route.projectKey && !route.teamId) {
      const cache = app.ui.chatTeamCache || (app.ui.chatTeamCache = {});
      if (cache[route.projectKey]) {
        route.teamId = cache[route.projectKey];
      } else {
        state.host.projects.get({ projectKey: route.projectKey }).then(res => {
          const teamId = (res && res.team && res.team.id) || (res && res.project && res.project.teamId) || null;
          if (teamId) { cache[route.projectKey] = teamId; render(true); }
        }).catch(() => { /* 保持当前页 */ });
        return;
      }
    }
    if (route.name === 'teams' && route.selectTeamId) {
      // /teams/:id 在左树里选中该团队
      app.ui.treeTeamId = route.selectTeamId;
      app.ui.treeMemberId = null;
    }
    if (route.name === 'roles') {
      try { history.replaceState(null, '', '#/teams'); } catch (err) { location.hash = '#/teams'; }
      return render(false);
    }
    if (route.name === 'team' && route.tab === 'projects') {
      try { history.replaceState(null, '', '#/projects?team=' + route.teamId); } catch (err) { location.hash = '#/projects?team=' + route.teamId; }
      return render(false);
    }
    // 旧会话路由（#/chat/:team/:member）不再作为一级入口：按团队接管项目解析到项目内会话
    if (route.name === 'chat' && !route.projectKey && state.host && state.host.projects && typeof state.host.projects.list === 'function') {
      state.host.projects.list({}).then(list => {
        const mine = (Array.isArray(list) ? list : []).filter(item => item.teamId === route.teamId);
        const target = mine.length === 1
          ? '#/projects/' + mine[0].projectKey + '/sessions/' + route.memberId
          : '#/projects' + (route.teamId ? '?team=' + route.teamId : '');
        app.navigate(target);
      }).catch(() => app.navigate('#/projects'));
      return;
    }
    if (route.name === 'team' && ['runs', 'board', 'messages', 'chat', 'projects'].includes(route.tab)) {
      const snapshot = state.host.snapshot();
      const run = (snapshot.runs || []).filter(r => r.teamId === route.teamId).sort((a, b) => M.timeValue(b.startedAt) - M.timeValue(a.startedAt))[0];
      if (run && run.projectKey) {
        const next = '#/projects/' + run.projectKey + (route.tab === 'board' ? '/runs?tab=board' : route.tab === 'messages' || route.tab === 'chat' ? '/sessions' : '/runs');
        try { history.replaceState(null, '', next); } catch (err) { location.hash = next; }
        return render(false);
      }
      // 没有关联运行：用 projects.list 反查该团队接管的项目（异步，不阻塞渲染）
      if (state.host && state.host.projects && typeof state.host.projects.list === 'function') {
        state.host.projects.list({}).then(list => {
          const hit = (Array.isArray(list) ? list : ((list && list.items) || [])).find(item => item.teamId === route.teamId);
          const target = hit && hit.projectKey ? '#/projects/' + hit.projectKey + '/runs' : '#/projects';
          try { history.replaceState(null, '', target); } catch (err) { location.hash = target; }
          render(true);
        }).catch(() => {
          try { history.replaceState(null, '', '#/projects'); } catch (err) { location.hash = '#/projects'; }
          render(true);
        });
        return;
      }
      try { history.replaceState(null, '', '#/projects'); } catch (err) { location.hash = '#/projects'; }
      return render(false);
    }
    state.route = route;
    main.setAttribute('aria-busy', 'false');
    main.classList.remove('boot-skeleton');
    updateNav(route);
    document.title = titleFor(route) + ' · 团队控制台';
    let view;
    const safeView = fn => { try { return fn(); } catch (err) { console.error('[team-console] view failed', err); return errorView(err); } };
    try {
      if (state.host.bootError) view = bootErrorView();
      else if (route.name === 'team') view = safeView(() => TC.views.team.render(app, route.teamId, route.tab, route.sub));
      else if (route.name === 'chat') view = safeView(() => TC.views.chat.render(app, route.teamId, route.memberId, route.projectKey));
      else if (route.name === 'activity') view = safeView(() => TC.views.activity.render(app));
      else if (route.name === 'usage') view = safeView(() => TC.views.usage.render(app));
      else if (route.name === 'demand') view = safeView(() => TC.views.demand.render(app));
      else if (route.name === 'projects') view = safeView(() => projectsPage(app, route.query || {}));
      else if (route.name === 'project-new') view = safeView(() => newProjectPage(app));
      else if (route.name === 'project') view = safeView(() => projectWorkspace(app, route.projectKey, route.tab));
      else if (route.name === 'sessions') view = safeView(() => sessionsPage(app));
      else if (route.name === 'roles') view = safeView(() => TC.views.roles.render(app, route.roleId));
      else if (route.name === 'data') view = safeView(() => TC.views.data.render(app));
      else if (route.name === 'architecture') view = safeView(() => architecturePage(app));
      else view = safeView(() => TC.views.teams.render(app));
    } catch (err) {
      console.error('[team-console] render failed', err);
      view = errorView(err);
    }
    main.textContent = '';
    // 视图可能是 async（项目页/会话页）：先占位，resolve 后替换；否则 appendChild(Promise) 直接崩
    if (view && typeof view.then === 'function') {
      const placeholder = document.createElement('div');
      placeholder.className = 'small faint';
      placeholder.textContent = '加载中…';
      main.appendChild(placeholder);
      view
        .then(node => {
          if (!main.contains(placeholder)) return;
          placeholder.replaceWith(node);
          scrubRemoteSimulation(main);
          renderStatusStrip();
          renderRightRail(route);
          applyLanguage();
        })
        .catch(err => {
          console.error('[team-console] async view failed', err);
          if (main.contains(placeholder)) placeholder.replaceWith(errorView(err));
        });
    } else {
      main.appendChild(view);
    }
    scrubRemoteSimulation(main);
    renderStatusStrip();
    renderRightRail(route);
    renderStatusBar();
    renderStaleBanner();
    applyLanguage();
    saveUI();
    renderNotices();
    // 只在「页面」变化时回到顶部；同一页面内切换页签（概览/看板/成员…）不应跳动
    const pageKey = route.name + ':' + (route.teamId || '') + ':' + (route.projectKey || '');
    if (pageKey !== state.lastPageKey) {
      state.lastPageKey = pageKey;
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      const heading = main.querySelector('h1');
      if (heading) {
        if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
        heading.focus({ preventScroll: true });
      }
    }
  }

  function scrubRemoteSimulation(root) {
    if (!window.__TC_REMOTE__) return;
    root.querySelectorAll('.board-sim-banner, .board-auto').forEach(node => node.remove());
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(node => {
      let text = node.nodeValue;
      text = text.replace(/（模拟）/g, '').replace(/模拟投递/g, '投递').replace(/模拟任务/g, '任务')
        .replace(/模拟数据/g, '').replace(/模拟群聊/g, '群聊').replace(/模拟四桶/g, '')
        .replace(/模拟时间/g, '时间').replace(/模拟/g, '');
      if (text !== node.nodeValue) node.nodeValue = text;
    });
  }

  function renderStaleBanner() {
    const banner = document.getElementById('stale-banner');
    if (!banner) return;
    if (!state.externalChange) { banner.hidden = true; banner.textContent = ''; return; }
    banner.hidden = false;
    banner.textContent = '数据已变化，当前屏为上一版；请重试刷新。';
    const retry = U.btn('重试', { size: 'sm', onClick: () => { state.externalChange = false; render(true); } });
    banner.appendChild(retry);
  }

  function renderStatusBar() {
    const bar = document.getElementById('status-bar');
    if (!bar) return;
    const snapshot = state.host && state.host.booted ? state.host.snapshot() : null;
    const health = state.host && state.host.persistence && state.host.persistence.available !== false ? '健康' : '降级';
    bar.textContent = '';
    bar.appendChild(U.h('span', null, U.h('i', { class: 'status-dot ' + (health === '健康' ? 'ok' : 'warn') }), ' ' + health));
    bar.appendChild(U.h('span', null, 'as-of ', U.h('span', { class: 'mono' }, snapshot && snapshot.updatedAt ? U.fmtTime(snapshot.updatedAt) : '—')));
    bar.appendChild(U.h('span', null, window.__TC_REMOTE__ ? 'Host · live' : 'phase-1 · DEMO'));
    const resourceV = new URLSearchParams(location.search).get('v') || (typeof VERSION !== 'undefined' ? VERSION : '0.9.1');
    const hostSlot = U.h('span', { title: 'Host health.version' }, '—');
    const footerPill = document.querySelector('.footer .pill-phase');
    if (footerPill) footerPill.textContent = 'Host teamConsole · ' + resourceV;
    bar.appendChild(U.h('span', { class: 'status-spacer' }, 'UI v' + resourceV + ' · Host ', hostSlot));
    refreshHostVersion(hostSlot);
  }

  async function refreshHostVersion(slot) {
    try {
      if (!state.host.health) throw new Error('health 未接通');
      const health = await state.host.health({});
      slot.textContent = (health && health.version) || '—';
      if (!health || !health.version) slot.title = 'health 未返回 version';
    } catch (err) { slot.textContent = '—'; slot.title = err.message || err.code || 'health 不可用'; }
  }

  function renderRightRail(route) {
    const rail = document.getElementById('right-rail');
    if (!rail) return;
    const snapshot = state.host && state.host.booted ? state.host.snapshot() : null;
    const counts = state.host && state.host.counts ? state.host.counts() : {};
    rail.textContent = '';
    rail.appendChild(U.h('h3', null, '结论 / 证据'));
    rail.appendChild(U.h('p', { class: 'small muted' }, '当前页：' + (route ? titleFor(route) : '团队')));
    rail.appendChild(U.h('dl', { class: 'rail-kv' },
      U.h('dt', null, '团队'), U.h('dd', null, String(counts.teams || 0)),
      U.h('dt', null, '成员'), U.h('dd', null, String(counts.members || 0)),
      U.h('dt', null, '运行'), U.h('dd', null, String(counts.runs || 0)),
      U.h('dt', null, 'as-of'), U.h('dd', { class: 'mono' }, snapshot && snapshot.updatedAt ? U.fmtTime(snapshot.updatedAt) : '—'),
      U.h('dt', null, '收件箱'), U.h('dd', null, '—'),
      U.h('dt', null, '预算'), U.h('dd', null, '—')));
    rail.appendChild(U.h('div', { class: 'status-legend small faint', title: 'fresh / stale / unavailable / unknown / pending / running / paused / failed；颜色+词+时间，unknown 不显示为正常。' }, '状态词表 ⓘ'));
    rail.appendChild(U.h('p', { class: 'small faint' }, '证据来源：Host snapshot / run.events；未接通字段显示 —，不补 0。'));
  }

  function renderStatusStrip() {
    const strip = document.getElementById('status-strip');
    if (!strip) return;
    const snapshot = state.host && state.host.booted ? state.host.snapshot() : null;
    const counts = state.host && state.host.counts ? state.host.counts() : {};
    const health = state.host && state.host.persistence && state.host.persistence.available !== false ? '健康' : '降级';
    strip.textContent = '';
    strip.appendChild(U.h('span', { class: 'status-item' }, U.h('i', { class: 'status-dot ' + (health === '健康' ? 'ok' : 'warn') }), '系统 ' + health));
    strip.appendChild(U.h('span', { class: 'status-item' }, '阶段 ', U.h('b', null, ({
      teams: '团队', team: '团队', projects: '项目', project: '项目', 'project-new': '项目',
      roles: '模板', data: '数据', activity: '活动', usage: '用量', demand: '需求', sessions: '会话',
    })[state.route && state.route.name] || '团队')));
    const asOf = (counts && counts.updatedAt) || (snapshot && snapshot.updatedAt);
    const asOfSlot = U.h('span', { class: 'mono', title: asOf ? 'counts.updatedAt / snapshot.updatedAt' : 'counts.updatedAt 与 snapshot.updatedAt 均缺失' }, asOf ? U.fmtTime(asOf) : '—');
    const inboxSlot = U.h('b', null, '—');
    const budgetSlot = U.h('b', { title: '读取中' }, '—');
    strip.appendChild(U.h('span', { class: 'status-item' }, 'as-of ', asOfSlot));
    strip.appendChild(U.h('span', { class: 'status-item' }, '收件箱 ', inboxSlot));
    strip.appendChild(U.h('span', { class: 'status-item' }, '预算余量 ', budgetSlot));
    const pendingSlot = U.h('b', { id: 'pending-approval-count', title: '读取中' }, '…');
    strip.appendChild(U.h('span', { class: 'status-item' }, '待审批 ', pendingSlot));
    refreshPendingApprovals(pendingSlot);
    refreshStatusExtras(inboxSlot, budgetSlot);
    strip.appendChild(U.h('span', { class: 'status-item status-spacer' }, counts.teams != null ? counts.teams + ' 团队 · ' + (counts.members || 0) + ' 成员' : '—'));
    const agentsSlot = U.h('button', { type: 'button', class: 'status-item btn btn-ghost', style: { minHeight: '20px', padding: '0 4px' }, title: '打开活动面板', onClick: () => openActivityPanel() }, '运行中 — · 待处理 —');
    strip.appendChild(agentsSlot);
    refreshAgentSummary(agentsSlot);
    strip.appendChild(U.h('span', { class: 'status-item' }, U.badge('LOCAL/REMOTE', 'info', { title: window.__TC_REMOTE__ ? 'Host 数据源' : 'localStorage' })));
    const lights = U.h('span', { class: 'status-lights', title: '健康灯' });
    strip.appendChild(lights);
    refreshHealthLights(lights);
  }

  async function refreshAgentSummary(slot) {
    try {
      if (!state.host.agents || typeof state.host.agents.summary !== 'function') throw new Error('agents.summary 未接通');
      const res = await state.host.agents.summary({});
      const counts = (res && res.counts) || {};
      const pending = (counts['awaiting-approval'] || 0) + (counts['awaiting-answer'] || 0);
      slot.textContent = '运行中 ' + (counts.running || 0) + ' · 待处理 ' + pending;
    } catch (err) { slot.textContent = '运行中 — · 待处理 —'; slot.title = err.message || err.code || 'agents.summary 未接通'; }
  }

  function openActivityPanel() {
    const body = U.h('div', { class: 'stack' }, U.h('p', { class: 'small faint' }, '读取 agents.live…'));
    let timer = null;
    let query = '';
    let filter = 'all';
    let attentionOnly = false;
    const dlg = U.dialog({ title: 'Agent 活动', subtitle: '3 秒刷新；页面隐藏暂停', size: 'wide', content: body, actions: [{ label: '关闭', kind: 'ghost', onClick: () => { if (timer) clearInterval(timer); dlg.close(); } }] });
    const load = async () => {
      if (document.hidden) return;
      try {
        // 面板自带 3 秒定时器：强制刷新，避免与 liveAgents 的 3 秒缓存叠加成 6 秒
        const res = await (app.liveAgents ? app.liveAgents(true) : state.host.agents.live({}));
        let items = (res && (res.items || res.agents)) || [];
        body.textContent = '';
        if (res && res.unsupported) { body.appendChild(U.h('p', { class: 'small muted' }, '活动不可用 · ' + (res.reason || 'unsupported'))); return; }
        if (!items.length) { body.appendChild(U.emptyState({ icon: 'users', title: '当前没有 agent 在运行', desc: '拉起团队或与成员对话后会出现在这里。' })); return; }
        body.appendChild(U.h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px' } },
          U.input({ placeholder: '搜索名字/角色/团队/任务…', value: query, onInput: e => { query = e.target.value; load(); } }),
          U.select({ value: filter, onChange: e => { filter = e.target.value; load(); } }, [{ value: 'all', label: '全部' }, { value: 'running', label: '运行中' }, { value: 'awaiting', label: '待处理' }, { value: 'idle', label: '空闲' }, { value: 'ended', label: '已结束' }, { value: 'failed', label: '失败' }]),
          h('label', { class: 'small' }, h('input', { type: 'checkbox', checked: attentionOnly, onChange: e => { attentionOnly = e.target.checked; load(); } }), ' 只看需关注')));
        const q = query.toLowerCase();
        items = items.filter(a => {
          const st = a.state || a.status || 'idle';
          if (attentionOnly && !a.needsAttention) return false;
          if (filter === 'awaiting') { if (!String(st).startsWith('awaiting') && st !== 'queued') return false; }
          else if (filter !== 'all' && st !== filter) return false;
          return !q || ((a.displayName || a.name || a.memberName || '') + (a.roleName || '') + (a.teamName || '') + (a.currentTask?.subject || a.currentTask || '')).toLowerCase().includes(q);
        });
        const groups = {};
        items.forEach(a => { const s = a.state || a.status || 'idle'; (groups[s] = groups[s] || []).push(a); });
        Object.keys(groups).forEach(status => {
          body.appendChild(U.h('div', { class: 'section-head' }, U.h('h3', null, status), U.badge(String(groups[status].length), 'muted')));
          groups[status].forEach(a => body.appendChild(U.h('div', { class: 'activity-row' + (a.needsAttention ? ' attention' : ''), style: { cursor: a.teamId && a.memberId ? 'pointer' : 'default' }, title: 'session ' + (a.sessionId || '—') + ' · ' + (a.activitySource || '—'), onClick: () => { if (a.teamId && a.memberId) app.navigate('#/chat/' + a.teamId + '/' + a.memberId); } },
            U.avatar(a.displayName || a.name || a.memberName, { seed: a.memberId || a.sessionId || a.displayName, size: 24 }),
            U.h('div', null, U.h('b', null, a.displayName || a.name || a.memberName || '—'), U.h('span', { class: 'small faint' }, ' · ' + (a.roleName || '') + ' · ' + (a.teamName || '') + (a.currentTask ? ' · ' + (a.currentTask.subject || a.currentTask.title || a.currentTask) : ''))),
            U.agentStatus(a.state || a.status, { at: a.lastEventAt || a.lastActivityAt, source: a.activitySource }),
            U.h('span', { class: 'small faint' }, (a.lastEventAt || a.lastActivityAt) ? U.fmtTime(a.lastEventAt || a.lastActivityAt) : '—'),
            U.h('span', { class: 'small faint' }, a.durationMs != null ? Math.round(a.durationMs / 60000) + ' 分钟' : '—'))));
        });
      } catch (err) { body.textContent = ''; body.appendChild(U.h('p', { class: 'small muted' }, '活动不可用 · ' + (err.message || err.code))); }
    };
    load();
    timer = setInterval(load, 3000);
  }

  async function refreshHealthLights(container) {
    try {
      if (!state.host.health || typeof state.host.health.lights !== 'function') throw new Error('health.lights 未接通');
      const res = await state.host.health.lights({});
      container.textContent = '';
      if (res && (res.unsupported || res.available === false)) {
        container.textContent = '健康灯不可用';
        container.title = res.reason || 'health.lights 未接通';
        return;
      }
      const labels = { data: '数据', scheduler: '调度', members: '成员', bridge: '桥', clock: '时钟' };
      Object.entries(res.lights || {}).forEach(([key, light]) => {
        const ok = light && light.ok;
        const tone = ok === true ? 'ok' : ok === false ? 'danger' : 'unknown';
        container.appendChild(U.h('i', { class: 'health-light ' + tone, title: (labels[key] || key) + ' · ' + (ok === true ? '正常' : ok === false ? '异常' : '未知') + ' · ' + (light.reason || '') + ' · ' + (res.checkedAt ? U.fmtTime(res.checkedAt) : '—') }));
      });
      container.title = 'overall ' + (res.overall || 'unknown') + ' · ' + (res.checkedAt ? U.fmtTime(res.checkedAt) : '—');
    } catch (err) {
      container.textContent = '健康灯不可用';
      container.title = err.message || err.code || '未接通';
    }
  }

  async function refreshStatusExtras(inboxSlot, budgetSlot) {
    try {
      if (state.host.inbox) {
        const res = await state.host.inbox.list({ unreadOnly: true });
        if (res && res.unsupported) { inboxSlot.textContent = '—'; inboxSlot.title = res.reason || '未接通'; }
        else { inboxSlot.textContent = String(res && (res.total != null ? res.total : (res.items || []).length)); }
      }
    } catch (err) { inboxSlot.textContent = '—'; inboxSlot.title = err.message || '未接通'; }
    try {
      if (state.host.budget) {
        const b = await state.host.budget.get({});
        if (b && b.available === false) { budgetSlot.textContent = '—'; budgetSlot.title = b.reason || '未配置'; }
        else budgetSlot.textContent = b && b.remaining != null ? String(b.remaining) + ' / ' + (b.budget != null ? b.budget : '—') : '—';
      }
    } catch (err) { budgetSlot.textContent = '—'; budgetSlot.title = err.message || '未接通'; }
  }

  async function refreshAttention() {
    const btn = document.getElementById('attention-btn');
    if (!btn) return;
    try {
      if (!state.host.console || typeof state.host.console.attention !== 'function') throw new Error('console.attention 未接通');
      const res = await state.host.console.attention({});
      const groups = (res && (res.groups || res)) || {};
      const list = res && res.total != null ? Number(res.total) : ['approvals', 'blocked', 'questions', 'failed'].reduce((n, key) => n + ((groups[key] || []).length), 0);
      state.attention = res;
      btn.hidden = list === 0;
      const count = document.getElementById('attention-count');
      if (count) count.textContent = String(list);
      btn.title = (res && res.stale ? '数据可能过期 · ' : '') + ((res && (res.reason || (res.reasons || []).join('；'))) || '需要你处理');
      btn.classList.toggle('is-stale', !!(res && res.stale));
    } catch (err) { btn.hidden = true; btn.title = err.message || err.code || 'attention 不可用'; }
  }

  function openAttentionPanel() {
    const data = state.attention || {};
    const groups = (data.groups || data) || {};
    const defs = [['approvals', '待批准'], ['blocked', '被阻塞'], ['questions', '待回答'], ['failed', '失败']];
    const body = U.h('div', { class: 'stack' });
    if (data.unsupported || (data.reasons || []).length) body.appendChild(U.h('div', { class: 'notice notice-warn' }, '部分来源不可用 · ' + ((data.reason || (data.reasons || []).join('；')) || 'unknown')));
    defs.forEach(([key, label]) => {
      const list = groups[key] || [];
      body.appendChild(U.h('div', { class: 'section-head' }, U.h('h3', null, label + ' (' + list.length + ')')));
      if (!list.length) body.appendChild(U.h('p', { class: 'small faint' }, '没有待处理项'));
      list.forEach(item => body.appendChild(U.h('button', { type: 'button', class: 'activity-row', style: { cursor: 'pointer' }, onClick: () => {
        if (key === 'blocked') app.navigate('#/projects/' + (item.projectKey || '') + '/board');
        else if (key === 'question') {
          const snap = state.host.snapshot();
          const team = (snap.teams || []).find(t => t.id === item.teamId);
          const member = item.memberId ? { id: item.memberId } : ((team && team.members || []).find(m => m.displayName === item.memberName));
          app.navigate(team && member ? '#/chat/' + team.id + '/' + member.id : '#/projects');
        } else app.navigate(item.projectKey ? '#/projects/' + item.projectKey + '/runs' : '#/projects');
      } }, U.h('span', { class: 'small mono faint' }, item.at ? U.fmtTime(item.at) : '—'), U.h('span', { class: 'grow' }, U.h('b', null, item.title || item.question || item.kind || label), U.h('span', { class: 'small faint' }, ' · ' + (item.projectName || item.projectKey || '—') + ' · ' + (item.teamName || item.teamId || '—') + ' · ' + (item.reason || item.error || ''))))));
    });
    if (!Object.values(groups).some(list => (list || []).length)) body.appendChild(U.emptyState({ icon: 'check', title: '当前没有需要你处理的决策', desc: '批准、阻塞、提问、失败会汇总到这里。' }));
    const dlg = U.dialog({ title: '需要你处理', subtitle: '30 秒刷新；操作后立即刷新', size: 'wide', content: body, actions: [{ label: '刷新', onClick: () => { refreshAttention(); dlg.close(); openAttentionPanel(); } }, { label: '关闭', kind: 'ghost', onClick: () => dlg.close() }] });
  }

  async function refreshPendingApprovals(slot) {
    if (!slot) return;
    try {
      if (!state.host.approvals) throw new Error('approvals 未接通');
      const res = await state.host.approvals.list({ pending: true });
      if (res && res.unsupported) {
        slot.textContent = '—';
        slot.title = res.reason || '审批通道未接入';
        return;
      }
      const list = (res && (res.items || res.approvals)) || [];
      slot.textContent = String(list.length);
      slot.title = list.length ? '点击收件箱处理' : '暂无待审批';
    } catch (err) {
      slot.textContent = '—';
      slot.title = err.message || err.code || '审批通道未接入';
    }
  }

  // -------------------------------------------------------------- error states
  function errorView(err) {
    return U.h('div', { class: 'stack' },
      U.h('div', { class: 'error-box' },
        U.h('h3', null, '页面渲染失败'),
        U.h('p', null, '这是一个未处理的异常；数据未被修改。可以复制错误信息反馈，或返回团队列表。'),
        U.h('pre', null, (err && (err.stack || err.message)) || String(err)),
        U.h('div', { class: 'row', style: { marginTop: '10px' } },
          U.btn('复制错误', { size: 'sm', icon: 'copy', onClick: () => U.copyText(String(err && (err.stack || err.message) || err)).then(() => U.toast('已复制', { tone: 'ok' })) }),
          U.btn('返回团队列表', { kind: 'primary', size: 'sm', onClick: () => app.navigate('#/teams') }),
          U.btn('重新加载页面', { size: 'sm', icon: 'refresh', onClick: () => location.reload() })
        )
      )
    );
  }

  function bootErrorView() {
    const err = state.host.bootError;
    const raw = err.raw || '';
    return U.h('div', { class: 'stack' },
      U.h('div', { class: 'error-box' },
        U.h('h3', null, '本地数据加载失败（' + (err.code || 'tc/error') + '）'),
        U.h('p', null, err.message || '数据损坏或版本不兼容。'),
        U.h('p', { class: 'small faint' }, '诊断：attempts ' + ((state.host.bootInfo && state.host.bootInfo.attempts) || 0) +
          ' · last step ' + ((state.host.bootInfo && state.host.bootInfo.step) || '—') +
          ' · last code ' + ((state.host.bootInfo && state.host.bootInfo.code) || err.code || '—') +
          ' · iframe ' + location.href),
        err.details && err.details.length ? U.h('ul', { class: 'small' }, err.details.slice(0, 10).map(item =>
          U.h('li', null, U.h('code', null, item.path || '?'), ' — ' + (item.message || '')))) : null,
        raw ? U.h('pre', null, raw.slice(0, 3000) + (raw.length > 3000 ? '\n…（已截断）' : '')) : null,
        U.h('div', { class: 'row', style: { marginTop: '12px', flexWrap: 'wrap' } },
          raw ? U.btn('下载损坏的原始数据', { icon: 'download', onClick: () => U.download('team-console-corrupt-' + Date.now() + '.json', raw) }) : null,
          // remote 模式没有 localStorage 可重置：只给"重新加载"
          (typeof window !== 'undefined' && window.__TC_REMOTE__ === true) ? null : U.btn('重置本地数据（保留 8 个角色）', { kind: 'danger', icon: 'refresh', onClick: async () => {
            const ok = await U.confirmDialog({
              title: '重置本地数据',
              message: '会先用 8 个真实角色重建数据根，并覆盖当前损坏的 localStorage 数据。建议先下载原始数据。',
              checkboxLabel: '我已保存原始数据（或不需要）',
              action: 'data.reset',
              confirmLabel: '重置',
              danger: true
            });
            if (!ok) return;
            try {
              await state.host.data.reset();
              state.host.data.dismissBootError();
              U.toast('已重置为 8 个角色 + 空团队', { tone: 'ok' });
              render(true);
            } catch (resetErr) { U.hostErrorToast(resetErr); }
          } }),
          U.btn('重新加载页面', { icon: 'refresh', onClick: () => location.reload() })
        ),
        U.h('p', { class: 'small muted', style: { marginTop: '8px' } }, '也可以到「数据与设置」导入之前导出的 ConsoleSnapshot JSON 恢复。')
      )
    );
  }

  // -------------------------------------------------------------- notices
  function renderNotices() {
    const host = state.host;
    const region = document.getElementById('notices');
    if (!region || !host || !host.booted) return;
    region.textContent = '';
    function notice(tone, title, body, actions) {
      const node = U.h('div', { class: 'notice notice-' + tone },
        U.h('div', { class: 'notice-body' }, U.h('strong', null, title), body ? U.h('div', { class: 'small' }, body) : null),
        actions ? U.h('div', { class: 'notice-actions' }, actions) : null
      );
      region.appendChild(node);
      return node;
    }
    if (host.bootError) return;
    if (state.externalChange) {
      notice('warn', '检测到另一个页面修改了数据', '当前页面使用的是旧快照；重新加载会放弃未保存的表单内容。', [
        U.btn('重新加载数据', { size: 'sm', kind: 'primary', onClick: async () => {
          const result = await host.reload();
          if (!result.ok) { U.toast(result.error || '重新加载失败', { tone: 'error' }); return; }
          state.externalChange = false;
          U.toast('已重新加载本地数据', { tone: 'ok' });
          render(true);
        } }),
        U.btn('忽略', { size: 'sm', kind: 'ghost', onClick: () => { state.externalChange = false; renderNotices(); } })
      ]);
    }
    if (!host.persistence.available) {
      notice('danger', 'localStorage 不可用，修改不会持久化', '可能是隐私模式或浏览器限制：' + (host.persistence.reason || '未知原因') + '。刷新页面会丢失本次修改。', [
        U.btn('导出当前数据', { size: 'sm', onClick: () => A.exportData(app) })
      ]);
    } else if (host.persistError) {
      notice('danger', '保存失败', host.persistError, [
        U.btn('导出备份', { size: 'sm', onClick: () => A.exportData(app) }),
        U.btn('打开数据页', { size: 'sm', kind: 'ghost', onClick: () => app.navigate('#/data') })
      ]);
    }
    if (host.firstRun && !state.ui.firstRunDismissed && (!state.route || state.route.name !== 'team')) {
      const node = notice('info', '已载入示例数据（标『示例』）', '用于演示团队 / 成员 / 角色 / 拉起流程；示例数据可一键清空，真实角色库（8 个）会保留。', [
        U.btn('去团队列表', { size: 'sm', kind: 'primary', onClick: () => app.navigate('#/teams') }),
        U.btn('知道了', { size: 'sm', kind: 'ghost', onClick: () => {
          state.ui.firstRunDismissed = true;
          saveUI();
          node.remove();
        } })
      ]);
    }
  }

  // -------------------------------------------------------------- dialogs / shortcuts
  function focusCommand() {
    if (!state.host || !state.host.booted) return;
    const snapshot = state.host.snapshot();
    const pages = [
      ['项目', '#/projects'], ['团队', '#/teams'], ['数据', '#/data'],
      ['活动', '#/activity'], ['用量', '#/usage'], ['需求', '#/demand']
    ];
    const body = U.h('div', { class: 'stack command-palette' },
      U.h('p', { class: 'small faint' }, '↑↓ 选择（浏览器原生焦点），Enter 执行，Esc 关闭；/ 搜索团队。'),
      U.h('div', { class: 'stack' }, pages.map(([label, hash]) => U.btn(label, {
        className: 'command-item', onClick: () => { close(); app.navigate(hash); }
      }))),
      U.h('div', { class: 'section-head', style: { marginTop: '8px' } }, U.h('h3', null, '团队搜索')),
      U.h('div', { class: 'stack' }, (snapshot.teams || []).slice(0, 8).map(team => U.btn(team.displayName + ' · ' + team.state, {
        className: 'command-item', onClick: () => { close(); app.navigate(A.teamPath(team.id, 'overview')); }
      }))),
      U.h('div', { class: 'section-head', style: { marginTop: '8px' } }, U.h('h3', null, '动作')),
      U.h('div', { class: 'row' },
        U.btn('新建团队', { kind: 'primary', onClick: () => { close(); openCreateTeam(); } }),
        U.btn('收件箱', { onClick: () => { close(); document.getElementById('inbox-btn')?.click(); } })));
    let close = () => {};
    const dlg = U.dialog({
      title: '⌘K 命令',
      subtitle: '页面跳转 / 团队搜索 / 动作',
      content: body,
      actions: [{ label: '关闭', kind: 'ghost', onClick: () => close() }]
    });
    close = dlg.close || (() => {});
    setTimeout(() => {
      const items = Array.from(document.querySelectorAll('.command-palette .command-item'));
      if (!items.length) return;
      let cursor = 0;
      items[0].focus();
      const onKey = event => {
        if (!document.querySelector('.command-palette')) return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          cursor = (cursor + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
          items[cursor].focus();
        } else if (event.key === 'Enter') {
          const active = document.activeElement;
          if (items.includes(active)) { event.preventDefault(); active.click(); }
        }
      };
      document.addEventListener('keydown', onKey);
      setTimeout(() => {
        if (!document.querySelector('.command-palette')) document.removeEventListener('keydown', onKey);
      }, 30000);
    }, 0);
  }

  function openCreateTeam() {
    if (!state.host || !state.host.booted || state.host.bootError) return;
    A.createTeamDialog(app);
  }

  function showHelp() {
    const flow = [
      ['1 提需求', '用户只说目标和想法，不搭脚手架。'],
      ['2 建项目', '项目总负责人创建项目（名称 + 目录），可先不选团队。'],
      ['3 搭团队', '用现成团队 / 从 43 个模板建团队 / 自定义成员；项目绑定团队，团队绑定成员，成员来自角色模板。'],
      ['4 写计划', '目标、范围（做/不做）、需求、设计、约束、验收。支持随时追加需求（版本 +1）。'],
      ['5 批准运行', '队长拆任务为 DAG，成员带着计划摘要与各自角色开始执行。'],
      ['6 执行取证', '每个任务产出命令、退出码、diff、测试等证据。'],
      ['7 验收交付', '按验收标准核对；不通过回到计划或任务修复。'],
      ['8 需求变更', '用户随时追加需求 → 写回计划 → 成员下一轮自动收到新版摘要。'],
    ];
    const rows = [
      ['Ctrl / ⌘ + K', '跳到「一句话拉起」'],
      ['/', '聚焦团队搜索'],
      ['N', '新建团队'],
      ['g t / g c / g d / g a / g u', '团队 / 会话 / 数据 / 活动 / 用量'],
      ['?', '打开本说明'],
      ['Alt + T', '浅色 / 深色切换'],
      ['Esc', '关闭对话框 / 菜单'],
      ['Tab / Shift+Tab', '在当前对话框内循环焦点'],
       ['方向键 / Home / End', '在页签之间切换']
    ];
    U.dialog({
      title: '帮助 · 系统流程与快捷键',
      subtitle: '用户只提需求；项目总负责人（队长）负责把项目、团队、计划、任务全部搭起来。',
      size: 'wide',
      content: U.h('div', { class: 'stack' },
        U.h('div', { class: 'section-head' }, U.h('h3', null, '职责')),
        U.h('div', { class: 'table-wrap' }, U.h('table', { class: 'data' },
          U.h('thead', null, U.h('tr', null, U.h('th', { scope: 'col' }, '角色'), U.h('th', { scope: 'col' }, '负责'))),
          U.h('tbody', null,
            U.h('tr', null, U.h('td', null, '用户'), U.h('td', null, '提需求、判断结果、追加/修改需求')),
            U.h('tr', null, U.h('td', null, '项目总负责人（队长）'), U.h('td', null, '建项目、搭团队、招人、写计划、拆任务、推进与验收')),
            U.h('tr', null, U.h('td', null, '成员'), U.h('td', null, '按角色模板执行分配的任务，产出证据')))
        )),
        U.h('div', { class: 'section-head' }, U.h('h3', null, '全流程')),
        U.h('ol', { class: 'flow-list' }, flow.map(([title, desc]) => U.h('li', { class: 'flow-step' },
          U.h('b', null, title), U.h('span', { class: 'small faint' }, desc)))),
        U.h('div', { class: 'callout callout-accent small' },
          '关系：', U.h('b', null, '项目 → 绑定团队 → 包含成员 → 成员来自模板（角色）'),
          '。模板只是招聘模板；成员保存后 profile 固化，改模板不影响已有成员。'),
        U.h('div', { class: 'section-head' }, U.h('h3', null, '快捷键')),
        U.h('div', { class: 'table-wrap' }, U.h('table', { class: 'data' },
          U.h('thead', null, U.h('tr', null, U.h('th', { scope: 'col' }, '按键'), U.h('th', { scope: 'col' }, '动作'))),
          U.h('tbody', null, rows.map(([key, action]) => U.h('tr', null, U.h('td', null, U.h('kbd', null, key)), U.h('td', null, action))))
        ))
      ),
      actions: [{ label: '关闭', kind: 'primary' }]
    });
  }

  // -------------------------------------------------------------- topbar wiring
  function bindTopbar() {
    // 主导航：显式拦截点击并调用路由（不依赖 hashchange，避免 iframe 内点击偶发不生效）
    document.querySelectorAll('.main-nav a, .nav-more-link, .topbar-more-link').forEach(link => {
      if (link.__tcBound) return;
      link.__tcBound = true;
      link.addEventListener('click', event => {
        const href = link.getAttribute('href');
        if (!href || !href.startsWith('#/')) return;
        event.preventDefault();
        app.navigate(href);
        const details = link.closest('details');
        if (details) details.removeAttribute('open');
      });
    });
    const inboxBtn = document.getElementById('inbox-btn');
    if (inboxBtn) inboxBtn.addEventListener('click', async () => {
      const content = U.h('div', { class: 'stack' }, U.h('p', { class: 'small faint' }, '读取 inbox.list…'));
      const dlg = U.dialog({
        title: '收件箱',
        subtitle: '审批 / 提问 / 失败 / @owner 汇总；来源 Host inbox',
        content: content,
        actions: [
          { label: '全部已读', onClick: async () => {
            try { await state.host.inbox.markAll({}); U.toast('已全部标记已读', { tone: 'ok' }); } catch (err) { U.hostErrorToast(err); }
          } },
          { label: '关闭', kind: 'ghost', onClick: () => dlg.close() }
        ]
      });
      try {
        if (!state.host.inbox || typeof state.host.inbox.list !== 'function') throw Object.assign(new Error('Host inbox 未接通'), { code: 'tc/unsupported' });
        const res = await state.host.inbox.list({ unreadOnly: true });
        content.textContent = '';
        if (state.host.approvals) {
          const box = U.h('div', { class: 'stack' }, U.h('p', { class: 'small faint' }, '读取 approvals.list…'));
          content.appendChild(box);
          (async () => {
            try {
              const ar = await state.host.approvals.list({ pending: true });
              box.textContent = '';
              if (ar && ar.unsupported) {
                box.appendChild(U.h('div', { class: 'notice notice-warn' }, '审批通道未接入：' + (ar.reason || 'unsupported')));
                return;
              }
              const list = (ar && (ar.items || ar.approvals)) || [];
              box.appendChild(U.h('div', { class: 'section-head' }, U.h('h3', null, '待审批 (' + list.length + ')')));
              if (!list.length) { box.appendChild(U.h('p', { class: 'small faint' }, '暂无待审批。')); return; }
              list.forEach(item => {
                const opts = item.options || [];
                const selected = new Set();
                const custom = U.input({ placeholder: opts.length ? '自定义答案（可选）' : '输入答案或理由' });
                const optionRow = U.h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px' } }, opts.map(opt => {
                  const label = typeof opt === 'string' ? opt : (opt.label || opt.value || String(opt));
                  const value = typeof opt === 'string' ? opt : (opt.value || opt.label || label);
                  const btn = U.btn(label, { size: 'sm', onClick: () => {
                    if (selected.has(value)) selected.delete(value); else selected.add(value);
                    btn.classList.toggle('btn-primary', selected.has(value));
                  } });
                  return btn;
                }));
                const card = U.h('div', { class: 'panel' },
                  U.h('div', { class: 'panel-head' }, U.h('b', null, item.title || '成员提问'), U.badge(item.memberName || '成员', 'muted')),
                  U.h('div', { class: 'panel-body' }, U.h('p', null, item.question || item.body || '（无正文）'),
                    opts.length ? optionRow : null,
                    custom,
                    U.h('div', { class: 'row', style: { marginTop: '8px' } },
                      U.btn('提交答案', { size: 'sm', kind: 'primary', onClick: async () => {
                        const answer = custom.value.trim() || Array.from(selected).join(',');
                        if (!answer) { U.toast('请选择或输入答案', { tone: 'warn' }); return; }
                        try { await state.host.approvals.answer({ id: item.id, answer }); U.toast('已回复', { tone: 'ok' }); card.replaceWith(U.h('p', { class: 'small muted' }, '已回复：' + answer)); refreshPendingApprovals(document.getElementById('pending-approval-count')); } catch (e) { U.hostErrorToast(e); }
                      } }),
                      U.btn('拒绝', { size: 'sm', onClick: async () => {
                        const reason = custom.value.trim() || '用户拒绝';
                        try { await state.host.approvals.reject({ id: item.id, reason }); U.toast('已拒绝', { tone: 'warn' }); card.replaceWith(U.h('p', { class: 'small muted' }, '已拒绝：' + reason)); refreshPendingApprovals(document.getElementById('pending-approval-count')); } catch (e) { U.hostErrorToast(e); }
                      } }))));
                box.appendChild(card);
              });
            } catch (err) {
              box.textContent = '';
              box.appendChild(U.h('div', { class: 'notice notice-warn' }, '审批通道未接入：' + (err.message || err.code || 'unsupported')));
            }
          })();
        }
        if (res && res.unsupported) {
          content.appendChild(U.h('div', { class: 'notice notice-warn' }, '收件箱通道未接入：' + (res.reason || 'unsupported')));
          return;
        }
        const items = (res && (res.items || res.messages)) || [];
        if (!items.length) {
          content.appendChild(U.emptyState({ icon: 'inbox', title: '暂无新消息', desc: '成员产出 / 失败 / 暂停会进这里。' }));
          return;
        }
        items.forEach(item => {
          content.appendChild(U.h('button', { type: 'button', class: 'command-item', onClick: async () => {
            try { await state.host.inbox.ack({ id: item.id }); } catch (err) { U.hostErrorToast(err); }
            dlg.close();
            if (item.runId) app.navigate('#/teams/' + item.teamId + '/runs');
          } }, U.h('span', { class: 'status-dot ' + (item.severity === 'error' ? 'warn' : 'ok') }),
            U.h('b', null, item.title || item.summary || '通知'),
            U.h('span', { class: 'small faint' }, ' · ' + (item.runId || '—') + ' · ' + (item.createdAt ? U.fmtTime(item.createdAt) : '—'))));
        });
      } catch (err) {
        content.textContent = '';
        content.appendChild(U.h('div', { class: 'notice notice-warn' }, '收件箱通道未接入：' + (err.message || err.code || 'unsupported')));
      }
    });
    const attentionBtn = document.getElementById('attention-btn');
    if (attentionBtn) attentionBtn.addEventListener('click', () => openAttentionPanel());
    refreshAttention();
    const command = document.getElementById('command-btn');
    if (command) command.addEventListener('click', focusCommand);
    const exportBtn = document.getElementById('export-btn');
    if (exportBtn) exportBtn.addEventListener('click', () => { if (state.host && state.host.booted) A.exportData(app); });
    const importBtn = document.getElementById('import-btn');
    if (importBtn) importBtn.addEventListener('click', () => { if (state.host && state.host.booted) A.importDialog(app); });
    const themeBtn = document.getElementById('theme-btn');
    // 主题按钮用事件委托（iframe 内节点，避免绑定时机/节点替换导致点击无效）
    if (themeBtn) {
      document.addEventListener('click', event => {
        const hit = event.target && event.target.closest ? event.target.closest('[data-action="ui.setTheme"]') : null;
        if (hit) { event.preventDefault(); toggleTheme(); }
      });
    }
    const helpBtn = document.getElementById('help-btn');
    if (helpBtn) helpBtn.addEventListener('click', showHelp);
    const langBtn = document.getElementById('lang-btn');
    if (langBtn) langBtn.addEventListener('click', () => {
      const next = (localStorage.getItem('team-console:lang') || 'zh') === 'zh' ? 'en' : 'zh';
      localStorage.setItem('team-console:lang', next);
      applyLanguage();
    });
  }

  /**
   * 页面级中英替换：三页（活动/用量/需求）的标题、表头、按钮、空态、状态词。
   * 只替换"整段文本完全相等"的节点；en 下未收录的中文段落追加 [zh]（qa 要求）。
   */
  const EN_MAP = {
    活动: 'Activity', 用量: 'Usage', 需求: 'Demand',
    项目: 'Projects', 数据: 'Data', 模板: 'Templates', 新建项目: 'New project', 新建团队: 'New team',
    概览: 'Overview', 看板: 'Board', 成员: 'Members', 会话: 'Sessions', 时间线: 'Timeline', 设置: 'Settings',
    团队配置: 'Team settings', 成员配置: 'Member settings', 保存: 'Save', 删除: 'Delete', 取消: 'Cancel',
    添加成员: 'Add member', 删除成员: 'Remove member', 内置: 'Built-in', 队长: 'Lead',
    共享提示词: 'Shared prompt', 共享备注: 'Shared notes', 接管项目: 'Projects', 危险区: 'Danger zone',
    从模板建团队: 'New from template', 用一句话建团队: 'Describe a team', 自定义: 'Custom', 通用: 'General',
    运维: 'Ops', 量化炒股: 'Quant', 自媒体: 'Media', 一人公司: 'Solo company', 软件研发: 'Software',
    执行团队: 'Team', 团队约定: 'Team charter', 总负责人: 'Owner', 需有: 'needs a',
    团队需有队长: 'team needs a lead', 任务时间线: 'Task timeline', 时间线不可用: 'Timeline unavailable',
    本次运行暂无事件: 'No events for this run', 回放不可用: 'replay unavailable',
    计划: 'Plan', 对话: 'Chat', 回放: 'Replay', 播放: 'Play', 速度: 'Speed',
    时间: 'Time', 事件: 'Events', 无事件: 'No events',
    任务进度: 'Task progress', 已用时: 'Elapsed', 阻塞: 'Blocked', 等待依赖: 'waiting on dependencies',
    并行层: 'Parallel layer', 段耗时: 'Stage duration', 负责人: 'Owner',
    待派发: 'Pending dispatch', 产出: 'Output', 开始: 'Start', 结束: 'End', 耗时: 'Duration',
    '0 项': '0 items', '—（无事件）': '— (no events)',
    '时间口径：run.events 的 seq+time（derived）；官方任务板无任务时间戳，fixture 的 startedAt/endedAt 不参与展示；缺失一律 —。':
      'Time basis: seq+time from run.events (derived); the official task board has no task timestamps, fixture startedAt/endedAt are not displayed; missing values show —.',
    '没有可核实的时间事件（run.events 为空）：仅显示当前状态，开始 / 结束 / 耗时 / 已用时一律 —，不画假时间条。':
      'No verifiable timeline events (run.events is empty): showing current state only; start/end/duration/elapsed are —, no fake timeline bars.',
    这个运行还没有消息: 'No messages for this run',
    '消息来自 fixture（tsSource=local）或真实事件流；当前运行没有可核实的消息。':
      'Messages come from fixture (tsSource=local) or the real event stream; this run has no verifiable messages.',
    未设: 'Unset', 尚未接管项目: 'No projects yet', 成员配置: 'Member settings',
    '模板只作初始填充': 'template is only for initial fill',
    工具: 'Tools', 技能: 'Skills', 人格: 'Persona', 提示词: 'Prompt', 队长已设: 'Lead set',
    严谨: 'Rigorous', 直接: 'Direct', 温和: 'Gentle', 简洁: 'Concise',
    平衡: 'Balanced', 保守: 'Conservative', 激进: 'Aggressive',
    独立: 'Independent', 协作: 'Collaborative', 主导: 'Leading',
    '团队 = 队长 + 成员 + 共享上下文；成员自带提示词/模型/工具/技能/人格。团队由项目选择执行。': 'Team = lead + members + shared context. Each member carries their own prompt/model/tools/skills/persona; projects pick a team to execute.',
    '成员会话实时状态；3 秒刷新，页面隐藏暂停。': 'Member session live status. Refreshes every 3s; paused when hidden.',
    '当前没有 agent 在运行': 'No agent is running',
    '拉起团队或与成员对话后会出现在这里。': 'Launch a team or chat with a member to see them here.',
    运行中: 'Running', 待审批: 'Awaiting approval', 待回答: 'Awaiting answer', 排队中: 'Queued', 空闲: 'Idle', 已结束: 'Ended', 失败: 'Failed', 未知: 'Unknown',
    '总 token': 'Total tokens', 输入: 'Input', 输出: 'Output', '缓存命中（derived）': 'Cache hit (derived)', 成本: 'Cost',
    'N/A · 未配置单价': 'N/A · no pricing', 名称: 'Name', 次数: 'Runs', token: 'Tokens',
    今天: 'Today', '7 天': '7 days', '30 天': '30 days', 自定义: 'Custom',
    按天: 'By day', 按成员: 'By member', 按任务: 'By task', 按模型: 'By model',
    '按范围/分组查看 token 与成本；缺失显示 — / N/A + 原因。': 'Tokens and cost by range and group; missing values show — / N/A with a reason.',
    '我的请求': 'My requests', 执行中: 'In progress',
    '还没有请求 · 在成员对话里直接说': 'No requests yet · just talk to a member',
    暂无执行中的运行: 'No active runs',
    'need 来自收件箱请求，task 来自执行中的运行。': 'need comes from inbox requests; task comes from active runs.',
    '读取 agents.live…': 'Loading agents.live…',
    '读取…': 'Loading…',
    '结论 / 证据': 'Conclusion / Evidence',
    团队: 'Teams', 成员: 'Members', 运行: 'Runs', 收件箱: 'Inbox', 预算: 'Budget',
    '状态词表': 'Status glossary',
    '证据来源：Host snapshot / run.events；未接通字段显示 —，不补 0。': 'Source: Host snapshot / run.events; unsupported fields show —, never 0.',
    健康: 'Health', 全部: 'All', 错误: 'Errors', 任务状态: 'Task status', 目标: 'Goals', 详情: 'Details', 关闭: 'Close'
  };

  function translateDom(en) {
    const root = document.getElementById('main') || document.body;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    const keys = Object.keys(EN_MAP).sort((a, b) => b.length - a.length);
    // 用户内容：团队名 / 成员名（出现在组合文本里时也不标 [zh]）
    const userNames = new Set();
    try {
      const snap = state.host && state.host.booted ? state.host.snapshot() : null;
      (snap && snap.teams || []).forEach(team => {
        if (team.displayName) userNames.add(team.displayName);
        (team.members || []).forEach(member => { if (member.displayName) userNames.add(member.displayName); });
      });
    } catch { /* 快照不可用就跳过名称保护 */ }
    for (const node of nodes) {
      const text = node.nodeValue || '';
      const trimmed = text.trim();
      if (trimmed === '') continue;
      if (!en) continue;
      if (trimmed.endsWith('[zh]')) continue;
      // 用户内容/专名（团队名、成员名、mono 值、页面标题）不做翻译，也不打 [zh]
      const parentEl = node.parentElement;
      if (parentEl && parentEl.closest && parentEl.closest('.mono')) continue;
      // 名称本身（b / .tree-member-name）不翻；名称行里的 badge（队长/内置）要翻
      // 团队树里的名称（b/.tree-member-name）不翻；其它 <b>（如时间线数值）要翻
      if (parentEl && ((parentEl.matches('b') && parentEl.closest('.tree-team-name')) || parentEl.matches('.tree-member-name'))) continue;
      // 页面 h1（带 badge 的标题）要翻；团队名 h1 保持原文
      const h1El = parentEl && parentEl.closest ? parentEl.closest('h1') : null;
      if (h1El && h1El.querySelector('.badge') === null && EN_MAP[trimmed] === undefined) continue;
      // 只翻「UI 标签式短文本」：整段等于词条，或长度不超过词条+3 的组合标签。
      // 用户内容/团队名/句子不拆词，避免「E2E统一Projects2」这类破坏。
      // 先把用户内容（团队/成员名）替换为占位符，翻译后再还原，避免拆名
      let next = trimmed;
      const holders = [];
      [...userNames].sort((a, b) => b.length - a.length).forEach((name, index) => {
        if (next.includes(name)) {
          const ph = '\u0001' + index + '\u0001';
          next = next.split(name).join(ph);
          holders.push([ph, name]);
        }
      });
      for (const key of keys) {
        if (next === key) { next = EN_MAP[key]; break; }
      }
      if (next === trimmed) {
        // 常见组合标签（计数/状态）用模式翻译，避免整句 [zh]
        next = next
          .replace(/(\d+)\s*成员/g, '$1 members')
          .replace(/(\d+)\s*项目/g, '$1 projects')
          .replace(/(\d+)\s*工具/g, '$1 tools')
          .replace(/(\d+)\s*技能/g, '$1 skills')
          .replace(/(\d+)\s*个/g, ' $1')
          .replace(/(\d+)\s*项/g, '$1 items')
          .replace(/[—–-]\s*（无事件）/g, '— (no events)')
          .replace(/队长已设/g, 'Lead set');
      }
      // 非专名节点：无论是否做过模式替换，都做词级替换
      for (const key of keys) {
        if (next.includes(key)) next = next.split(key).join(EN_MAP[key]);
      }
      holders.forEach(([ph, name]) => { next = next.split(ph).join(name); });
      next = next.replace(/\s{2,}/g, ' ').trim();
      const stillZh = /[\u4e00-\u9fa5]/.test(next);
      // 短文本多为名称/术语：不翻译也不打 [zh]；长句仍未翻译才标记
      if (stillZh && next.length < 24) {
        if (next !== trimmed) node.nodeValue = text.replace(trimmed, next);
        continue;
      }
      // 组合文本里含用户内容（团队名/成员名）：翻译其余部分，但不标 [zh]
      if (stillZh && [...userNames].some(name => next.includes(name))) {
        node.nodeValue = text.replace(trimmed, next);
        continue;
      }
      node.nodeValue = text.replace(trimmed, stillZh ? next + ' [zh]' : next);
    }
  }

  function applyLanguage() {
    const en = isEnglish();
    const nav = { projects: en ? 'Projects' : '项目', teams: en ? 'Teams' : '团队', chat: en ? 'Chats' : '会话', sessions: en ? 'Chats' : '会话', activity: en ? 'Activity' : '活动', usage: en ? 'Usage' : '用量', demand: en ? 'Demand' : '需求', roles: en ? 'Roles' : '模板', data: en ? 'Data' : '数据' };
    document.querySelectorAll('.main-nav a').forEach(link => {
      const key = link.getAttribute('data-nav');
      if (nav[key]) link.textContent = nav[key];
    });
    document.title = (en ? 'Team Console' : '团队控制台') + ' · Host teamConsole';
    translateDom(en);
    watchTranslation(en);
  }
  TC.applyLanguage = applyLanguage;

  /**
   * 异步渲染的节点（用量表/活动分组等）在 render 之后才插入，
   * 一次 translateDom 覆盖不到 → 用 MutationObserver 持续翻译（en 模式）。
   */
  let langObserver = null;
  let langTimer = null;
  function watchTranslation(en) {
    if (langObserver) { langObserver.disconnect(); langObserver = null; }
    if (!en) return;
    const root = document.getElementById('main');
    if (!root) return;
    langObserver = new MutationObserver(() => {
      if (langTimer) return;
      langTimer = setTimeout(() => {
        langTimer = null;
        translateDom(true);
      }, 60);
    });
    langObserver.observe(root, { childList: true, subtree: true, characterData: true });
  }

  function bindKeyboard() {
    let gPending = 0;
    function handleKey(event) {
      const dialogOpen = document.getElementById('dialog-root').children.length > 0;
      if (dialogOpen) return;
      const target = event.target;
      const typing = target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable);
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        focusCommand();
        return;
      }
      if (event.altKey && event.key.toLowerCase() === 't') {
        event.preventDefault();
        toggleTheme();
        return;
      }
      if (typing) return;
      if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === 'g') { gPending = Date.now(); return; }
      if (gPending && Date.now() - gPending < 1200 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const dest = { t: '#/teams', c: '#/chat', d: '#/data', a: '#/activity', u: '#/usage' }[event.key.toLowerCase()];
        gPending = 0;
        if (dest) { event.preventDefault(); app.navigate(dest); return; }
      }
      if (event.key === '/') {
        const search = document.getElementById('team-search');
        if (search) { event.preventDefault(); search.focus(); search.select && search.select(); }
        else if (parseHash().name !== 'teams') app.navigate('#/teams');
      } else if (event.key === '?') {
        event.preventDefault();
        showHelp();
      } else if (event.key.toLowerCase() === 'n' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        openCreateTeam();
      }
    }
    document.addEventListener('keydown', handleKey);
    // 父页（DSH 面板）把按键转发进来：iframe 未获焦时 keydown 只到父页
    window.addEventListener('message', event => {
      if (event.origin !== location.origin) return;
      const data = event.data || {};
      if (data.type !== 'tc:key') return;
      handleKey({
        key: String(data.key || ''),
        ctrlKey: Boolean(data.ctrlKey),
        metaKey: Boolean(data.metaKey),
        altKey: Boolean(data.altKey),
        target: document.body,
        preventDefault() {},
      });
    });
  }

  // -------------------------------------------------------------- boot
  /** 页脚说明：remote 与 local 两种事实，不能混写（qa 复测发现 remote 仍写 localStorage）。 */
  function applyFooterNote() {
    const note = document.getElementById('footer-note');
    if (!note) return;
    note.textContent = window.__TC_REMOTE__
      ? '数据由 Host 持久化（$DSH_HOME/data/team-console）；「拉起团队」会创建真实 DSH 子会话。'
      : '数据保存在本机 localStorage；「拉起团队」为模拟流程，不会启动真实 DSH 会话。';
  }

  /**
   * 窄屏导航折叠：CSS media 在 iframe 里可能被宿主宽度干扰，这里再做一层 JS 兜底
   * （qa 复测：820px 下主导航仍显示 7 项）。
   */
  function applyNavCompact() {
    // t206：布局交给 CSS 断点，JS 不再写内联 display。
  }

  async function boot() {
    loadUI();
    applyLanguage();
    applyFooterNote();
    applyNavCompact();
    applyTheme(currentTheme());
    state.host = TC.createHost();
    state.host.subscribe(() => {
      if (state.host.booted) render();
    });
  bindTopbar();
  document.addEventListener('tc:content', () => { try { applyLanguage(); } catch { /* ignore */ } });
    setInterval(() => { if (!document.hidden) refreshAttention(); }, 30000);
    bindKeyboard();
    window.addEventListener('hashchange', () => render());
    TC.storage.onExternalChange(() => {
      state.externalChange = true;
      renderNotices();
    });
    await state.host.boot();
    if (state.host.ready) await state.host.ready;
    state.booted = true;
    if (!location.hash) {
      try { history.replaceState(null, '', '#/projects'); } catch (err) { location.hash = '#/projects'; }
    }
    render(true);
    if (new URLSearchParams(location.search).get('attention') === '1') {
      refreshAttention().then(() => openAttentionPanel());
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  TC.app = app;
})();
