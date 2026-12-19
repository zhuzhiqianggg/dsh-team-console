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
  const statusCore = TC.core.status.create({ state, U, render, titleFor, refreshPendingApprovals, refreshStatusExtras, openActivityPanel, refreshAgentSummary, refreshHealthLights });
  const projectsCore = TC.views.projects.create({ state, U, M, A });
  function projectsPage(app, query) { return projectsCore.projectsPage(app, query); }
  function newProjectPage(app) { return projectsCore.newProjectPage(app); }
  function projectWorkspace(app, key, tab) { return projectsCore.projectWorkspace(app, key, tab); }
  const routerCore = TC.core.router.create({ state, U, TC, M, A, projectsPage, newProjectPage, projectWorkspace, sessionsPage, architecturePage, errorView, bootErrorView, scrubRemoteSimulation, applyLanguage, saveUI, renderNotices, renderStatusBar, renderStatusStrip, renderRightRail, renderStaleBanner, updateNav, refreshPendingApprovals, refreshStatusExtras, openActivityPanel, refreshAgentSummary, refreshHealthLights, navigate: path => app.navigate(path) });
  function render(force) { return routerCore.render(force); }
  function parseHash() { return routerCore.parseHash(); }
  function titleFor(route) { return routerCore.titleFor(route); }
  // 状态栏文案仍由 core/status.js 渲染：Host teamConsole · <resource version>
  const dialogsCore = TC.core.dialogs.create({ app, state, U, openCreateTeam });
  function renderStaleBanner() { return statusCore.renderStaleBanner(); }
  function renderStatusBar() { return statusCore.renderStatusBar(); }
  function renderRightRail(route) { return statusCore.renderRightRail(route); }
  function renderStatusStrip() { return statusCore.renderStatusStrip(); }
  function focusCommand() { return dialogsCore.focusCommand(); }
  function showHelp() { return dialogsCore.showHelp(); }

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

      async function refreshHostVersion(slot) {
    try {
      if (!state.host.health) throw new Error('health 未接通');
      const health = await state.host.health({});
      slot.textContent = (health && health.version) || '—';
      if (!health || !health.version) slot.title = 'health 未返回 version';
    } catch (err) { slot.textContent = '—'; slot.title = err.message || err.code || 'health 不可用'; }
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
    let query = '';
    let filter = 'all';
    let attentionOnly = false;
    const dlg = U.dialog({ title: 'Agent 活动', subtitle: '3 秒刷新；页面隐藏暂停', size: 'wide', content: body, actions: [{ label: '关闭', kind: 'ghost', onClick: () => { TC.poll.clear('activity:panel'); dlg.close(); } }] });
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
    TC.poll.set('activity:panel', load, 3000);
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
    function openCreateTeam() {
    if (!state.host || !state.host.booted || state.host.bootError) return;
    A.createTeamDialog(app);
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
    TC.poll.set('attention', refreshAttention, 30000);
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
