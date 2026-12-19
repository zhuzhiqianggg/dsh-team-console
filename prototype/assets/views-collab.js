/* 团队控制台 · phase-1 原型 —— 协作视图（沟通流 / 成员卡片 / 任务时间线）
 *
 * 数据只通过 host 适配器：runs.messages / runs.timeline / members.summary / runs.snapshot。
 * 时间线时间全部来自 run.events（SessionEvent seq+time / 原型 runlog），标 derived；
 * 取不到一律 —，不拿任务的 startedAt/updatedAt 冒充。
 */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});
  const M = TC.model;
  const U = TC.ui;
  const A = TC.actions;
  /** run.members 可能是数组，也可能是 { memberId: member } 映射（Host 历史形状） */
  const runMemberList = (run) => Array.isArray(run && run.members) ? run.members : Object.values((run && run.members) || {});
  const C = TC.collab;
  const DAG = TC.dag;
  const MET = TC.metrics;
  const h = U.h;

  const STATE_ICON = { done: '✓', running: '▸', blocked: '⏸', pending: '○', failed: '!', cancelled: '⊘' };
  const STATE_LABEL = { done: '已完成', running: '执行中', blocked: '等待依赖', pending: '待派发', failed: '失败', cancelled: '已取消' };
  const FILTERS = [
    ['all', '全部'],
    ['assign', '指派'],
    ['report', '汇报'],
    ['direct', '成员直连'],
    ['system', '系统']
  ];
  const SUBTYPE_LABEL = {
    settled: '完成通知', paused: '暂停', resumed: '恢复', archived: '归档',
    gate_escalated: '闸升级', delivery_blocked: '投递阻塞', error: '异常'
  };

  let drawerRoot = null;
  let drawerEsc = null;
  let drawerPreviousFocus = null;

  function closeDrawer() {
    if (drawerEsc) {
      document.removeEventListener('keydown', drawerEsc);
      drawerEsc = null;
    }
    if (drawerRoot) {
      drawerRoot.remove();
      drawerRoot = null;
    }
    if (drawerPreviousFocus && typeof drawerPreviousFocus.focus === 'function') {
      try { drawerPreviousFocus.focus(); } catch (err) { /* ignore */ }
    }
    drawerPreviousFocus = null;
  }

  function openDrawer(app, options) {
    closeDrawer();
    const o = options || {};
    drawerPreviousFocus = document.activeElement;
    const titleId = 'collab-drawer-title';
    const closeBtn = h('button', { class: 'dialog-close', type: 'button', 'aria-label': '关闭抽屉', onClick: closeDrawer }, '×');
    const root = h('div', { class: 'collab-drawer-root' });
    const backdrop = h('div', { class: 'collab-drawer-backdrop' });
    const drawer = h('aside', {
      class: 'collab-drawer', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId,
      tabindex: '-1'
    },
      h('div', { class: 'collab-drawer-head' },
        h('div', { class: 'grow' },
          o.subtitle ? h('span', { class: 'mono small faint' }, o.subtitle) : null,
          h('h2', { id: titleId }, o.title || '详情')
        ),
        closeBtn
      ),
      h('div', { class: 'collab-drawer-body' }, o.content)
    );
    backdrop.appendChild(drawer);
    root.appendChild(backdrop);
    document.body.appendChild(root);
    drawerRoot = root;
    backdrop.addEventListener('mousedown', event => { if (event.target === backdrop) closeDrawer(); });
    drawerEsc = event => {
      if (event.key !== 'Escape') return;
      if (document.getElementById('dialog-root').children.length) return;
      event.preventDefault();
      closeDrawer();
    };
    document.addEventListener('keydown', drawerEsc);
    setTimeout(() => closeBtn.focus(), 20);
    return { close: closeDrawer, root: root };
  }

  function memberOfTeam(snapshot, team, memberId) {
    return (team.members || []).find(member => member.id === memberId) || null;
  }

  function taskTitleOf(tasks, taskId) {
    const task = (tasks || []).find(t => t.id === taskId);
    return task ? task.title : taskId;
  }

  function taskChip(app, teamId, runId, task) {
    return h('button', {
      type: 'button',
      class: 'task-chip state-' + task.state,
      'data-action': 'ui.openTask',
      title: task.taskId + ' · ' + task.title + '（' + (STATE_LABEL[task.state] || task.state) + '）',
      onClick: () => {
        if (!runId) { U.toast('该成员还没有运行记录，无法打开任务', { tone: 'warn' }); return; }
        openTaskDrawer(app, teamId, runId, task.taskId);
      }
    }, h('span', { class: 'task-chip-id mono' }, task.taskId), h('span', null, truncate(task.title, 9)), h('span', { class: 'task-chip-state' }, STATE_ICON[task.state] || '·'));
  }

  function truncate(value, max) {
    const text = String(value || '');
    return text.length > max ? text.slice(0, max - 1) + '…' : text;
  }

  function openTaskDrawer(app, teamId, runId, taskId) {
    const snapshot = app.snapshot();
    const team = M.findTeam(snapshot, teamId);
    if (!team) { U.toast('团队不存在', { tone: 'warn' }); return; }
    let data;
    try { data = app.host.runs.snapshot(runId); }
    catch (err) { U.hostErrorToast(err); return; }
    const run = data.run;
    const derived = DAG.deriveTaskStates(data.tasks || []);
    const task = derived.byId.get(taskId);
    if (!task) { U.toast('任务不存在：' + taskId, { tone: 'warn' }); return; }
    const state = derived.states.get(taskId).state;
    const timing = C.timingForTask(run, taskId, Date.now());
    const related = C.relatedMessages(data.messages || run.messages || [], taskId, 3);
    const deps = (task.dependencies || []).map(id => ({ id: id, title: taskTitleOf(data.tasks, id) }));
    const duration = timing.durationMs == null ? '—' : (timing.open ? '≥ ' : '') + C.formatDuration(timing.durationMs);
    const content = h('div', { class: 'stack' },
      h('div', { class: 'row' },
        U.badge(STATE_LABEL[state], state === 'failed' ? 'danger' : (state === 'done' ? 'ok' : (state === 'running' ? 'accent' : 'muted'))),
        task.simulated ? U.badge('模拟任务', 'warn') : null,
        h('span', { class: 'small faint' }, '6 态派生视图；时间来自事件流（derived）')
      ),
      h('p', { class: 'small muted' }, task.title),
      h('dl', { class: 'kv' },
        h('dt', null, '负责人'), h('dd', null, memberName(snapshot, run, task.assigneeMemberId)),
        h('dt', null, '尝试次数'), h('dd', null, '第 ' + M.num(task.attempt, 1) + ' 次'),
        h('dt', null, '开始'), h('dd', null, timing.startedAt ? U.fmtTime(timing.startedAt) + '（derived）' : '—（无事件）'),
        h('dt', null, '结束'), h('dd', null, timing.endedAt ? U.fmtTime(timing.endedAt) + '（derived）' : '—（无事件）'),
        h('dt', null, '耗时'), h('dd', null, duration + (timing.durationMs == null ? '' : '（derived）')),
        h('dt', null, '依赖'), h('dd', null, deps.length ? deps.map(dep => h('button', {
          type: 'button', class: 'link-btn small', onClick: () => openTaskDrawer(app, teamId, runId, dep.id)
        }, dep.id + ' · ' + truncate(dep.title, 12))) : '无'),
        h('dt', null, '文档时间'), h('dd', null, '—（官方任务板无任务时间戳；此处不展示 fixture 的 startedAt）'),
        h('dt', null, '质量闸'), h('dd', null, task.gate ? '有（来源支持）' : '—（当前任务板来源不支持质量闸）')
      ),
      h('div', { class: 'dag-drawer-output' },
        h('span', { class: 'field-label' }, '产出摘要'),
        h('p', null, task.output || '—（暂无产出；真实实现读任务板 / 成员会话）')
      ),
      h('div', { class: 'stack' },
        h('span', { class: 'field-label' }, '相关消息（最近 ' + related.length + ' 条）'),
        related.length ? related.map(message => h('div', { class: 'related-message' },
          U.badge(C.KIND_META[message.kind] ? C.KIND_META[message.kind].label : message.kind, 'muted'),
          h('b', null, message.from),
          h('span', null, truncate(message.text, 120)),
          h('span', { class: 'small faint' }, U.fmtTime(message.ts))
        )) : h('p', { class: 'small muted' }, '没有与该任务关联的消息。')
      )
    );
    openDrawer(app, { title: taskId + ' · ' + task.title, subtitle: '任务详情 · ' + runId, content: content });
  }

  function memberName(snapshot, run, memberId) {
    const member = runMemberList(run).find(m => m.memberId === memberId);
    return member ? member.displayName : (memberId || '—');
  }

  function openMemberDrawer(app, teamId, memberId, runId) {
    const snapshot = app.snapshot();
    const team = M.findTeam(snapshot, teamId);
    if (!team) return;
    const summary = app.host.members.summary(teamId, runId || undefined);
    const card = (summary.cards || []).find(item => item.memberId === memberId);
    if (!card) { U.toast('成员不存在', { tone: 'warn' }); return; }
    const member = memberOfTeam(snapshot, team, memberId);
    const role = M.findRole(snapshot, card.roleId);
    const route = member ? M.teamMemberModel(snapshot, team, member) : null;
    const content = h('div', { class: 'stack' },
      h('div', { class: 'row' },
        U.avatar(card.displayName, { large: true }),
        h('div', { class: 'grow' },
          h('h3', null, card.displayName, card.enabled ? null : U.badge('已停用', 'muted')),
          h('span', { class: 'small muted' }, role ? role.displayName + '（' + card.roleName + '）' : '角色缺失')
        ),
        activityBadge(card.activity)
      ),
      h('dl', { class: 'kv' },
        h('dt', null, '实时活动'), h('dd', null, card.activity === 'running' ? '运行中' : card.activity === 'inactive' ? '未活动' : '未知'),
        h('dt', null, '任务结果态'), h('dd', null, (M.MEMBER_RUN_STATUS_META[card.status] || M.MEMBER_RUN_STATUS_META.idle).label),
        h('dt', null, '模型'), h('dd', null, route ? M.modelLabel(route.route) + ' · ' + route.source : '—'),
        h('dt', null, '会话'), h('dd', { class: 'mono small' }, card.sessionId || '—（没有运行会话）'),
        h('dt', null, 'Token'), h('dd', null, card.tokens ? MET.tokenText(card.tokens) + (card.tokens.source === 'sample' ? '（模拟四桶）' : '') : '—（宿主未提供）'),
        h('dt', null, '记忆'), h('dd', null, card.memoryCount ? card.memoryCount + ' 条（该项目 accepted）' : '—（暂无该项目记忆，未接入）'),
        h('dt', null, '计数'), h('dd', null,
          '交付 ' + card.counts.done + '/' + card.counts.total +
          ' · 进行中 ' + card.counts.running +
          ' · 等待 ' + card.counts.waiting +
          ' · 失败 ' + (card.counts.failed == null ? '—' : card.counts.failed) +
          ' · 取消 ' + (card.counts.cancelled == null ? '—' : card.counts.cancelled))
      ),
      h('div', { class: 'stack' },
        h('span', { class: 'field-label' }, '负责任务 (' + card.tasks.length + ')'),
        card.tasks.length ? h('div', { class: 'row-tight' }, card.tasks.map(task => taskChip(app, teamId, summary.runId, task))) : h('p', { class: 'small muted' }, '没有分配给该成员的任务。')
      ),
      h('div', { class: 'stack member-memory-section' },
        h('span', { class: 'field-label' }, '记忆'),
        h('p', null, card.memoryCount ? '该成员在本项目有 ' + card.memoryCount + ' 条 accepted 记忆。' : '—（暂无该项目记忆；真实实现读 members/<mid>/<projectKey>/memory.jsonl）')
      )
    );
    openDrawer(app, { title: '成员详情 · ' + card.displayName, subtitle: 'members.summary · ' + (summary.runId || '无运行'), content: content });
  }

  function activityBadge(activity) {
    if (activity === 'running') return U.badge('运行中', 'ok', { dot: true });
    if (activity === 'inactive') return U.badge('未活动', 'muted', { dot: true });
    return U.badge('未知', 'warn', { title: '会话未加载 / 宿主未提供 activity' });
  }

  // ---------------------------------------------------------------- 成员卡片
  function memberCards(app, team) {
    const snapshot = app.snapshot();
    let summary;
    try { summary = app.host.members.summary(team.id); }
    catch (err) { return h('div', { class: 'error-box' }, h('h3', null, '成员汇总不可用'), h('p', null, err.message || String(err))); }
    const grid = h('div', { class: 'member-card-grid', 'data-action': 'members.summary' });
    (summary.cards || []).forEach(card => {
      const member = memberOfTeam(snapshot, team, card.memberId);
      const role = M.findRole(snapshot, card.roleId);
      const route = member ? M.teamMemberModel(snapshot, team, member) : null;
      const failed = card.counts.failed;
      const hasFailure = failed != null && failed > 0;
      const tasks = card.tasks.slice(0, 4);
      const more = card.tasks.length - tasks.length;
      const cardEl = h('article', {
        class: 'member-card' + (card.enabled ? '' : ' is-disabled') + (hasFailure ? ' has-failure' : '')
      });
      cardEl.appendChild(h('div', { class: 'member-card-head' },
        U.avatar(card.displayName, { large: true }),
        h('div', { class: 'grow' },
          h('div', { class: 'member-card-name' }, card.displayName, card.enabled ? null : U.badge('停用', 'muted')),
          h('div', { class: 'member-card-role' }, role ? role.displayName : '角色缺失', h('span', { class: 'mono' }, ' · ' + (card.roleName || card.roleId)))
        ),
        h('div', { class: 'member-card-status' }, activityBadge(card.activity))
      ));
      cardEl.appendChild(h('div', { class: 'member-card-meta' },
        h('span', null, route ? M.modelLabel(route.route) : '模型 —'),
        h('span', { class: 'faint' }, '·'),
        h('span', { class: 'mono' }, (M.MEMBER_RUN_STATUS_META[card.status] || M.MEMBER_RUN_STATUS_META.idle).label)
      ));
      cardEl.appendChild(h('div', { class: 'member-card-counts' },
        h('span', null, '交付 ', h('b', null, card.counts.done + ' / ' + card.counts.total)),
        h('span', null, '失败 ', h('b', { class: failed == null ? 'faint' : (hasFailure ? 'danger' : '') }, failed == null ? '—' : failed)),
        h('span', null, '取消 ', h('b', { class: 'faint' }, card.counts.cancelled == null ? '—' : card.counts.cancelled)),
        h('span', null, '进行中 ', h('b', null, card.counts.running))
      ));
      const memoryText = card.memoryCount ? '记忆 ' + card.memoryCount + ' 条' : '记忆 —';
      cardEl.appendChild(h('button', {
        type: 'button', class: 'member-memory' + (card.memoryCount ? '' : ' is-empty'),
        title: card.memoryCount ? '该成员在本项目有 ' + card.memoryCount + ' 条 accepted 记忆' : '暂无该项目记忆',
        action: 'ui.openMember',
        onClick: () => openMemberDrawer(app, team.id, card.memberId, summary.runId)
      }, memoryText));
      cardEl.appendChild(h('div', { class: 'member-card-progress' },
        h('div', { class: 'progress-label' },
          h('span', null, card.counts.pct == null ? '进度 —' : '进度 ' + card.counts.pct + '%'),
          h('span', null, card.counts.done + '/' + card.counts.total)
        ),
        U.progress(card.counts.pct == null ? 0 : card.counts.pct, '', { ariaLabel: '成员任务完成度' })
      ));
      const chips = h('div', { class: 'member-card-tasks' });
      tasks.forEach(task => chips.appendChild(taskChip(app, team.id, summary.runId, task)));
      if (more > 0) chips.appendChild(h('span', { class: 'task-chip more' }, '+' + more));
      if (!tasks.length) chips.appendChild(h('span', { class: 'small faint' }, '没有分配任务'));
      cardEl.appendChild(chips);
      cardEl.appendChild(h('div', { class: 'member-card-foot' },
        h('span', { class: 'small faint' }, card.tokens ? 'Token ' + MET.tokenText(card.tokens) : 'Token —'),
        h('span', { class: 'spacer' }),
        U.btn('成员详情', { size: 'sm', action: 'ui.openMember', onClick: () => openMemberDrawer(app, team.id, card.memberId, summary.runId) })
      ));
      grid.appendChild(cardEl);
    });
    if (!summary.hasRun) {
      grid.appendChild(h('div', { class: 'grid-span' },
        h('div', { class: 'callout callout-accent small' }, '该团队还没有运行记录：卡片只显示编制与角色，计数 / 进度 / Token 显示 —；拉起后才有运行数据。')));
    }
    return h('div', { class: 'stack' },
      h('div', { class: 'member-card-note small faint' },
        summary.hasRun
          ? '卡片基于 ' + summary.runId + ' · ' + (summary.projectKey || '当前项目') + '；计数与看板同为 6 态派生。'
          : '卡片基于当前团队编制；没有运行数据。'),
      grid
    );
  }

  // ---------------------------------------------------------------- 沟通流
  function renderMessages(app, teamId, options) {
    const opts = options || {};
    const snapshot = app.snapshot();
    const team = M.findTeam(snapshot, teamId);
    if (!team) return h('div', { class: 'error-box' }, h('h3', null, '团队不存在'));
    const runs = ((opts.runs || M.runsForTeam(snapshot, team.id)) || [])
      .filter(run => !opts.projectKey || run.projectKey === opts.projectKey)
      .slice().sort((a, b) => M.timeValue(b.startedAt) - M.timeValue(a.startedAt));
    const feed = app.ui.feed || (app.ui.feed = { filter: 'all', query: '', unreadOnly: false });
    if (!runs.length) {
      return h('div', { class: 'stack' },
        h('div', { class: 'section-head' }, h('h2', null, '团队沟通流'), h('span', { class: 'spacer' })),
        U.emptyState({
          icon: 'users', title: '还没有运行记录',
          desc: '当前项目暂无运行记录（全部项目也可能没有）；沟通流读取 Run 的消息，不能伪造。先在项目页选择项目拉起，或查看该团队其他项目的运行。',
          actions: [U.btn('拉起团队', { kind: 'primary', icon: 'play', onClick: () => A.launchWizard(app, team) })]
        })
      );
    }
    const run = (app.ui.feedRunId && runs.find(r => r.runId === app.ui.feedRunId))
      || runs.find(r => r.projectKey === snapshot.project.key) || runs[0];
    app.ui.feedRunId = run.runId;
    // 优先用调用方预取的 messages（remote 接口是 Promise，同步调用拿不到数组）
    let messages = Array.isArray(opts.messages) ? opts.messages : [];
    if (!Array.isArray(opts.messages)) {
      try {
        const raw = app.host.runs.messages(run.runId);
        if (raw && typeof raw.then !== 'function') messages = Array.isArray(raw) ? raw : ((raw && raw.items) || []);
      } catch (err) { messages = []; }
    }
    // Host messages 用 {kind, content, at}；沟通流/成员卡用 {text, ts}（qa 复测：正文显示 undefined）
    messages = messages.map(item => Object.assign({}, item, {
      ts: item.ts || item.at || item.createdAt || null,
      text: item.text !== undefined && item.text !== null ? item.text : (item.content !== undefined && item.content !== null ? String(item.content) : ''),
      // Host 消息字段补齐（qa 复测：行尾出现 "· undefined"）
      from: item.from || (item.role === 'assistant' ? '成员' : 'user'),
      to: Array.isArray(item.to) ? item.to : (item.to === undefined || item.to === null || item.to === '' ? [] : [String(item.to)]),
      deliveryState: item.deliveryState || 'unknown',
    }));
    const captain = C.captainName(team, snapshot.roles);
    const counts = C.countsByFilter(messages);
    const unread = C.unreadCount(messages, captain);
    const currentWorkspace = run.projectKey === snapshot.project.key;

    const search = U.input({
      type: 'search', placeholder: '搜索消息 / 发送者 / 任务…', value: feed.query,
      'aria-label': '搜索消息', autocomplete: 'off'
    });
    const unreadToggle = h('input', { type: 'checkbox', checked: !!feed.unreadOnly, 'aria-label': '只看未读' });
    const filterButtons = {};
    const filterBar = h('div', { class: 'feed-filters', role: 'group', 'aria-label': '消息筛选' });
    FILTERS.forEach(([key, label]) => {
      const button = h('button', {
        type: 'button', class: 'feed-filter', 'aria-pressed': feed.filter === key ? 'true' : 'false',
        onClick: () => { feed.filter = key; syncFilters(); paint(); }
      }, label, h('span', { class: 'feed-filter-count' }, String(counts[key])));
      filterButtons[key] = button;
      filterBar.appendChild(button);
    });
    const unreadCountBadge = U.badge(unread + ' 未读', unread ? 'warn' : 'muted', { title: '未读 = 非队长/非本人发送且尚未 read 的消息' });
    const list = h('div', { class: 'feed-list', 'data-action': 'runs.messages' });
    const empty = h('div');

    function syncFilters() {
      Object.keys(filterButtons).forEach(key => filterButtons[key].setAttribute('aria-pressed', feed.filter === key ? 'true' : 'false'));
    }
    function paint() {
      const filtered = C.filterMessages(messages, { filter: feed.filter, query: feed.query, unreadOnly: feed.unreadOnly, captainName: captain });
      list.textContent = '';
      empty.textContent = '';
      unreadCountBadge.textContent = C.unreadCount(messages, captain) + ' 未读';
      if (!messages.length) {
        empty.appendChild(U.emptyState({ icon: 'users', title: '这个运行还没有消息', desc: '消息来自 fixture（tsSource=local）或真实事件流；当前运行没有可核实的消息。' }));
      } else if (!filtered.length) {
        empty.appendChild(U.emptyState({
          icon: 'search',
          title: feed.unreadOnly && !feed.query ? '暂无未读消息' : '没有匹配的消息',
          desc: feed.unreadOnly && !feed.query ? '所有消息都已读或被过滤；取消「只看未读」可查看全部。' : '换一个筛选或搜索词试试。'
        }));
      } else {
    const feedLimit = Number(feed.limit) || 20;
    filtered.slice(0, feedLimit).forEach(message => list.appendChild(feedRow(app, team, run, message, captain)));
    if (filtered.length > feedLimit) {
      list.appendChild(h('div', { class: 'row', style: { justifyContent: 'center', marginTop: '10px' } },
        U.btn('加载更多（剩余 ' + (filtered.length - feedLimit) + ' 条）', {
          onClick: () => { feed.limit = feedLimit + 20; app.render(); }
        })));
    }
      }
      list.appendChild(empty);
    }
    search.addEventListener('input', () => { feed.query = search.value; paint(); });
    unreadToggle.addEventListener('change', () => { feed.unreadOnly = unreadToggle.checked; paint(); });
    paint();

    const head = h('div', { class: 'section-head' },
      h('h2', null, '团队沟通流', U.badge(run.runId, 'muted')),
      currentWorkspace ? U.badge('当前项目', 'accent') : U.badge('其他项目', 'info'),
      h('span', { class: 'faint small' }, run.projectKey + ' · 按时间正序 · 示例消息来源 local'),
      h('span', { class: 'spacer' }),
      unreadCountBadge
    );
    const toolbar = h('div', { class: 'feed-toolbar' },
      filterBar,
      h('div', { class: 'search-wrap feed-search' }, U.icon('search', 15), search),
      h('label', { class: 'switch feed-unread' }, unreadToggle, h('span', null, '只看未读'))
    );
    return h('div', { class: 'stack' },
      head,
      toolbar,
      h('div', { class: 'panel feed-panel' }, h('div', { class: 'panel-body' }, list))
    );
  }

  function feedRow(app, team, run, message, captain) {
    const kindMeta = C.KIND_META[message.kind] || { label: message.kind, tone: 'muted' };
    const delivery = C.DELIVERY_META[message.deliveryState] || { label: message.deliveryState === 'unknown' ? '未知' : String(message.deliveryState || '未知'), icon: '·' };
    const isSystem = message.kind === 'system';
    const isSelf = message.from === captain;
    const isUser = message.from === 'user';
    const unread = C.isUnread(message, captain);
    const task = message.taskId ? ((run.tasks || []).find(t => t.id === message.taskId)) : null;
    const recipients = isSystem ? '团队' : ((Array.isArray(message.to) ? message.to : []).join('、') || '—');
    const meta = h('div', { class: 'feed-meta' },
      U.badge(kindMeta.label, kindMeta.tone),
      h('span', { class: 'small faint', title: '时间来源：' + message.tsSource }, U.fmtTime(message.ts)),
      message.tsSource === 'local' ? U.badge('示例时间', 'muted') : null,
      h('span', { class: 'feed-delivery', title: '投递状态：' + delivery.label }, delivery.icon + ' ' + delivery.label),
      unread ? h('span', { class: 'feed-unread-dot', title: '未读' }) : null
    );
    const taskChipEl = task ? h('button', {
      type: 'button', class: 'task-chip state-' + (DAG.deriveTaskStates(run.tasks || []).states.get(task.id) || { state: 'pending' }).state,
      'data-action': 'ui.openTask',
      onClick: () => openTaskDrawer(app, team.id, run.runId, task.id)
    }, h('span', { class: 'task-chip-id mono' }, task.id), h('span', null, truncate(task.title, 14))) : null;

    if (isSystem) {
      return h('div', { class: 'feed-system' + (unread ? ' is-unread' : '') },
        h('span', { class: 'feed-system-icon', 'aria-hidden': 'true' }, '⚙'),
        h('div', { class: 'feed-system-body' },
          h('div', { class: 'feed-system-head' },
            h('b', null, '系统'),
            message.subtype ? U.badge(SUBTYPE_LABEL[message.subtype] || message.subtype, 'muted') : null,
            h('span', { class: 'small faint' }, '→ ' + recipients + ' · ' + U.fmtTime(message.ts)),
            unread ? h('span', { class: 'feed-unread-dot' }) : null
          ),
          h('p', null, message.text),
          taskChipEl ? h('div', { class: 'feed-system-chip' }, taskChipEl) : null
        )
      );
    }
    return h('article', {
      class: 'feed-card' + (isSelf ? ' is-self' : (isUser ? ' is-user' : ' is-member')) + (unread ? ' is-unread' : '')
    },
      h('button', {
        type: 'button', class: 'feed-avatar-btn', 'data-action': 'ui.openMember', 'aria-label': '打开 ' + message.from + ' 的成员详情',
        onClick: () => {
          const member = (team.members || []).find(m => m.displayName === message.from);
          if (member) openMemberDrawer(app, team.id, member.id, run.runId);
          else U.toast('该发送者不是团队成员：' + message.from, { tone: 'warn' });
        }
      }, U.avatar(message.from)),
      h('div', { class: 'feed-main' },
        h('div', { class: 'feed-head' },
          h('b', { class: 'feed-from' }, message.from),
          isSelf ? U.badge('队长', 'accent') : null,
          isUser ? U.badge('你', 'info') : null,
          h('span', { class: 'feed-arrow', 'aria-hidden': 'true' }, '→'),
          h('span', { class: 'feed-to' }, recipients),
          h('span', { class: 'spacer' }),
          meta
        ),
        h('p', { class: 'feed-text' }, message.text),
        h('div', { class: 'feed-foot' },
          taskChipEl,
          message.truncated ? U.badge('已截断', 'muted') : null,
          h('span', { class: 'small faint' },
            message.deliveryState === 'read' ? '已读'
              : message.deliveryState === 'failed' ? '投递失败'
                : message.deliveryState === 'discarded' ? '已丢弃'
                  : '未读/未确认')
        )
      )
    );
  }

  // ---------------------------------------------------------------- 任务时间线
  function timeText(iso) {
    return iso ? U.fmtTime(iso) : '—';
  }

  /**
   * 时间线入口：local host 同步返回已派生结构，remote 返回 Promise<{items:[events]}>。
   * 这里统一归一化后再渲染（qa 复测：直接把 Promise 当 data 用 → overall undefined 崩溃）。
   */
  function timeline(app, team, run) {
    const holder = h('div', { class: 'stack timeline' });
    const errorBox = err => h('div', { class: 'error-box' }, h('h3', null, '时间线不可用'), h('p', null, err.message || String(err)));
    const paint = payload => {
      try {
        holder.textContent = '';
        holder.appendChild(renderTimelinePage(app, team, run, normalizeTimelineData(payload, run)));
        // 异步内容渲染完再补一次语言翻译（applyLanguage 首轮发生在时间线数据返回之前）
        try { if (TC.applyLanguage) TC.applyLanguage(); } catch { /* ignore */ }
        try { document.dispatchEvent(new Event('tc:content')); } catch { /* ignore */ }
      } catch (err) {
        holder.textContent = '';
        holder.appendChild(errorBox(err));
      }
    };
    const runId = run && (run.runId || run.id) || '';
    if (runId === '') return errorBox(new Error('runId 缺失'));
    let result;
    try { result = app.host.runs.timeline({ runId }); }
    catch (err) { return errorBox(err); }
    if (result && typeof result.then === 'function') {
      holder.appendChild(h('p', { class: 'small faint' }, '读取事件时间线…'));
      result.then(paint).catch(err => { holder.textContent = ''; holder.appendChild(errorBox(err)); });
      return holder;
    }
    return renderTimelinePage(app, team, run, normalizeTimelineData(result, run));
  }

  /** 把「已派生结构」或「remote 的 {items:[events]}」统一成 deriveTimeline 的形状。 */
  function normalizeTimelineData(payload, run) {
    if (payload && payload.overall) return payload;
    const events = Array.isArray(payload) ? payload : ((payload && (payload.items || payload.events)) || []);
    return C.deriveTimeline(Object.assign({}, run, { events }), Date.now());
  }

  function renderTimelinePage(app, team, run, data) {
    const overall = data.overall;
    const elapsed = overall.elapsedMode === 'none'
      ? '—（无事件）'
      : (overall.elapsedMode === 'derived'
        ? C.formatDuration(overall.activeMs) + '（derived，已扣暂停 ' + C.formatDuration(overall.pausedMs) + '）'
        : C.formatDuration(overall.wallMs) + '（wall：无暂停事件，含暂停）');
    const elapsedBadge = overall.elapsedMode === 'derived' ? U.badge('derived', 'info', { title: '来自 run.events 的 paused/resumed 区间' })
      : (overall.elapsedMode === 'wall' ? U.badge('wall', 'muted', { title: '没有暂停事件记录，按墙钟时间' }) : U.badge('无事件', 'muted'));
    const page = h('div', { class: 'stack timeline', 'data-action': 'runs.timeline' });
    page.appendChild(h('div', { class: 'section-head' },
      h('h2', null, '任务时间线', U.badge(run.runId, 'muted')),
      U.badge('时间 derived', 'info', { title: '时间来自 run.events 的 seq+time；缺失显示 —' }),
      overall.blockedCount > 0 ? U.badge('阻塞 ' + overall.blockedCount, 'warn', { title: '等待依赖的任务数' }) : null,
      h('span', { class: 'spacer' }),
      TC.views.team && typeof TC.views.team.openReplay === 'function' ? U.btn('回放', { size: 'sm', icon: 'play', onClick: () => TC.views.team.openReplay(app, run) }) : null
    ));
    page.appendChild(h('div', { class: 'timeline-top board-panel' },
      h('div', { class: 'timeline-top-main' },
        h('div', { class: 'progress-label' },
          h('span', null, overall.total > 0 ? '任务进度 ' + overall.done + '/' + overall.total : '任务进度 —'),
          h('span', null, overall.pct == null ? '—' : overall.pct + '%')
        ),
        U.progress(overall.pct == null ? 0 : overall.pct, '', { large: true, ariaLabel: '任务总进度' })
      ),
      h('div', { class: 'timeline-top-stats' },
        h('div', { class: 'timeline-stat' }, h('span', { class: 'board-stat-label' }, '已用时'), h('b', null, elapsed), elapsedBadge),
        h('div', { class: 'timeline-stat' }, h('span', { class: 'board-stat-label' }, '阻塞'), h('b', null, overall.blockedCount + ' 项'), h('span', { class: 'small faint' }, '等待依赖'))
      )
    ));
    if (!data.hasEvents) {
      page.appendChild(h('div', { class: 'callout callout-warn small' },
        '没有可核实的时间事件（run.events 为空）：仅显示当前状态，开始 / 结束 / 耗时 / 已用时一律 —，不画假时间条。'));
    }
    data.groups.forEach(group => {
      const groupEl = h('section', { class: 'timeline-group board-panel' },
        h('div', { class: 'timeline-group-head' },
          h('div', { class: 'timeline-group-title', 'data-timeline-kind': group.kind },
            h('h3', null, group.title),
            h('span', { class: 'small faint' }, group.done + ' / ' + group.total),
            h('span', { class: 'small faint' }, group.pct == null ? '—' : group.pct + '%'),
            group.partial ? U.badge('partial', 'warn', { title: '至少一个任务缺少事件时间，段耗时不完整' }) : null
          ),
          h('span', { class: 'spacer' }),
          h('span', { class: 'small muted' }, group.durationMs == null ? '段耗时 —' : (group.partial ? '≥ ' : '') + C.formatDuration(group.durationMs) + '（derived）')
        ),
        h('div', { class: 'timeline-group-progress' },
          U.progress(group.pct == null ? 0 : group.pct, '', { ariaLabel: group.title + ' 完成度' })
        )
      );
      const rows = h('div', { class: 'timeline-rows' });
      group.taskIds.forEach(taskId => {
        const row = data.rows.find(item => item.taskId === taskId);
        if (!row) return;
        const duration = row.durationMs == null ? '—' : (row.open ? '≥ ' : '') + C.formatDuration(row.durationMs);
        rows.appendChild(h('button', {
          type: 'button',
          class: 'timeline-row state-' + row.state,
          'data-action': 'ui.openTask',
          title: '点击查看任务详情；时间来自事件流（derived）',
          onClick: () => openTaskDrawer(app, team.id, run.runId, row.taskId)
        },
          h('span', { class: 'timeline-state-icon state-' + row.state, 'aria-hidden': 'true' }, STATE_ICON[row.state] || '·'),
          h('span', { class: 'timeline-row-main' },
            h('span', { class: 'timeline-row-title' }, h('b', { class: 'mono' }, row.taskId), row.title),
            h('span', { class: 'timeline-row-meta' },
              '负责人 ' + memberName(app.snapshot(), run, row.assigneeMemberId) +
              ' · ' + STATE_LABEL[row.state] +
              (row.output ? ' · ' + truncate(row.output, 50) : ' · 产出 —'))
          ),
          h('span', { class: 'timeline-row-times' },
            h('span', null, '开始 ', h('b', null, timeText(row.startedAt)), row.startedAt ? h('em', null, 'derived') : null),
            h('span', null, '结束 ', h('b', null, timeText(row.endedAt)), row.endedAt ? h('em', null, 'derived') : null),
            h('span', null, '耗时 ', h('b', null, duration), row.durationMs != null ? h('em', null, 'derived') : null)
          )
        ));
      });
      groupEl.appendChild(rows);
      page.appendChild(groupEl);
    });
    if (data.events && data.events.length) {
      const details = h('details', { class: 'timeline-events board-panel' },
        h('summary', null, '事件流（' + data.events.length + ' 条，倒序；时间来自 run.events）'),
        h('div', { class: 'timeline-event-list' }, data.events.slice(0, 100).map(event =>
          h('div', { class: 'timeline-event' },
            h('span', { class: 'mono small faint' }, U.fmtTime(event.ts)),
            U.badge(event.type, event.type === 'failed' ? 'danger' : (event.type === 'completed' ? 'ok' : 'muted')),
            h('span', null, event.label),
            event.taskId ? h('span', { class: 'small faint' }, event.taskId + (event.taskTitle ? ' · ' + event.taskTitle : '')) : null
          )))
      );
      page.appendChild(details);
    }
    page.appendChild(h('p', { class: 'small faint' },
      '时间口径：run.events 的 seq+time（derived）；官方任务板无任务时间戳，fixture 的 startedAt/endedAt 不参与展示；缺失一律 —。'));
    return page;
  }

  // ---------------------------------------------------------------- 群聊（t12）
  function deliverChatCommand(app, runId, parsed) {
    return app.host.runs.sendMessage({ runId: runId,
      to: parsed.targetNames,
      text: parsed.body,
      taskId: parsed.taskId
    }).then(message => {
      U.toast('模拟投递成功 → ' + parsed.targetNames.join('、') +
        '；真实对应 subagents.sendMessage / prompt（不伪造成员身份）', { tone: 'ok' });
      return message;
    }).catch(err => {
      U.hostErrorToast(err);
      throw err;
    });
  }

  function renderChat(app, teamId) {
    const snapshot = app.snapshot();
    const team = M.findTeam(snapshot, teamId);
    if (!team) return h('div', { class: 'error-box' }, h('h3', null, '团队不存在'));
    const runs = M.runsForTeam(snapshot, team.id).slice().sort((a, b) => M.timeValue(b.startedAt) - M.timeValue(a.startedAt));
    if (!runs.length) {
      const hasMembers = (team.members || []).length > 0;
      return h('div', { class: 'stack' },
        h('div', { class: 'section-head' }, h('h2', null, '群聊'), h('span', { class: 'faint small' }, '群聊读取 Run 的消息；没有 Run 时不能伪造消息或投递')),
        U.emptyState({
          icon: 'users',
          title: hasMembers ? '还没有运行记录' : '团队还没有成员',
          desc: hasMembers
            ? '群聊属于本次运行（run）；没有 Run 时先拉起团队，或去运行页查看现有记录。'
            : '群聊需要至少一个成员才能 @ / 投递。请先到「成员」页添加成员并绑定角色，再拉起团队。',
          actions: hasMembers
            ? [
              U.btn('拉起团队', { kind: 'primary', icon: 'play', onClick: () => A.launchWizard(app, team) }),
              U.btn('去运行页', { onClick: () => A.nav(app, A.teamPath(team.id, 'runs')) })
            ]
            : [
              U.btn('添加成员', { kind: 'primary', icon: 'plus', action: 'members.upsert', onClick: () => A.addMemberDialog(app, team) }),
              U.btn('去运行页', { onClick: () => A.nav(app, A.teamPath(team.id, 'runs')) })
            ]
        })
      );
    }
    const run = (app.ui.chatRunId && runs.find(r => r.runId === app.ui.chatRunId))
      || runs.find(r => r.projectKey === snapshot.project.key) || runs[0];
    app.ui.chatRunId = run.runId;
    const state = app.ui.chat || (app.ui.chat = { text: '', taskId: null, commandText: '', follow: true, scope: 'run' });
    if (!state.scope) state.scope = 'run';
    const scope = state.scope;
    const teamScope = scope === 'team';
    const captain = C.captainName(team, snapshot.roles);
    const members = (team.members || []).slice().sort((a, b) => {
      const ac = a.displayName === captain ? 0 : 1;
      const bc = b.displayName === captain ? 0 : 1;
      if (ac !== bc) return ac - bc;
      return a.order - b.order;
    });
    let messages = [];
    try { messages = app.host.runs.messages(run.runId); } catch (err) { messages = []; }
    const messageGroups = teamScope
      ? runs.map(groupRun => ({ run: groupRun, messages: app.host.runs.messages(groupRun.runId) })).filter(group => group.messages.length)
      : [{ run: run, messages: messages }];
    const hasAnyMessages = messageGroups.some(group => group.messages.length);
    const usage = teamScope ? null : MET.aggregateTokens(runMemberList(run));
    const cache = MET.deriveCache(usage);
    const currentWorkspace = run.projectKey === snapshot.project.key;

    const page = h('div', { class: 'chat-page' });
    page.appendChild(h('div', { class: 'board-sim-banner' },
      h('div', { class: 'board-sim-text' },
        U.badge('模拟群聊', 'warn'),
        h('strong', null, '群聊 / 投递均为模拟'),
        h('p', null, '消息写入本机 fixture 的同一消息数组（沟通流与群聊共用）；不创建真实会话，不伪造成员身份。成本无单价表 → N/A。')
      ),
      h('span', { class: 'small faint' }, run.runId + ' · ' + (currentWorkspace ? '当前项目' : '其他项目'))
    ));
    if (teamScope) {
      page.appendChild(h('div', { class: 'chat-scope-banner', role: 'status' },
        h('strong', null, '团队级视图 · 跨项目只读'),
        h('span', null, '数值不合并 · 不可发消息 · 消息按 runId 分组；每个运行仍是独立频道。')
      ));
    }

    const layout = h('div', { class: 'chat-layout' });
    const memberBar = h('aside', { class: 'chat-members', 'aria-label': '群聊成员' });
    memberBar.appendChild(h('div', { class: 'chat-members-head' },
      h('h3', null, '成员'),
      h('span', { class: 'small faint' }, members.length + ' 人 · 点击 @')
    ));
    if (!members.length) {
      memberBar.appendChild(h('div', { class: 'chat-members-empty small muted' }, '团队还没有成员；先添加成员才能 @。'));
    }
    const memberButtons = [];
    members.forEach(member => {
      const role = M.findRole(snapshot, member.roleId);
      const runMember = runMemberList(run).find(m => m.memberId === member.id);
      const activity = runMember ? runMember.activity : 'unknown';
      const isCaptain = member.displayName === captain;
      const button = h('button', {
        type: 'button',
        class: 'chat-member' + (member.enabled ? '' : ' is-disabled'),
        'data-action': 'ui.mention',
        disabled: teamScope,
        title: '插入 @' + member.displayName,
        onClick: () => insertMention(member.displayName)
      },
        U.avatar(member.displayName),
        h('span', { class: 'chat-member-main' },
          h('span', { class: 'chat-member-name' }, member.displayName, isCaptain ? U.badge('队长', 'accent') : null),
          h('span', { class: 'chat-member-role' }, role ? role.displayName : '角色缺失')
        ),
        h('span', { class: 'chat-activity ' + activity, 'aria-label': activity === 'running' ? '运行中' : activity === 'inactive' ? '未活动' : '未知' })
      );
      memberButtons.push(button);
      memberBar.appendChild(button);
    });

    const main = h('section', { class: 'chat-main' });
    main.appendChild(h('header', { class: 'chat-head' },
      h('div', { class: 'chat-head-title' },
        h('h2', null, team.displayName + ' · 群聊 · ' + (teamScope ? '团队级视图' : run.runId), U.badge('模拟', 'warn')),
        h('p', { class: 'small muted' }, '/team 只是投递入口，不会把主会话变成群聊；主对话框仍是队长 1:1。' + (teamScope ? '团队视图只读，不合并项目数值。' : '')),
        h('div', { class: 'segmented', role: 'group', 'aria-label': '群聊范围' },
          h('button', { type: 'button', 'data-action': 'chat.scope', 'aria-pressed': teamScope ? 'false' : 'true', onClick: () => { state.scope = 'run'; state.follow = true; app.render(); } }, '本次运行'),
          h('button', { type: 'button', 'data-action': 'chat.scope', 'aria-pressed': teamScope ? 'true' : 'false', onClick: () => { state.scope = 'team'; state.follow = true; app.render(); } }, '团队（只读）')
        )
      ),
      h('div', { class: 'chat-usage', 'data-action': 'console.metrics' },
        h('div', { class: 'chat-usage-item' }, h('span', null, 'Token'), h('b', null, teamScope ? '—' : MET.tokenText(usage)),
          h('em', null, teamScope ? '团队级不合并' : '输入 ' + (usage.input == null ? '—' : MET.formatTokens(usage.input)) + ' · 输出 ' + (usage.output == null ? '—' : MET.formatTokens(usage.output)))),
        h('div', { class: 'chat-usage-item' }, h('span', null, '成员'), h('b', null, teamScope ? '—' : String(runMemberList(run).length))),
        h('div', { class: 'chat-usage-item' }, h('span', null, '消息'), h('b', null, teamScope ? '—' : String(messages.length))),
        h('div', { class: 'chat-usage-item' }, h('span', null, '成本'), h('b', null, '—'), h('em', null, '无单价表'))
      )
    ));

    // /team 命令面板
    const cmdInput = U.input({
      id: 'chat-command', placeholder: '/team @qa 帮我把 t11 的冒烟复跑一遍',
      value: teamScope ? '' : (state.commandText || ''), 'aria-label': '/team 命令', autocomplete: 'off', spellcheck: 'false', disabled: teamScope
    });
    const cmdPreview = h('div', { class: 'chat-command-preview' });
    const cmdDeliver = U.btn('投递', {
      kind: 'primary', size: 'sm', action: 'runs.sendMessage', disabled: teamScope,
      onClick: async event => {
        const button = event.currentTarget;
        const parsed = C.parseTeamCommand(cmdInput.value, team, (run.tasks || []), snapshot.roles);
        if (!parsed.ok) { U.toast(parsed.error, { tone: 'warn' }); return; }
        await U.withBusy(button, async () => {
          try {
            await deliverChatCommand(app, run.runId, parsed);
            state.commandText = '';
            state.follow = true;
            app.render();
          } catch (err) { /* toasted */ }
        });
      }
    });
    let cmdParsed = null;
    function parseCommandPreview() {
      state.commandText = cmdInput.value;
      cmdPreview.textContent = '';
      const parsed = C.parseTeamCommand(cmdInput.value, team, (run.tasks || []), snapshot.roles);
      cmdParsed = parsed;
      if (!String(cmdInput.value).trim()) {
        cmdPreview.appendChild(h('p', { class: 'small faint' }, '输入 /team 命令：目标成员用 @，任务用 #；@全员只提示、不群发。'));
        cmdDeliver.disabled = true;
        return;
      }
      if (!parsed.ok) {
        cmdPreview.appendChild(h('p', { class: 'small', style: { color: 'var(--danger)' } }, parsed.error));
        cmdDeliver.disabled = true;
        return;
      }
      cmdPreview.appendChild(h('div', { class: 'row small' },
        h('b', null, '目标'), parsed.targetNames.length ? parsed.targetNames.map(name => U.badge(name, 'accent')) : U.badge('无', 'danger'),
        parsed.taskId ? h('span', null, '任务 ', h('code', { class: 'mono' }, '#' + parsed.taskId)) : null
      ));
      cmdPreview.appendChild(h('p', { class: 'small' }, '正文：' + parsed.body));
      parsed.warnings.forEach(w => cmdPreview.appendChild(h('p', { class: 'small warn' }, '⚠ ' + w)));
      cmdDeliver.disabled = parsed.targetNames.length === 0;
    }
    cmdInput.addEventListener('input', parseCommandPreview);
    main.appendChild(h('div', { class: 'chat-command-panel' },
      h('div', { class: 'chat-command-head' },
        h('h3', null, '/team 命令入口'),
        h('span', { class: 'small faint' }, '解析目标 / 正文 / #任务 → 模拟投递；真实实现：dsh-commands → 校验成员 → subagents.sendMessage/prompt'),
        h('span', { class: 'small faint' }, '只是投递入口，不会把主会话变成群聊；主对话框仍是队长 1:1')
      ),
      h('div', { class: 'chat-command-row' }, cmdInput, cmdDeliver),
      cmdPreview
    ));

    // 消息流
    const messageList = h('div', { class: 'chat-messages', role: 'log', 'aria-live': 'polite', 'data-action': 'runs.messages' });
    if (!hasAnyMessages) {
      messageList.appendChild(h('div', { class: 'chat-empty' },
        h('p', null, teamScope ? '团队下属运行都还没有消息。' : '这个运行还没有消息。'),
        h('p', { class: 'small faint' }, teamScope ? '团队视图只读；切回「本次运行」再输入。' : '输入内容或使用 /team 命令投递；所有消息与沟通流共用一套模型。')
      ));
    } else {
      messageGroups.forEach(group => {
        if (teamScope) {
          messageList.appendChild(h('div', { class: 'chat-run-group' },
            h('span', { class: 'mono small' }, group.run.runId),
            h('span', { class: 'small faint' }, group.run.projectRoot || group.run.projectRoot),
            U.badge(group.messages.length + ' 条', 'muted')
          ));
        }
        const withBody = group.messages.filter(message => String(message.text || message.content || '').trim() !== '');
        const noBody = group.messages.length - withBody.length;
        if (noBody > 0) {
          messageList.appendChild(h('div', { class: 'chat-system-notice small faint' },
            '系统通知 ' + noBody + ' 条（无正文，已合并）'));
        }
        withBody.forEach(message => messageList.appendChild(chatBubble(app, team, group.run, message, captain)));
      });
    }
    const backBottom = U.btn('回到底部', { size: 'sm', className: 'chat-back-bottom', onClick: () => {
      state.follow = true;
      messageList.scrollTop = messageList.scrollHeight;
      backBottom.style.display = 'none';
    } });
    backBottom.style.display = 'none';
    const messageWrap = h('div', { class: 'chat-message-wrap' }, messageList, backBottom);
    messageList.addEventListener('scroll', () => {
      const nearBottom = messageList.scrollHeight - messageList.scrollTop - messageList.clientHeight < 40;
      state.follow = nearBottom;
      backBottom.style.display = nearBottom ? 'none' : '';
    });

    // 输入区
    const composer = h('div', { class: 'chat-composer' });
    const textarea = U.textarea({
      rows: '2', class: 'textarea chat-input', value: teamScope ? '' : (state.text || ''),
      placeholder: '发给团队… 支持 @成员、#任务、/team @qa …（Enter 换行，Ctrl/⌘+Enter 发送）',
      'aria-label': '群聊消息输入', disabled: teamScope
    });
    const mentionPop = h('div', { class: 'composer-popover', hidden: true });
    const taskPop = h('div', { class: 'composer-popover', hidden: true });
    const selectedTaskChip = h('span', { class: 'composer-task-chip' });
    const sendError = h('p', { class: 'chat-send-error', role: 'alert' });

    function insertAtCursor(text) {
      const start = textarea.selectionStart == null ? textarea.value.length : textarea.selectionStart;
      const end = textarea.selectionEnd == null ? textarea.value.length : textarea.selectionEnd;
      textarea.value = textarea.value.slice(0, start) + text + textarea.value.slice(end);
      const pos = start + text.length;
      textarea.focus();
      textarea.setSelectionRange(pos, pos);
      state.text = textarea.value;
      mentionPop.hidden = true;
      taskPop.hidden = true;
      syncTaskChip();
    }
    function insertMention(name) {
      insertAtCursor('@' + name + ' ');
    }
    function currentTask() {
      const match = String(textarea.value).match(/#([^\s#@，,。；;:：]+)/);
      if (match) {
        const task = (run.tasks || []).find(t => String(t.id).toLowerCase() === match[1].toLowerCase());
        if (task) return task.id;
      }
      return null;
    }
    function syncTaskChip() {
      const taskId = currentTask();
      selectedTaskChip.textContent = '';
      if (taskId) {
        const task = (run.tasks || []).find(t => t.id === taskId);
        const title = task ? task.title : '';
        const shortTitle = title.length > 24 ? title.slice(0, 24) + '…' : title;
        selectedTaskChip.appendChild(U.badge(
          '#' + taskId + (title ? ' · ' + shortTitle : ''),
          'info',
          { title: title ? '#' + taskId + ' · ' + title : '引用任务 #' + taskId }
        ));
      }
    }
    function openMentionPopover() {
      taskPop.hidden = true;
      mentionPop.textContent = '';
      if (!members.length) {
        mentionPop.appendChild(h('p', { class: 'small muted' }, '没有可 @ 的成员'));
      } else {
        members.forEach(member => {
          mentionPop.appendChild(h('button', {
            type: 'button', class: 'composer-option', onClick: () => insertMention(member.displayName)
          }, U.avatar(member.displayName, { quiet: true }), h('span', null, '@' + member.displayName),
            h('span', { class: 'small faint' }, member.roleName)));
        });
      }
      mentionPop.hidden = false;
    }
    function openTaskPopover() {
      mentionPop.hidden = true;
      taskPop.textContent = '';
      const tasks = (run.tasks || []).slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
      if (!tasks.length) {
        taskPop.appendChild(h('p', { class: 'small muted' }, '该运行没有任务可引用'));
      } else {
        tasks.forEach(task => {
          const state = DAG.deriveTaskStates(run.tasks || []).states.get(task.id).state;
          taskPop.appendChild(h('button', {
            type: 'button', class: 'composer-option',
            onClick: () => insertAtCursor('#' + task.id + ' ')
          }, h('span', { class: 'mono small' }, '#' + task.id), h('span', null, truncate(task.title, 16)),
            h('span', { class: 'small faint' }, STATE_LABEL[state])));
        });
      }
      taskPop.hidden = false;
    }
    textarea.addEventListener('input', () => {
      state.text = textarea.value;
      const tail = textarea.value.slice(-1);
      if (tail === '@') openMentionPopover();
      else if (tail === '#') openTaskPopover();
      else if (!mentionPop.hidden || !taskPop.hidden) {
        // 保持打开直到选择或失焦
      }
      syncTaskChip();
    });
    textarea.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        sendChat();
      }
    });

    async function sendChat() {
      sendError.textContent = '';
      if (!members.length) { U.toast('团队还没有成员，无法发送或 @', { tone: 'warn' }); return; }
      const text = textarea.value.trim();
      if (!text) { U.toast('消息不能为空', { tone: 'warn' }); return; }
      if (text.startsWith('/team')) {
        const parsed = C.parseTeamCommand(text, team, (run.tasks || []), snapshot.roles);
        if (!parsed.ok) { U.toast(parsed.error, { tone: 'warn' }); return; }
        try {
          await deliverChatCommand(app, run.runId, parsed);
          state.text = '';
          state.follow = true;
          app.render();
        } catch (err) { sendError.textContent = err.message || String(err); }
        return;
      }
      const mentionRegex = /@([^\s@#，,。；;:：]+)/g;
      const names = [];
      let match;
      let allMentioned = false;
      while ((match = mentionRegex.exec(text)) !== null) {
        const token = match[1];
        if (['all', '全体', '所有人'].includes(token)) allMentioned = true;
        else if (!names.includes(token)) names.push(token);
      }
      const targets = names.map(name => (team.members || []).find(m => m.displayName.toLowerCase() === name.toLowerCase())).filter(Boolean);
      let targetNames = targets.map(m => m.displayName);
      if (allMentioned) {
        U.toast('@全员不会群发：已改为投给队长，并提示分派', { tone: 'warn' });
        targetNames = [captain];
      } else if (!targetNames.length) {
        targetNames = [captain];
      }
      const taskId = currentTask();
      try {
      await app.host.runs.sendMessage({ runId: run.runId, to: targetNames, text: text, taskId: taskId });
        U.toast('已模拟发送（真实对应 subagents.sendMessage；不伪造成员身份）', { tone: 'ok' });
        state.text = '';
        state.follow = true;
        app.render();
      } catch (err) {
        sendError.textContent = (err && err.message) || String(err);
        U.hostErrorToast(err);
      }
    }

    main.appendChild(messageWrap);
    main.appendChild(composer);
    composer.appendChild(h('div', { class: 'chat-composer-toolbar' },
      U.btn('@ 成员', { size: 'sm', disabled: teamScope, onClick: openMentionPopover }),
      U.btn('# 任务', { size: 'sm', disabled: teamScope, onClick: openTaskPopover }),
      U.btn('/team', { size: 'sm', disabled: teamScope, onClick: () => insertAtCursor('/team ') }),
      h('span', { class: 'spacer' }),
      selectedTaskChip
    ));
    composer.appendChild(h('div', { class: 'chat-composer-input' }, textarea,
      U.btn('发送', { kind: 'primary', action: 'runs.sendMessage', disabled: teamScope || !members.length, onClick: sendChat })));
    composer.appendChild(h('p', { class: 'small faint' },
      '无 @ 默认投给队长（主对话框 1:1）；@成员走 subagents.sendMessage/prompt；@全员只提示不群发；发送为模拟。'));
    composer.appendChild(sendError);
    composer.appendChild(mentionPop);
    composer.appendChild(taskPop);
    syncTaskChip();

    layout.appendChild(memberBar);
    layout.appendChild(main);
    page.appendChild(layout);

    requestAnimationFrame(() => {
      if (state.follow !== false) messageList.scrollTop = messageList.scrollHeight;
    });
    if (state.commandText) setTimeout(parseCommandPreview, 0);
    else parseCommandPreview();
    return page;
  }

  function chatBubble(app, team, run, message, captain) {
    const kindMeta = C.KIND_META[message.kind] || { label: message.kind, tone: 'muted' };
    const delivery = C.DELIVERY_META[message.deliveryState] || { label: message.deliveryState, icon: '·' };
    const isSystem = message.kind === 'system';
    if (isSystem) {
      return h('div', { class: 'chat-system' },
        h('span', { class: 'chat-system-icon', 'aria-hidden': 'true' }, '⚙'),
        h('div', null,
          h('div', { class: 'chat-system-head' },
            h('b', null, '系统'),
            U.badge(kindMeta.label, 'muted'),
            h('span', { class: 'small faint' }, U.fmtTime(message.ts))
          ),
          h('p', null, message.text)
        )
      );
    }
    const isSelf = message.from === captain || message.from === 'user';
    const simulated = message.from === 'user' && (message.evidence || []).some(e => e.ref === 'simulated-send' || e.ref === 'fixture:failed-delivery');
    const task = message.taskId ? (run.tasks || []).find(t => t.id === message.taskId) : null;
    const taskView = task ? DAG.deriveTaskStates(run.tasks || []).states.get(task.id) : null;
    return h('article', { class: 'chat-msg' + (isSelf ? ' is-self' : ' is-member') },
      h('button', {
        type: 'button', class: 'chat-avatar-btn', 'data-action': 'ui.openMember',
        onClick: () => {
          const member = (team.members || []).find(m => m.displayName === message.from);
          if (member) openMemberDrawer(app, team.id, member.id, run.runId);
        }
      }, U.avatar(message.from)),
      h('div', { class: 'chat-bubble' },
        h('div', { class: 'chat-bubble-head' },
          h('b', null, message.from),
          message.from === captain ? U.badge('队长', 'accent') : (message.from === 'user' ? U.badge('你', 'info') : null),
          h('span', { class: 'small faint' }, '→ ' + (message.to || []).join('、')),
          h('span', { class: 'spacer' }),
          U.badge(kindMeta.label, kindMeta.tone),
          simulated ? U.badge('模拟投递', 'warn') : null,
          h('span', { class: 'small faint', title: '时间来源：' + message.tsSource }, U.fmtTime(message.ts))
        ),
        h('p', { class: 'chat-text' }, message.text),
        h('div', { class: 'chat-bubble-foot' },
          task ? h('button', {
            type: 'button', class: 'task-chip state-' + (taskView ? taskView.state : 'pending'),
            onClick: () => openTaskDrawer(app, team.id, run.runId, task.id)
          }, h('span', { class: 'task-chip-id mono' }, task.id), h('span', null, truncate(task.title, 16))) : null,
          h('span', { class: 'small faint' }, delivery.icon + ' ' + delivery.label),
          message.deliveryState === 'failed' ? U.btn('重试', {
            size: 'sm', action: 'runs.retryMessage', className: 'chat-retry',
            onClick: async () => {
              try {
                await app.host.runs.retryMessage(run.runId, message.id);
                U.toast('模拟重试成功（真实实现重新投递）', { tone: 'ok' });
                app.render();
              } catch (err) { U.hostErrorToast(err); }
            }
          }) : null
        )
      )
    );
  }

  TC.views = TC.views || {};
  TC.views.collab = {
    renderMessages: renderMessages,
    renderChat: renderChat,
    memberCards: memberCards,
    timeline: timeline,
    openTaskDrawer: openTaskDrawer,
    openMemberDrawer: openMemberDrawer,
    closeDrawer: closeDrawer
  };
})();
