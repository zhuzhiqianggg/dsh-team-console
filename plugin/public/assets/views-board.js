/* 团队控制台 · phase-1 原型 —— 运行看板（任务 DAG / 指标 / 暂停归档 / 自动刷新）
 *
 * 口径与 06-monitor-spec 对齐：
 *  - 指标 = 纯派生（assets/metrics.js），Token 四桶；缓存命中率自算并标 derived；
 *    未知成员不补 0（显示 ≥ + covered/total）；tasks.total=0 → —，不画 0%。
 *  - 任务是 6 态派生视图（assets/dag.js），不是官方任务板状态；官方只有
 *    pending / in_progress / completed / deleted，failed/cancelled 来自我们的模拟或 nanmicoder。
 *  - 官方任务板没有任务时间戳 / 任务级 Token → 详情显示 — + 原因，不编造。
 *  - 暂停 = 停派发 + 收成员（keepInbox），任务归属与 attempt 保留；恢复只按现有依赖重算 ready；
 *    归档后运行记录与任务图仍只读可见。
 *
 * 数据只通过 app.host（future Host 适配器）：runs.snapshot / runs.tasks / console.metrics /
 * runs.pause|resume / teams.archive。simulateTick / clearDemo 是原型扩展，界面标「模拟」。
 */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});
  const M = TC.model;
  const DAG = TC.dag;
  const MET = TC.metrics;
  const U = TC.ui;
  const A = TC.actions;
  const h = U.h;
  const SVGNS = 'http://www.w3.org/2000/svg';

  const NODE_W = 240;
  const NODE_H = 84;
  const GAP_X = 80;
  const GAP_Y = 28;
  const PAD = 24;
  const AUTO_MS = 2000;

  const STATE_LABEL = {
    done: '已完成',
    running: '执行中',
    blocked: '等待依赖',
    pending: '待派发',
    failed: '失败',
    cancelled: '已取消'
  };
  const STATE_ORDER = ['running', 'blocked', 'pending', 'failed', 'cancelled', 'done'];

  let autoTimer = null;
  let ticking = false;
  let escHandler = null;
  let narrowQuery = null;
  let narrowHandler = null;

  function stopAuto() {
    if (TC.poll) TC.poll.clear('board:auto');
    autoTimer = null;
    if (escHandler) {
      document.removeEventListener('keydown', escHandler);
      escHandler = null;
    }
    if (narrowQuery && narrowHandler) {
      narrowQuery.removeEventListener('change', narrowHandler);
      narrowQuery = null;
      narrowHandler = null;
    }
  }

  function bindNarrow(app) {
    if (narrowQuery && narrowHandler) narrowQuery.removeEventListener('change', narrowHandler);
    narrowQuery = window.matchMedia('(max-width: 900px)');
    narrowHandler = () => app.render();
    narrowQuery.addEventListener('change', narrowHandler);
  }

  function bindEsc(app) {
    if (escHandler) document.removeEventListener('keydown', escHandler);
    escHandler = event => {
      if (event.key !== 'Escape') return;
      if (document.getElementById('dialog-root').children.length) return;
      if (!app.ui.boardSelectedTaskId) return;
      event.preventDefault();
      app.ui.boardSelectedTaskId = null;
      app.render();
    };
    document.addEventListener('keydown', escHandler);
  }

  function startAuto(app, runId) {
    stopAuto();
    TC.poll.set('board:auto', async () => {
      if (ticking) return;
      if (document.visibilityState === 'hidden') return;
      ticking = true;
      try {
        const result = await app.host.runs.simulateTick(runId);
        if (result && (result.done || result.stalled)) {
          stopAuto();
          app.ui.boardAuto = false;
          U.toast(result.done ? '模拟任务已全部到达终态（含失败 / 取消）' : '没有可推进的任务：依赖未满足', { tone: result.done ? 'ok' : 'warn' });
          app.render();
        }
      } catch (err) {
        stopAuto();
        app.ui.boardAuto = false;
        U.toast((err && err.message) || String(err), { tone: 'warn' });
        app.render();
      } finally {
        ticking = false;
      }
    }, AUTO_MS);
  }

  function svgEl(tag, attrs, text) {
    const node = document.createElementNS(SVGNS, tag);
    if (attrs) Object.keys(attrs).forEach(key => { if (attrs[key] != null) node.setAttribute(key, attrs[key]); });
    if (text != null) node.textContent = text;
    return node;
  }

  function truncate(value, max) {
    const s = String(value || '');
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  }

  function memberName(ctx, memberId) {
    const member = (ctx.members || []).find(m => m.memberId === memberId);
    return member ? member.displayName : (memberId || '—');
  }

  function taskTimeText(task) {
    if (!task.startedAt && !task.endedAt) {
      return task.simulated ? '—（示例任务未提供时间戳）' : '—（官方任务板无任务时间戳）';
    }
    if (!task.simulated) return '—（当前来源不提供任务时间戳）';
    return (task.startedAt ? U.fmtTime(task.startedAt) : '—') + ' → ' + (task.endedAt ? U.fmtTime(task.endedAt) : '—') + '（模拟时间）';
  }

  function computeLayers(tasks) {
    return DAG.layerTasks(tasks);
  }

  function scaleSvg(zoom) {
    return Math.max(0.5, Math.min(1.5, zoom));
  }

  function computeFit(tasks, layout) {
    if (!layout || !layout.ok) return 1;
    const layers = layout.layers || [];
    const width = PAD * 2 + Math.max(1, layers.length) * NODE_W + Math.max(0, layers.length - 1) * GAP_X;
    const available = Math.max(560, Math.min(window.innerWidth, 1180) - 170);
    return Math.max(0.5, Math.min(1.5, Math.round((available / width) * 10) / 10));
  }

  // ---------------------------------------------------------------- metrics cards
  function ringCard(metrics) {
    const total = metrics.tasks.total;
    const done = metrics.tasks.done;
    const pct = metrics.tasks.pct;
    const radius = 38;
    const circumference = 2 * Math.PI * radius;
    const svg = svgEl('svg', { viewBox: '0 0 96 96', class: 'board-ring', 'aria-hidden': 'true' });
    svg.appendChild(svgEl('circle', { class: 'board-ring-bg', cx: 48, cy: 48, r: radius }));
    if (total > 0) {
      svg.appendChild(svgEl('circle', {
        class: 'board-ring-value', cx: 48, cy: 48, r: radius,
        transform: 'rotate(-90 48 48)',
        'stroke-dasharray': circumference,
        'stroke-dashoffset': circumference * (1 - done / total)
      }));
    }
    svg.appendChild(svgEl('text', { class: 'board-ring-text', x: 48, y: 52, 'text-anchor': 'middle' }, total > 0 ? pct + '%' : '—'));
    return h('div', { class: 'board-stat board-stat-ring' },
      svg,
      h('div', { class: 'board-stat-copy' },
        h('span', { class: 'board-stat-label' }, '任务进度'),
        h('b', { class: 'board-stat-value' }, total > 0 ? done + ' / ' + total : '—'),
        h('span', { class: 'board-stat-hint' }, total > 0
          ? '已完成 / 总数；失败 ' + metrics.tasks.byState.failed + ' · 取消 ' + metrics.tasks.byState.cancelled
          : '尚未拆解任务（进度显示 —）')
      )
    );
  }

  function membersCard(metrics) {
    const summary = metrics.members;
    const value = summary.available ? summary.running + ' / ' + summary.total : '—';
    return h('div', { class: 'board-stat' },
      h('div', { class: 'board-stat-head' },
        h('span', { class: 'board-stat-label' }, '活跃成员'),
        summary.unknown > 0 ? U.badge(summary.unknown + ' 未知', 'warn', { title: '成员会话未加载；未知成员不计入活跃数，但计入分母' }) : null
      ),
      h('b', { class: 'board-stat-value' }, value),
      h('span', { class: 'board-stat-hint' }, summary.available
        ? 'activity=running / 本次 Run 成员数（不把未知当空闲）'
        : '成员实时活动未知（宿主未提供）')
    );
  }

  function tokenCard(ctx) {
    const tokens = ctx.metrics.tokens;
    const has = tokens && tokens.total != null;
    const partial = has && tokens.partial;
    return h('div', { class: 'board-stat' },
      h('div', { class: 'board-stat-head' },
        h('span', { class: 'board-stat-label' }, 'Token'),
        tokens && tokens.source === 'sample' ? U.badge('模拟', 'warn', { title: '示例 Token 四桶，不是真实遥测' }) : null,
        partial ? U.badge(tokens.covered + '/' + tokens.totalMembers, 'warn', { title: '未知成员不补 0：合计前加 ≥' }) : null
      ),
      h('b', { class: 'board-stat-value' }, MET.tokenText(tokens)),
      h('div', { class: 'board-token-rows' },
        h('span', null, h('i', null, '输入'), has ? MET.formatTokens(tokens.input) : '—'),
        h('span', null, h('i', null, '输出'), has ? MET.formatTokens(tokens.output) : '—'),
        h('span', null, h('i', null, '未缓存'), has ? MET.formatTokens(tokens.uncachedInput) : '—')
      ),
      h('span', { class: 'board-stat-hint' }, has
        ? '四桶：未缓存 / 缓存读 / 缓存写 + 输出' + (partial ? '；' + tokens.unknown + ' 个成员未知' : '')
        : '宿主未提供 Token 四桶（显示 —）')
    );
  }

  function cacheCard(ctx) {
    const cache = ctx.metrics.cache;
    return h('div', { class: 'board-stat' },
      h('div', { class: 'board-stat-head' },
        h('span', { class: 'board-stat-label' }, '缓存命中率'),
        cache.available ? U.badge('derived', 'info', { title: cache.formula + '；宿主没有此字段，由我们自算' }) : null
      ),
      h('b', { class: 'board-stat-value', title: cache.available ? cache.formula : (cache.reason || '') }, cache.available ? MET.formatPercent(cache.hitRate) : '—'),
      h('div', { class: 'board-token-rows' },
        h('span', null, h('i', null, 'cacheRead'), ctx.metrics.tokens.cacheRead != null ? MET.formatTokens(ctx.metrics.tokens.cacheRead) : '—'),
        h('span', null, h('i', null, 'cacheWrite'), ctx.metrics.tokens.cacheWrite != null ? MET.formatTokens(ctx.metrics.tokens.cacheWrite) : '—')
      ),
      h('span', { class: 'board-stat-hint' }, cache.available
        ? cache.formula + (cache.reason ? '；' + cache.reason : '')
        : (cache.reason || '无法计算'))
    );
  }

  function buildMetrics(ctx) {
    return h('div', { class: 'board-stats', 'data-action': 'console.metrics', 'aria-label': '运行指标' },
      ringCard(ctx.metrics), membersCard(ctx.metrics), tokenCard(ctx), cacheCard(ctx));
  }

  // ---------------------------------------------------------------- strip
  function buildStrip(app, ctx) {
    const counts = ctx.metrics.tasks.byState;
    const wrap = h('div', { class: 'board-panel', 'data-action': 'runs.tasks' });
    wrap.appendChild(h('div', { class: 'board-panel-head' },
      h('h2', null, '任务状态条带'),
      h('span', { class: 'board-panel-sub' }, ctx.derived.tasks.length + ' 个任务 · 6 态为派生视图'),
      h('span', { class: 'spacer' }),
      h('div', { class: 'board-legend' }, STATE_ORDER.map(state =>
        h('span', { class: 'board-legend-item' }, h('i', { class: 'legend-dot ' + state }), STATE_LABEL[state], h('em', null, String(counts[state] || 0)))))
    ));
    if (!ctx.derived.tasks.length) {
      wrap.appendChild(h('div', { class: 'board-panel-body' },
        h('p', { class: 'muted small' }, ctx.derived.deletedCount ? '任务均已删除（tombstone），不渲染。' : '没有任务数据。官方任务板未接入或计划尚未拆解任务。')
      ));
      return wrap;
    }
    const strip = h('div', { class: 'task-strip', role: 'list', 'aria-label': '任务状态条带' });
    ctx.derived.tasks.forEach(task => {
      const view = ctx.derived.states.get(task.id);
      const selected = app.ui.boardSelectedTaskId === task.id;
      const held = ctx.run.state === 'paused' && view.state === 'running';
      strip.appendChild(h('button', {
        type: 'button',
        'data-action': 'ui.openTask',
        class: 'task-cell state-' + view.state + (selected ? ' is-selected' : '') + (held ? ' is-held' : ''),
        title: task.id + ' · ' + task.title + '（派生状态：' + STATE_LABEL[view.state] + (held ? '；运行已暂停派发，任务归属保留' : '') + (view.blockedBy.length ? '；等待 ' + view.blockedBy.join('、') : '') + '）',
        'aria-label': '任务 ' + task.id + '：' + task.title + '，派生状态 ' + STATE_LABEL[view.state],
        onClick: () => { app.ui.boardSelectedTaskId = task.id; app.render(); }
      },
        h('b', null, task.id),
        h('span', null, truncate(task.title, 10)),
        h('em', null, STATE_LABEL[view.state] + (held ? '·停派发' : ''))
      ));
    });
    wrap.appendChild(h('div', { class: 'board-panel-body' }, strip));
    return wrap;
  }

  // ---------------------------------------------------------------- DAG
  function nodeStateClass(view) { return view ? view.state : 'pending'; }

  function roundedOrthogonalPath(x1, y1, x2, y2) {
    const midX = x1 + (x2 - x1) / 2;
    const r = Math.min(12, Math.abs(x2 - x1) / 2 - 4, Math.abs(y2 - y1) / 2);
    if (Math.abs(y2 - y1) < 1) return 'M' + x1 + ',' + y1 + ' H' + x2;
    const dir = y2 > y1 ? 1 : -1;
    return 'M' + x1 + ',' + y1 +
      ' H' + (midX - r) +
      ' Q' + midX + ',' + y1 + ' ' + midX + ',' + (y1 + dir * r) +
      ' V' + (y2 - dir * r) +
      ' Q' + midX + ',' + y2 + ' ' + (midX + r) + ',' + y2 +
      ' H' + x2;
  }

  function buildDagSvg(app, ctx, layout, zoom) {
    const layers = layout.layers;
    const maxRows = layers.reduce((max, list) => Math.max(max, list.length), 0);
    const width = PAD * 2 + Math.max(1, layers.length) * NODE_W + Math.max(0, layers.length - 1) * GAP_X;
    const height = PAD * 2 + Math.max(1, maxRows) * NODE_H + Math.max(0, maxRows - 1) * GAP_Y;
    const positions = new Map();
    layers.forEach((list, layerIndex) => {
      const offset = (maxRows - list.length) * (NODE_H + GAP_Y) / 2;
      list.forEach((task, rowIndex) => {
        positions.set(task.id, {
          x: PAD + layerIndex * (NODE_W + GAP_X),
          y: PAD + offset + rowIndex * (NODE_H + GAP_Y)
        });
      });
    });
    const edges = DAG.edgesOf(ctx.derived.tasks);
    const svg = svgEl('svg', {
      class: 'dag-svg',
      viewBox: '0 0 ' + width + ' ' + height,
      width: Math.round(width * zoom),
      height: Math.round(height * zoom),
      role: 'group',
      'aria-label': '任务依赖图：' + ctx.derived.tasks.length + ' 个任务、' + edges.length + ' 条依赖边，从左到右按拓扑层排列'
    });
    const defs = svgEl('defs');
    [['satisfied', 'var(--dag-edge)'], ['blocking', 'var(--dag-blocked)']].forEach(([key, color]) => {
      const marker = svgEl('marker', {
        id: 'dag-arrow-' + key, viewBox: '0 0 8 8', refX: '7', refY: '4',
        markerWidth: '7', markerHeight: '7', orient: 'auto-start-reverse'
      });
      marker.appendChild(svgEl('path', { d: 'M0,1 L7,4 L0,7 z', fill: color }));
      defs.appendChild(marker);
    });
    svg.appendChild(defs);

    const edgeGroup = svgEl('g', { class: 'dag-edges', 'aria-hidden': 'true' });
    edges.forEach(edge => {
      const source = positions.get(edge.from);
      const target = positions.get(edge.to);
      if (!source || !target) return;
      edgeGroup.appendChild(svgEl('path', {
        class: 'dag-edge ' + edge.state,
        'data-edge-type': edge.type,
        d: roundedOrthogonalPath(source.x + NODE_W, source.y + NODE_H / 2, target.x, target.y + NODE_H / 2),
        'marker-end': 'url(#dag-arrow-' + edge.state + ')'
      }));
    });
    svg.appendChild(edgeGroup);

    const nodeGroup = svgEl('g', { class: 'dag-nodes' });
    ctx.derived.tasks.forEach(task => {
      const pos = positions.get(task.id);
      const view = ctx.derived.states.get(task.id);
      const state = nodeStateClass(view);
      const held = ctx.run.state === 'paused' && state === 'running';
      const g = svgEl('g', {
        class: 'dag-node state-' + state + (held ? ' is-held' : ''),
        transform: 'translate(' + pos.x + ',' + pos.y + ')',
        tabindex: '0',
        role: 'button',
        'data-action': 'ui.openTask',
        'data-node-state': state,
        'aria-label': '任务 ' + task.id + '：' + task.title + '，负责人 ' + memberName(ctx, task.assigneeMemberId) + '，派生状态 ' + STATE_LABEL[state] +
          (held ? '，运行已暂停派发' : '') + (view.blockedBy.length ? '，等待依赖 ' + view.blockedBy.join('、') : '')
      });
      g.appendChild(svgEl('title', null, task.id + ' · ' + task.title + ' · ' + STATE_LABEL[state] +
        (held ? ' · 已暂停派发' : '') + (view.blockedBy.length ? ' · 等待 ' + view.blockedBy.join('、') : '')));
      g.appendChild(svgEl('rect', { class: 'dag-node-bg', width: NODE_W, height: NODE_H, rx: 11 }));
      g.appendChild(svgEl('rect', { class: 'dag-node-bar', width: 4, height: NODE_H - 2, x: 0.5, y: 1, rx: 2 }));
      g.appendChild(svgEl('circle', { class: 'dag-node-dot', cx: 16, cy: 20, r: 4 }));
      g.appendChild(svgEl('text', { class: 'dag-node-id', x: 26, y: 24 }, task.id));
      g.appendChild(svgEl('text', { class: 'dag-node-status', x: NODE_W - 14, y: 24, 'text-anchor': 'end' }, held ? '执行中·停' : STATE_LABEL[state]));
      const firstLine = truncate(task.title, 19);
      const rest = task.title.length > 19 ? truncate(task.title.slice(19), 19) : '';
      g.appendChild(svgEl('text', { class: 'dag-node-title', x: 14, y: 46 }, firstLine));
      if (rest) g.appendChild(svgEl('text', { class: 'dag-node-title', x: 14, y: 62 }, rest));
      g.appendChild(svgEl('text', { class: 'dag-node-meta', x: 14, y: 76 },
        truncate(memberName(ctx, task.assigneeMemberId), 12) + ' · 第 ' + M.num(task.attempt, 1) + ' 次'));
      function selectTask() { app.ui.boardSelectedTaskId = task.id; app.render(); }
      g.addEventListener('click', event => { event.stopPropagation(); selectTask(); });
      g.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectTask(); }
      });
      nodeGroup.appendChild(g);
    });
    svg.appendChild(nodeGroup);
    return { svg: svg, width: width, height: height, maxRows: maxRows };
  }

  function buildTaskList(app, ctx, layout) {
    const wrap = h('div', { class: 'dag-list', 'data-dag-mode': 'list' });
    const groups = [];
    if (layout && layout.ok) {
      layout.layers.forEach((list, index) => groups.push({ title: '并行层 ' + (index + 1), tasks: list }));
    } else {
      const byState = {};
      ctx.derived.tasks.forEach(task => {
        const state = ctx.derived.states.get(task.id).state;
        (byState[state] = byState[state] || []).push(task);
      });
      STATE_ORDER.forEach(state => {
        if (byState[state]) groups.push({ title: STATE_LABEL[state] + '（' + byState[state].length + '）', tasks: byState[state] });
      });
    }
    if (!groups.length) wrap.appendChild(h('p', { class: 'muted small' }, '没有任务。'));
    groups.forEach(group => {
      const section = h('section', { class: 'dag-list-group' },
        h('h3', null, group.title, h('span', { class: 'badge badge-muted' }, String(group.tasks.length)))
      );
      group.tasks.forEach(task => {
        const view = ctx.derived.states.get(task.id);
        section.appendChild(h('button', {
          type: 'button',
          'data-action': 'ui.openTask',
          class: 'dag-list-row state-' + view.state,
          onClick: () => { app.ui.boardSelectedTaskId = task.id; app.render(); }
        },
          h('span', { class: 'dag-list-id mono' }, task.id),
          h('span', { class: 'dag-list-main' },
            h('span', { class: 'dag-list-title' }, task.title),
            h('span', { class: 'dag-list-meta' },
              memberName(ctx, task.assigneeMemberId) + ' · ' + STATE_LABEL[view.state] +
              (view.blockedBy.length ? ' · 等待 ' + view.blockedBy.join('、') : ''))
          )
        ));
      });
      wrap.appendChild(section);
    });
    return wrap;
  }

  function buildDrawer(app, ctx) {
    const taskId = app.ui.boardSelectedTaskId;
    if (!taskId) return null;
    const task = ctx.derived.byId.get(taskId);
    if (!task) return null;
    const view = ctx.derived.states.get(task.id);
    const dependents = ctx.derived.tasks.filter(t => (t.dependencies || []).includes(task.id));
    return h('aside', { class: 'dag-drawer', 'aria-label': '任务详情：' + task.id, 'data-action': 'ui.openTask' },
      h('div', { class: 'dag-drawer-head' },
        h('div', { class: 'grow' },
          h('span', { class: 'mono small faint' }, task.id),
          h('h3', null, task.title)
        ),
        U.iconBtn('关闭任务详情', 'x', () => { app.ui.boardSelectedTaskId = null; app.render(); })
      ),
      h('div', { class: 'dag-drawer-body' },
        h('div', { class: 'row' },
          U.badge(STATE_LABEL[view.state], view.state === 'failed' ? 'danger' : (view.state === 'done' ? 'ok' : (view.state === 'running' ? 'accent' : 'muted'))),
          task.simulated ? U.badge('模拟任务', 'warn') : null,
          h('span', { class: 'small faint' }, '派生视图，不是官方任务板状态')
        ),
        h('dl', { class: 'kv' },
          h('dt', null, '负责人'), h('dd', null, memberName(ctx, task.assigneeMemberId)),
          h('dt', null, '尝试次数'), h('dd', null, '第 ' + M.num(task.attempt, 1) + ' 次'),
          h('dt', null, '开始 / 结束'), h('dd', null, taskTimeText(task)),
          h('dt', null, '依赖'), h('dd', null, (task.dependencies || []).length
            ? h('div', { class: 'row-tight' }, task.dependencies.map(depId => h('button', {
              type: 'button', class: 'link-btn small',
              onClick: () => { app.ui.boardSelectedTaskId = depId; app.render(); }
            }, depId)))
            : '无'),
          h('dt', null, '等待'), h('dd', null, view.blockedBy.length ? view.blockedBy.join('、') : '—'),
          h('dt', null, '被依赖'), h('dd', null, dependents.length ? dependents.map(t => t.id).join('、') : '无'),
          h('dt', null, '任务 Token'), h('dd', null, '—（宿主只按会话聚合，任务级 Token 不可得）'),
          h('dt', null, '质量闸'), h('dd', null, task.gate ? '有（来源支持）' : '—（当前任务板来源不支持质量闸）'),
          h('dt', null, '证据包'), h('dd', null, task.proof ? proofSummaryText(task.proof) : '未采集'),
          h('dt', null, '工作区'), h('dd', null, (task.worktreeMode || 'none') + (task.worktreePath ? ' · ' + task.worktreePath : '') + (task.worktreeMode === 'none' || !task.worktreeMode ? '（普通目录，未隔离）' : ''))
        ),
        (() => {
          const box = h('div', { class: 'stack' }, h('span', { class: 'field-label' }, '证据包 proof.json'));
          const cacheKey = ctx.run.runId + ':' + task.id;
          const cache = app.ui.proofCache || (app.ui.proofCache = {});
          const drawProof = proof => {
            if (!proof) { box.appendChild(h('p', { class: 'small muted' }, '未采集')); return; }
            box.appendChild(h('dl', { class: 'kv' },
              h('dt', null, '命令'), h('dd', { class: 'mono small' }, fmtProofCommands(proof)),
              h('dt', null, '退出码'), h('dd', null, String(fmtProofExit(proof))),
              h('dt', null, '变更文件'), h('dd', null, fmtProofFiles(proof)),
              h('dt', null, 'diffStat'), h('dd', null, fmtProofDiff(proof)),
              h('dt', null, 'sha256'), h('dd', { class: 'mono small' }, proof.sha256 ? String(proof.sha256).slice(0, 12) : '—')));
            (proof.evidenceFiles || proof.files || []).forEach(file => box.appendChild(h('p', { class: 'small mono faint' }, (file.path || file.name || '—') + ' · ' + (file.bytes != null ? file.bytes + ' B' : '—') + ' · ' + String(file.sha256 || '—').slice(0, 12))));
          };
          if (task.proof) drawProof(task.proof);
          else if (cache[cacheKey]) drawProof(cache[cacheKey]);
          else {
            box.appendChild(h('p', { class: 'small faint' }, '读取 runs.proof…'));
            (async () => {
              try {
                if (!ctx.app.host.runs || typeof ctx.app.host.runs.proof !== 'function') throw Object.assign(new Error('runs.proof 未接通'), { code: 'tc/unsupported' });
                const res = await ctx.app.host.runs.proof({ runId: ctx.run.runId, taskId: task.id });
                const proof = res && (res.proof || res);
                cache[cacheKey] = proof;
                box.textContent = '';
                box.appendChild(h('span', { class: 'field-label' }, '证据包 proof.json'));
                drawProof(proof);
              } catch (err) {
                box.textContent = '';
                box.appendChild(h('span', { class: 'field-label' }, '证据包 proof.json'));
                box.appendChild(h('p', { class: 'small danger' }, (err.code || 'tc/error') + ' ' + (err.message || '拉取失败')));
              }
            })();
          }
          return box;
        })(),
        (ctx.run.state === 'blocked' || ctx.run.blocked) ? h('div', { class: 'notice notice-warn stack' }, h('b', null, 'blocked'), h('p', null, ((ctx.run.blocked && ctx.run.blocked.reason) || ctx.run.blockedReason || '等待人工处理') + ' · ' + (((ctx.run.blocked && ctx.run.blocked.at) || ctx.run.blockedAt) ? U.fmtTime((ctx.run.blocked && ctx.run.blocked.at) || ctx.run.blockedAt) : '—')),
          U.btn('解决并恢复', { size: 'sm', kind: 'primary', onClick: async () => { try { await ctx.app.host.runs.resolveBlock({ runId: ctx.run.runId }); U.toast('已恢复', { tone: 'ok' }); ctx.app.render(); } catch (e) { U.hostErrorToast(e); } } })) : null,
        h('div', { class: 'dag-drawer-output' },
          h('span', { class: 'field-label' }, '产出摘要'),
          h('p', null, task.output || '—（暂无产出；真实实现读任务板 / 成员会话）')
        )
      )
    );
  }

  // ---------------------------------------------------------------- run overview / members
  function buildOverview(ctx) {
    const run = ctx.run;
    const dl = h('dl', { class: 'kv' },
      h('dt', null, 'runId'), h('dd', { class: 'mono' }, run.runId),
      h('dt', null, '项目'), h('dd', { class: 'mono' }, [run.projectKey, run.projectRoot || run.projectName].filter(Boolean).join(' · ') || run.projectKey),
      h('dt', null, '状态'), h('dd', null, M.RUN_STATE_META[run.state].label),
      h('dt', null, '开始 / 结束'), h('dd', null, U.fmtTime(run.startedAt) + ' → ' + (run.endedAt ? U.fmtTime(run.endedAt) : '—')),
      h('dt', null, '暂停 / epoch'), h('dd', null, (run.pausedAt ? U.fmtTime(run.pausedAt) : '—') + ' · epoch ' + M.num(run.epoch, 0)),
      h('dt', null, '队长会话'), h('dd', { class: 'mono small' }, run.captainSessionId || '—（未创建 / 模拟未接入）'),
      h('dt', null, '任务来源'), h('dd', null, ctx.demo
        ? '示例 fixture（模拟 DAG；真实任务板未接入）'
        : (ctx.tasks.length ? '官方任务板缓存（只读；原型未接入真实投影）' : '—（任务板未接入）')),
      h('dt', null, '指标截至'), h('dd', null, ctx.metrics.asOf ? U.fmtTime(ctx.metrics.asOf) : '—')
    );
    return h('div', { class: 'board-panel board-overview' },
      h('div', { class: 'board-panel-head' }, h('h2', null, '概览'), h('span', { class: 'spacer' }),
        ctx.crossWorkspace ? U.badge('其他项目（只读）', 'info') : U.badge('当前项目', 'accent')),
      h('div', { class: 'board-panel-body' }, dl,
        ['done', 'completed', 'failed', 'aborted', 'cancelled'].includes(run.state) ? h('div', { class: 'row', style: { marginTop: '8px' } },
          U.btn('清理工作区', { size: 'sm', kind: 'danger', onClick: async () => {
            const ok = await U.confirmDialog({ title: '清理工作区', message: '将清理该运行的工作区；dirty patch 可能被保存。此操作不可撤销。', confirmLabel: '清理', danger: true });
            if (!ok) return;
            try { const res = await ctx.app.host.runs.gc({ runId: run.runId }); U.toast('清理完成 · ' + gcSummary(res), { tone: 'ok' }); } catch (e) { U.hostErrorToast(e); }
          } })) : null)
    );
  }

  function buildMembers(ctx) {
    const table = h('table', { class: 'data' },
      h('thead', null, h('tr', null,
        h('th', { scope: 'col' }, '成员'),
        h('th', { scope: 'col' }, '角色'),
        h('th', { scope: 'col' }, '实时活动'),
        h('th', { scope: 'col' }, '任务结果态'),
        h('th', { scope: 'col' }, '负责任务'),
        h('th', { scope: 'col' }, 'Token')
      ))
    );
    const tbody = h('tbody');
    (ctx.members || []).forEach(member => {
      const role = M.findRole(ctx.snapshot, member.roleId);
      const owned = ctx.derived.tasks.filter(t => t.assigneeMemberId === member.memberId && !['done', 'cancelled'].includes(ctx.derived.states.get(t.id).state));
      const tokens = MET.aggregateTokens([member]);
      tbody.appendChild(h('tr', null,
        h('td', null, h('div', { class: 'table-title' }, U.avatar(member.displayName),
          h('span', null, h('span', { class: 'name' }, member.displayName), h('span', { class: 'cell-sub mono' }, member.memberId)))),
        h('td', null, role ? role.displayName : '角色缺失', h('span', { class: 'cell-sub' }, member.roleName || '—')),
        h('td', null, member.activity === 'running' ? U.badge('运行中', 'ok', { dot: true })
          : member.activity === 'inactive' ? U.badge('未活动', 'muted', { dot: true })
            : U.badge('未知', 'warn', { title: '会话未加载 / 宿主未提供 activity' })),
        h('td', null, (M.MEMBER_RUN_STATUS_META[member.status] || M.MEMBER_RUN_STATUS_META.idle).label),
        h('td', null, owned.length ? owned.map(t => t.id).join('、') : '—'),
        h('td', null, MET.tokenText(tokens), h('span', { class: 'cell-sub' }, tokens.total == null ? '宿主未提供' : (tokens.source === 'sample' ? '模拟四桶' : 'host')))
      ));
    });
    if (!(ctx.members || []).length) {
      tbody.appendChild(h('tr', null, h('td', { colspan: '6', class: 'muted' }, '没有成员运行快照。')));
    }
    table.appendChild(tbody);
    return h('div', { class: 'board-panel board-members' },
      h('div', { class: 'board-panel-head' },
        h('h2', null, '成员运行快照 (' + (ctx.members || []).length + ')'),
        h('span', { class: 'board-panel-sub' }, 'activity 来自宿主；未知就标未知，不当作空闲')
      ),
      h('div', { class: 'board-panel-body' }, h('div', { class: 'table-wrap' }, table))
    );
  }

  // ---------------------------------------------------------------- controls
  function pauseTeam(app, run) {
    app.ui.boardAuto = false;
    stopAuto();
    return app.host.runs.pause(run.runId)
      .then(() => {
        U.toast('团队已暂停：停止派发、成员中断并 drain（keepInbox）；任务归属与 attempt 保留', { tone: 'ok' });
        app.render();
      })
      .catch(err => U.hostErrorToast(err));
  }

  function resumeTeam(app, run) {
    return app.host.runs.resume(run.runId)
      .then(() => {
        U.toast('团队已恢复：只按现有依赖重算 ready，不重排 DAG、不重跑已完成任务', { tone: 'ok' });
        app.render();
      })
      .catch(err => U.hostErrorToast(err));
  }

  function archiveTeam(app, team, run) {
    return U.confirmDialog({
      title: '归档团队',
      message: '归档是软删除：先停派发 / 暂停运行；团队从默认列表消失，运行记录与任务图保留，仍可只读查看。',
      impact: ['当前运行：' + run.runId, '任务归属与 attempt 保留，供复盘', '归档后可在「已归档」筛选中重新打开看板'],
      confirmLabel: '归档',
      danger: true,
      action: 'teams.archive'
    }).then(async ok => {
      if (!ok) return;
      app.ui.boardAuto = false;
      stopAuto();
      try {
        if (run.state === 'running' || run.state === 'resuming') {
          await app.host.runs.pause(run.runId);
        }
        await app.host.teams.archive(team.id, team.revision);
        U.toast('团队已归档；运行记录与任务图仍可只读查看', { tone: 'ok' });
        A.nav(app, '#/teams');
      } catch (err) { U.hostErrorToast(err); }
    });
  }

  function buildControls(app, ctx) {
    const controls = h('div', { class: 'board-controls' });
    const run = ctx.run;
    if (ctx.team.state === 'archived') {
      controls.appendChild(U.badge('团队已归档 · 只读', 'muted'));
      controls.appendChild(U.btn('恢复为启用', { size: 'sm', icon: 'refresh', onClick: async () => {
        try { await app.host.teams.unarchive(ctx.team.id, ctx.team.revision); U.toast('团队已恢复为启用', { tone: 'ok' }); app.render(); }
        catch (err) { U.hostErrorToast(err); }
      } }));
      return controls;
    }
    if (run.state === 'staged') {
      controls.appendChild(U.btn('批准并启动', { kind: 'primary', size: 'sm', icon: 'play', action: 'runs.approve', onClick: () => A.approveRun(app, run) }));
    } else if (run.state === 'running' || run.state === 'resuming') {
      controls.appendChild(U.btn('暂停团队', { size: 'sm', icon: 'pause', action: 'runs.pause', onClick: () => pauseTeam(app, run) }));
    } else if (run.state === 'paused' || (run.state === 'partial' && !run.endedAt)) {
      controls.appendChild(U.btn('恢复团队', { kind: 'primary', size: 'sm', icon: 'play', action: 'runs.resume', onClick: () => resumeTeam(app, run) }));
    }
    controls.appendChild(U.btn('归档团队', { size: 'sm', icon: 'stop', action: 'teams.archive', onClick: () => archiveTeam(app, ctx.team, run) }));
    // stopped/archived 也要能清理（qa 复测：终态 stopped run 没有入口）
    if (['done', 'completed', 'failed', 'aborted', 'cancelled', 'stopped', 'archived'].includes(run.state)) {
      controls.appendChild(U.btn('清理工作区', { size: 'sm', kind: 'danger', onClick: async () => {
        const ok = await U.confirmDialog({ title: '清理工作区', message: '清理该运行工作区；dirty patch 可能被保存。不可撤销。', confirmLabel: '清理', danger: true });
        if (!ok) return;
        try { const res = await app.host.runs.gc({ runId: run.runId }); U.toast('清理完成 · ' + gcSummary(res), { tone: 'ok' }); app.render(); } catch (e) { U.hostErrorToast(e); }
      } }));
    }
    return controls;
  }

  function buildHeader(app, ctx) {
    const runs = ctx.runs;
    const runSelect = runs.length <= 1 ? U.badge('run ' + ctx.run.runId, 'muted')
      : h('label', { class: 'board-run-select' },
        h('span', { class: 'small muted' }, '查看运行'),
        U.select({ value: ctx.run.runId, onChange: event => { app.ui.boardRunId = event.target.value; app.ui.boardSelectedTaskId = null; app.render(); } },
          runs.map(run => ({
            value: run.runId,
            label: M.RUN_STATE_META[run.state].label + ' · ' + run.projectKey + ' · ' + U.relTime(run.startedAt) + ' · ' + (run.tasksCount != null ? run.tasksCount : (run.tasks || []).length) + ' 任务',
            selected: run.runId === ctx.run.runId
          }))));
    return h('div', { class: 'board-head' },
      h('div', { class: 'board-head-text' },
        h('h2', null, '运行看板', U.badge(M.RUN_STATE_META[ctx.run.state].label, M.RUN_STATE_META[ctx.run.state].tone),
      ctx.crossWorkspace ? U.badge('其他项目', 'info', { title: '运行记录按 projectKey 隔离；当前项目是 ' + ctx.snapshot.project.path }) : U.badge('当前项目', 'accent')),
        h('div', { class: 'row small muted' },
          h('span', { class: 'mono' }, ctx.run.runId),
          h('span', { class: 'mono' }, ctx.run.projectKey),
          h('span', null, '开始 ' + U.relTime(ctx.run.startedAt)),
          ctx.demo ? U.badge('示例 DAG', 'warn') : null
        ),
        h('p', { class: 'page-sub' }, '只读运行快照：任务依赖、成员活动与派生指标。暂停 / 恢复 / 归档是 Run 层控制，不写官方任务板。')
      ),
      h('div', { class: 'board-head-side' }, runSelect, buildControls(app, ctx))
    );
  }

  // ---------------------------------------------------------------- page
  function render(app, teamId, options) {
    const opts = options || {};
    const snapshot = app.snapshot();
    const team = M.findTeam(snapshot, teamId);
    if (!team) {
      return h('div', { class: 'error-box' },
        h('h3', null, '团队不存在'),
        h('p', null, '无法打开运行看板：' + teamId),
        h('div', { class: 'row' }, U.btn('返回团队列表', { kind: 'primary', onClick: () => A.nav(app, '#/teams') }))
      );
    }
    const runs = ((opts.runs || M.runsForTeam(snapshot, team.id)) || [])
      .filter(run => !opts.projectKey || run.projectKey === opts.projectKey)
      .slice().sort((a, b) => M.timeValue(b.startedAt) - M.timeValue(a.startedAt));
    if (!runs.length) {
      stopAuto();
      app.ui.boardAuto = false;
      return h('div', { class: 'stack' },
        h('div', { class: 'board-head' },
          h('div', null, h('h2', null, '运行看板'), h('p', { class: 'page-sub' }, '当前项目暂无运行记录；该团队可能在其他项目运行过，可在「项目」页查看。')),
          buildControls(app, { team: team, run: { state: 'none', runId: '—' } })
        ),
        U.emptyState({
          icon: 'play', title: '还没有运行记录',
          desc: '运行看板读取 Run 的任务 / 指标 / 成员快照；没有 Run 时不能伪造任务或指标。',
          actions: [
            U.btn('拉起团队', { kind: 'primary', icon: 'play', action: 'runs.launch', onClick: () => A.launchWizard(app, team) }),
            U.btn('去运行页', { onClick: () => A.nav(app, A.teamPath(team.id, 'runs')) })
          ]
        })
      );
    }
    const preferred = app.ui.boardRunId && runs.some(r => r.runId === app.ui.boardRunId)
      ? app.ui.boardRunId
      : ((opts.projectKey ? runs.find(r => r.projectKey === opts.projectKey) : runs.find(r => r.projectKey === snapshot.project.key)) || runs[0]).runId;
    app.ui.boardRunId = preferred;
    const picked = runs.find(r => r.runId === preferred);
    // t191：任务/blocked 已由 projects.get 聚合进 run（runs[].tasks）；不再逐 run 拉 runs.get。
    const fullRun = picked;
    // remote 的 runs.snapshot 是 Promise：不能直接当对象用（否则 info.run undefined → "暂无可用运行记录"）
    let snapshotResult = null;
    // 聚合模式下 runs 已带 tasks：不再额外调 runs.snapshot（qa 复测：项目页不应有额外请求）
    if (!Array.isArray(picked.tasks)) {
      try { snapshotResult = app.host.runs.snapshot(preferred); } catch (err) { snapshotResult = null; }
    }
    const info = (snapshotResult && typeof snapshotResult.then !== 'function' ? snapshotResult : null)
      || (opts.runInfo && opts.runInfo[preferred])
      || (picked ? { run: fullRun, tasks: fullRun.tasks || [], members: Array.isArray(fullRun.members) ? fullRun.members : [] } : {});
    const taskFromUrl = new URLSearchParams(location.search).get('taskId');
    if (taskFromUrl) app.ui.boardSelectedTaskId = taskFromUrl;
    // remote run.json 用 id，看板内部统一用 runId（qa 复测：getGoal 报 runId 必填 / 项目 · undefined）
    const run = info.run
      ? Object.assign({}, info.run, {
          runId: info.run.runId || info.run.id,
          // 供 runDetail 等无 opts 作用域使用（qa 复测：opts is not defined）
          projectName: opts.projectName || info.run.projectName || null,
        })
      : undefined;
    if (!run) {
      stopAuto();
      return h('div', { class: 'stack' },
        h('div', { class: 'board-head' }, h('div', null, h('h2', null, '运行看板'), h('p', { class: 'page-sub' }, '该团队暂无可用运行记录。'))),
        U.emptyState({ icon: 'play', title: '该团队暂无运行', desc: '运行记录可能尚未同步或已清理；点击拉起创建真实运行。', actions: [U.btn('拉起团队', { kind: 'primary', icon: 'play', onClick: () => A.launchWizard(app, team) })] }));
    }
    // 摘要里的 members 可能是数量（number），必须归一为数组（qa 复测：blocked 样本 ctx.members.forEach 报错）
    const infoTasks = Array.isArray(info.tasks) ? info.tasks : (Array.isArray(run.tasks) ? run.tasks : []);
    const infoMembers = Array.isArray(info.members) ? info.members : (Array.isArray(run.members) ? run.members : []);
    const derived = DAG.deriveTaskStates(infoTasks);
    const layout = computeLayers(infoTasks);
    const metrics = MET.deriveMetrics(run, infoMembers);
    const ctx = {
      app: app,
      snapshot: snapshot,
      team: team,
      runs: runs,
      run: run,
      tasks: infoTasks,
      members: infoMembers,
      derived: derived,
      layout: layout,
      metrics: metrics,
      demo: !!(run.ext && run.ext.demo),
      // 聚合模式（projects.get 已带 tasks）：不额外请求 goal/gate，显示"未配置"
      skipGate: !!opts.skipGate,
      skipGoal: !!opts.skipGoal,
      crossWorkspace: run.projectKey !== snapshot.project.key
    };
    const hasTasks = derived.tasks.length > 0;
    const canSimulate = ctx.demo || (info.tasks || []).some(t => t.simulated);
    const canAdvance = ctx.run.state === 'running' && hasTasks && canSimulate &&
      derived.tasks.some(t => ['pending', 'in_progress', 'claimed'].includes(t.status));
    if (app.ui.boardAuto && !canAdvance) app.ui.boardAuto = false;

    const page = h('div', {
      class: 'board' + (ctx.demo ? ' is-simulated' : '') + (ctx.run.state === 'paused' ? ' is-paused' : ''),
      'data-dag-mode': window.matchMedia('(max-width: 900px)').matches ? 'list' : 'graph'
    });

    // blocked 页面级横幅（qa 复测：之前只在任务抽屉里）
    const blockedInfo = ctx.run.blocked || (ctx.run.state === 'blocked' ? { reason: ctx.run.blockedReason, at: ctx.run.blockedAt, taskId: ctx.run.blockedTaskId } : null);
    if (blockedInfo) {
      page.appendChild(h('div', { class: 'notice notice-warn' },
        h('div', { class: 'notice-body stack' },
          h('strong', null, '运行被阻塞' + (blockedInfo.taskId ? '（任务 ' + blockedInfo.taskId + '）' : '')),
          h('p', { class: 'small' }, (blockedInfo.reason || '等待人工处理') + ' · ' + (blockedInfo.at ? U.fmtTime(blockedInfo.at) : '—')),
          h('div', { class: 'row' },
            U.btn('解决并恢复', { size: 'sm', kind: 'primary', onClick: async () => {
              try { await ctx.app.host.runs.resolveBlock({ runId: ctx.run.runId }); U.toast('已恢复', { tone: 'ok' }); ctx.app.render(true); } catch (e) { U.hostErrorToast(e); }
            } })))));
    }

    if (ctx.demo) {
      page.appendChild(h('div', { class: 'board-sim-banner' },
        h('div', { class: 'board-sim-text' },
          U.badge('模拟数据', 'warn'),
          h('strong', null, '整页为模拟运行看板'),
          h('p', null, '示例 DAG（含 blocked / failed / cancelled / 多前置）与 Token 四桶由原型生成，不代表真实运行；Token / 缓存为派生值，未知成员不补 0。')
        ),
        h('div', { class: 'row-tight' },
          U.btn('去团队列表', { size: 'sm', kind: 'ghost', onClick: () => A.nav(app, '#/teams') }),
          U.btn('清空模拟数据', { size: 'sm', kind: 'danger', onClick: () => {
            U.confirmDialog({
              title: '清空模拟数据',
              message: '只清空当前 Run 的示例任务、成员 Token 示例值与模拟标记，不删除团队与运行记录。',
              confirmLabel: '清空模拟数据',
              danger: true
            }).then(async ok => {
              if (!ok) return;
              app.ui.boardAuto = false;
              stopAuto();
              try {
                const result = await app.host.runs.clearDemo(ctx.run.runId);
                app.ui.boardSelectedTaskId = null;
                U.toast('已清空 ' + result.cleared + ' 个模拟任务；Token / 缓存现在为 —', { tone: 'ok' });
                app.render();
              } catch (err) { U.hostErrorToast(err); }
            });
          } })
        )
      ));
    }

    page.appendChild(buildHeader(app, ctx));
    if (ctx.run.state === 'blocked') {
      page.appendChild(h('div', { class: 'notice notice-warn row' }, h('span', null, 'blocked · ' + (ctx.run.blockedReason || '等待人工处理') + ' · ' + (ctx.run.blockedAt ? U.fmtTime(ctx.run.blockedAt) : '—') + (ctx.run.blockedTaskId ? ' · 任务 ' + ctx.run.blockedTaskId : '')), h('span', { class: 'spacer' }),
        U.btn('解决并恢复', { size: 'sm', kind: 'primary', onClick: async () => { try { await app.host.runs.resolveBlock({ runId: ctx.run.runId }); U.toast('已恢复', { tone: 'ok' }); app.render(); } catch (e) { U.hostErrorToast(e); } } })));
    }
    page.appendChild(buildGoalCard(ctx));
    page.appendChild(buildQualityGate(ctx));
    page.appendChild(buildMetrics(ctx));
    page.appendChild(buildOverview(ctx));
    page.appendChild(buildStrip(app, ctx));

    // 自动刷新 / 手动推进
    const autoToggle = h('input', { type: 'checkbox', checked: !!app.ui.boardAuto, disabled: !canAdvance, 'aria-label': '自动刷新：每 2 秒模拟推进一个任务' });
    autoToggle.addEventListener('change', () => {
      app.ui.boardAuto = autoToggle.checked;
      if (autoToggle.checked) startAuto(app, ctx.run.runId);
      else stopAuto();
      app.render();
    });
    const zoomValue = app.ui.boardZoom === 'fit' ? computeFit(info.tasks, layout) : M.num(app.ui.boardZoom, 1);
    const zoom = scaleSvg(zoomValue);
    const cycle = layout && layout.hasCycle;
    const tooBig = derived.tasks.length > 500 || (layout && layout.layers.length > 12);
    const narrow = window.matchMedia('(max-width: 900px)').matches;
    const collapsed = !!app.ui.boardCollapsed;
    const selectedTask = app.ui.boardSelectedTaskId && derived.byId.get(app.ui.boardSelectedTaskId);

    const dagPanel = h('div', { class: 'board-panel dag-panel', 'data-action': 'runs.tasks', 'data-dag': '1' });
    const conflicts = [];
    if (cycle) conflicts.push('任务依赖存在环（数据异常），已降级为分组列表；不尝试自动修复。');
    if (tooBig) conflicts.push('图过大（>' + (derived.tasks.length > 500 ? '500 节点' : '12 层') + '），已切列表以免不可读。');

    const toolbar = h('div', { class: 'board-panel-head dag-toolbar' },
      h('h2', null, '任务依赖 DAG'),
      h('span', { class: 'board-panel-sub' }, hasTasks
        ? derived.tasks.length + ' 节点 · ' + DAG.edgesOf(derived.tasks).length + ' 条 dependsOn 边 · 左→右拓扑层'
        : '没有任务数据'),
      h('span', { class: 'spacer' }),
      h('div', { class: 'board-tool-group' },
        hasTasks ? U.btn(collapsed ? '展开 DAG' : '收起 DAG', {
          size: 'sm', icon: collapsed ? 'chevronDown' : 'chevron',
          className: 'dag-collapse-btn', action: 'ui.toggleDag',
          onClick: () => { app.ui.boardCollapsed = !collapsed; app.render(); }
        }) : null,
        h('label', { class: 'switch board-auto', title: canSimulate ? '每 2s 模拟推进一个任务（原型扩展）' : '真实任务推进由 Host / 成员工具负责，原型不模拟' },
          autoToggle, h('span', null, '自动刷新（2s，模拟）')),
        U.btn('推进一步', {
          size: 'sm', icon: 'play', disabled: !canAdvance,
          onClick: async event => {
            const button = event.currentTarget;
            await U.withBusy(button, async () => {
              try {
                const result = await app.host.runs.simulateTick(ctx.run.runId);
                U.toast(result.changed === 'started' ? '已开始下一个就绪任务' : (result.changed === 'completed' ? '已完成一个任务' : '没有可推进的任务'), { tone: result.changed ? 'ok' : 'warn' });
                app.render();
              } catch (err) { U.hostErrorToast(err); }
            });
          }
        })
      )
    );
    dagPanel.appendChild(toolbar);
    if (hasTasks) {
      dagPanel.appendChild(h('div', { class: 'dag-derived-note small muted' },
        '状态为 6 态派生视图（running / blocked / pending / done / failed / cancelled），不是官方任务板状态；' +
        '官方只有 pending / in_progress / completed / deleted，blocked = pending 且依赖未完成。'));
    }
    if (ctx.run.state === 'paused') {
      dagPanel.appendChild(h('div', { class: 'dag-paused-note' },
        h('div', { class: 'callout callout-warn small' },
          h('strong', null, '派发已暂停：'),
          '任务保留执行中状态、归属与 attempt；成员 activity=inactive（keepInbox）。恢复只按现有依赖重算 ready，不重排 DAG、不重跑已完成任务。')));
    }

    if (!hasTasks) {
      dagPanel.appendChild(h('div', { class: 'board-panel-body' },
        h('div', { class: 'empty board-dag-empty' },
          h('div', { class: 'empty-icon' }, U.icon('search', 22)),
          h('h3', null, ctx.demo ? '模拟任务已清空' : (ctx.run.state === 'staged' ? '计划尚未拆解任务' : '任务板未接入')),
          h('p', null, ctx.demo
            ? '示例 DAG 已被清空；Token / 缓存显示 —。'
            : '真实任务由官方 ctx.agentTeams 提供；原型未接入时 tasks=[]，不伪造任务与指标。')
        )
      ));
    } else if (collapsed) {
      const count = MET.taskSummary(ctx.tasks).byState;
      dagPanel.appendChild(h('div', { class: 'board-panel-body' },
        h('div', { class: 'panel-note' },
          'DAG 已收起：' + derived.tasks.length + ' 项任务 · ' + count.done + ' 完成 · ' + count.blocked + ' 等待依赖 · ' +
          count.running + ' 执行中 · ' + count.failed + ' 失败 · ' + count.cancelled + ' 取消。点击「展开 DAG」恢复。')
      ));
    } else if (conflicts.length || cycle || tooBig || narrow) {
      if (conflicts.length) {
        dagPanel.appendChild(h('div', { class: 'board-panel-body' },
          h('div', { class: 'callout callout-danger small' }, conflicts.join(' '))));
      }
      const listStage = h('div', { class: 'dag-stage dag-stage-list' }, buildTaskList(app, ctx, layout));
      const listDrawer = buildDrawer(app, ctx);
      if (listDrawer) listStage.appendChild(listDrawer);
      dagPanel.appendChild(h('div', { class: 'board-panel-body' }, listStage));
    } else {
      const built = buildDagSvg(app, ctx, layout, zoom);
      const viewport = h('div', {
        class: 'dag-viewport', tabindex: '0',
        'aria-label': '任务依赖图；可拖拽平移、Ctrl 滚轮缩放、点击节点看详情'
      });
      viewport.appendChild(built.svg);
      const stage = h('div', { class: 'dag-stage' }, viewport);
      let drag = null;
      let moved = false;
      let suppressClickUntil = 0;
      const rememberScroll = () => {
        app.ui.boardScroll = { runId: ctx.run.runId, left: viewport.scrollLeft, top: viewport.scrollTop };
      };
      viewport.addEventListener('scroll', rememberScroll, { passive: true });
      viewport.addEventListener('pointerdown', event => {
        if (event.button !== 0 || event.target.closest('.dag-node')) return;
        moved = false;
        drag = { x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
        viewport.classList.add('is-panning');
        viewport.setPointerCapture(event.pointerId);
      });
      viewport.addEventListener('pointermove', event => {
        if (!drag) return;
        if (Math.abs(event.clientX - drag.x) + Math.abs(event.clientY - drag.y) > 4) moved = true;
        viewport.scrollLeft = drag.left - (event.clientX - drag.x);
        viewport.scrollTop = drag.top - (event.clientY - drag.y);
      });
      const endDrag = event => {
        if (moved) {
          suppressClickUntil = Date.now() + 250;
        }
        drag = null;
        viewport.classList.remove('is-panning');
        if (event && event.pointerId != null) {
          try { viewport.releasePointerCapture(event.pointerId); } catch (e) { /* ignore */ }
        }
      };
      viewport.addEventListener('pointerup', endDrag);
      viewport.addEventListener('pointercancel', endDrag);
      viewport.addEventListener('click', event => {
        if (Date.now() < suppressClickUntil) {
          suppressClickUntil = 0;
          event.preventDefault();
          return;
        }
        if (event.target.closest('.dag-node')) return;
        app.ui.boardSelectedTaskId = null;
        app.render();
      });
      viewport.addEventListener('wheel', event => {
        if (!(event.ctrlKey || event.metaKey)) return;
        event.preventDefault();
        const current = app.ui.boardZoom === 'fit' ? zoom : M.num(app.ui.boardZoom, 1);
        app.ui.boardZoom = Math.round(scaleSvg(current + (event.deltaY < 0 ? 0.1 : -0.1)) * 10) / 10;
        app.render();
      }, { passive: false });

      const zoomBar = h('div', { class: 'dag-zoom' },
        U.iconBtn('缩小', 'minus', () => { app.ui.boardZoom = Math.round(scaleSvg(zoom - 0.1) * 10) / 10; app.render(); }, { title: '缩小 (0.5–1.5)', action: 'ui.zoomDag' }),
        h('span', { class: 'small mono', 'aria-live': 'polite' }, Math.round(zoom * 100) + '%'),
        U.iconBtn('放大', 'plus', () => { app.ui.boardZoom = Math.round(scaleSvg(zoom + 0.1) * 10) / 10; app.render(); }, { title: '放大 (0.5–1.5)', action: 'ui.zoomDag' }),
        U.btn('适应', { size: 'sm', icon: 'refresh', action: 'ui.fitDag', onClick: () => { app.ui.boardZoom = 'fit'; app.render(); } }),
        h('span', { class: 'small faint' }, 'Ctrl+滚轮缩放 · 拖拽平移 · 横向滚动')
      );
      const drawer = buildDrawer(app, ctx);
      stage.appendChild(h('div', { class: 'board-panel-body dag-body' }, zoomBar, viewport));
      if (drawer) stage.appendChild(drawer);
      dagPanel.appendChild(stage);
    }
    page.appendChild(dagPanel);
    page.appendChild(buildMembers(ctx));

    if (app.ui.boardAuto && canAdvance) startAuto(app, ctx.run.runId);
    else stopAuto();
    bindNarrow(app);
    if (selectedTask) bindEsc(app);
    const savedScroll = app.ui.boardScroll;
    if (savedScroll && savedScroll.runId === ctx.run.runId) {
      requestAnimationFrame(() => {
        const viewport = document.querySelector('.dag-viewport');
        if (!viewport) return;
        viewport.scrollLeft = savedScroll.left;
        viewport.scrollTop = savedScroll.top;
      });
    }
    if (narrow && selectedTask) {
      requestAnimationFrame(() => {
        const drawer = document.querySelector('.dag-drawer');
        if (drawer && drawer.scrollIntoView) drawer.scrollIntoView({ block: 'nearest' });
      });
    }
    return page;
  }

  function buildGoalCard(ctx) {
    const body = h('div', { class: 'panel-body' }, h('p', { class: 'small faint' }, '读取 runs.getGoal…'));
    const panel = h('section', { class: 'panel goal-card' }, h('div', { class: 'panel-head' }, h('h2', null, '目标 / 验收'), h('span', { class: 'spacer' }), h('span', { class: 'small faint' }, 'runs.getGoal')), body);
    if (ctx.skipGoal) {
      body.textContent = '';
      body.appendChild(h('p', { class: 'small muted' }, '未配置：聚合模式不额外读取 runs.getGoal（目标随运行记录展示）'));
      return panel;
    }
    (async () => {
      try {
        if (!ctx.app.host.runs || typeof ctx.app.host.runs.getGoal !== 'function') throw new Error('runs.getGoal 未接通');
        const res = await ctx.app.host.runs.getGoal({ runId: ctx.run.runId });
        const goal = res && (res.goal || res);
        body.textContent = '';
        if (!goal || !goal.title) {
          body.appendChild(U.emptyState({ icon: 'target', title: '本次运行未设置目标', desc: '设置目标后，首轮提示词会带目标摘要。', actions: [U.btn('设置目标', { kind: 'primary', size: 'sm', onClick: () => openGoalDialog(ctx, null) })] }));
          return;
        }
        const items = goal.items || goal.criteria || [];
        body.appendChild(h('div', { class: 'stack' },
          h('div', { class: 'row' }, h('b', null, goal.title), h('span', { class: 'small faint' }, '截止 ' + (goal.deadline ? U.fmtTime(goal.deadline) : '—')), h('span', { class: 'spacer' }), h('span', { class: 'small' }, '验收 ' + items.filter(i => i.status === 'passed').length + '/' + items.length), U.btn('编辑', { size: 'sm', onClick: () => openGoalDialog(ctx, goal) })),
          h('p', { class: 'small muted' }, goal.description || '—'),
          h('div', { class: 'stack' }, items.map(item => h('label', { class: 'row small' }, h('input', { type: 'checkbox', checked: item.status === 'passed', onChange: async event => {
            const next = Object.assign({}, goal, { items: items.map(i => i.id === item.id ? Object.assign({}, i, { status: event.target.checked ? 'passed' : 'pending' }) : i) });
            try { await ctx.app.host.runs.setGoal({ runId: ctx.run.runId, goal: next }); U.toast('验收项已保存', { tone: 'ok' }); } catch (e) { U.hostErrorToast(e); }
          } }), h('span', null, item.text || item.title || item.id), U.badge(item.status || 'pending', item.status === 'passed' ? 'ok' : 'muted'))))));
      } catch (err) {
        body.textContent = '';
        body.appendChild(h('p', { class: 'small muted' }, '目标不可用 · ' + (err.message || err.code || 'unknown')));
      }
    })();
    return panel;
  }

  function openGoalDialog(ctx, goal) {
    const title = U.input({ value: goal ? goal.title || '' : '' });
    const desc = U.textarea({ rows: '2', value: goal ? goal.description || '' : '' });
    const items = (goal && (goal.items || goal.criteria) || []).map(i => i.text || i.title || '').join('\n');
    const criterion = U.textarea({ rows: '4', value: items, placeholder: '每行一个验收项' });
    const err = h('p', { class: 'small', style: { color: 'var(--danger)' } });
    const dlg = U.dialog({ title: goal ? '编辑目标' : '设置目标', content: h('div', { class: 'stack' }, U.field({ label: '标题', control: title }), U.field({ label: '描述', control: desc }), U.field({ label: '验收项（每行一条）', control: criterion }), err), actions: [
      { label: '取消', kind: 'ghost', onClick: () => dlg.close() },
      { label: '保存', kind: 'primary', onClick: async () => {
        const next = { title: title.value.trim(), description: desc.value.trim(), items: criterion.value.split('\n').map(s => s.trim()).filter(Boolean).map((text, index) => ({ id: 'c' + (index + 1), text, status: 'pending' })) };
        try { await ctx.app.host.runs.setGoal({ runId: ctx.run.runId, goal: next }); dlg.close(); U.toast('目标已保存', { tone: 'ok' }); ctx.app.render(); } catch (e) { err.textContent = (e.code || 'tc/validation') + ' ' + (e.message || '保存失败'); }
      } }
    ] });
  }

  // 证据包字段格式化（qa 复测：commands 是对象数组、diffStat 是对象，直接拼字符串会变 [object Object]）
  function fmtProofCommands(proof) {
    const list = Array.isArray(proof.commands) ? proof.commands : [];
    const text = list.map(item => (typeof item === 'string' ? item : [item.command || item.cmd || '', item.exitCode != null ? '(exit ' + item.exitCode + ')' : ''].filter(Boolean).join(' ')))
      .filter(Boolean).join(' ; ');
    return text || proof.command || '—';
  }
  function fmtProofExit(proof) {
    if (proof.exitCode != null) return proof.exitCode;
    const hit = (Array.isArray(proof.commands) ? proof.commands : []).find(item => item && item.exitCode != null);
    return hit ? hit.exitCode : '—';
  }
  function fmtProofFiles(proof) {
    if (Array.isArray(proof.changedFiles)) return proof.changedFiles.length ? proof.changedFiles.join(', ') : '—';
    if (proof.changedFiles != null) return String(proof.changedFiles);
    return (proof.files || []).length ? String((proof.files || []).length) : '—';
  }
  function fmtProofDiff(proof) {
    const diff = proof.diffStat;
    if (diff === null || diff === undefined) return '—';
    if (typeof diff === 'string') return diff;
    return ['+' + (diff.insertions != null ? diff.insertions : 0), '-' + (diff.deletions != null ? diff.deletions : 0), diff.filesChanged != null ? diff.filesChanged + ' 文件' : ''].filter(Boolean).join(' / ');
  }
  function proofSummaryText(proof) {
    return '命令 ' + ((Array.isArray(proof.commands) ? proof.commands : []).length) + ' · 退出码 ' + fmtProofExit(proof) + ' · 变更 ' + fmtProofFiles(proof) + ' · diffStat ' + fmtProofDiff(proof) + ' · sha256 ' + (proof.sha256 ? String(proof.sha256).slice(0, 12) : '—');
  }

  /** 清理结果摘要（qa 复测：toast 必须能证明 mode/marked/dirtyPatch 语义）。 */
  function gcSummary(res) {
    if (!res) return '无返回';
    const parts = [];
    if (res.mode !== undefined) parts.push('mode:' + res.mode);
    if (Array.isArray(res.marked)) parts.push('marked ' + res.marked.length);
    if (Array.isArray(res.removed) && res.removed.length) parts.push('removed ' + res.removed.length);
    parts.push(res.dirtyPatch ? 'dirtyPatch 已保存' : 'dirtyPatch:null');
    if (Array.isArray(res.incidents) && res.incidents.length) parts.push('incidents ' + res.incidents.length);
    if (res.reason) parts.push(res.reason);
    return parts.join(' · ');
  }

  function buildQualityGate(ctx) {
    const rp = (ctx.team && ctx.team.defaults && ctx.team.defaults.reviewPolicy) || {};
    const fallback = ctx.run && ctx.run.qualityGate && ctx.run.qualityGate.verdict;
    const badge = U.badge(fallback || '读取中', fallback ? 'ok' : 'muted');
    const reason = h('span', { class: 'small faint quality-gate-reason' },
      fallback ? 'findings ' + ((ctx.run.qualityGate.findings || []).length) + ' 条' : '正在读取 tasks.gate…');
    const strip = h('section', { class: 'quality-gate-strip' },
      h('span', { class: 'quality-gate-icon', 'aria-hidden': 'true' }, '◈'),
      h('b', null, '质量闸'),
      badge,
      reason,
      h('span', { class: 'spacer' }),
      U.btn('配置', { size: 'sm', kind: 'ghost', onClick: () => A.nav(ctx.app, A.teamPath(ctx.team.id, 'settings')) }));
    if (ctx.skipGate) {
      badge.textContent = '未配置';
      reason.textContent = '聚合模式：未开启任务板质量闸（由任务板投影提供）';
      return strip;
    }
    (async () => {
      try {
        if (!ctx.app.host.tasks || typeof ctx.app.host.tasks.gate !== 'function') throw new Error('tasks.gate 未接通');
        const task = (ctx.tasks || [])[0];
        if (!task) {
          // 没有任务就不调用 tasks.gate（否则 Host 报 taskId 必填，qa 复测要求显示"未配置"空态）
          badge.textContent = '未配置';
          reason.textContent = '任务板未接入：本次运行没有可评估的任务';
          return;
        }
        const gate = await ctx.app.host.tasks.gate({ runId: ctx.run.runId, taskId: task.id });
        const unknown = gate && (gate.unknown === true || gate.verdict === 'unknown');
        if (unknown) {
          badge.textContent = '未配置闸';
          badge.className = 'badge badge-muted';
          reason.textContent = '原因：' + ((gate.reasons || [gate.reason]).filter(Boolean).join('；') || '任务板字段缺失');
          return;
        }
        const verdict = (gate && gate.verdict) || 'pending';
        badge.textContent = verdict;
        badge.className = 'badge ' + (verdict === 'pass' ? 'badge-ok' : verdict === 'needs_revision' ? 'badge-warn' : 'badge-muted');
        reason.textContent = 'findings ' + (((gate && gate.findings) || []).length) + ' 条 · reviewRounds ' + ((gate && gate.reviewRounds) != null ? gate.reviewRounds : '—');
      } catch (err) {
        badge.textContent = '未配置闸';
        badge.className = 'badge badge-muted';
        reason.textContent = '原因：' + (err.message || err.code || 'tasks.gate 未接通') + '；轮次 需求 ' + (rp.requirementsMinRounds ?? '—') + '–' + (rp.requirementsMaxRounds ?? '—');
      }
    })();
    return strip;
  }

  TC.views = TC.views || {};
  TC.views.board = { render: render, stopAuto: stopAuto, startAuto: startAuto };
})();
