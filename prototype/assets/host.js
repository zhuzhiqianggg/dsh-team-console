/* 团队控制台 · phase-1 原型 —— Host 适配器（LocalHost）
 *
 * 组件只通过本文件暴露的方法读写数据 —— 方法与 `02-data-model.md` §10.3 的
 * 未来 Host service 同名（teams.* / members.* / roles.* / runs.* / console.snapshot），
 * 第二阶段把 LocalHost 换成 IPC/HTTP 客户端即可，UI 不用重写。
 *
 * 原型实现：localStorage 持久化、内存态、模拟延迟与模拟启动流程（界面明确标「模拟」）。
 */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});
  const M = TC.model;
  const F = TC.fixtures;

  const CONFIG = {
    bootDelay: 280,
    readDelay: 0,
    writeDelay: 140,
    stepDelay: 380
  };

  function sleep(ms) {
    if (!ms) return Promise.resolve();
    return new Promise(resolve => setTimeout(resolve, ms));
  }
  function hostError(code, message, details) {
    const err = new Error(message);
    err.code = code;
    err.details = details || {};
    return err;
  }

  function genMessageId() {
    return 'msg_' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase();
  }

  function appendRunEvent(run, type, taskId, memberId, label) {
    if (!Array.isArray(run.events)) run.events = [];
    const seq = run.events.reduce((max, event) => Math.max(max, M.num(event.seq, 0)), 0) + 1;
    run.events.push({
      id: 'ev_' + seq + '_' + run.runId.slice(-6),
      seq: seq,
      ts: M.nowIso(),
      type: type,
      taskId: taskId || null,
      memberId: memberId || null,
      label: label || type,
      source: 'runlog'
    });
  }

  function appendSystemMessage(run, team, subtype, text) {
    if (!Array.isArray(run.messages)) run.messages = [];
    run.messages.push({
      schemaVersion: 1,
      id: genMessageId(),
      teamId: team.id,
      runId: run.runId,
      ts: M.nowIso(),
      tsSource: 'runlog',
      from: 'system',
      fromSessionId: null,
      to: (team.members || []).map(member => member.displayName),
      toSessionIds: [],
      kind: 'system',
      subtype: subtype,
      taskId: null,
      text: text,
      truncated: false,
      deliveryState: 'delivered',
      evidence: [{ type: 'run-event', ref: 'run:' + subtype }],
      sourceKey: null
    });
  }

  function createHost() {
    const storage = TC.storage;
    let snapshot = null;
    let booted = false;
    let bootError = null;
    let firstRun = false;
    let persistError = '';
    let lastSavedAt = '';
    const listeners = new Set();
    const progressByRun = new Map();
    const cancelledRuns = new Set();
    const persistence = { available: false, reason: '' };
    let instanceId = 'i_unknown';

    function emit() {
      const snap = host.snapshot();
      listeners.forEach(fn => {
        try { fn(snap); } catch (err) { console.error('[team-console] listener failed', err); }
      });
    }

    function persist() {
      if (!snapshot) return;
      snapshot.now = M.nowIso();
      if (!persistence.available) {
        persistError = 'localStorage 不可用：本次修改只在内存中，刷新会丢失。';
        return;
      }
      const result = storage.save(snapshot);
      if (!result.ok) persistError = result.error;
      else { persistError = ''; lastSavedAt = M.nowIso(); }
    }

  function cloneSnap() { return snapshot ? M.attachProjectAlias(M.clone(snapshot)) : null; }

    function findTeamOrThrow(teamId) {
      const team = M.findTeam(snapshot, teamId);
      if (!team) throw hostError('tc/not-found', '团队不存在：' + teamId);
      return team;
    }
    function findRoleOrThrow(roleId) {
      const role = M.findRole(snapshot, roleId);
      if (!role) throw hostError('tc/not-found', '角色不存在：' + roleId);
      return role;
    }
    function findRunOrThrow(runId) {
      const run = M.findRun(snapshot, runId);
      if (!run) throw hostError('tc/not-found', '运行记录不存在：' + runId);
      return run;
    }
    function assertRevision(entity, expectedRevision, label) {
      if (expectedRevision == null) return;
      if (Number(expectedRevision) !== Number(entity.revision)) {
        throw hostError('tc/conflict', label + '已被其他页面修改（revision ' + entity.revision + ' ≠ ' + expectedRevision + '），请刷新后重试');
      }
    }
    function touchTeam(team) {
      team.updatedAt = M.nowIso();
      team.revision += 1;
    }
    function setProgress(runId, patch, onProgress) {
      const current = progressByRun.get(runId) || { runId: runId, percent: 0, steps: [], logs: [], state: 'idle' };
      const next = Object.assign({}, current, patch);
      progressByRun.set(runId, next);
      if (typeof onProgress === 'function') onProgress(M.clone(next));
    }
    function defaultProgress(runId) {
      return progressByRun.has(runId) ? M.clone(progressByRun.get(runId)) : null;
    }

    // -------------------------------------------------------------- boot
    async function boot() {
      await sleep(CONFIG.bootDelay);
      const probe = storage.probe();
      persistence.available = probe.available;
      persistence.reason = probe.reason;
      if (probe.available) {
        instanceId = storage.getInstanceId();
      } else {
        instanceId = 'i_memory_' + Math.random().toString(36).slice(2, 10);
      }
      const loaded = storage.load();
      if (!loaded.ok) {
        bootError = { code: 'tc/corrupt', message: loaded.error, raw: loaded.raw || '' };
        snapshot = M.emptySnapshot(F.DEFAULT_WORKSPACE);
        snapshot.roles = M.clone(F.ROLES);
        firstRun = false;
        booted = true;
        return host;
      }
      if (loaded.empty) {
        snapshot = seedSnapshot();
        firstRun = true;
        persist();
      } else {
        const normalized = M.normalizeSnapshot(loaded.data);
        if (!normalized.ok) {
          bootError = {
            code: 'tc/validation',
            message: '本地数据未能通过校验（' + normalized.errors.length + ' 处问题），已进入只读恢复流程。',
            details: normalized.errors
          };
          snapshot = M.emptySnapshot(F.DEFAULT_WORKSPACE);
          snapshot.roles = M.clone(F.ROLES);
        } else {
          snapshot = normalized.data;
          repairSnapshot();
          persist();
        }
      }
      booted = true;
      emit();
      return host;
    }

    function seedSnapshot() {
      const snap = M.emptySnapshot(F.DEFAULT_WORKSPACE);
      snap.teams = M.clone(F.TEAMS);
      snap.roles = M.clone(F.ROLES);
      snap.runs = M.clone(F.RUNS);
      snap.runs.forEach(run => { run.projectKey = M.projectKeyForPath(run.projectRoot || run.workspacePath); });
      return snap;
    }

    function repairSnapshot() {
      if (!snapshot.project || !M.isAbsoluteWorkspacePath(snapshot.project.path)) {
        snapshot.project = { key: M.workspaceKeyForPath(F.DEFAULT_WORKSPACE), path: F.DEFAULT_WORKSPACE, title: M.workspaceTitle(F.DEFAULT_WORKSPACE) };
      }
      snapshot.project.key = M.workspaceKeyForPath(snapshot.project.path);
      snapshot.project.title = M.workspaceTitle(snapshot.project.path);
      snapshot.runs.forEach(run => {
        if (run.projectRoot || run.workspacePath) run.projectKey = M.projectKeyForPath(run.projectRoot || run.workspacePath);
        run.members.forEach(m => {
          if (m.roleSnapshot && !m.roleSnapshot.promptSha256) {
            const role = M.findRole(snapshot, m.roleId);
            if (role) {
              m.roleSnapshot.prompt = m.roleSnapshot.prompt || role.prompt;
              m.roleSnapshot.promptSha256 = M.sha256Hex(m.roleSnapshot.prompt || role.prompt);
              m.roleSnapshot.provider = m.roleSnapshot.provider || role.provider;
              m.roleSnapshot.model = m.roleSnapshot.model || role.model;
              m.roleSnapshot.tools = (m.roleSnapshot.tools && m.roleSnapshot.tools.length) ? m.roleSnapshot.tools : role.tools;
              m.roleSnapshot.skills = Array.isArray(m.roleSnapshot.skills) ? m.roleSnapshot.skills : role.skills;
            }
          }
        });
      });
      snapshot.teams.forEach(team => {
        if (!team.ext) team.ext = {};
        if (team.state === 'archived' && !team.archivedAt) team.archivedAt = team.updatedAt;
      });
    }

    async function reload() {
      const loaded = storage.load();
      if (!loaded.ok || !loaded.data) return { ok: false, error: loaded.error || '读取失败' };
      const normalized = M.normalizeSnapshot(loaded.data);
      if (!normalized.ok) return { ok: false, error: '数据校验失败', details: normalized.errors };
      const currentPath = snapshot && snapshot.project ? snapshot.project.path : F.DEFAULT_WORKSPACE;
      snapshot = normalized.data;
      snapshot.project = { key: M.workspaceKeyForPath(currentPath), path: currentPath, title: M.workspaceTitle(currentPath) };
      repairSnapshot();
      emit();
      return { ok: true, warnings: normalized.warnings };
    }

    // -------------------------------------------------------------- run provisioning
    async function provisionRun(run, team, onProgress) {
      const enabled = (team.members || []).filter(m => m.enabled);
      const steps = [
        { key: 'validate', label: '校验角色与工具白名单' },
        { key: 'captain', label: '创建队长会话（模拟）' },
        ...enabled.map(m => ({ key: 'member:' + m.id, label: '启动成员会话：' + m.displayName })),
        { key: 'snapshot', label: '冻结角色快照并注入提示词 / 工具限制' },
        { key: 'write', label: '写入运行记录并置为 running' }
      ].map(s => Object.assign({ status: 'pending', at: null }, s));
      const logs = [];
      let percent = 0;
      setProgress(run.runId, { state: 'provisioning', percent: 0, steps: steps, logs: logs }, onProgress);

      function log(level, text) {
        logs.push({ at: M.nowIso(), level: level, text: text });
        setProgress(run.runId, { logs: logs.slice(-200) }, onProgress);
      }

      for (let i = 0; i < steps.length; i += 1) {
        if (cancelledRuns.has(run.runId)) {
          steps.forEach(s => { if (s.status === 'pending') s.status = 'pending'; });
          setProgress(run.runId, { state: 'cancelled', percent: 0, steps: steps, logs: logs }, onProgress);
          return false;
        }
        await sleep(CONFIG.stepDelay);
        steps[i].status = 'active';
        steps[i].at = M.nowIso();
        setProgress(run.runId, { steps: steps, percent: Math.round((i / steps.length) * 100) }, onProgress);
        await sleep(Math.round(CONFIG.stepDelay * 0.7));
        steps[i].status = 'done';
        percent = Math.round(((i + 1) / steps.length) * 100);
        setProgress(run.runId, { steps: steps, percent: percent }, onProgress);
        log('info', steps[i].label + ' ✓');
      }

      const now = M.nowIso();
      run.state = 'running';
      run.startedAt = run.startedAt || now;
      run.endedAt = null;
      run.revision += 1;
      run.captainSessionId = run.captainSessionId || ('session-sim-' + Math.random().toString(36).slice(2, 10));
      run.members.forEach(row => {
        const teamMember = M.findMember(team, row.memberId);
        const role = teamMember ? M.findRole(snapshot, teamMember.roleId) : null;
        row.sessionId = row.sessionId || ('session-sim-' + Math.random().toString(36).slice(2, 10));
        row.status = 'running';
        if (teamMember && role) {
          const effectiveTools = M.memberEffectiveTools(teamMember, role);
          const effectiveSkills = M.memberEffectiveSkills(teamMember, role);
          const overrides = teamMember.overrides || {};
          const selection = overrides.model || { provider: role.provider, model: role.model, reasoningEffort: role.reasoningEffort, fast: role.fast };
          row.roleSnapshot = {
            prompt: role.prompt,
            promptSha256: M.sha256Hex(role.prompt),
            provider: selection.provider,
            model: selection.model,
            tools: effectiveTools,
            skills: effectiveSkills
          };
          row.selection = selection;
          row.audit = {
            roleRevision: role.revision,
            tools: effectiveTools,
            skills: effectiveSkills,
            promptPresent: true,
            mode: 'simulated'
          };
        } else {
          row.status = 'failed';
          row.audit = { mode: 'simulated', error: '成员角色缺失' };
        }
      });
      const failed = run.members.filter(m => m.status === 'failed');
      if (failed.length) {
        run.state = 'partial';
        log('warn', failed.length + ' 个成员启动失败（角色缺失）');
      } else {
        log('ok', '团队已就绪：' + run.members.length + ' 个成员会话已创建（模拟）');
      }
      setProgress(run.runId, { state: run.state === 'running' ? 'done' : 'failed', percent: 100, steps: steps, logs: logs.slice(-200) }, onProgress);
      persist();
      emit();
      return true;
    }

    // -------------------------------------------------------------- host object
    const host = {
      get instanceId() { return instanceId; },
      get booted() { return booted; },
      get bootError() { return bootError; },
      get firstRun() { return firstRun; },
      get persistence() { return persistence; },
      counts() {
        const teams = (snapshot && snapshot.teams) || [];
        const roles = (snapshot && snapshot.roles) || [];
        const runs = (snapshot && snapshot.runs) || [];
        return {
          teams: teams.length,
          roles: roles.length,
          runs: runs.length,
          projects: new Set(runs.map(run => run.projectKey).filter(Boolean)).size,
          archived: teams.filter(team => team.state === 'archived').length,
          members: teams.reduce((sum, team) => sum + ((team.members || []).length), 0)
        };
      },
      get persistError() { return persistError; },
      get lastSavedAt() { return lastSavedAt; },
      snapshot: cloneSnap,
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      progressFor: defaultProgress,
      boot: boot,
      reload: reload,

      setProject(path) {
        const value = M.trim(path);
        if (!M.isAbsoluteWorkspacePath(value)) throw hostError('tc/validation', '项目根目录需为绝对路径：' + value);
        snapshot.project = { key: M.workspaceKeyForPath(value), path: value, title: M.workspaceTitle(value) };
        persist();
        emit();
        return M.clone(snapshot.project);
      },

      /** 兼容别名（读旧写新）；新代码用 setProject。 */
      setWorkspace(path) {
        return this.setProject(path);
      },

      // ---------------------------------------------------------- teams
      teams: {
        list() { return cloneSnap().teams; },
        get(teamId) { return M.clone(M.findTeam(snapshot, teamId)); },

        async create(input) {
          await sleep(CONFIG.writeDelay);
          const presetNames = M.isPlainObject(input.memberNames) ? input.memberNames : {};
          Object.keys(presetNames).forEach(roleId => {
            if (M.isReservedMemberName(presetNames[roleId])) {
              throw hostError('tc/validation', '成员名「' + M.trim(presetNames[roleId]) + '」是系统/人类保留名，请换一个');
            }
          });
          const draft = {
            displayName: input.displayName,
            description: input.description,
            goal: input.goal,
            tags: input.tags,
            defaults: input.defaults,
            state: 'active'
          };
          const errors = M.validateTeamDraft(draft, snapshot, null);
          if (M.hasErrors(errors)) {
            throw hostError('tc/validation', Object.values(errors)[0], { errors: errors });
          }
          const team = M.createTeam({
            displayName: input.displayName,
            description: input.description,
            goal: input.goal,
            tags: input.tags,
            defaults: input.defaults
          });
          const presetOverrides = M.isPlainObject(input.memberOverrides) ? input.memberOverrides : {};
          const seenRoleIds = new Set();
          function addRoleMember(roleId, nameOverride) {
            if (!roleId || seenRoleIds.has(roleId)) return;
            const role = M.findRole(snapshot, roleId);
            if (!role) throw hostError('tc/not-found', '角色不存在：' + roleId);
            seenRoleIds.add(roleId);
            const baseName = M.trim(nameOverride) || role.roleName.replace(/-engineer$|-reviewer$|-researcher$/, '');
            let displayName = baseName;
            let suffix = 2;
            while (team.members.some(m => m.displayName.toLowerCase() === displayName.toLowerCase())) {
              displayName = baseName + '-' + suffix;
              suffix += 1;
            }
            if (M.isReservedMemberName(displayName)) {
              throw hostError('tc/validation', '成员名「' + displayName + '」是系统/人类保留名，请换一个');
            }
            team.members.push(M.createMember({
              displayName: displayName,
              roleId: role.id,
              roleName: role.roleName,
              overrides: presetOverrides[role.id] || undefined,
              order: team.members.length
            }));
          }
          const templateId = input.templateId;
          if (templateId) {
            const template = F.TEAM_TEMPLATES.find(t => t.id === templateId);
            if (template) {
              template.roleIds.forEach(roleId => addRoleMember(roleId, null));
              team.ext = Object.assign({}, team.ext, { templateId: templateId });
            }
          }
          if (Array.isArray(input.memberRoleIds)) {
            input.memberRoleIds.forEach(roleId => addRoleMember(roleId, presetNames[roleId]));
          }
          if (team.members.length > team.defaults.maxMembers) {
            throw hostError('tc/validation', '合并模板与预设成员后超过成员上限（' + team.defaults.maxMembers + '）');
          }
          snapshot.teams.push(team);
          persist();
          emit();
          return M.clone(team);
        },

        async update(teamId, patch, expectedRevision) {
          await sleep(CONFIG.writeDelay);
          const team = findTeamOrThrow(teamId);
          assertRevision(team, expectedRevision, '团队');
          const draft = {
            displayName: patch.displayName != null ? patch.displayName : team.displayName,
            description: patch.description != null ? patch.description : team.description,
            goal: patch.goal != null ? patch.goal : team.goal,
            tags: patch.tags != null ? patch.tags : team.tags,
            defaults: Object.assign({}, team.defaults, patch.defaults || {}),
            state: patch.state != null ? patch.state : team.state
          };
          if (draft.state !== 'archived' && draft.state !== 'active') {
            throw hostError('tc/validation', '未知团队状态：' + draft.state);
          }
          if (patch.state === 'archived' && team.state !== 'archived') {
            draft.archivedAt = M.nowIso();
          } else if (patch.state === 'active') {
            draft.archivedAt = null;
          }
          const errors = M.validateTeamDraft(draft, snapshot, team);
          if (M.hasErrors(errors)) throw hostError('tc/validation', Object.values(errors)[0], { errors: errors });

          team.displayName = M.trim(draft.displayName);
          team.description = M.trim(draft.description);
          team.goal = M.trim(draft.goal);
          team.tags = (draft.tags || []).map(M.trim).filter(Boolean);
          team.defaults = Object.assign({}, draft.defaults);
          team.defaults.model = M.normalizeRoute(team.defaults.model) || team.defaults.model;
          team.defaults.reviewPolicy = Object.assign(M.defaultReviewPolicy(), team.defaults.reviewPolicy || {});
          if (patch.state === 'archived') { team.state = 'archived'; team.archivedAt = M.nowIso(); }
          else if (patch.state === 'active') { team.state = 'active'; team.archivedAt = null; }
          touchTeam(team);
          persist();
          emit();
          return M.clone(team);
        },

        async archive(teamId, expectedRevision) {
          return host.teams.update(teamId, { state: 'archived' }, expectedRevision);
        },
        async unarchive(teamId, expectedRevision) {
          return host.teams.update(teamId, { state: 'active' }, expectedRevision);
        },
        async remove(teamId, expectedRevision) {
          await sleep(CONFIG.writeDelay);
          const team = findTeamOrThrow(teamId);
          assertRevision(team, expectedRevision, '团队');
          if (team.state !== 'archived') throw hostError('tc/validation', '只允许删除已归档团队（软删除 → 清理归档），请先归档。');
          snapshot.teams = snapshot.teams.filter(t => t.id !== teamId);
          const removedRuns = snapshot.runs.filter(r => r.teamId === teamId).length;
          snapshot.runs = snapshot.runs.filter(r => r.teamId !== teamId);
          persist();
          emit();
          return { removed: true, removedRuns: removedRuns };
        },

        async appendAudit(teamId, entry) {
          await sleep(CONFIG.writeDelay);
          const team = findTeamOrThrow(teamId);
          const input = M.isPlainObject(entry) ? entry : {};
          const at = M.nowIso();
          const record = {
            id: 'aud_' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase(),
            at: at,
            ts: at,
            actor: M.trim(input.actor) || 'user',
            sourceText: M.trim(input.sourceText).slice(0, 200),
            summary: M.trim(input.summary).slice(0, 240),
            intent: M.trim(input.intent) || M.trim(input.op) || 'modify',
            op: M.trim(input.op) || 'modify',
            diffHash: M.trim(input.diffHash) || null,
            projectKey: M.trim(input.projectKey) || null,
            dangerous: !!input.dangerous,
            tasksReturned: Array.isArray(input.tasksReturned) ? input.tasksReturned.slice(0, 40) : []
          };
          if (!Array.isArray(team.audit)) team.audit = [];
          team.audit.push(record);
          touchTeam(team);
          persist();
          emit();
          return M.clone(record);
        },
        async duplicate(teamId, options) {
          await sleep(CONFIG.writeDelay);
          const source = findTeamOrThrow(teamId);
          const displayName = M.trim((options && options.displayName) || (source.displayName + '（副本）'));
          const errors = M.validateTeamDraft({ displayName: displayName, defaults: source.defaults }, snapshot, null);
          if (M.hasErrors(errors)) throw hostError('tc/validation', Object.values(errors)[0], { errors: errors });
          const copy = M.createTeam({
            displayName: displayName,
            description: source.description,
            goal: source.goal,
            tags: source.tags,
            defaults: source.defaults,
            members: source.members.map((m, i) => M.createMember({
              displayName: m.displayName,
              roleId: m.roleId,
              roleName: m.roleName,
              overrides: m.overrides,
              enabled: m.enabled,
              order: i
            }))
          });
          const copiedExt = Object.assign({}, source.ext, {
            templateId: (source.ext && source.ext.templateId) || null,
            copiedFrom: source.id,
            copiedAt: M.nowIso()
          });
          delete copiedExt.sample;
          copy.ext = copiedExt;
          snapshot.teams.push(copy);
          persist();
          emit();
          return M.clone(copy);
        }
      },

      // ---------------------------------------------------------- members
      members: {
        summary(teamId, runId) {
          const team = findTeamOrThrow(teamId);
          let run = null;
          if (runId) {
            run = findRunOrThrow(runId);
            if (run.teamId !== team.id) throw hostError('tc/validation', '运行不属于该团队：' + runId);
          } else {
            run = M.latestRunForTeam(snapshot, team.id, snapshot.project.key) || M.runsForTeam(snapshot, team.id)[0] || null;
          }
          return {
            teamId: team.id,
            runId: run ? run.runId : null,
            runState: run ? run.state : null,
            projectKey: run ? run.projectKey : null,
            hasRun: !!run,
            cards: TC.collab.deriveMemberCards(team, run)
          };
        },

        async upsert(teamId, memberInput, expectedRevision) {
          await sleep(CONFIG.writeDelay);
          const team = findTeamOrThrow(teamId);
          assertRevision(team, expectedRevision, '团队');
          const existing = memberInput.id ? M.findMember(team, memberInput.id) : null;
          if (existing && memberInput.roleId && memberInput.roleId !== existing.roleId) {
            throw hostError('tc/validation', '成员的角色绑定创建后不可变（member.roleId 不可变）。如需换角色，请移除成员后重新添加（历史运行记录保留）。');
          }
          const role = M.findRole(snapshot, existing ? existing.roleId : memberInput.roleId);
          const draft = {
            displayName: memberInput.displayName,
            roleId: memberInput.roleId,
            overrides: memberInput.overrides
          };
          const errors = M.validateMemberDraft(draft, team, snapshot, existing ? existing.id : null);
          if (M.hasErrors(errors)) throw hostError('tc/validation', Object.values(errors)[0], { errors: errors });
          if (!existing && team.members.length >= team.defaults.maxMembers) {
            throw hostError('tc/validation', '团队已达成员上限（' + team.defaults.maxMembers + '）');
          }
          let member;
          if (existing) {
            existing.displayName = M.trim(memberInput.displayName);
            existing.roleName = role ? role.roleName : existing.roleName;
            existing.overrides = {
              promptAppend: M.str(memberInput.overrides && memberInput.overrides.promptAppend),
              model: memberInput.overrides && memberInput.overrides.model ? M.normalizeRoute(memberInput.overrides.model) : null,
              tools: {
                allow: memberInput.overrides && memberInput.overrides.tools && Array.isArray(memberInput.overrides.tools.allow) ? memberInput.overrides.tools.allow.slice() : null,
                deny: memberInput.overrides && memberInput.overrides.tools && Array.isArray(memberInput.overrides.tools.deny) ? memberInput.overrides.tools.deny.slice() : []
              },
              skills: memberInput.overrides && Array.isArray(memberInput.overrides.skills) ? memberInput.overrides.skills.slice() : [],
              writeScopes: memberInput.overrides && Array.isArray(memberInput.overrides.writeScopes) ? memberInput.overrides.writeScopes.map(M.trim).filter(Boolean) : []
            };
            existing.enabled = memberInput.enabled !== false;
            existing.updatedAt = M.nowIso();
            member = existing;
          } else {
            member = M.createMember({
              displayName: memberInput.displayName,
              roleId: role.id,
              roleName: role.roleName,
              overrides: memberInput.overrides,
              enabled: memberInput.enabled !== false,
              order: team.members.length
            });
            team.members.push(member);
          }
          touchTeam(team);
          persist();
          emit();
          return M.clone(member);
        },

        async rename(teamId, memberId, displayName) {
          await sleep(CONFIG.writeDelay);
          const team = findTeamOrThrow(teamId);
          const member = M.findMember(team, memberId);
          if (!member) throw hostError('tc/not-found', '成员不存在：' + memberId);
          const nameError = M.validateMemberName(displayName, team, memberId);
          if (nameError) throw hostError('tc/validation', nameError, { errors: { displayName: nameError } });
          member.displayName = M.trim(displayName);
          member.updatedAt = M.nowIso();
          touchTeam(team);
          persist();
          emit();
          return M.clone(member);
        },

        async setEnabled(teamId, memberId, enabled) {
          await sleep(CONFIG.writeDelay);
          const team = findTeamOrThrow(teamId);
          const member = M.findMember(team, memberId);
          if (!member) throw hostError('tc/not-found', '成员不存在：' + memberId);
          member.enabled = !!enabled;
          member.updatedAt = M.nowIso();
          touchTeam(team);
          persist();
          emit();
          return M.clone(member);
        },

        async remove(teamId, memberId) {
          await sleep(CONFIG.writeDelay);
          const team = findTeamOrThrow(teamId);
          const member = M.findMember(team, memberId);
          if (!member) throw hostError('tc/not-found', '成员不存在：' + memberId);
          team.members = team.members.filter(m => m.id !== memberId);
          team.members.forEach((m, i) => { m.order = i; });
          touchTeam(team);
          persist();
          emit();
          return { removed: true };
        }
      },

      // ---------------------------------------------------------- roles
      roles: {
        list() { return cloneSnap().roles; },
        get(roleId) { return M.clone(M.findRole(snapshot, roleId)); },

        async create(input) {
          await sleep(CONFIG.writeDelay);
          const draft = {
            roleName: input.roleName,
            displayName: input.displayName,
            description: input.description,
            prompt: input.prompt,
            provider: input.provider,
            model: input.model,
            reasoningEffort: input.reasoningEffort,
            fast: !!input.fast,
            fallbacks: input.fallbacks || [],
            tools: input.tools || [],
            skills: input.skills || [],
            enabled: !!input.enabled
          };
          const errors = M.validateRoleDraft(draft, snapshot, null);
          if (M.hasErrors(errors)) throw hostError('tc/validation', Object.values(errors)[0], { errors: errors });
          if (snapshot.roles.length >= M.LIMITS.roles) throw hostError('tc/validation', '角色数量已达上限 ' + M.LIMITS.roles);
          const role = M.createRole(draft);
          snapshot.roles.push(role);
          persist();
          emit();
          return M.clone(role);
        },

        async update(roleId, patch, expectedRevision) {
          await sleep(CONFIG.writeDelay);
          const role = findRoleOrThrow(roleId);
          assertRevision(role, expectedRevision, '角色');
          const draft = {
            roleName: role.roleName,
            displayName: patch.displayName != null ? patch.displayName : role.displayName,
            description: patch.description != null ? patch.description : role.description,
            prompt: patch.prompt != null ? patch.prompt : role.prompt,
            provider: patch.provider != null ? patch.provider : role.provider,
            model: patch.model != null ? patch.model : role.model,
            reasoningEffort: patch.reasoningEffort != null ? patch.reasoningEffort : role.reasoningEffort,
            fast: patch.fast != null ? !!patch.fast : role.fast,
            fallbacks: patch.fallbacks != null ? patch.fallbacks : role.fallbacks,
            tools: patch.tools != null ? patch.tools : role.tools,
            skills: patch.skills != null ? patch.skills : role.skills,
            enabled: patch.enabled != null ? !!patch.enabled : role.enabled
          };
          const errors = M.validateRoleDraft(draft, snapshot, role.id);
          if (M.hasErrors(errors)) throw hostError('tc/validation', Object.values(errors)[0], { errors: errors });
          role.displayName = M.trim(draft.displayName);
          role.description = M.trim(draft.description);
          role.prompt = M.str(draft.prompt);
          role.provider = draft.provider;
          role.model = draft.model;
          role.reasoningEffort = draft.reasoningEffort;
          role.fast = !!draft.fast;
          role.fallbacks = draft.fallbacks.map(M.normalizeRoute).filter(Boolean);
          role.tools = Array.from(new Set(draft.tools));
          role.skills = Array.from(new Set(draft.skills));
          role.enabled = !!draft.enabled;
          role.updatedAt = M.nowIso();
          role.revision += 1;
          persist();
          emit();
          return M.clone(role);
        },

        async delete(roleId, expectedRevision) {
          await sleep(CONFIG.writeDelay);
          const role = findRoleOrThrow(roleId);
          assertRevision(role, expectedRevision, '角色');
          const usage = M.roleUsageCount(snapshot, roleId);
          snapshot.roles = snapshot.roles.filter(r => r.id !== roleId);
          persist();
          emit();
          return { removed: true, affectedMembers: usage };
        },

        async duplicate(roleId, options) {
          await sleep(CONFIG.writeDelay);
          const source = findRoleOrThrow(roleId);
          const roleName = M.trim((options && options.roleName) || (source.roleName + '-copy'));
          const displayName = M.trim((options && options.displayName) || (source.displayName + ' 副本'));
          const errors = M.validateRoleDraft({
            roleName: roleName, displayName: displayName, description: source.description, prompt: source.prompt,
            provider: source.provider, model: source.model, reasoningEffort: source.reasoningEffort, fast: source.fast,
            fallbacks: source.fallbacks, tools: source.tools, skills: source.skills
          }, snapshot, null);
          if (M.hasErrors(errors)) throw hostError('tc/validation', Object.values(errors)[0], { errors: errors });
          const role = M.createRole({
            id: roleName, roleName: roleName, displayName: displayName, description: source.description,
            prompt: source.prompt, provider: source.provider, model: source.model,
            reasoningEffort: source.reasoningEffort, fast: source.fast, fallbacks: source.fallbacks,
            tools: source.tools, skills: source.skills, enabled: false
          });
          snapshot.roles.push(role);
          persist();
          emit();
          return M.clone(role);
        }
      },

      // ---------------------------------------------------------- runs
      runs: {
        list() { return cloneSnap().runs; },
        get(runId) { return M.clone(M.findRun(snapshot, runId)); },
        forTeam(teamId, workspaceKey) { return M.runsForTeam(snapshot, teamId, workspaceKey); },
        latestForTeam(teamId, workspaceKey) { return M.latestRunForTeam(snapshot, teamId, workspaceKey); },
        tasks(runId) {
          const run = findRunOrThrow(runId);
          return M.clone(run.tasks || []);
        },
        messages(runId, options) {
          const run = findRunOrThrow(runId);
          let list = TC.collab.dedupeMessages(run.messages || []);
          const after = options && options.after;
          if (after && Number.isFinite(Date.parse(after))) {
            list = list.filter(message => Date.parse(message.ts) > Date.parse(after));
          }
          return M.clone(list);
        },
        timeline(runId) {
          return TC.collab.deriveTimeline(findRunOrThrow(runId), Date.now());
        },

        /** 原型：模拟投递（真实实现对应 runs.sendMessage → subagents.sendMessage/prompt；不伪造成员身份）。 */
        async sendMessage(runId, payload) {
          await sleep(CONFIG.writeDelay);
          const run = findRunOrThrow(runId);
          const team = findTeamOrThrow(run.teamId);
          const text = M.trim(payload && payload.text);
          if (!text) throw hostError('tc/validation', '消息正文不能为空');
          if (text.length > 8000) throw hostError('tc/validation', '消息正文最多 8000 字符');
          const requested = Array.isArray(payload && payload.to) ? payload.to : [];
          const targets = requested.map(name => (team.members || []).find(m => m.displayName === name)).filter(Boolean);
          if (!targets.length) throw hostError('tc/validation', '收件人不存在或未指定');
          let taskId = M.trim(payload && payload.taskId) || null;
          if (taskId && !(run.tasks || []).some(task => task.id === taskId)) {
            throw hostError('tc/validation', '引用任务不存在：' + taskId);
          }
          if (Array.isArray(payload && payload.targets) && payload.targets.length && !requested.length) {
            throw hostError('tc/validation', '收件人格式无效');
          }
          const message = {
            schemaVersion: 1,
            id: genMessageId(),
            teamId: team.id,
            runId: run.runId,
            ts: M.nowIso(),
            tsSource: 'local',
            from: 'user',
            fromSessionId: null,
            to: targets.map(member => member.displayName),
            toSessionIds: [],
            kind: 'direct',
            subtype: null,
            taskId: taskId,
            text: text,
            truncated: false,
            deliveryState: 'delivered',
            evidence: [{ type: 'manual', ref: 'simulated-send', note: '原型模拟投递；真实对应 subagents.sendMessage / prompt' }],
            sourceKey: null
          };
          run.messages.push(message);
          run.revision += 1;
          persist();
          emit();
          return M.clone(message);
        },

        async retryMessage(runId, messageId) {
          await sleep(CONFIG.writeDelay);
          const run = findRunOrThrow(runId);
          const message = (run.messages || []).find(item => item.id === messageId);
          if (!message) throw hostError('tc/not-found', '消息不存在：' + messageId);
          if (message.deliveryState !== 'failed') throw hostError('tc/validation', '只有投递失败的消息可以重试');
          message.deliveryState = 'delivered';
          message.evidence = (message.evidence || []).concat([{ type: 'manual', ref: 'retry', note: '模拟重试成功' }]);
          run.revision += 1;
          persist();
          emit();
          return M.clone(message);
        },

        /** 看板只读快照：Run + 团队 + 任务 / 指标 / 成员（与 future Host runs.snapshot 同形）。 */
        snapshot(runId) {
          const run = findRunOrThrow(runId);
          const team = findTeamOrThrow(run.teamId);
          return {
            run: M.clone(run),
            team: M.clone(team),
            tasks: M.clone(run.tasks || []),
            metrics: TC.metrics ? TC.metrics.deriveMetrics(run, run.members) : null,
            members: M.clone(run.members || []),
            projectKey: run.projectKey
          };
        },

        /** 原型专用：每 2s 推进一步（开始一个就绪任务 / 完成一个执行中任务）。真实调度由 Host / 成员工具推进。 */
        async simulateTick(runId) {
          await sleep(60);
          const run = findRunOrThrow(runId);
          if (run.state !== 'running') throw hostError('tc/validation', '只有运行中的团队可以推进任务（当前 ' + M.RUN_STATE_META[run.state].label + '）');
          const tasks = run.tasks || [];
          if (!tasks.length) throw hostError('tc/validation', '该运行没有任务数据（任务板未接入）');
          const byId = new Map(tasks.map(t => [t.id, t]));
          const depsDone = task => (task.dependencies || []).every(id => {
            const dep = byId.get(id);
            return !!dep && dep.status === 'completed';
          });
          const active = tasks.find(t => t.status === 'in_progress' || t.status === 'claimed');
          let changed = null;
          const now = M.nowIso();
          if (active) {
            active.status = 'completed';
            active.endedAt = now;
            if (!active.output) active.output = '（模拟完成；真实产出由任务板 / 成员会话提供，原型未接入）';
            changed = 'completed';
            appendRunEvent(run, 'completed', active.id, active.assigneeMemberId, active.id + ' 完成（模拟）');
          } else {
            const next = tasks.find(t => t.status === 'pending' && depsDone(t));
            if (next) {
              next.status = 'in_progress';
              next.startedAt = now;
              changed = 'started';
              appendRunEvent(run, 'started', next.id, next.assigneeMemberId, next.id + ' 开始（模拟）');
            }
          }
          if (!changed) {
            return { changed: null, done: false, stalled: tasks.some(t => t.status === 'pending'), run: M.clone(run) };
          }
          if (run.ext && run.ext.demo) {
            const targetMember = run.members.find(m => m.tokens && m.tokens.cacheReadTokens != null) || run.members[0];
            if (targetMember) {
              if (!targetMember.tokens || typeof targetMember.tokens !== 'object') {
                targetMember.tokens = { uncachedInputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
              }
              targetMember.tokens.uncachedInputTokens = M.num(targetMember.tokens.uncachedInputTokens, 0) + 1100;
              targetMember.tokens.outputTokens = M.num(targetMember.tokens.outputTokens, 0) + 340;
              targetMember.tokens.updatedAt = now;
              targetMember.tokens.source = 'sample';
            }
          }
          const stillActive = tasks.some(t => ['pending', 'claimed', 'in_progress'].includes(t.status));
          if (!stillActive) {
            run.state = tasks.some(t => t.status === 'failed') ? 'partial' : 'completed';
            run.endedAt = now;
            run.members.forEach(m => { if (m.status === 'running') m.status = 'done'; });
          }
          run.revision += 1;
          persist();
          emit();
          return { changed: changed, done: !stillActive, stalled: false, run: M.clone(run) };
        },

        /** 原型专用：清空当前 Run 的示例任务与模拟指标（不删团队 / Run）。 */
        async clearDemo(runId) {
          await sleep(CONFIG.writeDelay);
          const run = findRunOrThrow(runId);
          if (!run.ext || !run.ext.demo) throw hostError('tc/validation', '当前运行没有模拟数据');
          const cleared = (run.tasks || []).length;
          run.tasks = [];
          run.messages = [];
          run.events = [];
          run.stages = [];
          run.ext = {};
          run.members.forEach(member => {
            member.tokens = null;
            member.activity = 'unknown';
          });
          run.revision += 1;
          persist();
          emit();
          return { cleared: cleared, run: M.clone(run) };
        },

        async launch(teamId, workspacePath, options) {
          await sleep(CONFIG.writeDelay);
          const team = findTeamOrThrow(teamId);
          const path = M.trim(workspacePath);
          if (!M.isAbsoluteWorkspacePath(path)) throw hostError('tc/validation', '项目根目录需为绝对路径，例如 D:\\Projects');
          const pre = M.preflight(team, snapshot);
          if (pre.errors.length) throw hostError('tc/preflight', '预检未通过：' + pre.errors[0].title, { errors: pre.errors, warnings: pre.warnings });
          const activeRun = M.latestRunForTeam(snapshot, teamId, M.workspaceKeyForPath(path));
          if (activeRun && (activeRun.state === 'running' || activeRun.state === 'staged' || activeRun.state === 'paused')) {
            throw hostError('tc/conflict', '该团队在当前项目已有未结束的运行（' + activeRun.runId + '，' + M.RUN_STATE_META[activeRun.state].label + '）');
          }
          const run = M.createRun(team, path, { state: 'staged' });
          snapshot.runs.push(run);
          if (snapshot.project.path !== path) {
            snapshot.project = { key: run.projectKey, path: path, title: M.workspaceTitle(path) };
          }
          persist();
          emit();
          return M.clone(run);
        },

        async approve(runId, options) {
          await sleep(CONFIG.writeDelay);
          const run = findRunOrThrow(runId);
          const team = findTeamOrThrow(run.teamId);
          if (run.state !== 'staged') throw hostError('tc/validation', '只有 staged 运行可以批准，当前为 ' + run.state);
          if (team.state === 'archived') throw hostError('tc/archived', '团队已归档，不能批准运行');
          cancelledRuns.delete(runId);
          await provisionRun(run, team, options && options.onProgress);
          return M.clone(run);
        },

        async pause(runId) {
          await sleep(CONFIG.writeDelay);
          const run = findRunOrThrow(runId);
          const team = findTeamOrThrow(run.teamId);
          if (run.state === 'paused') return Object.assign(M.clone(run), { alreadyPaused: true });
          if (run.state !== 'running') throw hostError('tc/validation', '只有运行中的团队可以暂停（当前 ' + M.RUN_STATE_META[run.state].label + '）');
          run.state = 'paused';
          run.pausedAt = M.nowIso();
          run.epoch = M.num(run.epoch, 0) + 1;
          run.revision += 1;
          run.members.forEach(m => {
            if (m.status === 'running') m.status = 'idle';
            m.activity = 'inactive';
          });
          appendRunEvent(run, 'paused', null, null, '团队暂停（模拟）');
          appendSystemMessage(run, team, 'paused', '团队暂停（模拟）：停止派发并收成员（keepInbox），任务归属与 attempt 保留。');
          persist();
          emit();
          return M.clone(run);
        },

        async resume(runId) {
          await sleep(CONFIG.writeDelay);
          const run = findRunOrThrow(runId);
          const team = findTeamOrThrow(run.teamId);
          if (run.state !== 'paused' && run.state !== 'partial') throw hostError('tc/validation', '只有已暂停 / 部分异常的运行可以恢复');
          run.state = 'running';
          run.epoch = M.num(run.epoch, 0) + 1;
          run.revision += 1;
          const openMemberIds = new Set((run.tasks || [])
            .filter(task => ['in_progress', 'claimed'].includes(task.status) && task.assigneeMemberId)
            .map(task => task.assigneeMemberId));
          run.members.forEach(m => {
            if (openMemberIds.has(m.memberId)) {
              m.status = 'running';
              m.activity = 'running';
            } else {
              m.activity = 'inactive';
            }
          });
          appendRunEvent(run, 'resumed', null, null, '团队恢复（模拟）');
          appendSystemMessage(run, team, 'resumed', '团队恢复（模拟）：按现有依赖重算 ready，不重排 DAG、不重跑已完成任务。');
          persist();
          emit();
          return M.clone(run);
        },

        async abort(runId) {
          await sleep(CONFIG.writeDelay);
          const run = findRunOrThrow(runId);
          if (['completed', 'failed', 'aborted'].includes(run.state)) throw hostError('tc/validation', '该运行已结束');
          cancelledRuns.add(runId);
          run.state = 'aborted';
          run.endedAt = M.nowIso();
          run.revision += 1;
          (run.tasks || []).forEach(task => {
            if (['pending', 'claimed', 'in_progress'].includes(task.status)) {
              task.status = 'cancelled';
              appendRunEvent(run, 'cancelled', task.id, task.assigneeMemberId, task.id + ' 取消（运行结束）');
            }
          });
          run.members.forEach(m => {
            if (m.status === 'running') m.status = 'idle';
            m.activity = 'inactive';
          });
          const prog = progressByRun.get(runId);
          if (prog && prog.state === 'provisioning') setProgress(runId, { state: 'cancelled' });
          persist();
          emit();
          return M.clone(run);
        }
      },

      // ---------------------------------------------------------- console（只读派生）
      console: {
        metrics(runId) {
          const run = findRunOrThrow(runId);
          return TC.metrics.deriveMetrics(run, run.members);
        }
      },

      // ---------------------------------------------------------- data
      data: {
        exportJSON() {
          return JSON.stringify(Object.assign(M.clone(snapshot), { now: M.nowIso() }), null, 2);
        },
        stats() {
          const sampleTeams = snapshot.teams.filter(t => t.ext && t.ext.sample === true);
          const sampleRuns = snapshot.runs.filter(r => snapshot.teams.some(t => t.id === r.teamId && t.ext && t.ext.sample === true));
          return {
            teams: snapshot.teams.length,
            roles: snapshot.roles.length,
            runs: snapshot.runs.length,
            sampleTeams: sampleTeams.length,
            sampleRuns: sampleRuns.length,
            bytes: storage.estimateBytes(snapshot),
            storageKey: M.STORAGE_KEY
          };
        },

        async importJSON(text, mode) {
          await sleep(CONFIG.writeDelay * 2);
          let raw;
          try {
            raw = JSON.parse(String(text));
          } catch (err) {
            throw hostError('tc/validation', 'JSON 解析失败：' + err.message);
          }
          const normalized = M.normalizeSnapshot(raw);
          if (!normalized.ok) {
            throw hostError('tc/validation', '导入数据未通过校验（' + normalized.errors.length + ' 处问题）', { errors: normalized.errors, warnings: normalized.warnings });
          }
          const incoming = normalized.data;
          let summary = { mode: mode, teamsAdded: 0, teamsUpdated: 0, rolesAdded: 0, rolesUpdated: 0, runsAdded: 0, warnings: normalized.warnings };
          if (mode === 'merge') {
            const roleMap = new Map(snapshot.roles.map(r => [r.id, r]));
            incoming.roles.forEach(role => {
              const existing = roleMap.get(role.id);
              if (!existing) { snapshot.roles.push(role); summary.rolesAdded += 1; }
              else if (M.timeValue(role.updatedAt) > M.timeValue(existing.updatedAt)) {
                Object.assign(existing, role); summary.rolesUpdated += 1;
              }
            });
            const teamMap = new Map(snapshot.teams.map(t => [t.id, t]));
            incoming.teams.forEach(team => {
              const existing = teamMap.get(team.id);
              if (!existing) { snapshot.teams.push(team); summary.teamsAdded += 1; }
              else if (M.timeValue(team.updatedAt) > M.timeValue(existing.updatedAt)) {
                Object.assign(existing, team); summary.teamsUpdated += 1;
              }
            });
            const runIds = new Set(snapshot.runs.map(r => r.runId));
            incoming.runs.forEach(run => {
              if (!runIds.has(run.runId)) { snapshot.runs.push(run); summary.runsAdded += 1; }
            });
          } else {
            summary.teamsAdded = incoming.teams.length;
            summary.rolesAdded = incoming.roles.length;
            summary.runsAdded = incoming.runs.length;
            snapshot.teams = incoming.teams;
            snapshot.roles = incoming.roles;
            snapshot.runs = incoming.runs;
          }
          repairSnapshot();
          persist();
          emit();
          return summary;
        },

        async clearSample() {
          await sleep(CONFIG.writeDelay);
          const sampleTeamIds = new Set(snapshot.teams.filter(t => t.ext && t.ext.sample === true).map(t => t.id));
          snapshot.teams = snapshot.teams.filter(t => !sampleTeamIds.has(t.id));
          const before = snapshot.runs.length;
          snapshot.runs = snapshot.runs.filter(r => !sampleTeamIds.has(r.teamId));
          persist();
          emit();
          return { teamsRemoved: sampleTeamIds.size, runsRemoved: before - snapshot.runs.length };
        },

        async loadSample() {
          await sleep(CONFIG.writeDelay);
          let teamsAdded = 0;
          let runsAdded = 0;
          let rolesAdded = 0;
          F.ROLES.forEach(role => {
            if (snapshot.roles.some(r => r.id === role.id)) return;
            snapshot.roles.push(M.clone(role));
            rolesAdded += 1;
          });
          F.TEAMS.forEach(team => {
            if (snapshot.teams.some(t => t.id === team.id)) return;
            snapshot.teams.push(M.clone(team));
            teamsAdded += 1;
          });
          F.RUNS.forEach(run => {
            if (!snapshot.teams.some(t => t.id === run.teamId)) return;
            if (snapshot.runs.some(r => r.runId === run.runId)) return;
            const copy = M.clone(run);
            copy.projectKey = M.projectKeyForPath(copy.projectRoot);
            snapshot.runs.push(copy);
            runsAdded += 1;
          });
          persist();
          emit();
          return { teamsAdded: teamsAdded, runsAdded: runsAdded, rolesAdded: rolesAdded };
        },

        async reset() {
          await sleep(CONFIG.writeDelay);
          const path = snapshot.project.path || F.DEFAULT_WORKSPACE;
          snapshot = M.emptySnapshot(path);
          snapshot.roles = M.clone(F.ROLES);
          persist();
          emit();
          return { ok: true };
        },

        async resetAll() {
          await sleep(CONFIG.writeDelay);
          snapshot = M.emptySnapshot(F.DEFAULT_WORKSPACE);
          persist();
          emit();
          return { ok: true };
        },

        dismissBootError() {
          bootError = null;
        }
      }
    };

    host.progressFor = defaultProgress;
    return host;
  }

  TC.createHost = createHost;
  TC.CONFIG = CONFIG;
})();

/* t79/t81: iframe postMessage Host bridge */
(function(){
 if(!window.__TC_REMOTE__)return;
 let snapshot=null,booted=false,bootError=null;const bootInfo={attempts:0,step:"idle",code:null};let readyResolve;const ready=new Promise(function(resolve){readyResolve=resolve});const listeners=new Set(),pending=new Map();let seq=0;
 window.addEventListener('message',function(event){if(event.origin!==window.location.origin)return;const data=event.data||{};if(data.type==='tc:ping'){window.parent.postMessage({type:'tc:pong'},window.location.origin);return}if(data.type==='tc:res'&&!pending.has(data.id)){console.warn('[tc-bridge]','iframe','unknown id',data.id);return}if(data.type!=='tc:res')return;const e=pending.get(data.id);pending.delete(data.id);clearTimeout(e.timer);if(data.ok)e.resolve(data.result);else{const err=new Error((data.error&&data.error.code?data.error.code+' ':'')+(data.error&&data.error.message||'Host error'));err.code=data.error&&data.error.code;e.reject(err)}});
 function call(method,args){return new Promise(function(resolve,reject){const id='tc-'+(++seq);const started=Date.now();const timer=setTimeout(function(){pending.delete(id);console.debug('[tc-bridge]','iframe',id,method,'timeout',Date.now()-started+'ms');const e=new Error('tc/timeout 请求超时：'+method);e.code='tc/timeout';e.method=method;reject(e)},12000);pending.set(id,{resolve:function(r){console.debug('[tc-bridge]','iframe',id,method,'ok',Date.now()-started+'ms');resolve(r)},reject:function(err){console.debug('[tc-bridge]','iframe',id,method,'err',Date.now()-started+'ms');reject(err)},timer:timer});window.parent.postMessage({type:'tc:req',id:id,method:method,params:args||{}},window.location.origin);console.debug('[tc-bridge]','iframe',id,method,'sent')})}
 function ping(){return new Promise(function(resolve,reject){var timer=setTimeout(function(){window.removeEventListener('message',onPong);var e=new Error('tc/timeout ping');e.code='tc/timeout';reject(e)},5000);function onPong(ev){if(ev.origin!==window.location.origin)return;if(ev.data&&ev.data.type==='tc:pong'){clearTimeout(timer);window.removeEventListener('message',onPong);resolve()} }window.addEventListener('message',onPong);window.parent.postMessage({type:'tc:ping'},window.location.origin)})}
async function load(){let step="snapshot";try{const base=await call("console.snapshot");step="teams";const teams=await Promise.all((base.teams||[]).map(async t=>{const team=(await call("teams.get",{teamId:t.id})).team;const defaults=Object.assign({maxMembers:8,projectHint:"",model:null},team.defaults||{});return Object.assign({},t,team,{defaults:defaults,members:team.members||[],state:team.archived?"archived":(team.state||"active")})}));step="roles";const rl=await call("roles.list");step="projects";const keys=await call("projects.list");step="runs";let runs=[];try{const all=await call("runs.listAll");runs=Array.isArray(all)?all:[]}catch(err){console.warn("[tc] runs.listAll failed, fallback:",err);for(const p of (keys||[])){const key=typeof p==="string"?p:(p&&p.projectKey);if(!key)continue;try{const list=await call("runs.list",{projectKey:key});if(Array.isArray(list))runs.push(...list)}catch(e2){}}}step="done";const first=runs[0];snapshot=Object.assign({},base,{roles:rl.roles||[],teams:teams,runs:runs,project:{key:first&&first.projectKey||"default",path:first&&first.projectRoot||"D:/Projects",title:first&&first.projectRoot||"D:/Projects"}});return snapshot}catch(err){err.step=step;throw err}}
 async function mutate(method,args){try{const result=await call(method,args);const noReload=/^(console\.|projects\.|sessions\.|agents\.|usage\.|budget\.|tasks\.|templates\.|context\.|memory\.|inbox\.|health|roles\.(list|get|catalog|catalogItem|skills\.)|teams\.(list|get)|members\.(get|list|session|chatHistory)|runs\.(snapshot|messages|events|timeline|memberMessages|getGoal|list|get)|approvals\.list)/.test(String(method));if(!noReload){await load();listeners.forEach(fn=>{try{fn()}catch(e){}})}return result}catch(e){const core=/^(console\.|teams\.(list|get|create|update|archive|remove)|members\.(upsert|remove|setRole)|roles\.(list|get|create|update|delete|duplicate|bind|install|catalog|catalogItem)|data\.(export|import|clearSample)|builder\.)/.test(String(method));if(core&&/^(teams\.(create|update|archive|remove)|members\.(upsert|remove|setRole)|roles\.(create|update|delete|duplicate|bind|install)|data\.(import|clearSample)|builder\.)/.test(String(method)))bootError=e;throw e}}
 /* PARAM MAP
   members: get/session/chatHistory/rebuildSession/setRole/chat (teamId,memberId,rest) | object; upsert (teamId,memberId,patch)|(teamId,patch)|object
   runs: get(projectKey,runId); sendMessage(runId,rest); memberMessages(runId,memberId,rest); events/setGoal/getGoal/... (runId,rest)
   memory: list/delete/export/audit (scope,id,rest)|object
   roles: get/delete/duplicate/update/install (roleId,rest); install(array)->{roleIds}
   teams: create(input); get/update/archive/remove object
 */
 function mapPayload(prefix,name,args){const a0=args[0],a1=args[1];if(prefix==='members'){if(name==='upsert'){if(typeof a0==='string'&&typeof a1==='string')return Object.assign({teamId:a0,memberId:a1},args[2]||{});if(typeof a0==='string'&&a1&&typeof a1==='object')return Object.assign({teamId:a0},a1);return a0||{}}if(['get','session','chatHistory','chat','setRole','rebuildSession','remove','setEnabled','summary'].includes(name)){if(typeof a0==='string'&&typeof a1==='string')return Object.assign({teamId:a0,memberId:a1},args[2]||{});return a0||{}}}if(prefix==='runs'){if(name==='get'){if(typeof a0==='string'&&typeof a1==='string')return {projectKey:a0,runId:a1};return a0||{}}if(name==='rename'){if(typeof a0==='string'&&typeof a1==='string')return {teamId:a0,memberId:a1,displayName:String(a2??'')};return a0||{}}if(name==='setEnabled'){if(typeof a0==='string'&&typeof a1==='string')return {teamId:a0,memberId:a1,enabled:a2===true};return a0||{}}if(name==='sendMessage'){return typeof a0==='string'?Object.assign({runId:a0},a1||{}):(a0||{})}if(name==='retryMessage'){if(typeof a0==='string'&&typeof a1==='string')return {runId:a0,messageId:a1};return a0||{}}if(name==='memberMessages'){if(typeof a0==='string'&&typeof a1==='string')return Object.assign({runId:a0,memberId:a1},args[2]||{});return a0||{}}if(['setGoal','getGoal','events','messages','approve','pause','resume','stop','abort'].includes(name)){if(typeof a0==='string'&&typeof a1==='string')return Object.assign({projectKey:a0,runId:a1},args[2]||{});if(typeof a0==='string')return Object.assign({runId:a0},a1||{});return a0||{}}if(name==='launch')return {input:a0}}if(prefix==='memory'&&['list','delete','export','audit'].includes(name)){if(name==='delete')return typeof a0==='string'?{scope:a0,id:a1}:(a0||{});return typeof a0==='string'?Object.assign({scope:a0},a1||{}):(a0||{})}if(prefix==='roles'&&['get','update','delete','duplicate','install'].includes(name)){if(name==='update'){if(typeof a0==='string')return {roleId:a0,patch:a1||{},...(args[2]===undefined?{}:{expectedRevision:(args[2]&&typeof args[2]==='object'?args[2].expectedRevision:args[2])})};return a0||{}}if(name==='install'){if(Array.isArray(a0))return {roleIds:a0};if(a0&&typeof a0==='object')return a0}if(name==='delete'){return typeof a0==='string'?{roleId:a0,expectedRevision:(a1&&typeof a1==='object'?a1.expectedRevision:a1)}:(a0||{})}return typeof a0==='string'?Object.assign({roleId:a0},(a1&&typeof a1==='object')?a1:{}):(a0||{})}if(prefix==='teams'){if(name==='create')return {input:a0};const revOf=v=>(v&&typeof v==='object'?v.expectedRevision:v);if(name==='update')return {teamId:a0,patch:a1,expectedRevision:revOf(a2)};if(['archive','remove','unarchive'].includes(name))return {teamId:a0,expectedRevision:revOf(a1)};if(name==='duplicate')return Object.assign({teamId:a0},(a1&&typeof a1==='object')?a1:{});if(name==='appendAudit')return {teamId:a0,entry:(a1&&typeof a1==='object')?a1:{}};if(name==='get')return {teamId:a0}}if(prefix==='builder'&&name==='apply')return {draft:a0};return a0||{}}
 function proxy(prefix){return new Proxy({},{get:function(_,name){return async function(...args){return mutate(prefix+'.'+name,mapPayload(prefix,name,args))}}})}
 async function safeCall(method,params,fallback){try{return await call(method,params||{})}catch(e){console.warn('[tc-optional]',method,(e&&e.code)||'',(e&&e.message)||String(e));return Object.assign({unsupported:true,available:false,reason:(e&&e.message)||(e&&e.code)||String(e)},fallback||{})}}
 function safeProxy(prefix,fallbacks){return new Proxy({},{get:function(_,name){return async function(...args){const fallback=(fallbacks&&fallbacks[name])||{};return safeCall(prefix+'.'+name,args[0]||{},fallback)}}})}
 const remote={get booted(){return booted},get bootError(){return bootError},snapshot:function(){return snapshot},subscribe:function(fn){listeners.add(fn);return function(){listeners.delete(fn)}},boot:async function(){const delays=[0,300,800];for(let i=0;i<delays.length;i++){if(delays[i])await new Promise(function(r){setTimeout(r,delays[i])});bootInfo.attempts=i+1;try{bootInfo.step='ping';await ping();bootInfo.step='load';await load();booted=true;bootError=null;bootInfo.step='ready';bootInfo.code=null;readyResolve();listeners.forEach(function(fn){try{fn()}catch(e){}});return}catch(e){bootInfo.code=(e&&e.code)||'tc/internal';if(i<delays.length-1)continue;bootInfo.step='failed';if(e&&e.step)bootInfo.step='load:'+e.step;bootError=e;readyResolve()}}},reload:async function(){await load();listeners.forEach(fn=>fn())},ready:ready,get bootInfo(){return bootInfo},progressFor:function(){return{percent:0,steps:[],logs:[]}},persistence:{available:true,reason:''},data:Object.assign(proxy('data'),{stats:function(){return safeCall('data.stats',{},{})}}),optional:function(method,args,fallback){return safeCall(method,args,fallback||{})},console:{attention:function(a){return mutate('console.attention',a||{})}},counts:function(){const c=snapshot&&snapshot.counts;if(!c)return{teams:0,roles:0,runs:0,projects:0,archived:0,members:0,stale:true};return{teams:c.teams||0,roles:c.roles||0,runs:c.runs!=null?c.runs:(c.runProjects||0),projects:c.projects||0,archived:c.archived||0,members:c.members||0}},inbox:safeProxy('inbox',{list:{items:[],total:0,pending:0,unsupported:true}}),approvals:safeProxy('approvals',{list:{items:[],total:0,pending:0,unsupported:true}}),usage:safeProxy('usage',{summary:{available:false,configured:false,unsupported:true}}),budget:safeProxy('budget',{get:{available:false,alert:false,unsupported:true}}),tasks:safeProxy('tasks',{gate:{unknown:true,unsupported:true}}),templates:safeProxy('templates',{list:{items:[],total:0,unsupported:true}}),context:safeProxy('context',{summary:{unknown:true,unsupported:true}}),projects:{list:function(a){return mutate('projects.list',a||{})},create:function(a){return mutate('projects.create',a||{})},get:function(a){return mutate('projects.get',a||{})},setTeam:function(a){return mutate('projects.setTeam',a||{})},workflow:{get:function(a){return mutate('projects.workflow.get',a||{})},set:function(a){return mutate('projects.workflow.set',a||{})}},brief:{get:function(a){return mutate('projects.brief.get',a||{})},set:function(a){return mutate('projects.brief.set',a||{})},append:function(a){return mutate('projects.brief.append',a||{})},summary:function(a){return mutate('projects.brief.summary',a||{})}}},sessions:safeProxy('sessions',{list:{items:[],unsupported:true}}),health:safeProxy('health',{lights:{available:false,unsupported:true,lights:{}}}),agents:safeProxy('agents',{live:{items:[],unsupported:true},summary:{counts:{},unsupported:true}}),scheduler:safeProxy('scheduler',{status:{available:false,unsupported:true,queued:0}}),memory:safeProxy('memory',{list:{items:[],total:0,unsupported:true}}),teams:proxy('teams'),members:proxy('members'),roles:(function(){const base=proxy('roles');return new Proxy({},{get:function(_,k){return k==='skills'?proxy('roles.skills'):base[k]}})})(),runs:proxy('runs'),builder:proxy('builder')};
 TC.createHost=function(){return remote};
})();
