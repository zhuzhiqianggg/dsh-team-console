/* 团队控制台 · phase-1 原型 —— 角色库（增删改 + 与成员绑定）
 * 角色来自本机 roles.json 的 8 个真实角色（id / roleName / displayName / tools / 路由原样）。
 */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});
  const M = TC.model;
  const U = TC.ui;
  const A = TC.actions;
  const F = TC.fixtures;
  const h = U.h;

  function routeRow(route) {
    const modelSelect = U.select({}, F.MODELS.map(m => ({
      value: m.provider + '::' + m.model, label: m.label + '（' + m.provider + '/' + m.model + '）',
      selected: route && route.provider === m.provider && route.model === m.model
    })));
    const entry = route ? M.findModel(route.provider, route.model) : F.MODELS[0];
    const effortSelect = U.select({}, (entry ? entry.efforts : ['high']).map(e => ({
      value: e, label: e, selected: route && e === route.reasoningEffort
    })));
    if (route && !entry) {
      const opt = h('option', { value: route.model }, route.provider + '/' + route.model + '（不在目录）');
      modelSelect.appendChild(opt);
      modelSelect.value = route.provider + '::' + route.model;
    }
    const fast = h('input', { type: 'checkbox', checked: !!(route && route.fast) });
    const row = h('div', { class: 'fallback-row' }, modelSelect, effortSelect,
      h('label', { class: 'switch' }, fast, h('span', { class: 'small' }, 'fast')),
      h('span'),
      U.iconBtn('移除该回退', 'trash', () => row.remove())
    );
    modelSelect.addEventListener('change', () => {
      const parts = modelSelect.value.split('::');
      const next = M.findModel(parts[0], parts[1]);
      effortSelect.textContent = '';
      (next ? next.efforts : ['high']).forEach(value => effortSelect.appendChild(h('option', { value: value }, value)));
    });
    return {
      el: row,
      read() {
        const parts = modelSelect.value.split('::');
        const next = M.findModel(parts[0], parts[1]);
        return {
          provider: parts[0],
          model: parts[1],
          reasoningEffort: effortSelect.value || (next && next.efforts[0]) || 'high',
          fast: fast.checked
        };
      }
    };
  }

  function roleEditor(app, role, isNew) {
    const isMirror = !isNew && role && role.mirror && role.mirror.readOnly === true;
    const snapshot = app.snapshot();
    const form = h('div', { class: 'stack', id: 'role-editor' });
    const errorsBox = h('div', { class: 'callout callout-danger', style: { display: 'none' }, role: 'alert' });
    form.appendChild(errorsBox);

    const displayName = U.input({ value: isNew ? '' : role.displayName, maxlength: '64', placeholder: '例如：代码评审员' });
    const roleName = U.input({ value: isNew ? '' : role.roleName, maxlength: '64', placeholder: 'code-reviewer', disabled: !isNew, spellcheck: 'false' });
    const description = U.input({ value: isNew ? '' : role.description, placeholder: '供模型判断什么时候用这个角色' });
    const enabled = h('input', { type: 'checkbox', checked: isNew ? false : role.enabled });
    const prompt = U.textarea({ rows: '14', value: isNew ? '' : role.prompt, spellcheck: 'false', style: { fontFamily: 'var(--mono)', fontSize: '12.5px', lineHeight: '1.6' } });
    const promptCount = h('span', { class: 'field-hint' }, (isNew ? 0 : (role.prompt || '').length) + ' / ' + M.LIMITS.prompt);
    // 列表接口可能不带 prompt 正文（qa 复测：保存报"提示词不能为空"）→ 打开编辑器时补拉 roles.get
    if (!isNew && role.id && !prompt.value && app.host.roles && typeof app.host.roles.get === 'function') {
      app.host.roles.get({ roleId: role.id }).then(res => {
        const full = (res && (res.role || res)) || {};
        if (full.prompt && !prompt.value) {
          prompt.value = full.prompt;
          promptCount.textContent = full.prompt.length + ' / ' + M.LIMITS.prompt;
        }
      }).catch(() => { /* 读取失败保留空值，保存时由 Host 校验提示 */ });
    }
    prompt.addEventListener('input', () => { promptCount.textContent = prompt.value.length + ' / ' + M.LIMITS.prompt; });
    const modelSelect = U.select({}, A.defaultRouteOptions(isNew ? M.ROUTE_DEFAULT : { provider: role.provider, model: role.model }));
    const entry = isNew ? M.findModel(M.ROUTE_DEFAULT.provider, M.ROUTE_DEFAULT.model) : M.findModel(role.provider, role.model);
    const effortSelect = U.select({}, A.effortOptions(entry, isNew ? 'high' : role.reasoningEffort));
    const fast = h('input', { type: 'checkbox', checked: isNew ? false : !!role.fast, disabled: !(entry && entry.fast) });
    const persona = (!isNew && role && role.persona) || {};
    const personaSelects = {
      tone: U.select({ value: persona.tone || '严谨' }, ['严谨', '直接', '温和', '简洁'].map(v => ({ value: v, label: v }))),
      risk: U.select({ value: persona.risk || '平衡' }, ['保守', '平衡', '激进'].map(v => ({ value: v, label: v }))),
      autonomy: U.select({ value: persona.autonomy || '中' }, ['低', '中', '高'].map(v => ({ value: v, label: v }))),
      verification: U.select({ value: persona.verification || '中' }, ['强', '中', '弱'].map(v => ({ value: v, label: v }))),
      collaboration: U.select({ value: persona.collaboration || '协作' }, ['独立', '协作', '主导'].map(v => ({ value: v, label: v })))
    };
    const outputFormat = U.input({ value: persona.outputFormat || '', maxlength: '200', placeholder: '例如：先结论后证据，表格 ≤ 6 行' });
    modelSelect.addEventListener('change', () => {
      const parts = modelSelect.value.split('::');
      const next = M.findModel(parts[0], parts[1]);
      effortSelect.textContent = '';
      (next ? next.efforts : ['high']).forEach(value => effortSelect.appendChild(h('option', { value: value }, value)));
      fast.disabled = !(next && next.fast);
      if (fast.disabled) fast.checked = false;
    });

    const toolsGrid = h('div');
    const toolGroups = {};
    F.TOOLS.filter(t => !t.required).forEach(tool => (toolGroups[tool.group] = toolGroups[tool.group] || []).push(tool));
    Object.keys(toolGroups).forEach(group => {
      const fieldset = h('fieldset', { class: 'tool-group' }, h('legend', null, group));
      const grid = h('div', { class: 'checkbox-grid' });
      toolGroups[group].forEach(tool => {
        const checked = isNew ? ['read', 'glob', 'grep'].includes(tool.name) : (role.tools || []).includes(tool.name);
        grid.appendChild(h('label', { class: 'check-item' },
          h('input', { type: 'checkbox', value: tool.name, checked: checked }),
          h('span', null, tool.name, h('span', { class: 'check-desc' }, tool.desc))
        ));
      });
      fieldset.appendChild(grid);
      toolsGrid.appendChild(fieldset);
    });
    toolsGrid.appendChild(h('fieldset', { class: 'tool-group' },
      h('legend', null, '团队协作工具（平台注入，不可关闭）'),
      h('div', { class: 'checkbox-grid' }, M.TEAM_TOOLS.map(name =>
        h('label', { class: 'check-item is-locked' },
          h('input', { type: 'checkbox', checked: true, disabled: true }),
          h('span', null, name, h('span', { class: 'check-desc' }, '团队任务 / 消息必需'))
        )))
    ));

    const skillsGrid = h('div', { class: 'checkbox-grid' },
      F.SKILLS.map(skill => h('label', { class: 'check-item' },
        h('input', { type: 'checkbox', value: skill.name, checked: !isNew && (role.skills || []).includes(skill.name) }),
        h('span', null, skill.name, h('span', { class: 'check-desc' }, skill.desc))
      ))
    );

    const fallbacksBox = h('div', { class: 'stack' });
    const rows = [];
    ((isNew ? [] : role.fallbacks) || []).forEach(route => {
      const row = routeRow(route);
      rows.push(row);
      fallbacksBox.appendChild(row.el);
    });
    function addFallback() {
      if (rows.length >= M.LIMITS.fallbacks) { U.toast('回退链最多 ' + M.LIMITS.fallbacks + ' 条', { tone: 'warn' }); return; }
      const row = routeRow(null);
      rows.push(row);
      fallbacksBox.appendChild(row.el);
    }

    function readDraft() {
      const parts = modelSelect.value.split('::');
      const fallbacks = rows.filter(row => row.el.isConnected).map(row => row.read()).filter(r => r && r.provider && r.model);
      const tools = Array.from(toolsGrid.querySelectorAll('input[type=checkbox]:not(:disabled)')).filter(b => b.checked).map(b => b.value);
      const hiddenSkills = Array.from(skillsGrid.querySelectorAll('input[type=checkbox]')).filter(b => b.checked).map(b => b.value);
      const visibleSkills = Array.from(form.querySelectorAll('[data-skill-check]')).filter(b => b.checked).map(b => b.value);
      const skills = Array.from(new Set([...hiddenSkills, ...visibleSkills]));
      console.debug('[tc-roles] draft.skills =', skills);
      return {
        roleName: isNew ? roleName.value : role.roleName,
        displayName: displayName.value,
        description: description.value,
        prompt: prompt.value,
        enabled: enabled.checked,
        provider: parts[0],
        model: parts[1],
        reasoningEffort: effortSelect.value,
        fast: fast.checked,
        fallbacks: fallbacks,
        tools: tools,
        skills: skills,
        persona: {
          tone: personaSelects.tone.value,
          risk: personaSelects.risk.value,
          autonomy: personaSelects.autonomy.value,
          verification: personaSelects.verification.value,
          collaboration: personaSelects.collaboration.value,
          outputFormat: outputFormat.value.trim()
        },
        memory: memorySelect ? memorySelect.value : undefined,
        maxTurns: maxTurnsInput ? Number(maxTurnsInput.value) : undefined
      };
    }

    function showErrors(errors) {
      const messages = Object.keys(errors).map(key => errors[key]);
      if (!messages.length) { errorsBox.style.display = 'none'; return; }
      errorsBox.style.display = '';
      errorsBox.textContent = '';
      errorsBox.appendChild(h('strong', null, '保存失败：'));
      errorsBox.appendChild(h('ul', null, messages.map(msg => h('li', null, msg))));
    }

    const saveBtn = U.btn(isNew ? '创建角色' : isMirror ? '复制后编辑（保存副本）' : '保存角色', { kind: 'primary', icon: 'check', action: isNew ? 'roles.create' : 'roles.update', onClick: async (event) => {
      const button = event.currentTarget;
      const draft = readDraft();
      const errors = M.validateRoleDraft(draft, app.snapshot(), isNew ? null : role.id);
      if (M.hasErrors(errors)) { showErrors(errors); U.toast(Object.values(errors)[0], { tone: 'error' }); return; }
      await U.withBusy(button, async () => {
        try {
          if (isNew) {
            const created = await app.host.roles.create(draft);
            U.toast('已创建角色「' + created.displayName + '」' + (created.enabled ? '' : '（默认停用，请核对后启用）'), { tone: 'ok' });
            A.nav(app, A.rolePath(created.id));
          } else {
            const saved = await app.host.roles.update(role.id, draft, role.revision);
            if (saved && saved.copied && saved.role) {
              // 镜像角色只读：保存生成副本；提供一键把成员切到副本
              const copy = saved.role;
              U.toast('镜像只读：修改已保存为副本「' + (copy.displayName || copy.id) + '」', { tone: 'ok' });
              const snapshot = app.snapshot();
              const users = [];
              (snapshot.teams || []).forEach(team => (team.members || []).forEach(member => {
                if (member.roleId === role.id || member.roleName === role.roleName) users.push({ teamId: team.id, member });
              }));
              if (users.length) {
                const ok = await U.confirmDialog({
                  title: '把成员切到副本？',
                  message: '有 ' + users.length + ' 名成员正在使用「' + role.displayName + '」。是否切到副本「' + (copy.displayName || copy.id) + '」？',
                  confirmLabel: '切换成员', danger: false,
                });
                if (ok) {
                  let changed = 0;
                  for (const item of users) {
                    try { await app.host.members.setRole({ teamId: item.teamId, memberId: item.member.id, roleId: copy.id }); changed += 1; } catch (e) { /* 单个失败不阻断 */ }
                  }
                  U.toast('已切换 ' + changed + ' 名成员到副本', { tone: 'ok' });
                }
              }
              A.nav(app, A.rolePath(copy.id));
              return;
            }
            U.toast('角色已保存（revision +1）', { tone: 'ok' });
            app.render();
          }
        } catch (err) {
          U.hostErrorToast(err);
          if (err.details && err.details.errors) showErrors(err.details.errors);
        }
      });
    } });

    form.addEventListener('input', () => { form.dataset.dirty = '1'; });
    form.addEventListener('change', () => { form.dataset.dirty = '1'; });

    const headActions = h('div', { class: 'row' },
      saveBtn,
      isNew ? null : U.btn('用该角色添加成员…', { icon: 'link', action: 'members.upsert', onClick: () => A.assignRoleDialog(app, role) }),
      isNew ? null : U.btn('另存为副本', { icon: 'copy', action: 'roles.duplicate', onClick: () => A.duplicateRole(app, role) }),
      isNew || isMirror ? null : U.btn('删除角色', { kind: 'danger', icon: 'trash', action: 'roles.delete', onClick: () => A.deleteRole(app, role) }),
      h('span', { class: 'spacer' }),
      !isNew ? h('span', { class: 'small faint' }, 'revision ' + role.revision) : h('span', { class: 'small warn' }, '新角色默认停用，保存后可在角色库启用')
    );

    form.appendChild(headActions);
    form.appendChild(h('div', { class: 'form-grid' },
      U.field({ label: '显示名', required: true, control: displayName, hint: '可改；用于界面展示' }),
      U.field({ label: '分发名（roleName）', required: !isNew ? false : true, control: roleName, hint: isNew ? '创建后不可改；小写字母 / 数字 / 连字符' : '不可改（改动会破坏工具调用与历史）' }),
      U.field({ label: '启用', control: h('label', { class: 'switch' }, enabled, h('span', null, enabled.checked ? '启用' : '停用')), hint: '停用角色不能拉起；已启动成员持快照不受影响' })
    ));
    form.appendChild(U.field({ label: '职责描述', required: true, control: description, hint: '供模型判断「什么时候用这个角色」；最多 4000 字符' }));
    form.appendChild(h('div', { class: 'form-grid' },
      U.field({ label: '首选模型', control: modelSelect }),
      U.field({ label: '思考强度', control: effortSelect }),
      U.field({ label: 'Fast 档位', control: h('label', { class: 'switch' }, fast, h('span', null, '仅供应商支持 Fast 时可选（当前 fixture 模型均不支持）')) })
    ));

    form.appendChild(h('div', { class: 'section-head' }, h('h2', null, '提示词'), h('span', { class: 'spacer' }), promptCount));
    form.appendChild(U.field({ label: '角色提示词正文', required: true, control: prompt, hint: !isNew && role.legacy && role.legacy.promptTruncated ? '原型 fixture 为节选（完整原文见 $DSH_HOME/agent-roles/roles.json）' : '启动时展开进成员系统提示词' }));

    form.appendChild(h('div', { class: 'section-head' }, h('h2', null, '工具白名单'), h('span', { class: 'faint small' }, '保存时按成员作用域工具目录校验（02 §9.1）')));
    form.appendChild(toolsGrid);

    form.appendChild(h('div', { class: 'section-head' }, h('h2', null, '技能'), h('span', { class: 'faint small' }, '启动时读取技能正文注入系统提示词')));
    form.appendChild(skillsGrid);

    form.appendChild(h('div', { class: 'section-head' }, h('h2', null, '回退链 (' + rows.length + ')'), h('span', { class: 'spacer' }),
      U.btn('添加回退', { size: 'sm', icon: 'plus', onClick: addFallback })));
    form.appendChild(fallbacksBox);
    form.appendChild(h('p', { class: 'small muted' }, '回退链按顺序尝试；链内 (provider, model, effort, fast) 不能重复，最多 15 条。'));

    const usage = isNew ? [] : M.roleUsage(snapshot, role.id);
    if (!isNew) {
      form.appendChild(h('div', { class: 'panel', style: { marginTop: '10px' } },
        h('div', { class: 'panel-head' }, h('h2', null, '使用中的成员 (' + usage.reduce((n, x) => n + x.members.length, 0) + ')')),
        h('div', { class: 'panel-body stack' },
          usage.length ? usage.map(item => h('div', { class: 'row' },
            h('a', { href: A.teamPath(item.team.id, 'members'), class: 'grow' }, item.team.displayName),
            h('span', { class: 'small muted' }, item.members.map(m => m.displayName).join('、'))
          )) : h('p', { class: 'muted small' }, '还没有成员使用该角色。'),
          h('p', { class: 'small faint' }, '改角色只影响之后的启动；已启动成员持有 Run 里的启动快照。')
        )
      ));
    }
    const groups = { basic: [], prompt: [], tools: [], skills: [], members: [], advanced: [] };
    let current = 'basic';
    Array.from(form.children).forEach(node => {
      if (node === errorsBox || node === headActions) return;
      if (node.classList && node.classList.contains('section-head')) {
        const text = node.textContent || '';
        current = text.includes('提示词') ? 'prompt' : text.includes('工具') ? 'tools' : text.includes('技能') ? 'skills' : text.includes('回退') ? 'advanced' : current;
        groups[current].push(node);
        return;
      }
      if (node.classList && node.classList.contains('panel') && (node.textContent || '').includes('使用中的成员')) { groups.members.push(node); return; }
      groups[current].push(node);
    });
    const panels = {};
    const tabDefs = [['basic', '基本'], ['prompt', '提示词'], ['tools', '工具'], ['skills', '技能'], ['members', '成员'], ['advanced', '高级']];
    const tabButtons = {};
    const showTab = id => {
      Object.entries(panels).forEach(([key, node]) => { node.style.display = key === id ? '' : 'none'; });
      Object.entries(tabButtons).forEach(([key, btn]) => btn.classList.toggle('btn-primary', key === id));
    };
    tabDefs.forEach(([id, label]) => {
      panels[id] = h('div', { class: 'stack', 'data-role-panel': id });
      groups[id].forEach(node => panels[id].appendChild(node));
      tabButtons[id] = h('button', { type: 'button', class: 'btn btn-sm', onClick: () => showTab(id) }, label);
    });
    const dirtyBadge = h('span', { class: 'small warn', style: { display: 'none' } }, '未保存');
    const tabBar = h('div', { class: 'row', style: { gap: '4px', flexWrap: 'wrap', marginTop: '8px' } }, tabDefs.map(([id]) => tabButtons[id]), h('span', { class: 'spacer' }), dirtyBadge);
    form.appendChild(tabBar);
    if (isMirror) {
      form.appendChild(h('div', { class: 'notice notice-info' },
        h('div', { class: 'notice-body' },
          h('strong', null, '这是 profile 镜像角色（只读）'),
          h('p', { class: 'small muted' }, '镜像由 $DSH_HOME/agent-roles/roles.json 同步，直接改会被下次同步覆盖。保存会创建副本（如 ' + role.id + '-copy），并可选把正在使用该角色的成员一键切到副本。'))));
    }
    tabDefs.forEach(([id]) => form.appendChild(panels[id]));
    const skillSearch = U.input({ placeholder: '搜索技能 name / description / whenToUse…' });
    const catalogBox = h('div', { class: 'stack' }, h('p', { class: 'small faint' }, '读取 roles.skills.catalog…'));
    const importSkill = U.btn('导入 SKILL.md…', { size: 'sm', onClick: () => {
      const path = U.input({ placeholder: 'C:\\Users\\...\\skills\\my-skill\\SKILL.md' });
      const err = h('p', { class: 'small', style: { color: 'var(--danger)' } });
      const dlg = U.dialog({ title: '导入 SKILL.md', content: h('div', { class: 'stack' }, U.field({ label: 'SKILL.md 路径', control: path }), err), actions: [
        { label: '取消', kind: 'ghost', onClick: () => dlg.close() },
        { label: '导入', kind: 'primary', onClick: async () => { try { const r = await app.host.optional('roles.skills.import', { path: path.value.trim() }, { unsupported: true }); if (r && r.unsupported) throw Object.assign(new Error(r.reason || '未接通'), { code: 'tc/unsupported' }); U.toast('技能已导入', { tone: 'ok' }); dlg.close(); loadCatalog(); } catch (e) { err.textContent = (e.code || 'tc/validation') + ' ' + (e.message || '导入失败'); } } }
      ] });
    } });
    const ensureSkillBox = name => {
      let box = skillsGrid.querySelector('input[value="' + name.replace(/"/g, '\\"') + '"]');
      if (!box) { box = h('input', { type: 'checkbox', value: name, checked: true, style: { display: 'none' } }); skillsGrid.appendChild(box); }
      box.checked = true;
    };
    // 已保存的技能要在保存时被收集：为每个 skill 预置隐藏 checkbox（否则只勾选不点会被丢弃）
    if (!isNew) (role.skills || []).forEach(ensureSkillBox);
    function loadCatalog() {
      const rolesApi = app.host.roles;
      if (!rolesApi || !rolesApi.skills || typeof rolesApi.skills.catalog !== 'function') {
        catalogBox.textContent = ''; catalogBox.appendChild(h('p', { class: 'small muted' }, '技能目录未接通（roles.skills.catalog）')); return;
      }
      rolesApi.skills.catalog({}).then(res => {
        const items = (res && (res.items || res.skills)) || [];
        catalogBox.textContent = '';
        const q = String(skillSearch.value || '').toLowerCase();
        const filtered = items.filter(skill => !q || ((skill.name || '') + (skill.description || '') + (skill.whenToUse || '')).toLowerCase().includes(q));
        if (!filtered.length) { catalogBox.appendChild(h('p', { class: 'small muted' }, '没有匹配技能')); return; }
        const builtin = filtered.filter(s => s.source !== 'custom');
        const custom = filtered.filter(s => s.source === 'custom');
        [['DSH 内置', builtin], ['自定义', custom]].forEach(([label, list]) => {
          if (!list.length) return;
          catalogBox.appendChild(h('div', { class: 'section-head' }, h('h3', null, label + ' (' + list.length + ')')));
          list.forEach(skill => {
            const skillInput = h('input', { type: 'checkbox', value: skill.name, 'data-skill-check': skill.name, checked: (role.skills || []).includes(skill.name), onChange: e => {
              // 取消勾选时同步取消隐藏项（否则保存仍会带上已取消的技能）
              const box = skillsGrid.querySelector('input[value="' + String(skill.name).replace(/"/g, '\\"') + '"]');
              if (e.target.checked) ensureSkillBox(skill.name);
              else if (box) box.checked = false;
            } });
            const delBtn = skill.source === 'custom' ? h('button', { type: 'button', class: 'btn btn-sm', onClick: async ev => {
              ev.preventDefault();
              const ok = await U.confirmDialog({ title: '删除技能', message: '删除自定义技能 ' + skill.name + '？', confirmLabel: '删除', danger: true });
              if (!ok) return;
              try { const r = await app.host.optional('roles.skills.delete', { id: skill.id || skill.name }, { unsupported: true }); if (r && r.unsupported) throw Object.assign(new Error(r.reason || '未接通'), { code: 'tc/unsupported' }); U.toast('已删除', { tone: 'ok' }); loadCatalog(); } catch (e) { U.hostErrorToast(e); }
            } }, '删除') : null;
            catalogBox.appendChild(h('label', { class: 'check-item' }, skillInput,
              h('span', null, h('b', null, skill.name), h('span', { class: 'check-desc' }, String(skill.description || skill.whenToUse || '').slice(0, 90)), delBtn)));
          });
        });
      }).catch(err => { catalogBox.textContent = ''; catalogBox.appendChild(h('p', { class: 'small muted' }, '技能目录不可用 · ' + (err.message || err.code))); });
    }
    panels.skills.appendChild(h('div', { class: 'row' }, skillSearch, importSkill));
    panels.skills.appendChild(catalogBox);
    panels.skills.insertBefore(h('div', { class: 'row' }, h('b', null, '角色已配 ' + ((role && role.skills) || []).length + ' 个技能'), h('span', { class: 'spacer' })), panels.skills.firstChild);
    const personaSummary = h('div', { class: 'small muted', style: { marginBottom: '8px' } });
    const renderPersonaSummary = () => {
      // 带标签，避免"中验证"这种粘连（qa 复测：自主度/验证之间少分隔）
      personaSummary.textContent = [
        '沟通 ' + personaSelects.tone.value,
        '风险 ' + personaSelects.risk.value,
        '自主 ' + personaSelects.autonomy.value,
        '验证 ' + personaSelects.verification.value,
        '协作 ' + personaSelects.collaboration.value,
      ].join(' · ');
    };
    Object.values(personaSelects).forEach(sel => sel.addEventListener('change', renderPersonaSummary));
    renderPersonaSummary();
    panels.basic.insertBefore(personaSummary, panels.basic.firstChild);
    panels.basic.appendChild(h('fieldset', { class: 'tool-group', style: { marginTop: '12px' } }, h('legend', null, '人格（persona）'),
      h('div', { class: 'form-grid' },
        U.field({ label: '沟通风格', control: personaSelects.tone }), U.field({ label: '风险偏好', control: personaSelects.risk }),
        U.field({ label: '自主度', control: personaSelects.autonomy }), U.field({ label: '验证强度', control: personaSelects.verification }),
        U.field({ label: '协作方式', control: personaSelects.collaboration })),
      U.field({ label: '输出格式（≤200 字）', control: outputFormat })));
    skillSearch.addEventListener('input', loadCatalog);
    loadCatalog();
    const memorySelect = U.select({ value: (role && role.memory) || 'project' }, [{ value: 'project', label: 'project（项目记忆）' }, { value: 'off', label: 'off（关闭记忆）' }]);
    const maxTurnsInput = U.input({ type: 'number', min: '1', max: '200', value: String((role && role.maxTurns) || 40) });
    panels.advanced.appendChild(h('div', { class: 'form-grid' }, U.field({ label: '记忆策略', control: memorySelect }), U.field({ label: '最大轮次', control: maxTurnsInput })));
    form.addEventListener('input', () => { dirtyBadge.style.display = ''; });
    form.addEventListener('change', () => { dirtyBadge.style.display = ''; });
    showTab(new URLSearchParams(location.search).get('roleTab') || app.ui.roleTab || 'basic');
    tabDefs.forEach(([id]) => { const old = tabButtons[id]; old.addEventListener('click', () => { app.ui.roleTab = id; }); });
    return form;
  }

  function catalogBrowser(app) {
    const state = app.ui.catalog || (app.ui.catalog = { category: 'all', query: '' });
    const body = h('div', { class: 'panel-body' });
    const panel = h('div', { class: 'panel', style: { marginBottom: '16px' } },
      h('div', { class: 'panel-head' }, h('h2', null, '内置角色目录'), h('span', { class: 'spacer' }), h('span', { class: 'small faint' }, 'roles.catalog')), body);
    let roles = [];
    const draw = () => {
      body.textContent = '';
      const q = state.query.toLowerCase();
      const categories = Array.from(new Set(roles.map(r => r.category || '通用')));
      const search = U.input({ placeholder: '搜索名称/标签/职责…', value: state.query, onInput: e => { state.query = e.target.value; draw(); } });
      const visible = roles.filter(r => (state.category === 'all' || (r.category || '通用') === state.category) && (!q || ((r.name || '') + (r.tags || []).join(' ') + (r.description || '')).toLowerCase().includes(q)));
      // 左栏二级树：一级分类（默认折叠）、二级角色名；已安装点开即编辑，未安装点开预览安装
      const tree = h('div', { class: 'roles-tree' });
      categories.forEach(cat => {
        const list = visible.filter(r => (r.category || '通用') === cat);
        if (!list.length) return;
        const open = q ? 'open' : null; // 搜索命中时自动展开
        const group = h('details', { class: 'roles-group', ...(open ? { open: 'open' } : {}) },
          h('summary', null, cat, h('span', { class: 'faint small' }, ' ' + list.length + ' · 已装 ' + list.filter(r => r.installed || r.equivalentId).length)));
        list.forEach(role => {
          const installedLike = role.installed || role.equivalentId;
          group.appendChild(h('button', {
            type: 'button', class: 'roles-tree-item', 'data-role-id': role.id,
            title: role.description || '',
            onClick: () => (installedLike ? A.nav(app, A.rolePath(role.equivalentId || role.id)) : openCatalogItem(app, role, init)),
          },
            U.avatar(role.displayName || role.name || role.id, { seed: role.id, size: 18 }),
            h('span', { class: 'roles-tree-name' }, role.displayName || role.name || role.id),
            installedLike ? U.badge('已装', 'ok') : null,
            h('span', { class: 'roles-tree-meta' }, (role.tools || []).length + ' 工具')));
        });
        tree.appendChild(group);
      });
      if (!visible.length) tree.appendChild(h('p', { class: 'small muted' }, '没有匹配的角色'));
      // 本地自定义角色（不在内置目录）单独一组，避免与内置重复显示
      const catalogKeys = new Set();
      roles.forEach(role => {
        catalogKeys.add(role.id);
        if (role.equivalentId) catalogKeys.add(role.equivalentId);
      });
      const catalogIds = roles.map(role => String(role.id));
      const locals = (app.snapshot().roles || []).filter(role => !catalogKeys.has(role.id) && !catalogKeys.has(role.roleName)
        && !catalogIds.some(id => role.roleName && id.endsWith('-' + role.roleName))
        && (!q || ((role.displayName || '') + ' ' + (role.roleName || '') + ' ' + (role.description || '')).toLowerCase().includes(q)));
      if (locals.length) {
        const group = h('details', { class: 'roles-group', ...(q || locals.length ? { open: 'open' } : {}) },
          h('summary', null, '本地角色', h('span', { class: 'faint small' }, ' ' + locals.length + ' 个')));
        locals.forEach(role => group.appendChild(h('button', {
          type: 'button', class: 'roles-tree-item', onClick: () => A.nav(app, A.rolePath(role.id)),
        },
          U.avatar(role.displayName || role.roleName, { seed: role.id, size: 18 }),
          h('span', { class: 'roles-tree-name' }, role.displayName || role.roleName),
          role.enabled ? U.badge('启用', 'ok') : U.badge('停用', 'muted'),
          h('span', { class: 'roles-tree-meta' }, (role.tools || []).length + ' 工具'))));
        tree.appendChild(group);
      }
      body.appendChild(h('div', { class: 'stack' },
        h('div', { class: 'row', style: { gap: '6px' } }, search, U.btn('批量安装本分类', { size: 'sm', onClick: async () => {
          const list = visible.filter(r => !r.installed);
          if (!list.length) { U.toast('当前筛选没有未安装角色', { tone: 'warn' }); return; }
          const ok = await U.confirmDialog({ title: '批量安装', message: '将安装 ' + list.length + ' 个角色：' + list.map(r => r.displayName || r.name).slice(0, 8).join('、'), confirmLabel: '安装', danger: false });
          if (!ok) return;
          try { const res = await app.host.roles.install({ roleIds: list.map(r => r.id) }); U.toast('已安装 ' + ((res && res.installed || []).length) + '，跳过 ' + ((res && res.skipped || []).length), { tone: 'ok' }); init(); } catch (e) { U.hostErrorToast(e); }
        } })),
        tree));
   };
    async function init() {
      try {
        if (!app.host.roles || typeof app.host.roles.catalog !== 'function') throw new Error('roles.catalog 未接通');
        const res = await app.host.roles.catalog({});
        roles = (res && (res.roles || res.items)) || [];
        if (!roles.length && res && res.categories) res.categories.forEach(c => (c.roles || []).forEach(r => roles.push(Object.assign({ category: c.name || c.id }, r))));
        draw();
      } catch (err) {
        body.textContent = '';
        body.appendChild(h('div', { class: 'notice notice-warn' }, '内置目录未加载 · ' + (err.message || err.code || 'unsupported')));
      }
    }
    init();
    return panel;
  }

  function openCatalogItem(app, role, refresh) {
    const body = h('div', { class: 'stack' }, h('p', { class: 'small faint' }, '读取 roles.catalogItem…'));
    const dlg = U.dialog({ title: role.name || '角色详情', content: body, size: 'wide', actions: [
      { label: '关闭', kind: 'ghost', onClick: () => dlg.close() },
      { label: role.installed ? '查看 / 编辑' : '安装', kind: 'primary', onClick: async () => {
        if (role.installed) { dlg.close(); A.nav(app, A.rolePath(role.id)); return; }
        try { await app.host.roles.install({ roleIds: [role.id] }); U.toast('已安装', { tone: 'ok' }); refresh(); dlg.close(); } catch (e) { U.hostErrorToast(e); }
      } }
    ] });
    (async () => {
      try {
        const res = await app.host.roles.catalogItem({ id: role.id });
        const item = (res && (res.role || res.item || res)) || role;
        body.textContent = '';
        body.appendChild(h('p', { class: 'small muted' }, item.description || '—'));
        body.appendChild(h('details', null, h('summary', { class: 'small' }, '完整提示词'), h('pre', { class: 'small', style: { whiteSpace: 'pre-wrap' } }, item.prompt || '—')));
        body.appendChild(h('p', { class: 'small' }, '工具：' + ((item.tools || []).join(', ') || '—')));
        body.appendChild(h('p', { class: 'small' }, '技能：' + ((item.skills || []).join(', ') || '—')));
        body.appendChild(h('p', { class: 'small' }, '模型：' + (item.provider ? item.provider + '/' + item.model : '—') + ' · 降级链 ' + ((item.fallbacks || []).map(f => f.provider + '/' + f.model).join(' → ') || '—')));
        if (item.recommendedFor) body.appendChild(h('p', { class: 'small' }, '适合：' + item.recommendedFor));
        if (item.notFor) body.appendChild(h('p', { class: 'small' }, '不适合：' + item.notFor));
      } catch (err) { body.textContent = ''; body.appendChild(h('p', { class: 'small muted' }, '详情不可用 · ' + (err.message || err.code))); }
    })();
  }

  function render(app, roleId) {
    const snapshot = app.snapshot();
    const roles = M.roleOptions(snapshot);
    const query = M.trim(app.ui.roleQuery).toLowerCase();
    const visible = roles.filter(role =>
      !query || (role.displayName + ' ' + role.roleName + ' ' + role.description).toLowerCase().includes(query));
    const isNew = roleId === 'new';
    const selected = isNew ? null : M.findRole(snapshot, roleId || (visible[0] && visible[0].id));
    const page = h('div');

    page.appendChild(h('div', { class: 'page-head' },
      h('div', { class: 'page-head-text' },
        h('h1', { tabindex: '-1' }, '角色模板', U.badge('已安装 ' + snapshot.roles.length, 'accent')),
        h('p', { class: 'page-sub' }, '角色是可复用的能力模板：提示词、模型、工具白名单、技能。左侧是唯一角色树（分类折叠 + 本地角色），点角色在右侧编辑。')
      ),
      h('div', { class: 'page-actions' },
        U.btn('新建角色', { kind: 'primary', icon: 'plus', action: 'roles.create', onClick: () => A.nav(app, A.rolePath('new')) })
      )
    ));

    page.appendChild(h('div', { class: 'notice notice-info' },
      h('div', { class: 'notice-body' },
        h('strong', null, '角色库来自本机 profile 的 roles.json 快照（8 个角色）'),
        h('p', { class: 'small muted' }, 'id / roleName / displayName / 工具 / 模型 / 回退链与真实文件一致；提示词为节选（legacy.promptTruncated）。工具校对应按成员作用域，fixture 用真实工具名。'),
        h('p', { class: 'small muted' }, '新角色默认停用（02 §3.3，防误派工）；删除角色不删运行快照。成员的角色绑定创建后不可变（换角色需移除后重新添加），所以这里用「用该角色添加成员」。')
      )
    ));

    if (!snapshot.roles.length) {
      page.appendChild(h('div', { class: 'section', style: { marginTop: '16px' } }, U.emptyState({
        icon: 'shield', title: '角色库为空',
        desc: '至少创建一个角色，成员才能绑定并拉起。也可以从示例数据恢复 8 个真实角色。',
        actions: [
          U.btn('新建角色', { kind: 'primary', icon: 'plus', action: 'roles.create', onClick: () => A.nav(app, A.rolePath('new')) }),
          U.btn('载入 8 个真实角色', { icon: 'sparkle', action: 'data.loadSample', onClick: () => A.loadSample(app) })
        ]
      })));
      return page;
    }

    function buildList() {
      const search = M.trim(app.ui.roleQuery).toLowerCase();
      const list = roles.filter(role =>
        !search || (role.displayName + ' ' + role.roleName + ' ' + role.description).toLowerCase().includes(search));
      if (!list.length) return h('p', { class: 'muted small', style: { padding: '12px' } }, '没有匹配的角色');
      return h('ul', { class: 'role-list' }, list.map(role => {
        const usage = M.roleUsageCount(snapshot, role.id);
        return h('li', null, h('button', {
          type: 'button',
          'aria-current': selected && selected.id === role.id ? 'true' : 'false',
          'data-action': 'ui.openConsole',
          onClick: async () => {
            const currentForm = document.getElementById('role-editor');
            if (currentForm && currentForm.dataset.dirty === '1') {
              const ok = await U.confirmDialog({ title: '放弃未保存的修改？', message: '角色编辑尚未保存。', confirmLabel: '放弃修改', danger: true });
              if (!ok) return;
            }
            A.nav(app, A.rolePath(role.id));
          }
        },
          h('span', { class: 'r-name' }, role.displayName,
            role.enabled ? U.badge('启用', 'ok') : U.badge('停用', 'muted'),
            role.legacy ? U.badge('迁移', 'info') : null),
      h('span', { class: 'r-sub' }, h('code', { class: 'mono' }, role.roleName), '· ' + (role.tools || []).length + ' 工具 · ' + (role.skills || []).length + ' 技能 · ' + usage + ' 成员' + (role.persona ? ' · ' + [role.persona.tone, role.persona.risk, role.persona.verification + '验证', role.persona.collaboration].filter(Boolean).join(' · ') : ''))
        ));
      }));
    }

    const listPanel = h('div', { class: 'panel role-list-panel' },
      h('div', { class: 'panel-head' },
        h('h2', null, '角色'),
        h('span', { class: 'spacer' }),
        U.btn('新建', { size: 'sm', icon: 'plus', action: 'roles.create', onClick: () => A.nav(app, A.rolePath('new')) })
      ),
      h('div', { style: { padding: '8px 10px 0' } },
        U.input({
          type: 'search', placeholder: '搜索角色…', value: app.ui.roleQuery, 'aria-label': '搜索角色',
          onInput: e => {
            app.ui.roleQuery = e.target.value;
            const old = document.getElementById('role-list-container');
            if (old) old.replaceWith(h('div', { id: 'role-list-container' }, buildList()));
            e.target.focus();
          }
        })
      ),
      h('div', { id: 'role-list-container' }, buildList())
      ,
      catalogBrowser(app)
    );

    let editor;
    if (!selected && !isNew) {
      editor = roleId
        ? U.emptyState({
          icon: 'shield', title: '角色不存在或已删除',
          desc: '这个角色可能刚被删除（运行快照仍保留）。返回角色库选择其他角色，或新建一个。',
          actions: [U.btn('返回角色库', { kind: 'primary', onClick: () => A.nav(app, '#/roles') }), U.btn('新建角色', { icon: 'plus', action: 'roles.create', onClick: () => A.nav(app, A.rolePath('new')) })]
        })
        : U.emptyState({ icon: 'shield', title: '选择一个角色', desc: '从左侧选择要编辑的角色，或新建一个。' });
    } else if (isNew) {
      editor = roleEditor(app, null, true);
    } else {
      editor = roleEditor(app, selected, false);
    }

    page.appendChild(h('div', { class: 'section roles-layout', style: { marginTop: '16px' } },
      h('div', { class: 'role-list-panel' }, catalogBrowser(app)),
      h('div', { class: 'role-editor panel' },
        h('div', { class: 'panel-head' },
          h('h2', null, isNew ? '新建角色' : (selected ? selected.displayName : '角色不存在')),
          !isNew && selected && selected.legacy ? U.badge('从 agent-roles 迁移', 'info') : null,
          h('span', { class: 'spacer' }),
          h('a', { class: 'link-btn small', href: '#/roles' }, '角色库')
        ),
        h('div', { class: 'panel-body' }, editor)
      )
    ));
    return page;
  }

  TC.views = TC.views || {};
  TC.views.roles = { render };
})();
