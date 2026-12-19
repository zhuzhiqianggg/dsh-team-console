/* 团队控制台 · phase-1 原型 —— 共享动作（对话框、启动向导、导入导出）
 * 每个写操作只调用 host 适配器（将来换成 Host service），不直接碰 localStorage。
 */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});
  const M = TC.model;
  const U = TC.ui;
  const F = TC.fixtures;
  const h = U.h;

  function refresh(app) { app.render(); }
  function nav(app, path) { app.navigate(path); }
  function teamPath(teamId, tab) { return '#/teams/' + encodeURIComponent(teamId) + (tab ? '/' + tab : ''); }
  function rolePath(roleId) { return '#/roles' + (roleId ? '/' + encodeURIComponent(roleId) : ''); }

  function fail(error) { U.hostErrorToast(error); }

  function safe(fn) {
    return async function () {
      try { return await fn.apply(null, arguments); }
      catch (err) { fail(err); }
    };
  }

  function defaultRouteOptions(current) {
    return F.MODELS.map(m => ({
      value: m.provider + '::' + m.model,
      label: m.label + '（' + m.provider + '/' + m.model + '）',
      selected: current && current.provider === m.provider && current.model === m.model
    }));
  }
  function readRouteFromSelect(value, fallbackEffort) {
    const parts = String(value || '').split('::');
    const entry = M.findModel(parts[0], parts[1]);
    if (!entry) return null;
    const effort = entry.efforts.includes(fallbackEffort) ? fallbackEffort : entry.efforts[0];
    return { provider: entry.provider, model: entry.model, reasoningEffort: effort, fast: false };
  }
  function effortOptions(entry, current) {
    const efforts = entry ? entry.efforts : ['low', 'medium', 'high'];
    return efforts.map(e => ({ value: e, label: e, selected: e === current }));
  }

  // ---------------------------------------------------------------- 团队
  function createTeamDialog(app, presets) {
    const p = presets || {};
    const snapshot = app.snapshot();
    const nameInput = U.input({ placeholder: '例如：量化系统重构', value: p.displayName || '', maxlength: '64' });
    const descInput = U.input({ placeholder: '一句话说明这个团队做什么', value: p.description || '' });
    const goalInput = U.textarea({ rows: '3', placeholder: '这个团队要达成的目标（可选）', value: p.goal || '' });
    const tagsInput = U.input({ placeholder: 'quant, refactor（逗号分隔，可选）', value: (p.tags || []).join(', ') });
    const workspaceInput = U.input({ placeholder: 'D:\\Projects', value: p.projectHint || snapshot.project.path });
    const templateSelect = U.select({ value: p.templateId || 'blank' }, F.TEAM_TEMPLATES.map(t => ({
      value: t.id, label: t.name + ' · ' + t.desc, selected: (p.templateId || 'blank') === t.id
    })));
    const maxInput = U.input({ type: 'number', min: '1', max: String(M.LIMITS.maxMembers), value: String(p.maxMembers || 8) });
    const approval = h('input', { type: 'checkbox', checked: p.requireApproval !== false });
    const modelSelect = U.select({}, defaultRouteOptions(p.model || M.ROUTE_DEFAULT));

    const presetRoleIds = Array.isArray(p.memberRoleIds) ? p.memberRoleIds.slice() : null;
    const selectedPresetRoleIds = new Set(presetRoleIds || []);
    let memberSection = null;
    if (presetRoleIds) {
      const roleGrid = h('div', { class: 'checkbox-grid' });
      const memberSummary = h('span', { class: 'field-hint' });
      const syncSummary = () => {
        memberSummary.textContent = '将创建 ' + selectedPresetRoleIds.size + ' 个成员' +
          (selectedPresetRoleIds.size ? '' : '（不选成员 = 0 成员空团队，合法）');
      };
      M.roleOptions(snapshot).forEach(role => {
        const box = h('input', { type: 'checkbox', value: role.id, checked: selectedPresetRoleIds.has(role.id) });
        box.addEventListener('change', () => {
          if (box.checked) selectedPresetRoleIds.add(role.id);
          else selectedPresetRoleIds.delete(role.id);
          syncSummary();
        });
        roleGrid.appendChild(h('label', { class: 'check-item' }, box,
          h('span', null, role.displayName, h('span', { class: 'check-desc' }, role.roleName + (role.enabled ? '' : ' · 已停用')))));
      });
      memberSection = h('fieldset', { class: 'tool-group' },
        h('legend', null, '成员预设（可增删）'),
        roleGrid,
        h('div', { class: 'row small' }, memberSummary),
        h('p', { class: 'field-hint' }, '来自一句话解析的预设成员；与所选模板成员按 roleId 去重合并。取消全部勾选可创建 0 成员团队。')
      );
      syncSummary();
    }

    const content = h('div', { class: 'stack' },
      h('div', { class: 'form-grid' },
        U.field({ label: '团队名', required: true, control: nameInput, hint: '可随时改名；机器 id 创建后不变' }),
        U.field({ label: '模板', control: templateSelect, hint: '按真实 roleId 预置成员；空白模板不预置' })
      ),
      U.field({ label: '描述', control: descInput }),
      U.field({ label: '目标', control: goalInput }),
      h('div', { class: 'form-grid' },
        U.field({ label: '标签', control: tagsInput, hint: '用于列表筛选，最多 16 个' }),
        U.field({ label: '项目提示', control: workspaceInput, hint: '仅提示；真正的项目根目录在拉起时选择并写入 Run' })
      ),
      h('div', { class: 'form-grid' },
        U.field({ label: '成员上限', control: maxInput, hint: '1–32，默认 8' }),
        U.field({ label: '默认模型', control: modelSelect })
      ),
      memberSection,
      h('label', { class: 'check-row' }, approval, h('span', null, '要求先审后跑（拉起时创建 staged 运行，需批准后才启动）'))
    );

    const dlg = U.dialog({
      title: '新建团队',
      subtitle: '团队定义可跨项目复用；id 自动生成，displayName 可改。',
      size: 'wide',
      content: content,
      actions: [
        { label: '取消' },
        {
          label: '创建团队',
          kind: 'primary',
          action: 'teams.create',
          onClick: async (c) => {
            c.setBusy(true);
            try {
              const template = F.TEAM_TEMPLATES.find(t => t.id === templateSelect.value);
              const route = readRouteFromSelect(modelSelect.value, 'high');
              const memberRoleIds = presetRoleIds ? Array.from(selectedPresetRoleIds) : [];
              const memberNames = {};
              memberRoleIds.forEach(id => {
                const presetRole = M.findRole(snapshot, id);
                memberNames[id] = presetRole ? presetRole.roleName : id;
              });
              const team = await app.host.teams.create({
                displayName: nameInput.value,
                description: descInput.value,
                goal: goalInput.value,
                tags: tagsInput.value.split(/[,，]/).map(s => s.trim()).filter(Boolean),
                templateId: templateSelect.value,
                memberRoleIds: memberRoleIds,
                memberNames: memberNames,
                defaults: {
                  model: route,
                  projectHint: workspaceInput.value.trim(),
                  maxMembers: Number(maxInput.value) || 8,
                  requireApproval: approval.checked,
                  reviewPolicy: M.defaultReviewPolicy()
                }
              });
              const memberNote = team.members.length ? '，预置 ' + team.members.length + ' 个成员' : '（0 成员，可稍后添加）';
              U.toast('已创建团队「' + team.displayName + '」' + memberNote + (p.thenLaunch ? '，正在打开启动向导' : ''), { tone: 'ok' });
              if (p.thenLaunch) {
                nav(app, teamPath(team.id, 'runs'));
                setTimeout(() => {
                  const fresh = M.findTeam(app.snapshot(), team.id);
                  if (fresh) launchWizard(app, fresh);
                }, 220);
              } else {
                nav(app, teamPath(team.id, 'members'));
              }
              return true;
            } catch (err) {
              c.setError(err.message || String(err));
              c.setBusy(false);
              return false;
            }
          }
        }
      ]
    });
    nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); dlg.foot.querySelector('.btn-primary').click(); } });
    setTimeout(() => nameInput.focus(), 40);
  }

  async function renameTeam(app, team) {
    const value = await U.promptText({
      title: '重命名团队',
      label: '新团队名',
      value: team.displayName,
      description: '只改 displayName；团队 id、成员、角色引用与运行记录都不变。',
      action: 'teams.update',
      validate: v => M.validateTeamName(v, app.snapshot().teams, team.id)
    });
    if (!value) return;
    try {
      await app.host.teams.update(team.id, { displayName: value }, team.revision);
      U.toast('团队已重命名为「' + value + '」', { tone: 'ok' });
      refresh(app);
    } catch (err) { fail(err); }
  }

  async function duplicateTeam(app, team) {
    const value = await U.promptText({
      title: '复制团队',
      label: '新团队名',
      value: team.displayName + '（副本）',
      description: '复制成员配置与设置，生成新的团队 id 与成员 id（02 §11#6）。运行记录不复制。',
      action: 'teams.create',
      validate: v => M.validateTeamName(v, app.snapshot().teams, null)
    });
    if (!value) return;
    try {
      const copy = await app.host.teams.duplicate(team.id, { displayName: value });
      U.toast('已复制为「' + copy.displayName + '」', { tone: 'ok' });
      nav(app, teamPath(copy.id, 'members'));
    } catch (err) { fail(err); }
  }

  async function archiveTeam(app, team) {
    const ok = await U.confirmDialog({
      title: '归档团队',
      message: '归档是软删除：团队会从默认列表消失，运行记录保留，可随时恢复。归档后可在团队菜单里继续「删除（清理归档）」。',
      impact: ['团队成员：' + team.members.length + ' 人', '归档后不可拉起，需先恢复', '删除（物理清理）只对已归档团队开放'],
      action: 'teams.archive',
      confirmLabel: '归档'
    });
    if (!ok) return;
    try {
      await app.host.teams.archive(team.id, team.revision);
      U.toast('团队已归档', { tone: 'ok' });
      refresh(app);
    } catch (err) { fail(err); }
  }

  async function unarchiveTeam(app, team) {
    try {
      await app.host.teams.unarchive(team.id, team.revision);
      U.toast('团队已恢复为启用', { tone: 'ok' });
      refresh(app);
    } catch (err) { fail(err); }
  }

  async function removeTeam(app, team) {
    if (team.state !== 'archived') {
      U.toast('只允许删除已归档团队：请先归档，再清理。', { tone: 'warn' });
      return;
    }
    const ok = await U.confirmDialog({
      title: '删除团队（清理归档）',
      message: '将从本地 store 中永久删除该团队定义及其全部运行记录，无法恢复。',
      impact: ['成员编制：' + team.members.length + ' 行', '运行记录将一并删除', '角色库不受影响'],
      checkboxLabel: '我了解此操作不可恢复',
      action: 'teams.remove',
      confirmLabel: '永久删除',
      danger: true
    });
    if (!ok) return;
    try {
      await app.host.teams.remove(team.id, team.revision);
      U.toast('团队已删除', { tone: 'ok' });
      nav(app, '#/teams');
    } catch (err) { fail(err); }
  }

  // ---------------------------------------------------------------- 拉起
  function preflightList(team, snapshot) {
    const pre = M.preflight(team, snapshot);
    const rows = pre.errors.map(e => h('div', { class: 'issue issue-error' }, h('div', { class: 'issue-body' }, h('strong', null, e.title), h('p', null, e.detail))));
    pre.warnings.forEach(w => rows.push(h('div', { class: 'issue issue-warn' }, h('div', { class: 'issue-body' }, h('strong', null, w.title), h('p', null, w.detail)))));
    if (!pre.errors.length && !pre.warnings.length) {
      rows.push(h('div', { class: 'issue issue-ok' }, h('div', { class: 'issue-body' }, h('strong', null, '预检通过'), h('p', null, '成员、角色、工具白名单均可启动（模拟预检）。'))));
    }
    return { pre: pre, el: h('div', { class: 'issue-list' }, rows) };
  }

  function launchWizard(app, team, projectRoot) {
    const snapshot = app.snapshot();
    const initialPath = projectRoot || team.defaults.projectHint || snapshot.project.path;
    const pathInput = U.input({ value: initialPath, placeholder: 'D:\\Projects\\quant', spellcheck: 'false' });
    const keyPreview = h('code', { class: 'mono' }, M.projectKeyForPath(initialPath) || '—');
    const pre = preflightList(team, snapshot);
    const existingBox = h('div');
    const modeNote = h('p', { class: 'small muted' },
      team.defaults.requireApproval
        ? '该团队要求先审后跑：创建后会得到 staged 运行，需要在运行页点「批准并启动」。'
        : '该团队未要求审批：创建运行后会立即进入模拟启动流程。'
    );
    let dlg = null;
    function findUnfinishedRun(path) {
      const key = M.projectKeyForPath(path);
      if (!key) return null;
      const run = M.latestRunForTeam(app.snapshot(), team.id, key);
      return run && ['staged', 'running', 'paused', 'partial'].includes(run.state) ? run : null;
    }
    function updatePreview() {
      const key = M.projectKeyForPath(pathInput.value);
      keyPreview.textContent = key || '（路径无效）';
      const validPath = M.isAbsoluteWorkspacePath(pathInput.value);
      pathInput.classList.toggle('input-error', !validPath);
      const existing = findUnfinishedRun(pathInput.value);
      existingBox.textContent = '';
      if (existing) {
        existingBox.appendChild(h('div', { class: 'callout callout-danger' },
          h('strong', null, '该项目已有未结束的运行：' + existing.runId + '（' + M.RUN_STATE_META[existing.state].label + '）'),
          h('p', { class: 'small' }, '请先在「运行」页批准 / 恢复 / 结束它，或换一个项目根目录。一个团队在同一 projectKey 下同时只保留一条未结束运行。')
        ));
      }
      if (dlg) {
        const button = dlg.foot.querySelector('.btn-primary');
        if (button) button.disabled = pre.pre.errors.length > 0 || !validPath || !!existing;
      }
    }
    pathInput.addEventListener('input', updatePreview);
    const content = h('div', { class: 'stack' },
      U.field({ label: '项目根目录（Run 的作用域）', control: pathInput, hint: '绝对路径；运行记录按 projectKey 隔离，不影响团队定义。' }),
      h('div', { class: 'row small' }, h('span', { class: 'muted' }, 'projectKey：'), keyPreview),
      h('div', { class: 'panel-note' }, h('strong', null, '预检'), pre.el),
      existingBox,
      modeNote,
      h('p', { class: 'callout callout-accent small' },
        h('strong', null, '模拟说明：'),
        '原型不会调用 subagents.startActivation，也不会创建真实会话；只写入 Run 记录并模拟成员状态与角色快照。'
      )
    );
    dlg = U.dialog({
      title: '拉起团队 · ' + team.displayName,
      subtitle: '创建一次 Run（state=staged），项目路径冻结进运行记录。',
      size: 'wide',
      content: content,
      actions: [
        { label: '取消' },
        {
          label: '创建运行',
          kind: 'primary',
          action: 'runs.launch',
          disabled: pre.pre.errors.length > 0 || !M.isAbsoluteWorkspacePath(initialPath),
          onClick: async (c) => {
            c.setBusy(true);
            try {
              const run = await app.host.runs.launch(team.id, pathInput.value);
              U.toast('运行 ' + (run.runId || '—') + ' · ' + (run.state || 'staged') + '；成员 ' + ((run.members || []).length) + ' 人' + (run.runId ? '' : '（等待 Host 返回）'), { tone: 'ok' });
              nav(app, teamPath(team.id, 'runs'));
              if (!team.defaults.requireApproval) {
                setTimeout(() => {
                  const fresh = M.findRun(app.snapshot(), run.runId);
                  if (fresh && fresh.state === 'staged') approveRun(app, fresh, { auto: true });
                }, 180);
              }
              return true;
            } catch (err) {
              c.setError(err.message || String(err));
              c.setBusy(false);
              return false;
            }
          }
        }
      ]
    });
    pathInput.addEventListener('input', () => {
      updatePreview();
    });
    updatePreview();
    setTimeout(() => { pathInput.focus(); pathInput.setSelectionRange(pathInput.value.length, pathInput.value.length); }, 40);
  }

  function renderProgressInto(container, progress) {
    container.textContent = '';
    container.appendChild(h('div', { class: 'progress-label' }, h('span', null, '启动进度'), h('span', null, Math.round(progress.percent) + '%')));
    container.appendChild(h('div', {
      class: 'progress progress-lg', role: 'progressbar',
      'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(progress.percent)), 'aria-label': '启动进度'
    }, h('span', { style: { width: progress.percent + '%' } })));
    const steps = h('ul', { class: 'steps' });
    (progress.steps || []).forEach(step => {
      steps.appendChild(h('li', { class: 'step', 'data-status': step.status },
        h('span', { class: 'step-dot', 'aria-hidden': 'true' }, step.status === 'done' ? '✓' : (step.status === 'failed' ? '!' : '')),
        h('span', null, step.label)
      ));
    });
    container.appendChild(steps);
    if (progress.logs && progress.logs.length) {
      const logs = h('div', { class: 'logs', role: 'log', 'aria-live': 'polite' });
      progress.logs.slice(-12).forEach(line => logs.appendChild(h('div', { class: 'log-line ' + (line.level || '') },
            h('time', null, U.fmtClock(line.at)),
        h('span', null, line.text)
      )));
      container.appendChild(logs);
    }
  }

  async function approveRun(app, run, opts) {
    const team = M.findTeam(app.snapshot(), run.teamId);
    const body = h('div', { class: 'stack' });
    body.appendChild(h('p', { class: 'small muted' }, '为 ' + (team ? team.displayName : run.teamId) + ' 的 ' + run.members.length + ' 个成员创建会话、冻结角色快照并注入提示词与工具限制。'));
    const progressHost = h('div', { class: 'run-panel' });
    body.appendChild(progressHost);
    renderProgressInto(progressHost, { percent: 0, steps: [], logs: [] });
    const dlg = U.dialog({
      title: '批准并启动',
        subtitle: 'Run ' + run.runId + ' · ' + (run.projectKey || run.projectKey),
      size: 'wide',
      content: body,
      closable: false,
      actions: [{ label: '后台运行并关闭', onClick(c) { c.close(); } }]
    });
    try {
      const updated = await app.host.runs.approve(run.runId, {
        onProgress: p => renderProgressInto(progressHost, p)
      });
      dlg.close();
      const sessions = (updated.members || []).filter(m => m.sessionId);
      U.toast((updated.state === 'running' ? '团队已启动' : '启动完成，但有成员异常：' + updated.state) +
        (sessions.length ? ' · sessionId ' + sessions.map(m => m.sessionId).join(', ') : ' · 等待 Host 返回 sessionId'), { tone: updated.state === 'running' ? 'ok' : 'warn' });
      refresh(app);
    } catch (err) {
      dlg.close();
      fail(err);
      refresh(app);
    }
  }

  async function pauseRun(app, run) {
    try { await app.host.runs.pause(run.runId); U.toast('运行已暂停', { tone: 'ok' }); refresh(app); }
    catch (err) { fail(err); }
  }
  async function resumeRun(app, run) {
    try { await app.host.runs.resume(run.runId); U.toast('运行已恢复', { tone: 'ok' }); refresh(app); }
    catch (err) { fail(err); }
  }
  async function abortRun(app, run) {
    const ok = await U.confirmDialog({
      title: '结束运行',
      message: '将把 Run 置为 aborted，成员状态清零。原型不会真的中断会话。',
      action: 'runs.abort',
      confirmLabel: '结束运行',
      danger: true
    });
    if (!ok) return;
    try { await app.host.runs.abort(run.runId); U.toast('运行已结束', { tone: 'ok' }); refresh(app); }
    catch (err) { fail(err); }
  }

  // ---------------------------------------------------------------- 成员
  function addMemberDialog(app, team) {
    const roles = M.roleOptions(app.snapshot());
    if (!roles.length) {
      U.toast('角色库为空，请先在角色库新建角色', { tone: 'warn' });
      return;
    }
    const nameInput = U.input({ placeholder: '例如：reviewer', maxlength: '32' });
    const roleSelect = U.select({}, roles.map(r => ({ value: r.id, label: r.displayName + '（' + r.roleName + '）' + (r.enabled ? '' : ' · 已停用') })));
    const enabled = h('input', { type: 'checkbox', checked: true });
    if (team.members.length >= team.defaults.maxMembers) {
      U.toast('团队已达成员上限（' + team.defaults.maxMembers + '），请先在设置中调高', { tone: 'warn' });
      return;
    }
    const content = h('div', { class: 'stack' },
      h('div', { class: 'form-grid' },
        U.field({ label: '成员名', required: true, control: nameInput, hint: '团队内唯一（忽略大小写）；之后可改名' }),
        U.field({ label: '角色', required: true, control: roleSelect, hint: '角色决定提示词 / 模型 / 工具 / 技能' })
      ),
      h('label', { class: 'check-row' }, enabled, h('span', null, '立即启用（停用成员不参与拉起）'))
    );
    const dlg = U.dialog({
      title: '添加成员',
      subtitle: '成员 id 自动生成；roleName 会随角色写入快照。',
      size: 'normal',
      content: content,
      actions: [
        { label: '取消' },
        {
          label: '添加',
          kind: 'primary',
          action: 'members.upsert',
          onClick: async (c) => {
            c.setBusy(true);
            try {
              await app.host.members.upsert(team.id, {
                displayName: nameInput.value,
                roleId: roleSelect.value,
                enabled: enabled.checked,
                overrides: M.defaultMemberOverrides()
              }, team.revision);
              U.toast('已添加成员', { tone: 'ok' });
              refresh(app);
              return true;
            } catch (err) {
              c.setError(err.message || String(err));
              c.setBusy(false);
              return false;
            }
          }
        }
      ]
    });
    setTimeout(() => nameInput.focus(), 40);
  }

  async function renameMember(app, team, member) {
    const value = await U.promptText({
      title: '重命名成员',
      label: '新成员名',
      value: member.displayName,
      description: '只改 displayName；memberId 与会话 / 历史归属不变。',
      validate: v => M.validateMemberName(v, team, member.id)
    });
    if (!value) return;
    try {
      await app.host.members.rename(team.id, member.id, value);
      U.toast('成员已重命名为「' + value + '」', { tone: 'ok' });
      refresh(app);
    } catch (err) { fail(err); }
  }

  async function toggleMember(app, team, member) {
    try {
      await app.host.members.setEnabled(team.id, member.id, !member.enabled);
      U.toast(member.enabled ? '成员已停用（保留编制与历史）' : '成员已启用', { tone: 'ok' });
      refresh(app);
    } catch (err) { fail(err); }
  }

  async function removeMember(app, team, member) {
    const ok = await U.confirmDialog({
      title: '移除成员',
      message: '将从团队编制中移除「' + member.displayName + '」。历史运行记录保留，但新运行不再包含该成员。',
      impact: ['memberId：' + member.id, '角色：' + member.roleName, '真实实现会先回收未完成任务并 interrupt 会话（原型仅移除编制）'],
      confirmLabel: '移除',
      danger: true
    });
    if (!ok) return;
    try {
      await app.host.members.remove(team.id, member.id);
      U.toast('成员已移除', { tone: 'ok' });
      refresh(app);
    } catch (err) { fail(err); }
  }

  // ---------------------------------------------------------------- 角色
  async function deleteRole(app, role) {
    const usage = M.roleUsage(app.snapshot(), role.id);
    const usageCount = usage.reduce((n, x) => n + x.members.length, 0);
    const options = {
      title: '删除角色',
      message: '删除角色不会删除已运行成员的角色快照，但引用它的成员会变成「角色缺失」。成员角色不可变，需移除成员后按新角色重新添加。',
      impact: [
        '使用中的成员：' + usageCount + ' 个',
        ...usage.map(x => '· ' + x.team.displayName + '：' + x.members.map(m => m.displayName).join('、'))
      ],
      action: 'roles.delete',
      confirmLabel: '删除角色',
      danger: true
    };
    if (usageCount > 0) options.checkboxLabel = '我了解这些成员需要移除后重新添加';
    const ok = await U.confirmDialog(options);
    if (!ok) return;
    try {
      await app.host.roles.delete(role.id, role.revision);
      U.toast('角色已删除', { tone: 'ok' });
      nav(app, '#/roles');
    } catch (err) { fail(err); }
  }

  async function duplicateRole(app, role) {
    try {
      const copy = await app.host.roles.duplicate(role.id);
      U.toast('已复制为「' + copy.displayName + '」', { tone: 'ok' });
      nav(app, rolePath(copy.id));
    } catch (err) { fail(err); }
  }

  function assignRoleDialog(app, role) {
    const snapshot = app.snapshot();
    const options = snapshot.teams
      .filter(team => team.state === 'active' && team.members.length < team.defaults.maxMembers)
      .map(team => ({ value: team.id, label: team.displayName + '（' + team.members.length + '/' + team.defaults.maxMembers + ' 成员）' }));
    if (!options.length) {
      U.toast('没有可添加成员的启用团队（或都已满员）', { tone: 'warn' });
      return;
    }
    const targetSelect = U.select({}, options);
    const nameInput = U.input({ value: role.roleName.replace(/-engineer$|-reviewer$|-researcher$/, ''), maxlength: '32' });
    const content = h('div', { class: 'stack' },
      h('p', { class: 'small muted' }, '成员的角色绑定创建后不可变，所以这里用「新增成员」的方式绑定角色「' + role.displayName + '」。'),
      U.field({ label: '目标团队', control: targetSelect }),
      U.field({ label: '成员名', control: nameInput, hint: '团队内唯一（忽略大小写）；之后可改名' })
    );
    U.dialog({
      title: '用角色添加成员',
      size: 'normal',
      content: content,
      actions: [
        { label: '取消' },
        {
          label: '绑定',
          kind: 'primary',
          action: 'members.upsert',
          onClick: async (c) => {
            const team = M.findTeam(app.snapshot(), targetSelect.value);
            if (!team) { c.setError('目标团队不存在'); return false; }
            c.setBusy(true);
            try {
              await app.host.members.upsert(team.id, {
                displayName: nameInput.value,
                roleId: role.id,
                enabled: true,
                overrides: M.defaultMemberOverrides()
              }, team.revision);
              U.toast('已在「' + team.displayName + '」中新增成员 ' + nameInput.value.trim(), { tone: 'ok' });
              nav(app, teamPath(team.id, 'members'));
              return true;
            } catch (err) {
              c.setError(err.message || String(err));
              c.setBusy(false);
              return false;
            }
          }
        }
      ]
    });
  }

  // ---------------------------------------------------------------- 导入 / 导出
  function isRemote() {
    return typeof window !== 'undefined' && window.__TC_REMOTE__ === true;
  }

  async function exportData(app) {
    // remote：走 Host data.export（真实快照）；local：原型 localStorage
    const json = isRemote()
      ? JSON.stringify(await app.host.data.export(), null, 2)
      : app.host.data.exportJSON();
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
    U.download('team-console-snapshot-' + stamp + '.json', json);
    U.toast('已导出 ConsoleSnapshot JSON', { tone: 'ok' });
  }

  function importDialog(app) {
    const textarea = U.textarea({ rows: '8', placeholder: '{ "schemaVersion": 1, "teams": [...], "roles": [...], "runs": [...] }', spellcheck: 'false', style: { fontFamily: 'var(--mono)', fontSize: '12px' } });
    const fileInput = h('input', { type: 'file', accept: 'application/json,.json', class: 'sr-only' });
    const fileLabel = h('span', { class: 'small muted' }, '未选择文件');
    const modeRadios = h('div', { class: 'radio-line' },
      h('label', null, h('input', { type: 'radio', name: 'import-mode', value: 'replace', checked: true }), '覆盖当前数据'),
      h('label', null, h('input', { type: 'radio', name: 'import-mode', value: 'merge' }), '合并（按 id + updatedAt 取新）')
    );
    const preview = h('div', { class: 'stack' });
    function previewText(text) {
      preview.textContent = '';
      if (!text.trim()) return;
      let raw;
      try { raw = JSON.parse(text); }
      catch (err) { preview.appendChild(h('div', { class: 'callout callout-danger' }, h('strong', null, 'JSON 解析失败：'), err.message)); return; }
      const normalized = M.normalizeSnapshot(raw);
      const summary = h('div', { class: 'stat-row' },
        h('div', { class: 'stat' }, h('b', null, String((raw.teams || []).length)), h('span', null, '团队')),
        h('div', { class: 'stat' }, h('b', null, String((raw.roles || []).length)), h('span', null, '角色')),
        h('div', { class: 'stat' }, h('b', null, String((raw.runs || []).length)), h('span', null, '运行记录'))
      );
      preview.appendChild(summary);
      if (!normalized.ok) {
        preview.appendChild(h('div', { class: 'callout callout-danger' }, h('strong', null, '校验失败（' + normalized.errors.length + ' 处）')));
        const list = h('ul', { class: 'small' });
        normalized.errors.slice(0, 8).forEach(e => list.appendChild(h('li', null, h('code', null, e.path), ' — ' + e.message)));
        if (normalized.errors.length > 8) list.appendChild(h('li', null, '…还有 ' + (normalized.errors.length - 8) + ' 处'));
        preview.appendChild(list);
      } else {
        preview.appendChild(h('div', { class: 'callout callout-accent' }, h('strong', null, '校验通过'), ' 可导入。'));
      }
      (normalized.warnings || []).slice(0, 6).forEach(w => preview.appendChild(h('p', { class: 'small muted' }, '⚠ ' + w)));
    }
    textarea.addEventListener('input', () => previewText(textarea.value));
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      fileLabel.textContent = file.name + '（' + Math.round(file.size / 1024) + ' KB）';
      try {
        const text = await TC.storage.readFile(file);
        textarea.value = text;
        previewText(text);
      } catch (err) { U.toast(err.message, { tone: 'error' }); }
    });
    const content = h('div', { class: 'stack' },
      h('div', { class: 'row' },
        U.btn('选择 JSON 文件', { icon: 'upload', onClick: () => fileInput.click() }),
        fileLabel,
        fileInput
      ),
      U.field({ label: '或粘贴 JSON', control: textarea, hint: '字段与 02-data-model.md 的 ConsoleSnapshot 一致（teams / roles / runs）。' }),
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, '导入方式'), modeRadios),
      preview
    );
    U.dialog({
      title: '导入 JSON',
      subtitle: '导入前会按 02 的校验规则检查；失败不会改动当前数据。',
      size: 'wide',
      content: content,
      actions: [
        { label: '取消' },
        {
          label: '导入',
          kind: 'primary',
          action: 'data.import',
          onClick: async (c) => {
            if (!textarea.value.trim()) { c.setError('请选择文件或粘贴 JSON'); return false; }
            const mode = (modeRadios.querySelector('input:checked') || {}).value || 'replace';
            c.setBusy(true);
            try {
              const summary = isRemote()
                ? await app.host.data.import({ payload: JSON.parse(textarea.value), mode: mode === 'merge' ? 'merge' : 'overwrite' })
                : await app.host.data.importJSON(textarea.value, mode);
              U.toast('导入完成：团队 +' + summary.teamsAdded + ' / 更新 ' + summary.teamsUpdated + '，角色 +' + summary.rolesAdded + ' / 更新 ' + summary.rolesUpdated, { tone: 'ok' });
              refresh(app);
              return true;
            } catch (err) {
              c.setError(err.message || String(err));
              c.setBusy(false);
              return false;
            }
          }
        }
      ]
    });
  }

  // ---------------------------------------------------------------- 示例数据 / 重置
  async function clearSample(app) {
    const stats = app.host.counts();
    const ok = await U.confirmDialog({
      title: '清空示例数据',
      message: '将删除所有标记为「示例」的团队及其运行记录；真实角色库（8 个 roles.json 角色）不受影响。',
      impact: ['示例团队：' + stats.sampleTeams + ' 个', '示例运行：' + stats.sampleRuns + ' 条', '删除后可在「数据与设置」重新载入示例'],
      action: 'data.clearSample',
      confirmLabel: '清空示例',
      danger: true
    });
    if (!ok) return;
    try {
      const result = await app.host.data.clearSample();
      U.toast('已清空 ' + result.teamsRemoved + ' 个示例团队、' + result.runsRemoved + ' 条运行记录', { tone: 'ok' });
      refresh(app);
    } catch (err) { fail(err); }
  }

  async function loadSample(app) {
    if (isRemote()) { U.toast('示例数据仅本地演示可用；Host 模式请用「导入 JSON」', { tone: 'warn' }); return; }
    try {
      const result = await app.host.data.loadSample();
      U.toast('已载入示例：团队 +' + result.teamsAdded + '，角色 +' + result.rolesAdded + '，运行 +' + result.runsAdded, { tone: 'ok' });
      refresh(app);
    } catch (err) { fail(err); }
  }

  async function resetAll(app) {
    if (isRemote()) { U.toast('Host 模式不支持一键重置；请用「导入 JSON」或「清空示例」', { tone: 'warn' }); return; }
    const ok = await U.confirmDialog({
      title: '重置全部数据',
      message: '删除全部团队、角色与运行记录，恢复到完全空白状态（空态演示）。此操作不可恢复。',
      impact: ['团队 / 角色 / 运行记录全部清空', '建议先导出 JSON 备份'],
      checkboxLabel: '我已导出备份，确认清空',
      action: 'data.reset',
      confirmLabel: '重置全部',
      danger: true
    });
    if (!ok) return;
    try {
      await app.host.data.resetAll();
      U.toast('已重置为空白数据', { tone: 'ok' });
      nav(app, '#/teams');
    } catch (err) { fail(err); }
  }

  // ---------------------------------------------------------------- 一句话拉起
  async function runCommand(app, parsed) {
    if (!parsed.ok) { U.toast(parsed.message || '命令无法解析', { tone: 'warn' }); return; }
    try {
      if (parsed.intent === 'launch') {
        if (!parsed.team) return;
        launchWizard(app, parsed.team);
        return;
      }
      if (parsed.intent === 'create-launch') {
        createTeamDialog(app, {
          displayName: parsed.teamName,
          projectHint: app.snapshot().project.path,
          memberRoleIds: (parsed.members || []).map(role => role.id),
          thenLaunch: true
        });
        return;
      }
      if (parsed.intent === 'add-member') {
        const team = M.findTeam(app.snapshot(), parsed.team.id);
        await app.host.members.upsert(team.id, {
          displayName: parsed.memberName,
          roleId: parsed.role.id,
          enabled: true,
          overrides: M.defaultMemberOverrides()
        }, team.revision);
        U.toast('已给「' + team.displayName + '」添加成员 ' + parsed.memberName, { tone: 'ok' });
        nav(app, teamPath(team.id, 'members'));
        return;
      }
      if (parsed.intent === 'pause' || parsed.intent === 'stop') {
        if (!parsed.run) { U.toast('当前项目没有可操作的运行记录', { tone: 'warn' }); return; }
        if (parsed.intent === 'pause') await pauseRun(app, parsed.run);
        else await abortRun(app, parsed.run);
      }
    } catch (err) { fail(err); }
  }

  TC.actions = {
    refresh, nav, teamPath, rolePath, fail, safe,
    defaultRouteOptions, readRouteFromSelect, effortOptions,
    createTeamDialog, renameTeam, duplicateTeam, archiveTeam, unarchiveTeam, removeTeam,
    launchWizard, approveRun, pauseRun, resumeRun, abortRun, preflightList, renderProgressInto,
    addMemberDialog, renameMember, toggleMember, removeMember,
    deleteRole, duplicateRole, assignRoleDialog,
    exportData, importDialog, clearSample, loadSample, resetAll, runCommand
  };
})();
