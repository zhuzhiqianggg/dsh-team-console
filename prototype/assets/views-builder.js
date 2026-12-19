/* 团队控制台 · phase-1 原型 —— 对话式建团队 / 一句话修改（t21）
 *
 * 草案只在客户端内存；确认才 host.teams.create / members.upsert；不自动拉起。
 * T0 规则 + T1 角色模板（T2 LLM 关闭）；提示词草稿标「草稿，需确认」。
 */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});
  const M = TC.model;
  const U = TC.ui;
  const A = TC.actions;
  const B = TC.builder;
  const h = U.h;
  const OP_LABEL = {
    rename_team: '改名', add_member: '加成员', remove_member: '删成员',
    set_prompt: '改提示词', set_tools: '改工具', set_model: '改模型'
  };

  function banner(text) {
    return h('div', { class: 'builder-sim' },
      U.badge('模拟', 'warn'),
      h('span', null, '生成 ≠ 落库；确认才写入。草案只在内存，关闭即丢。'),
      h('span', { class: 'faint small' }, text || 'T0 规则 + T1 角色模板 · T2 LLM 默认关闭')
    );
  }

  function errorBox(text) {
    return h('div', { class: 'callout callout-danger small', role: 'alert' }, text);
  }

  function openWizard(app) {
    const snapshot = app.snapshot();
    const dlg = U.dialog({
      title: '用一句话建团队',
      subtitle: '描述你的团队 → 规则 + 角色模板生成草案 → 预览 / 访谈 → 确认创建；不会自动拉起。',
      size: 'wide',
      content: h('div', { class: 'builder-dialog' }),
      actions: [{ label: '关闭' }]
    });
    dlg.body.classList.add('builder-dialog');
    const state = {
      stage: 'input', text: '', draft: null, answers: {}, qIndex: 0,
      created: null, error: '', parsed: null
    };

    function foot(items) {
      dlg.foot.textContent = '';
      items.forEach(item => dlg.foot.appendChild(item));
    }
    function render() {
      dlg.body.textContent = '';
      dlg.body.appendChild(banner());
      if (state.error) dlg.body.appendChild(errorBox(state.error));
      if (state.stage === 'input') renderInput();
      else if (state.stage === 'interview') renderInterview();
      else if (state.stage === 'draft') renderDraft();
      else if (state.stage === 'result') renderResult();
    }

    // ------------------------------------------------------------ input
    function renderInput() {
      const input = U.textarea({
        rows: '3', class: 'textarea builder-input', value: state.text,
        placeholder: '例如：我要一个 4 人研发团队，负责一个 Python 后端 + 前端管理页，能自己跑测试',
        'aria-label': '描述你的团队'
      });
      input.addEventListener('input', () => { state.text = input.value; });
      const examples = h('div', { class: 'row builder-examples' });
      B.EXAMPLES.slice(0, 3).forEach(example => {
        examples.appendChild(U.btn(example.length > 30 ? example.slice(0, 30) + '…' : example, {
          size: 'sm', action: 'builder.parseIntent',
          onClick: () => { input.value = example; state.text = example; parse(); }
        }));
      });
      const parseBtn = U.btn('解析并生成草案', {
        kind: 'primary', icon: 'search', action: 'builder.parseIntent',
        onClick: parse
      });
      dlg.body.appendChild(h('div', { class: 'stack' },
        h('p', { class: 'small muted' }, '一句话即可；信息不足会进入 ≤6 问的引导访谈。生成只产生草案，不写团队。'),
        U.field({ label: '描述你的团队', control: input, hint: '最多 2000 字符；不要粘贴密钥 / token' }),
        h('div', { class: 'stack' }, h('span', { class: 'field-label' }, '示例'), examples),
        h('div', { class: 'callout callout-accent small' },
          '生成器：T0 规则（人数 / 团队名 / 角色线索）+ T1（从 8 个角色逐字抽取工具与提示词模板）。T2 LLM 默认关闭。')
      ));
      foot([
        U.btn('改用表单创建', { size: 'sm', action: 'teams.create', onClick: () => { dlg.close(); A.createTeamDialog(app); } }),
        h('span', { class: 'spacer' }),
        U.btn('关闭', { onClick: () => dlg.close() }),
        parseBtn
      ]);
      setTimeout(() => input.focus(), 30);
    }

    function parse() {
      state.error = '';
      const parsed = B.parseIntent(state.text, app.snapshot(), null);
      if (!parsed.ok) { state.error = parsed.error; render(); return; }
      state.parsed = parsed;
      state.draft = parsed;
      if (parsed.needsInterview) {
        state.stage = 'interview';
        state.qIndex = 0;
        state.answers = {};
      } else {
        state.stage = 'draft';
      }
      render();
    }

    // ------------------------------------------------------------ interview
    function renderInterview() {
      const qs = state.draft.interviewQuestions || B.INTERVIEW_QUESTIONS;
      const q = qs[state.qIndex];
      if (!q) { finishInterview(); return; }
      const input = U.input({
        value: state.answers[q.id] || '', placeholder: q.placeholder,
        'aria-label': q.title
      });
      const progress = h('div', { class: 'builder-progress' },
        U.badge('访谈 ' + (state.qIndex + 1) + ' / ' + qs.length, 'accent'),
        U.progress(Math.round(((state.qIndex) / qs.length) * 100), '', { ariaLabel: '访谈进度' }),
        h('span', { class: 'small faint' }, '可跳过；跳过会用默认值并列入 assumptions')
      );
      dlg.body.appendChild(h('div', { class: 'stack' },
        progress,
        h('h3', null, q.title),
        h('p', { class: 'muted' }, q.prompt),
        U.field({ label: '你的回答', control: input, hint: '默认值：' + q.default }),
        h('p', { class: 'small faint' }, '跳过 = 使用默认：' + q.default + '（会标注 assumption）')
      ));
      foot([
        U.btn('返回描述', { size: 'sm', onClick: () => { state.stage = 'input'; render(); } }),
        h('span', { class: 'spacer' }),
        U.btn('跳过（用默认）', { size: 'sm', action: 'builder.answerSlot', onClick: () => {
          state.answers[q.id] = q.default;
          (state.draft.assumptions = state.draft.assumptions || []).push(q.assumption);
          nextQuestion();
        } }),
        U.btn(state.qIndex === qs.length - 1 ? '完成访谈' : '下一题', {
          kind: 'primary', action: 'builder.answerSlot', onClick: () => {
            const value = input.value.trim();
            if (!value) { state.error = '请输入回答，或点「跳过（用默认）」。'; render(); return; }
            if (/^(随便|都行|你定|默认|default)$/i.test(value)) {
              state.answers[q.id] = q.default;
              (state.draft.assumptions = state.draft.assumptions || []).push(q.assumption);
              nextQuestion();
              return;
            }
            state.answers[q.id] = value;
            nextQuestion();
          }
        })
      ]);
      setTimeout(() => input.focus(), 30);
    }
    function nextQuestion() {
      state.error = '';
      const qs = state.draft.interviewQuestions || B.INTERVIEW_QUESTIONS;
      if (state.qIndex >= qs.length - 1) { finishInterview(); return; }
      state.qIndex += 1;
      render();
    }
    function finishInterview() {
      state.draft = B.generateFromInterview(state.draft, state.answers);
      state.stage = 'draft';
      render();
    }

    // ------------------------------------------------------------ draft preview
    function renderDraft() {
      const draft = state.draft;
      if (!draft) { state.stage = 'input'; render(); return; }
      const nameInput = U.input({ value: draft.team.displayName, maxlength: '64', 'aria-label': '团队名' });
      nameInput.addEventListener('input', () => { draft.team.displayName = nameInput.value; });
      const descInput = U.input({ value: draft.team.description || '', 'aria-label': '团队描述' });
      descInput.addEventListener('input', () => { draft.team.description = descInput.value; });
      const goalInput = U.textarea({ rows: '2', value: draft.team.goal || '', 'aria-label': '团队目标' });
      goalInput.addEventListener('input', () => { draft.team.goal = goalInput.value; });
      const basis = h('div', { class: 'builder-basis' });
      (draft.basis || []).forEach(row => basis.appendChild(h('div', { class: 'builder-basis-row' },
        h('span', { class: 'mono small' }, '「' + row.fragment + '」'),
        h('span', { class: 'faint' }, '→ ' + row.field),
        h('b', null, String(row.value)),
        U.badge(row.generator || 'T0', 'muted')
      )));
      if (draft.assumptions && draft.assumptions.length) {
        basis.appendChild(h('p', { class: 'small warn' }, '假设：' + draft.assumptions.join('；')));
      }
      if (draft.notes && draft.notes.length) basis.appendChild(h('p', { class: 'small faint' }, draft.notes.join('；')));
      const membersWrap = h('div', { class: 'builder-members' });
      const addSelect = U.select({}, app.snapshot().roles.filter(r => r.enabled).map(role => ({ value: role.id, label: role.displayName + ' · ' + role.roleName })));
      const renderMembers = () => {
        membersWrap.textContent = '';
        draft.members.forEach((member, index) => membersWrap.appendChild(memberCard(member, index, renderMembers)));
        if (!draft.members.length) membersWrap.appendChild(h('p', { class: 'muted small' }, '当前没有成员（0 成员空团队合法）。'));
        membersWrap.appendChild(h('div', { class: 'row builder-add-row' },
          addSelect,
          U.btn('添加成员', { size: 'sm', action: 'builder.editDraft', onClick: () => {
            const role = app.snapshot().roles.find(r => r.id === addSelect.value);
            if (!role) return;
            if (draft.members.some(m => m.roleId === role.id)) { U.toast('该角色已在草案中', { tone: 'warn' }); return; }
            if (draft.members.length >= 8) { U.toast('草案最多 8 个成员', { tone: 'warn' }); return; }
            const member = B.makeMember(role, draft.team.displayName, draft.team.goal, {});
            let name = member.displayName; let n = 2;
            while (draft.members.some(m => m.displayName.toLowerCase() === name.toLowerCase())) { name = member.displayName + '-' + n; n += 1; }
            member.displayName = name;
            draft.members.push(member);
            renderMembers();
          } })
        ));
      };
      renderMembers();
      dlg.body.appendChild(h('div', { class: 'stack' },
        h('div', { class: 'form-grid' },
          U.field({ label: '团队名', required: true, control: nameInput, hint: '可改；创建后仍可改名' }),
          U.field({ label: '描述', control: descInput })
        ),
        U.field({ label: '目标', control: goalInput }),
        h('div', { class: 'builder-basis-panel' }, h('span', { class: 'field-label' }, '解析依据（哪句话 → 哪个字段）'), basis),
        h('div', { class: 'row' }, h('h3', null, '成员草案 (' + draft.members.length + ')'),
          h('span', { class: 'spacer' }),
          U.btn('重新生成全部', { size: 'sm', action: 'builder.regenerateAll', onClick: () => {
            const fresh = B.generateDraft(state.text, app.snapshot(), { teamName: draft.team.displayName, goal: draft.team.goal });
            state.draft = fresh;
            render();
          } })),
        membersWrap,
        h('p', { class: 'small faint' }, '提示词全部为「草稿，需确认」；工具只从 Tier-A 白名单选择，团队协作 4 件套自动注入、不可禁。确认创建后：写入团队 / 成员，但不自动拉起。')
      ));
      foot([
        U.btn('取消', { size: 'sm', action: 'builder.discard', onClick: () => dlg.close() }),
        h('span', { class: 'spacer' }),
        U.btn('返回描述', { size: 'sm', onClick: () => { state.stage = 'input'; render(); } }),
        U.btn('确认创建', { kind: 'primary', icon: 'check', action: 'builder.apply', onClick: create })
      ]);
    }

    function memberCard(member, index, refresh) {
      const role = app.snapshot().roles.find(r => r.id === member.roleId);
      const name = U.input({ value: member.displayName, maxlength: '64', 'aria-label': '成员名' });
      const nameError = h('p', { class: 'field-error', role: 'alert', hidden: true });
      let card = null;
      function syncNameError() {
        const value = M.trim(name.value);
        const message = !value ? '成员名不能为空' : (M.isReservedMemberName(value) ? '该名称是系统/人类保留名，请换一个' : '');
        nameError.textContent = message;
        nameError.hidden = !message;
        if (card) card.classList.toggle('has-error', !!message);
      }
      name.addEventListener('input', () => { member.displayName = name.value; syncNameError(); });
      const roleSelect = U.select({ value: member.roleId }, app.snapshot().roles.filter(r => r.enabled).map(r => ({ value: r.id, label: r.displayName + ' · ' + r.roleName, selected: r.id === member.roleId })));
      roleSelect.addEventListener('change', () => {
        if (state.draft.members.some(m => m !== member && m.roleId === roleSelect.value)) {
          U.toast('该角色已在草案中', { tone: 'warn' }); roleSelect.value = member.roleId; return;
        }
        const next = B.makeMember(app.snapshot().roles.find(r => r.id === roleSelect.value), state.draft.team.displayName, state.draft.team.goal, { displayName: member.displayName });
        state.draft.members[index] = next;
        refresh();
      });
      const modelSelect = U.select({ value: (member.model && member.model.provider ? member.model.provider + '::' + member.model.model : M.ROUTE_DEFAULT.provider + '::' + M.ROUTE_DEFAULT.model) },
        A.defaultRouteOptions(member.model || M.ROUTE_DEFAULT));
      modelSelect.addEventListener('change', () => { member.model = A.readRouteFromSelect(modelSelect.value, 'high'); });
      const tools = h('div', { class: 'builder-tools' });
      B.TIER_A.forEach(tool => {
        const allowed = (role && role.tools ? role.tools.includes(tool) : false);
        const box = h('input', { type: 'checkbox', checked: member.tools.includes(tool), disabled: !allowed });
        box.addEventListener('change', () => {
          if (box.checked) { if (!member.tools.includes(tool)) member.tools.push(tool); }
          else member.tools = member.tools.filter(t => t !== tool);
        });
        tools.appendChild(h('label', { class: 'check-item' + (allowed ? '' : ' is-muted') }, box, h('span', null, tool)));
      });
      const scopeInput = U.input({ value: (member.writeScopes || []).join(', '), placeholder: 'src/**, docs/**', 'aria-label': '写范围' });
      scopeInput.addEventListener('input', () => { member.writeScopes = scopeInput.value.split(/[,，]/).map(s => s.trim()).filter(Boolean); });
      const prompt = U.textarea({ rows: '5', value: member.promptAppend || '', 'aria-label': '提示词草稿' });
      prompt.addEventListener('input', () => { member.promptAppend = prompt.value; if (member.promptDraft) member.promptDraft.text = prompt.value; });
      card = h('article', { class: 'builder-member-card' + (M.isReservedMemberName(member.displayName) ? ' has-error' : '') },
        h('div', { class: 'builder-member-head' },
          U.avatar(member.displayName, { large: true }),
          h('div', { class: 'grow' }, h('b', null, member.displayName), h('div', { class: 'small faint' }, role ? role.roleName : member.roleId, U.badge('T1', 'muted'))),
          U.badge('草稿，需确认', 'warn'),
          U.btn('重新生成此人', { size: 'sm', action: 'builder.regenerateMember', onClick: () => {
            const next = B.makeMember(role, state.draft.team.displayName, state.draft.team.goal, { displayName: member.displayName });
            state.draft.members[index] = next;
            refresh();
          } }),
          U.btn('删除', { size: 'sm', kind: 'danger', action: 'builder.editDraft', onClick: () => {
            state.draft.members.splice(index, 1); refresh();
          } })
        ),
        h('div', { class: 'form-grid' },
          U.field({ label: '成员名', control: h('div', { class: 'stack' }, name, nameError) }),
          U.field({ label: '角色（只能来自 8 角色）', control: roleSelect }),
          U.field({ label: '模型', control: modelSelect }),
          U.field({ label: '写范围', control: scopeInput, hint: '只写相对路径；黑名单会拒绝提交' })
        ),
        h('div', { class: 'field' }, h('span', { class: 'field-label' }, '工具（Tier-A 白名单）'), tools,
          h('span', { class: 'field-hint' }, '团队协作 4 件套自动注入：' + B.COLLAB.join(' / '))),
        h('div', { class: 'field' }, h('span', { class: 'field-label' }, '提示词草稿 · 四段式'), prompt,
          h('div', { class: 'builder-provenance' }, (member.promptDraft && member.promptDraft.lines || []).map(line => h('span', { class: 'small faint' }, U.badge(line.provenance === 'role' ? '角色库' : (line.provenance === 'user' ? '用户' : '模板'), 'muted'), line.text.slice(0, 42) + (line.text.length > 42 ? '…' : '') )) ))
      );
      setTimeout(syncNameError, 0);
      return card;
    }

    async function create() {
      state.error = '';
      const draft = state.draft;
      const errors = B.validateDraft(draft, app.snapshot(), null);
      if (errors.length) { state.error = errors.join('；'); render(); return; }
      const memberRoleIds = draft.members.map(m => m.roleId);
      const memberNames = {};
      const memberOverrides = {};
      draft.members.forEach(m => {
        memberNames[m.roleId] = m.displayName;
        memberOverrides[m.roleId] = {
          promptAppend: m.promptAppend || '',
          model: m.model,
          tools: { allow: m.tools, deny: [] },
          writeScopes: m.writeScopes
        };
      });
      try {
        const team = await app.host.teams.create({
          displayName: draft.team.displayName,
          description: draft.team.description,
          goal: draft.team.goal,
          tags: draft.team.tags || [],
          memberRoleIds: memberRoleIds,
          memberNames: memberNames,
          memberOverrides: memberOverrides,
          defaults: {
            model: (draft.members[0] && draft.members[0].model) || M.ROUTE_DEFAULT,
            projectHint: app.snapshot().project.path,
            maxMembers: 8,
            requireApproval: true,
            reviewPolicy: M.defaultReviewPolicy()
          }
        });
        state.created = team;
        await app.host.teams.appendAudit(team.id, {
          actor: 'user', sourceText: state.text, summary: '创建团队「' + team.displayName + '」',
          intent: 'create_team', op: 'create_team',
          diffHash: M.sha256Hex(JSON.stringify({ team: draft.team, members: draft.members })).slice(0, 16),
          projectKey: app.snapshot().project.key, dangerous: false
        });
        state.stage = 'result';
        app.render();
        render();
      } catch (err) { state.error = (err && err.message) || String(err); render(); }
    }

    function renderResult() {
      const team = state.created;
      dlg.body.appendChild(h('div', { class: 'stack builder-result' },
        h('div', { class: 'callout callout-ok' },
          h('strong', null, '已创建「' + team.displayName + '」'),
          h('p', null, '成员 ' + team.members.length + ' 人；草案已写入团队。创建 ≠ 拉起：下一步需人工点击拉起。'),
          h('p', { class: 'small faint' }, 'id ' + team.id + ' · revision ' + team.revision + ' · 生成器 T0+T1')
        ),
        h('p', { class: 'small muted' }, '提示词草稿已按确认写入成员 promptAppend；工具仅 Tier-A，团队协作工具由 Host 注入。'),
        h('div', { class: 'row' },
          U.btn('拉起团队', { kind: 'primary', icon: 'play', action: 'runs.launch', onClick: () => {
            dlg.close();
            const fresh = M.findTeam(app.snapshot(), team.id);
            if (fresh) A.launchWizard(app, fresh);
          } }),
          U.btn('去编辑', { icon: 'edit', action: 'teams.update', onClick: () => { dlg.close(); A.nav(app, A.teamPath(team.id, 'members')); } }),
          U.btn('撤销创建', { size: 'sm', kind: 'danger', action: 'builder.discard', onClick: undoCreate })
        )
      ));
      foot([h('span', { class: 'spacer' }), U.btn('关闭', { onClick: () => { dlg.close(); app.render(); } })]);
    }

    async function undoCreate() {
      const fresh = M.findTeam(app.snapshot(), state.created.id);
      if (!fresh) return;
      const ok = await U.confirmDialog({ title: '撤销创建？', message: '将归档并清理刚创建的团队（原型操作，不可恢复）。', danger: true, confirmLabel: '撤销创建' });
      if (!ok) return;
      try {
        const archived = await app.host.teams.update(fresh.id, { state: 'archived' }, fresh.revision);
        await app.host.teams.remove(fresh.id, archived.revision);
        U.toast('已撤销创建', { tone: 'ok' });
        dlg.close();
        app.render();
      } catch (err) { U.hostErrorToast(err); }
    }

    render();
  }

  // ---------------------------------------------------------------- modify dialog
  function openModify(app, team, initialText) {
    const dlg = U.dialog({
      title: '一句话修改',
      subtitle: '解析 → diff 预览 → 确认应用；危险操作需勾选 + 输入名称。草案不会直接写入。',
      size: 'wide',
      content: h('div', { class: 'builder-dialog' }),
      actions: [{ label: '关闭' }]
    });
    dlg.body.classList.add('builder-dialog');
    const state = { text: initialText || '', parsed: null, error: '', applied: false };
    function foot(items) { dlg.foot.textContent = ''; items.forEach(i => dlg.foot.appendChild(i)); }
    function render() {
      dlg.body.textContent = '';
      dlg.body.appendChild(banner('修改会写审计；删除 / 改提示词需二次确认'));
      if (state.error) dlg.body.appendChild(errorBox(state.error));
      if (state.applied) renderApplied();
      else if (state.parsed) renderPreview();
      else renderInput();
    }
    function renderInput() {
      const input = U.textarea({ rows: '2', value: state.text, placeholder: '例如：给这个团队加一个 qa / 团队改名为量化评估组 / 把 architect 改成只读 / 删掉 reviewer', 'aria-label': '一句话修改' });
      input.addEventListener('input', () => { state.text = input.value; });
      const examples = h('div', { class: 'row builder-examples' });
      ['给这个团队加一个 qa', '团队改名为量化评估组', '把 architect 改成只读', '删掉 reviewer'].forEach(ex => {
        examples.appendChild(U.btn(ex, { size: 'sm', action: 'builder.parseIntent', onClick: () => { input.value = ex; state.text = ex; parse(); } }));
      });
      dlg.body.appendChild(h('div', { class: 'stack' },
        h('p', { class: 'small muted' }, '只改当前团队「' + team.displayName + '」；不会猜其他团队。'),
        U.field({ label: '一句话修改', control: input }),
        h('div', { class: 'stack' }, h('span', { class: 'field-label' }, '示例'), examples),
        h('p', { class: 'small faint' }, '支持：加成员 / 删成员 / 团队改名 / 改提示词（只读）。不支持 delete_team 一句话入口。')
      ));
      foot([
        h('span', { class: 'spacer' }),
        U.btn('取消', { onClick: () => dlg.close() }),
        U.btn('解析变更', { kind: 'primary', icon: 'search', action: 'builder.preview', onClick: parse })
      ]);
      setTimeout(() => input.focus(), 30);
    }
    function parse() {
      state.error = '';
      const parsed = B.parseIntent(state.text, app.snapshot(), M.findTeam(app.snapshot(), team.id));
      if (!parsed.ok) { state.error = parsed.error; render(); return; }
      state.parsed = parsed;
      render();
    }
    function renderPreview() {
      const p = state.parsed;
      const table = h('div', { class: 'builder-diff' });
      if (p.op === 'rename_team') {
        table.appendChild(diffRow('团队名', p.before, p.after));
      } else if (p.op === 'add_member') {
        table.appendChild(h('div', { class: 'builder-add-member' },
          h('b', null, '新增成员：' + p.after.displayName),
          h('p', { class: 'small muted' }, p.after.roleDisplayName + ' · 工具 ' + p.after.tools.join(', ') + ' · 写范围 ' + p.after.writeScopes.join(', ')),
          h('div', { class: 'builder-prompt-preview' }, p.after.promptAppend)
        ));
      } else if (p.op === 'remove_member') {
        table.appendChild(diffRow('成员', p.before.displayName + '（' + p.before.roleName + '）', '—（删除）'));
        table.appendChild(h('p', { class: 'small warn' }, '删除会二次确认；任务归属回池，审计记录 tasksReturned。'));
      } else if (p.op === 'set_prompt') {
        table.appendChild(diffRow('提示词（草稿，需确认）', p.before || '—', p.after || '—', true));
      }
      const confirmBox = h('input', { type: 'checkbox', 'aria-label': '确认危险操作' });
      const textInput = U.input({ placeholder: p.dangerous ? '输入「' + p.confirmText + '」以确认' : '无需输入' });
      const applyBtn = U.btn('确认应用', { kind: p.dangerous ? 'danger' : 'primary', action: 'builder.apply', onClick: () => apply(confirmBox, textInput) });
      if (p.dangerous) {
        applyBtn.disabled = true;
        confirmBox.addEventListener('change', () => { applyBtn.disabled = !confirmBox.checked; });
        textInput.addEventListener('input', () => { applyBtn.disabled = !(confirmBox.checked && textInput.value.trim() === p.confirmText); });
      }
      dlg.body.appendChild(h('div', { class: 'stack' },
        h('div', { class: 'row' }, U.badge(OP_LABEL[p.op] || p.op, 'accent'), h('b', null, p.summary), h('span', { class: 'spacer' }), U.badge(p.generator || 'T0', 'muted')),
        h('p', { class: 'small muted' }, 'before / after 逐条 diff；baseRevision ' + team.revision + '。'),
        table,
        p.risky ? h('p', { class: 'small warn' }, '风险：' + (p.warnings || []).join('；')) : null,
        p.dangerous ? h('div', { class: 'builder-danger' },
          h('label', { class: 'check-row' }, confirmBox, h('span', null, '我理解这是危险操作（' + p.confirmLabel + '）')),
          U.field({ label: '输入名称确认', control: textInput, hint: '必须与「' + p.confirmText + '」完全一致' })
        ) : null,
        h('p', { class: 'small faint' }, '应用后会写 Team.audit[]（时间/原文/摘要），并支持撤销一次。')
      ));
      foot([
        U.btn('返回', { size: 'sm', onClick: () => { state.parsed = null; render(); } }),
        h('span', { class: 'spacer' }),
        U.btn('取消', { onClick: () => dlg.close() }),
        applyBtn
      ]);
    }
    function diffRow(field, before, after, multiline) {
      return h('div', { class: 'builder-diff-row' + (multiline ? ' is-long' : '') },
        h('span', { class: 'builder-diff-field' }, field),
        h('div', { class: 'builder-diff-before' }, h('span', { class: 'faint small' }, 'before'), h('div', null, before)),
        h('div', { class: 'builder-diff-after' }, h('span', { class: 'faint small' }, 'after'), h('div', null, after))
      );
    }
    async function appendAudit(parsed, extra) {
      const diffHash = M.sha256Hex(JSON.stringify({ op: parsed.op, before: parsed.before, after: parsed.after })).slice(0, 16);
      return app.host.teams.appendAudit(parsed.teamId, {
        actor: 'user', sourceText: parsed.sourceText, summary: parsed.summary,
        intent: parsed.op, op: parsed.op, diffHash: diffHash,
        projectKey: app.snapshot().project.key, dangerous: !!parsed.dangerous,
        tasksReturned: extra && extra.tasksReturned
      });
    }
    async function apply(confirmBox, textInput) {
      const p = state.parsed;
      if (p.dangerous && (!confirmBox.checked || textInput.value.trim() !== p.confirmText)) {
        state.error = '危险操作需要勾选并输入「' + p.confirmText + '」。'; render(); return;
      }
      const fresh = M.findTeam(app.snapshot(), p.teamId);
      if (!fresh) { state.error = '团队已不存在。'; render(); return; }
      try {
        let undo = null;
        if (p.op === 'rename_team') {
          await app.host.teams.update(fresh.id, { displayName: p.after }, fresh.revision);
          await appendAudit(p);
          undo = async () => app.host.teams.update(p.teamId, { displayName: p.before }, M.findTeam(app.snapshot(), p.teamId).revision);
        } else if (p.op === 'add_member') {
          const beforeIds = new Set(fresh.members.map(m => m.id));
          const created = await app.host.members.upsert(fresh.id, {
            displayName: p.after.displayName, roleId: p.after.roleId, roleName: p.after.roleName,
            overrides: { promptAppend: p.after.promptAppend, model: p.after.model, tools: { allow: p.after.tools, deny: [] }, writeScopes: p.after.writeScopes }
          }, fresh.revision);
          await appendAudit(p);
          undo = async () => app.host.members.remove(p.teamId, created.id);
        } else if (p.op === 'remove_member') {
          const tasks = (app.snapshot().runs || []).flatMap(r => (r.tasks || []).filter(t => t.assigneeMemberId === p.memberId).map(t => t.id));
          await app.host.members.remove(p.teamId, p.memberId);
          await appendAudit(p, { tasksReturned: tasks });
          undo = async () => app.host.members.upsert(p.teamId, {
            displayName: p.before.displayName, roleId: p.before.roleId, roleName: p.before.roleName,
            overrides: p.before.overrides
          }, M.findTeam(app.snapshot(), p.teamId).revision);
        } else if (p.op === 'set_prompt') {
          const member = fresh.members.find(m => m.id === p.memberId);
          await app.host.members.upsert(fresh.id, {
            id: member.id, displayName: member.displayName, roleId: member.roleId,
            overrides: Object.assign({}, member.overrides, { promptAppend: p.after })
          }, fresh.revision);
          await appendAudit(p);
          undo = async () => app.host.members.upsert(p.teamId, {
            id: member.id, displayName: member.displayName, roleId: member.roleId,
            overrides: Object.assign({}, member.overrides, { promptAppend: p.before })
          }, M.findTeam(app.snapshot(), p.teamId).revision);
        }
        state.applied = true;
        state.undo = undo;
        state.undoUsed = false;
        app.render();
        render();
        U.toast('已应用，审计已记录', { tone: 'ok' });
      } catch (err) { state.error = (err && err.message) || String(err); render(); U.hostErrorToast(err); }
    }
    function renderApplied() {
      const p = state.parsed;
      dlg.body.appendChild(h('div', { class: 'stack' },
        h('div', { class: 'callout callout-ok' }, h('strong', null, '已应用：' + p.summary), h('p', { class: 'small' }, '审计已写入 Team.audit[]；可撤销一次。')),
        h('p', { class: 'small faint' }, '一句话修改是模拟；真实实现会走 subagents / roles 事务与审计。')
      ));
      const undoBtn = U.btn('撤销本次（一次）', { kind: 'danger', size: 'sm', action: 'builder.discard', onClick: async () => {
        if (state.undoUsed) return;
        if (!state.undo) return;
        try {
          await state.undo();
          state.undoUsed = true;
          U.toast('已撤销本次应用', { tone: 'ok' });
          dlg.close();
          app.render();
        } catch (err) { U.hostErrorToast(err); }
      } });
      if (state.undoUsed) undoBtn.disabled = true;
      foot([h('span', { class: 'spacer' }), undoBtn, U.btn('完成', { kind: 'primary', onClick: () => { dlg.close(); app.render(); } })]);
    }
    render();
    if (state.text.trim()) parse();
  }

  // ---------------------------------------------------------------- settings entry + audit
  function modifyPanel(app, team) {
    const input = U.input({
      placeholder: '例如：给这个团队加一个 qa / 团队改名为量化评估组 / 把 architect 改成只读 / 删掉 reviewer',
      'aria-label': '一句话修改'
    });
    const examples = h('div', { class: 'row builder-examples' });
    ['给这个团队加一个 qa', '团队改名为量化评估组', '把 architect 改成只读', '删掉 reviewer'].forEach(ex => {
      examples.appendChild(U.btn(ex, { size: 'sm', action: 'builder.parseIntent', onClick: () => { input.value = ex; openModify(app, team, ex); } }));
    });
    const audit = h('div', { class: 'builder-audit-list' });
    const allAudit = team.audit || [];
    allAudit.slice(-200).reverse().forEach(entry => {
      audit.appendChild(h('div', { class: 'builder-audit-row' },
        h('span', { class: 'mono small faint' }, U.fmtTime(entry.at || entry.ts)),
        U.badge(OP_LABEL[entry.intent || entry.op] || entry.intent || entry.op, entry.dangerous ? 'warn' : 'muted'),
        h('span', { class: 'small faint' }, entry.actor || 'user'),
        h('span', { class: 'grow' }, entry.summary),
        entry.diffHash ? h('span', { class: 'mono small faint', title: 'diffHash' }, entry.diffHash) : null,
        h('span', { class: 'small faint', title: entry.sourceText }, '「' + (entry.sourceText || '').slice(0, 36) + (entry.sourceText && entry.sourceText.length > 36 ? '…' : '') + '」')
      ));
    });
    if (!allAudit.length) audit.appendChild(h('p', { class: 'small faint' }, '还没有审计记录。'));
    if (allAudit.length > 200) audit.appendChild(h('p', { class: 'small faint' }, '更早条目已归档（只追加，不删除；当前显示最近 200 条）。'));
    return h('div', { class: 'panel', 'data-action': 'builder.suggest' },
      h('div', { class: 'panel-head' }, h('h2', null, '一句话修改', U.badge('模拟', 'warn'))),
      h('div', { class: 'panel-body stack' },
        h('p', { class: 'small muted' }, '只改当前团队；解析后先展示 before/after diff，确认才写入。删除 / 改提示词需勾选并输入成员名；不支持 delete_team 一句话入口。'),
        h('div', { class: 'row builder-modify-row' }, input, U.btn('解析变更', { kind: 'primary', icon: 'search', action: 'builder.preview', onClick: () => openModify(app, team, input.value) })),
        examples,
        h('div', { class: 'builder-audit' }, h('span', { class: 'field-label' }, '修改审计（Team.audit[]，最近 200 条 · 只追加）'), audit)
      )
    );
  }

  TC.views = TC.views || {};
  TC.views.builder = {
    openWizard: openWizard,
    openModify: openModify,
    modifyPanel: modifyPanel
  };
})();
