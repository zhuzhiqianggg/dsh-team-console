/* chat + replay (moved; deps injected). */
(function(){
  const TC=(window.TC=window.TC||{}); TC.views=TC.views||{};
  TC.views.chatModule={create(ctx){
    const { M, U, A, h, hydrateMemberLive } = ctx;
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
    const chat = {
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
  };;
    return { render: chat.render, openReplay };
  }};
})();
