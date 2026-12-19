/* TC.views.projects — project list / new / workspace (extracted; deps injected). */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});
  TC.views = TC.views || {};
  TC.views.projects = { create(ctx) {
    const { state, U, M, A } = ctx;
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
  }
  function newProjectPage(app) {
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


    return { projectsPage, newProjectPage, projectWorkspace };
  } };
})();
