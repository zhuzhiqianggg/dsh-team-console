/* team members profile editor (moved; deps injected). */
(function(){
  const TC=(window.TC=window.TC||{}); TC.views=TC.views||{}; TC.views.team=TC.views.team||{};
  TC.views.team.members={create(ctx){
    const { M, U, A, F, h } = ctx;
  function profileForm(app, team, member) {
    const snapshot = app.snapshot();
    const roleFallback = M.findRole(snapshot, member.roleId) || {};
    const profile = member.profile || {
      prompt: roleFallback.prompt || '',
      model: { provider: roleFallback.provider || M.ROUTE_DEFAULT.provider, model: roleFallback.model || M.ROUTE_DEFAULT.model, reasoningEffort: roleFallback.reasoningEffort || 'high', fast: !!roleFallback.fast },
      tools: roleFallback.tools || [],
      skills: roleFallback.skills || [],
      persona: roleFallback.persona || {},
      fromRole: true
    };
    const model = profile.model || { provider: M.ROUTE_DEFAULT.provider, model: M.ROUTE_DEFAULT.model, reasoningEffort: 'high', fast: false };
    const persona = profile.persona || {};
    const profileTools = Array.isArray(profile.tools) ? profile.tools : (profile.tools && Array.isArray(profile.tools.allow) ? profile.tools.allow : []);
    const form = h('div', { class: 'stack member-profile' }, h('p', { class: 'small faint' }, '成员自带配置；团队模板只用于初始填充。'), profile.fromRole ? h('div', { class: 'notice notice-info' }, '当前配置来自模板（只读回退）；保存后固化为成员自己的 profile。') : null);
    const name = U.input({ value: member.displayName || '', maxlength: '32' });
    const enabled = h('input', { type: 'checkbox', checked: member.enabled !== false });
    const modelSelect = U.select({}, A.defaultRouteOptions(model));
    const entry = M.findModel(model.provider, model.model);
    const effort = U.select({}, A.effortOptions(entry, model.reasoningEffort || 'high'));
    const prompt = U.textarea({ rows: '10', value: profile.prompt || '', style: { fontFamily: 'var(--mono)', fontSize: '12.5px' } });
    const promptCount = h('span', { class: 'field-hint' }, (profile.prompt || '').length + ' 字符');
    prompt.addEventListener('input', () => { promptCount.textContent = prompt.value.length + ' 字符'; });
    const toolsGrid = h('div', { class: 'checkbox-grid' });
    const toolBoxes = {};
    F.TOOLS.filter(t => !t.required).forEach(tool => {
      const box = h('input', { type: 'checkbox', value: tool.name, checked: profileTools.includes(tool.name) });
      toolBoxes[tool.name] = box;
      toolsGrid.appendChild(h('label', { class: 'check-item' }, box, h('span', null, tool.name, h('span', { class: 'check-desc' }, tool.desc || ''))));
    });
    const skillGrid = h('div', { class: 'checkbox-grid' });
    const skillBoxes = {};
    const addSkill = name => {
      if (skillBoxes[name]) return;
      const box = h('input', { type: 'checkbox', value: name, checked: (profile.skills || []).includes(name) });
      skillBoxes[name] = box;
      skillGrid.appendChild(h('label', { class: 'check-item' }, box, h('span', null, name, h('span', { class: 'check-desc' }, '来自团队模板/技能目录'))));
    };
    ((profile.skills || []).length ? profile.skills : F.SKILLS.map(s => s.name)).forEach(addSkill);
    // 与角色页一致：技能来自真实目录（DSH/插件/自定义），而不是静态 fixture
    if (app.host.optional) {
      Promise.resolve(app.host.optional('roles.skills.catalog', {})).then(res => {
        const items = (res && (res.items || res.skills)) || [];
        items.forEach(skill => addSkill(skill.id || skill.name));
      }).catch(() => { /* 目录不可用就保留 fixture 列表 */ });
    }
    const personaSelects = {
      tone: U.select({ value: persona.tone || '严谨' }, ['严谨', '直接', '温和', '简洁'].map(v => ({ value: v, label: v }))),
      risk: U.select({ value: persona.risk || '平衡' }, ['保守', '平衡', '激进'].map(v => ({ value: v, label: v }))),
      autonomy: U.select({ value: persona.autonomy || '中' }, ['低', '中', '高'].map(v => ({ value: v, label: v }))),
      verification: U.select({ value: persona.verification || '中' }, ['强', '中', '弱'].map(v => ({ value: v, label: v }))),
      collaboration: U.select({ value: persona.collaboration || '协作' }, ['独立', '协作', '主导'].map(v => ({ value: v, label: v })))
    };
    const outputFormat = U.input({ value: persona.outputFormat || '', maxlength: '200', placeholder: '例如：先结论后证据' });
    const summary = h('span', { class: 'small faint' });
    const refreshSummary = () => {
      summary.textContent = [personaSelects.tone.value, personaSelects.risk.value, personaSelects.verification.value + '验证', personaSelects.collaboration.value].join(' · ') +
        ' · ' + Object.values(toolBoxes).filter(b => b.checked).length + ' 工具 · ' + Object.values(skillBoxes).filter(b => b.checked).length + ' 技能';
    };
    Object.values(personaSelects).forEach(sel => sel.addEventListener('change', refreshSummary));
    toolsGrid.addEventListener('change', refreshSummary);
    skillGrid.addEventListener('change', refreshSummary);
    refreshSummary();

    const panels = { basic: h('div', { class: 'stack' }), prompt: h('div', { class: 'stack' }), tools: h('div', { class: 'stack' }), skills: h('div', { class: 'stack' }), persona: h('div', { class: 'stack' }) };
    const show = id => Object.entries(panels).forEach(([k, node]) => { node.style.display = k === id ? '' : 'none'; });
    const tabBar = U.tabs({ label: '成员配置页签', active: app.ui.memberTab || 'basic', onChange: id => { app.ui.memberTab = id; show(id); }, items: [
      { id: 'basic', label: '基本' }, { id: 'prompt', label: '提示词' }, { id: 'tools', label: '工具' }, { id: 'skills', label: '技能' }, { id: 'persona', label: '人格' }
    ] });

    panels.basic.appendChild(h('div', { class: 'form-grid' }, U.field({ label: '成员名', required: true, control: name }), U.field({ label: '启用', control: h('label', { class: 'switch' }, enabled, h('span', null, '参与项目执行')) })));
    panels.basic.appendChild(h('div', { class: 'form-grid' }, U.field({ label: '首选模型', control: modelSelect }), U.field({ label: '思考强度', control: effort })));
    panels.prompt.appendChild(U.field({ label: '成员提示词', control: prompt, hint: '保存后直接作为该成员的 systemPrompt 基础。' }));
    panels.prompt.appendChild(promptCount);
    panels.tools.appendChild(toolsGrid);
    panels.skills.appendChild(skillGrid);
    const skillSearch = U.input({ placeholder: '搜索后回车添加技能名…', onKeydown: e => { if (e.key === 'Enter' && e.target.value.trim()) { addSkill(e.target.value.trim()); e.target.value = ''; } } });
    panels.skills.insertBefore(skillSearch, panels.skills.firstChild);
    panels.persona.appendChild(h('div', { class: 'form-grid' },
      U.field({ label: '沟通风格', control: personaSelects.tone }), U.field({ label: '风险偏好', control: personaSelects.risk }),
      U.field({ label: '自主度', control: personaSelects.autonomy }), U.field({ label: '验证强度', control: personaSelects.verification }),
      U.field({ label: '协作方式', control: personaSelects.collaboration })));
    panels.persona.appendChild(U.field({ label: '输出格式（≤200 字）', control: outputFormat }));

    const templates = (snapshot.roles || []).filter(r => r && r.displayName);
    const templateSelect = U.select({}, [{ value: '', label: '选择团队模板…' }].concat(templates.map(r => ({ value: r.id, label: r.displayName + ' · ' + (r.roleName || '') }))));
    const fillBtn = U.btn('从模板填充', { size: 'sm', onClick: () => {
      const role = templates.find(r => r.id === templateSelect.value);
      if (!role) return;
      if (prompt.value.trim() && !confirm('用模板覆盖当前提示词？')) return;
      prompt.value = role.prompt || '';
      promptCount.textContent = prompt.value.length + ' 字符';
      modelSelect.value = (role.provider || M.ROUTE_DEFAULT.provider) + '::' + (role.model || M.ROUTE_DEFAULT.model);
      (role.tools || []).forEach(name => { if (toolBoxes[name]) toolBoxes[name].checked = true; });
      (role.skills || []).forEach(addSkill);
      (role.skills || []).forEach(name => { if (skillBoxes[name]) skillBoxes[name].checked = true; });
      if (role.persona) Object.entries(personaSelects).forEach(([key, sel]) => { if (role.persona[key]) sel.value = role.persona[key]; });
      if (role.persona && role.persona.outputFormat) outputFormat.value = role.persona.outputFormat;
      refreshSummary(); U.toast('已从模板填充，可继续修改', { tone: 'ok' });
    } });
    const save = U.btn('保存成员', { kind: 'primary', onClick: async () => {
      if (!name.value.trim()) { U.toast('成员名必填', { tone: 'warn' }); return; }
      if (!prompt.value.trim()) { U.toast('提示词必填；可从模板填充', { tone: 'warn' }); return; }
      const parts = modelSelect.value.split('::');
      const profile = {
        prompt: prompt.value,
        model: { provider: parts[0], model: parts[1], reasoningEffort: effort.value, fast: !!(M.findModel(parts[0], parts[1]) || {}).fast && false },
        tools: Object.values(toolBoxes).filter(b => b.checked).map(b => b.value),
        skills: Object.values(skillBoxes).filter(b => b.checked).map(b => b.value),
        persona: { tone: personaSelects.tone.value, risk: personaSelects.risk.value, autonomy: personaSelects.autonomy.value, verification: personaSelects.verification.value, collaboration: personaSelects.collaboration.value, outputFormat: outputFormat.value.trim() },
        writeScopes: []
      };
      const next = { id: member.id, displayName: name.value.trim(), enabled: enabled.checked, profile };
      try {
        if (window.__TC_REMOTE__) await app.host.members.upsert({ teamId: team.id, member: next, expectedRevision: team.revision });
        else await app.host.members.upsert(team.id, next, team.revision);
        U.toast('成员已保存', { tone: 'ok' }); app.render();
      } catch (e) { U.hostErrorToast(e); }
    } });
    save.setAttribute('data-profile-save', '1');
    form.appendChild(h('div', { class: 'row', style: { flexWrap: 'wrap' } }, h('b', null, member.displayName || '新成员'), h('span', { class: 'spacer' }), templateSelect, fillBtn, save));
    form.appendChild(summary);
    form.appendChild(tabBar);
    Object.values(panels).forEach(node => form.appendChild(node));
    show(app.ui.memberTab || 'basic');
    return form;
  }
    return { profileForm };
  }};
})();
