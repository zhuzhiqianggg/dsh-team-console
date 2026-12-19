/* TC.core.status — stale banner / status bar / right rail. Dependencies injected. */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});
  TC.core = TC.core || {};

  function create(ctx) {
    const { state, U, render, titleFor } = ctx;

    function renderStaleBanner() {
      const banner = document.getElementById('stale-banner');
      if (!banner) return;
      if (!state.externalChange) { banner.hidden = true; banner.textContent = ''; return; }
      banner.hidden = false;
      banner.textContent = '数据已变化，当前屏为上一版；请重试刷新。';
      banner.appendChild(U.btn('重试', { size: 'sm', onClick: () => { state.externalChange = false; render(true); } }));
    }

    async function refreshHostVersion(slot) {
      try {
        if (!state.host.health) throw new Error('health 未接通');
        const health = await state.host.health({});
        slot.textContent = (health && health.version) || '—';
        if (!health || !health.version) slot.title = 'health 未返回 version';
      } catch (err) { slot.textContent = '—'; slot.title = err.message || err.code || 'health 不可用'; }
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
      strip.appendChild(U.h('span', { class: 'status-item' }, '阶段 ', U.h('b', null, ({ teams: '团队', team: '团队', projects: '项目', project: '项目', 'project-new': '项目', roles: '模板', data: '数据', activity: '活动', usage: '用量', demand: '需求', sessions: '会话' })[state.route && state.route.name] || '团队')));
      const asOf = (counts && counts.updatedAt) || (snapshot && snapshot.updatedAt);
      const asOfSlot = U.h('span', { class: 'mono', title: asOf ? 'counts.updatedAt / snapshot.updatedAt' : 'counts.updatedAt 与 snapshot.updatedAt 均缺失' }, asOf ? U.fmtTime(asOf) : '—');
      const inboxSlot = U.h('b', null, '—');
      const budgetSlot = U.h('b', { title: '读取中' }, '—');
      strip.appendChild(U.h('span', { class: 'status-item' }, 'as-of ', asOfSlot));
      strip.appendChild(U.h('span', { class: 'status-item' }, '收件箱 ', inboxSlot));
      strip.appendChild(U.h('span', { class: 'status-item' }, '预算余量 ', budgetSlot));
      const pendingSlot = U.h('b', { id: 'pending-approval-count', title: '读取中' }, '…');
      strip.appendChild(U.h('span', { class: 'status-item' }, '待审批 ', pendingSlot));
      ctx.refreshPendingApprovals(pendingSlot);
      ctx.refreshStatusExtras(inboxSlot, budgetSlot);
      strip.appendChild(U.h('span', { class: 'status-item status-spacer' }, counts.teams != null ? counts.teams + ' 团队 · ' + (counts.members || 0) + ' 成员' : '—'));
      const agentsSlot = U.h('button', { type: 'button', class: 'status-item btn btn-ghost', style: { minHeight: '20px', padding: '0 4px' }, title: '打开活动面板', onClick: () => ctx.openActivityPanel() }, '运行中 — · 待处理 —');
      strip.appendChild(agentsSlot);
      ctx.refreshAgentSummary(agentsSlot);
      strip.appendChild(U.h('span', { class: 'status-item' }, U.badge('LOCAL/REMOTE', 'info', { title: window.__TC_REMOTE__ ? 'Host 数据源' : 'localStorage' })));
      const lights = U.h('span', { class: 'status-lights', title: '健康灯' });
      strip.appendChild(lights);
      ctx.refreshHealthLights(lights);
    }

    return { renderStaleBanner, renderStatusBar, renderRightRail, renderStatusStrip, refreshHostVersion };
  }
  TC.core.status = { create };
})();
