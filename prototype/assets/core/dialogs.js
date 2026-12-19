/* TC.core.dialogs — help / command palette. Dependencies injected via create(ctx). */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});
  TC.core = TC.core || {};

  function create(ctx) {
    const { app, state, U, openCreateTeam } = ctx;

    function focusCommand() {
      if (!state.host || !state.host.booted) return;
      const snapshot = state.host.snapshot();
      const pages = [['项目', '#/projects'], ['团队', '#/teams'], ['数据', '#/data'], ['活动', '#/activity'], ['用量', '#/usage'], ['需求', '#/demand']];
      const body = U.h('div', { class: 'stack command-palette' },
        U.h('p', { class: 'small faint' }, '↑↓ 选择（浏览器原生焦点），Enter 执行，Esc 关闭；/ 搜索团队。'),
        U.h('div', { class: 'stack' }, pages.map(([label, hash]) => U.btn(label, { className: 'command-item', onClick: () => { close(); app.navigate(hash); } }))),
        U.h('div', { class: 'section-head', style: { marginTop: '8px' } }, U.h('h3', null, '团队搜索')),
        U.h('div', { class: 'stack' }, (snapshot.teams || []).slice(0, 8).map(team => U.btn(team.displayName + ' · ' + team.state, { className: 'command-item', onClick: () => { close(); app.navigate('#/teams'); } }))),
        U.h('div', { class: 'section-head', style: { marginTop: '8px' } }, U.h('h3', null, '动作')),
        U.h('div', { class: 'row' }, U.btn('新建团队', { kind: 'primary', onClick: () => { close(); openCreateTeam(); } }), U.btn('收件箱', { onClick: () => { close(); document.getElementById('inbox-btn')?.click(); } })));
      let close = () => {};
      const dlg = U.dialog({ title: '⌘K 命令', subtitle: '页面跳转 / 团队搜索 / 动作', content: body, actions: [{ label: '关闭', kind: 'ghost', onClick: () => close() }] });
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
        setTimeout(() => { if (!document.querySelector('.command-palette')) document.removeEventListener('keydown', onKey); }, 30000);
      }, 0);
    }

    function showHelp() {
      const flow = [
        ['1 提需求', '用户只说目标和想法，不搭脚手架。'], ['2 建项目', '项目总负责人创建项目（名称 + 目录），可先不选团队。'],
        ['3 搭团队', '用现成团队 / 从 43 个模板建团队 / 自定义成员；项目绑定团队，团队绑定成员，成员来自角色模板。'],
        ['4 写计划', '目标、范围（做/不做）、需求、设计、约束、验收。支持随时追加需求（版本 +1）。'],
        ['5 批准运行', '队长拆任务为 DAG，成员带着计划摘要与各自角色开始执行。'], ['6 执行取证', '每个任务产出命令、退出码、diff、测试等证据。'],
        ['7 验收交付', '按验收标准核对；不通过回到计划或任务修复。'], ['8 需求变更', '用户随时追加需求 → 写回计划 → 成员下一轮自动收到新版摘要。']
      ];
      const rows = [['Ctrl / ⌘ + K', '跳到「一句话拉起」'], ['/', '聚焦团队搜索'], ['N', '新建团队'], ['g t / g c / g d / g a / g u', '团队 / 会话 / 数据 / 活动 / 用量'], ['?', '打开本说明'], ['Alt + T', '浅色 / 深色切换'], ['Esc', '关闭对话框 / 菜单'], ['Tab / Shift+Tab', '在当前对话框内循环焦点'], ['方向键 / Home / End', '在页签之间切换']];
      U.dialog({ title: '帮助 · 系统流程与快捷键', subtitle: '用户只提需求；项目总负责人（队长）负责把项目、团队、计划、任务全部搭起来。', size: 'wide', content: U.h('div', { class: 'stack' },
        U.h('div', { class: 'section-head' }, U.h('h3', null, '职责')),
        U.h('div', { class: 'table-wrap' }, U.h('table', { class: 'data' }, U.h('thead', null, U.h('tr', null, U.h('th', { scope: 'col' }, '角色'), U.h('th', { scope: 'col' }, '负责'))), U.h('tbody', null, U.h('tr', null, U.h('td', null, '用户'), U.h('td', null, '提需求、判断结果、追加/修改需求')), U.h('tr', null, U.h('td', null, '项目总负责人（队长）'), U.h('td', null, '建项目、搭团队、招人、写计划、拆任务、推进与验收')), U.h('tr', null, U.h('td', null, '成员'), U.h('td', null, '按角色模板执行分配的任务，产出证据'))))),
        U.h('div', { class: 'section-head' }, U.h('h3', null, '全流程')), U.h('ol', { class: 'flow-list' }, flow.map(([title, desc]) => U.h('li', { class: 'flow-step' }, U.h('b', null, title), U.h('span', { class: 'small faint' }, desc)))),
        U.h('div', { class: 'callout callout-accent small' }, '关系：', U.h('b', null, '项目 → 绑定团队 → 包含成员 → 成员来自模板（角色）'), '。模板只是招聘模板；成员保存后 profile 固化，改模板不影响已有成员。'),
        U.h('div', { class: 'section-head' }, U.h('h3', null, '快捷键')), U.h('div', { class: 'table-wrap' }, U.h('table', { class: 'data' }, U.h('thead', null, U.h('tr', null, U.h('th', { scope: 'col' }, '按键'), U.h('th', { scope: 'col' }, '动作'))), U.h('tbody', null, rows.map(([key, action]) => U.h('tr', null, U.h('td', null, U.h('kbd', null, key)), U.h('td', null, action))))))),
        actions: [{ label: '关闭', kind: 'primary' }] });
    }

    return { focusCommand, showHelp };
  }
  TC.core.dialogs = { create };
})();
