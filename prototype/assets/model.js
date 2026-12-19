/* 团队控制台 · phase-1 原型 —— 数据模型、校验与派生视图
 *
 * 严格对齐 `02-data-model.md`：
 *  - Team / Role 带 schemaVersion、UTC ISO 时间、revision；
 *  - 身份规则：不可变 id + 可变 displayName；Member 另有 roleId / roleName；
 *  - 团队定义零项目字段（只有 defaults.projectHint 提示）；
 *  - 运行记录 Run 必带 workspaceKey（ws1_ + sha256 前 12 位），按项目隔离。
 *
 * 本文件是纯函数（不碰 localStorage / fetch / DOM），第二阶段可直接复用。
 */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});

  const SCHEMA_VERSION = 1;
  const STORAGE_KEY = 'team-console:data:v1';
  const THEME_KEY = 'team-console:theme';
  const UI_KEY = 'team-console:ui:v1';
  const INSTANCE_KEY = 'team-console:instance';

  const LIMITS = {
    teamName: 64,
    teamDesc: 2000,
    teamGoal: 4000,
    tags: 16,
    tagLength: 32,
    memberName: 32,
    memberPromptAppend: 20000,
    maxMembers: 32,
    roleName: 64,
    roleDisplayName: 64,
    roleDesc: 4000,
    prompt: 100000,
    fallbacks: 15,
    skills: 64,
    writeScopes: 16,
    teams: 500,
    roles: 100,
    runs: 500
  };

  const TEAM_STATES = ['active', 'archived'];
  const RUN_STATES = ['staged', 'running', 'pausing', 'paused', 'resuming', 'partial', 'completed', 'failed', 'aborted'];
  const MEMBER_RUN_STATUSES = ['idle', 'running', 'failed', 'done'];
  const MEMBER_ACTIVITIES = ['running', 'inactive', 'unknown'];
  const TASK_STATUSES = ['pending', 'claimed', 'in_progress', 'completed', 'failed', 'cancelled', 'deleted'];
  const MESSAGE_KINDS = ['assign', 'report', 'direct', 'system', 'handoff'];
  const DELIVERY_STATES = ['queued', 'claimed', 'delivered', 'read', 'discarded', 'failed'];
  const TS_SOURCES = ['event', 'jsonl', 'runlog', 'local'];
  const TIMELINE_EVENT_TYPES = ['created', 'claimed', 'started', 'in_progress', 'completed', 'failed', 'cancelled', 'reassigned', 'paused', 'resumed', 'archived', 'message'];

  const TEAM_STATE_META = {
    active: { label: '启用', tone: 'ok' },
    archived: { label: '已归档', tone: 'muted' }
  };
  const RUN_STATE_META = {
    staged: { label: '待审批', tone: 'warn' },
    running: { label: '运行中', tone: 'ok' },
    pausing: { label: '暂停中', tone: 'warn' },
    paused: { label: '已暂停', tone: 'warn' },
    resuming: { label: '恢复中', tone: 'warn' },
    partial: { label: '部分异常', tone: 'danger' },
    completed: { label: '已完成', tone: 'muted' },
    failed: { label: '失败', tone: 'danger' },
    aborted: { label: '已中止', tone: 'muted' },
    stopped: { label: '已停止', tone: 'muted' },
    archived: { label: '已归档', tone: 'muted' }
  };
  const MEMBER_RUN_STATUS_META = {
    idle: { label: '空闲', tone: 'muted' },
    running: { label: '运行中', tone: 'ok' },
    failed: { label: '异常', tone: 'danger' },
    done: { label: '已完成', tone: 'muted' },
    stopped: { label: '已停止', tone: 'muted' },
    paused: { label: '已暂停', tone: 'warn' },
    archived: { label: '已归档', tone: 'muted' }
  };

  const ROUTE_DEFAULT = { provider: 'skyze', model: 'deepseek-v4.1-flash-1017', reasoningEffort: 'high', fast: false };

  /** 团队协作工具：平台注入，任何角色/成员都不能关闭（02 §9.2 规则 4）。 */
  const TEAM_TOOLS = ['agent_teams_claim_task', 'agent_teams_update_task', 'agent_teams_send_message', 'agent_teams_status'];

  // ---------------------------------------------------------------- helpers
  function isPlainObject(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function str(v, fallback) { return typeof v === 'string' ? v : (fallback == null ? '' : fallback); }
  function num(v, fallback) { return typeof v === 'number' && Number.isFinite(v) ? v : fallback; }
  function bool(v, fallback) { return typeof v === 'boolean' ? v : fallback; }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function trim(v) { return String(v == null ? '' : v).trim(); }
  function nowIso() { return new Date().toISOString(); }
  function isoFrom(ms) { return new Date(ms).toISOString(); }
  function isIso(v) { return typeof v === 'string' && !Number.isNaN(Date.parse(v)); }
  function timeValue(v) { return isIso(v) ? Date.parse(v) : 0; }
  function maxIso(a, b) { return timeValue(a) >= timeValue(b) ? a : b; }

  function randomHex(n) {
    const bytes = new Uint8Array(Math.ceil(n / 2));
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('').slice(0, n);
  }
  function genTeamId() { return 't_' + randomHex(8); }
  function genMemberId() { return 'm_' + randomHex(8); }
  function genRunId() {
    const stamp = Date.now().toString(36).toUpperCase().padStart(9, '0');
    return 'r_' + stamp + randomHex(4).toUpperCase();
  }

  // ---------------------------------------------------------------- sha256 / workspaceKey
  const SHA_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
  function sha256Hex(input) {
    const bytes = new TextEncoder().encode(String(input));
    const padded = new Uint8Array((((bytes.length + 9) >> 6) + 1) << 6);
    padded.set(bytes);
    padded[bytes.length] = 0x80;
    const view = new DataView(padded.buffer);
    const bitLen = bytes.length * 8;
    view.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000));
    view.setUint32(padded.length - 4, bitLen >>> 0);
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const w = new Uint32Array(64);
    for (let off = 0; off < padded.length; off += 64) {
      for (let t = 0; t < 16; t += 1) w[t] = view.getUint32(off + t * 4);
      for (let t = 16; t < 64; t += 1) {
        const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
      }
      let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (let t = 0; t < 64; t += 1) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + SHA_K[t] + w[t]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    return H.map(x => x.toString(16).padStart(8, '0')).join('');
  }

  function normalizeWorkspacePath(input) {
    let s = trim(input).replace(/\//g, '\\');
    if (!/^[A-Za-z]:\\/.test(s)) return '';
    s = s.replace(/\\+/g, '\\').replace(/\\+$/, '');
    if (s.length <= 2) s += '\\';
    return s.toLowerCase();
  }
  function isAbsoluteWorkspacePath(input) {
    const s = trim(input);
    return /^[A-Za-z]:[\\/]/.test(s) || /^\\\\[^\\]+\\/.test(s);
  }
  function workspaceKeyForPath(input) {
    const normalized = normalizeWorkspacePath(input);
    if (!normalized) return '';
    return 'ws1_' + sha256Hex(normalized.replace(/\\/g, '/')).slice(0, 12);
  }
  function projectKeyForPath(input) {
    return workspaceKeyForPath(input);
  }

  // ---------------------------------------------------------------- factories
  function defaultReviewPolicy() {
    return { requirementsMinRounds: 1, requirementsMaxRounds: 4, codeMaxRounds: 3, maxRepairAttempts: 2, requiredReviewers: [] };
  }
  function defaultDefaults() {
    return {
      model: Object.assign({}, ROUTE_DEFAULT),
      projectHint: '',
      maxMembers: 8,
      requireApproval: true,
      reviewPolicy: defaultReviewPolicy()
    };
  }
  function defaultMemberOverrides() {
    return { promptAppend: '', model: null, tools: { allow: null, deny: [] }, skills: [], writeScopes: [] };
  }

  function createTeam(input) {
    const now = nowIso();
    const defaults = defaultDefaults();
    if (isPlainObject(input.defaults)) {
      const d = input.defaults;
      const route = normalizeRoute(d.model);
      if (route) defaults.model = route;
      defaults.projectHint = trim(d.projectHint != null ? d.projectHint : d.workspaceHint);
      defaults.maxMembers = num(d.maxMembers, defaults.maxMembers);
      defaults.requireApproval = bool(d.requireApproval, defaults.requireApproval);
      if (isPlainObject(d.reviewPolicy)) Object.assign(defaults.reviewPolicy, d.reviewPolicy);
    }
    return {
      schemaVersion: SCHEMA_VERSION,
      id: input.id || genTeamId(),
      displayName: trim(input.displayName),
      description: trim(input.description),
      goal: trim(input.goal),
      tags: Array.isArray(input.tags) ? input.tags.slice(0, LIMITS.tags) : [],
      defaults: defaults,
      members: Array.isArray(input.members) ? input.members.map(createMember) : [],
      state: TEAM_STATES.includes(input.state) ? input.state : 'active',
      archivedAt: input.archivedAt == null ? null : str(input.archivedAt),
      createdAt: input.createdAt || now,
      updatedAt: input.updatedAt || now,
      revision: num(input.revision, 1),
      audit: Array.isArray(input.audit) ? input.audit.slice() : [],
      ext: isPlainObject(input.ext) ? clone(input.ext) : {}
    };
  }

  function createMember(input) {
    const now = nowIso();
    const ov = Object.assign(defaultMemberOverrides(), isPlainObject(input.overrides) ? input.overrides : {});
    const tools = isPlainObject(ov.tools) ? ov.tools : {};
    return {
      id: input.id || genMemberId(),
      displayName: trim(input.displayName),
      roleId: trim(input.roleId),
      roleName: trim(input.roleName) || trim(input.roleId),
      overrides: {
        promptAppend: str(ov.promptAppend),
        model: ov.model ? normalizeRoute(ov.model) : null,
        tools: {
          allow: Array.isArray(tools.allow) ? tools.allow.slice() : null,
          deny: Array.isArray(tools.deny) ? tools.deny.slice() : []
        },
        skills: Array.isArray(ov.skills) ? ov.skills.slice() : [],
        writeScopes: Array.isArray(ov.writeScopes) ? ov.writeScopes.map(trim).filter(Boolean) : []
      },
      enabled: bool(input.enabled, true),
      order: num(input.order, 0),
      createdAt: input.createdAt || now,
      updatedAt: input.updatedAt || now
    };
  }

  function createRole(input) {
    const now = nowIso();
    const id = trim(input.id || input.roleName);
    return {
      schemaVersion: SCHEMA_VERSION,
      id: id,
      roleName: trim(input.roleName) || id,
      displayName: trim(input.displayName) || id,
      description: trim(input.description),
      prompt: str(input.prompt),
      provider: str(input.provider, ROUTE_DEFAULT.provider),
      model: str(input.model, ROUTE_DEFAULT.model),
      reasoningEffort: str(input.reasoningEffort, ROUTE_DEFAULT.reasoningEffort),
      fast: bool(input.fast, false),
      fallbacks: Array.isArray(input.fallbacks) ? input.fallbacks.map(normalizeRoute).filter(Boolean) : [],
      tools: Array.isArray(input.tools) ? Array.from(new Set(input.tools)) : [],
      skills: Array.isArray(input.skills) ? Array.from(new Set(input.skills)) : [],
      enabled: bool(input.enabled, false),
      legacy: isPlainObject(input.legacy) ? clone(input.legacy) : null,
      createdAt: input.createdAt || now,
      updatedAt: input.updatedAt || now,
      revision: num(input.revision, 1)
    };
  }

  function createRun(team, workspacePath, input) {
    const path = trim(workspacePath);
    const state = RUN_STATES.includes(input && input.state) ? input.state : 'staged';
    const members = (team.members || []).filter(m => m.enabled).map((m, i) => ({
      memberId: m.id,
      displayName: m.displayName,
      roleId: m.roleId,
      roleName: m.roleName,
      sessionId: '',
      roleSnapshot: { prompt: '', promptSha256: '', provider: '', model: '', tools: [], skills: [] },
      selection: null,
      status: 'idle',
      activity: 'unknown',
      tokens: null,
      audit: null,
      output: '',
      order: i
    }));
    return {
      schemaVersion: SCHEMA_VERSION,
      runId: (input && input.runId) || genRunId(),
      teamId: team.id,
      projectKey: workspaceKeyForPath(path),
      projectRoot: path,
      captainSessionId: '',
      state: state,
      startedAt: nowIso(),
      endedAt: null,
      members: members,
      tasks: [],
      messages: [],
      events: [],
      stages: [],
      pausedAt: null,
      epoch: 0,
      ownerRestarted: false,
      ext: {},
      revision: 1
    };
  }

  /** 运行指标：只接受数字；来源只有 simulated（示例/模拟）或 host（真实遥测）。缺失即 null → UI 显示 N/A。 */
  function normalizeMetrics(raw) {
    if (!isPlainObject(raw)) return null;
    const inputTokens = num(raw.inputTokens, null);
    const outputTokens = num(raw.outputTokens, null);
    const cacheHitRate = num(raw.cacheHitRate, null);
    if (inputTokens == null && outputTokens == null && cacheHitRate == null) return null;
    return {
      inputTokens: inputTokens,
      outputTokens: outputTokens,
      cacheHitRate: cacheHitRate != null && cacheHitRate >= 0 && cacheHitRate <= 1 ? cacheHitRate : null,
      source: raw.source === 'simulated' ? 'simulated' : 'host',
      updatedAt: isIso(raw.updatedAt) ? raw.updatedAt : null
    };
  }

  /** 任务：02 的任务板由官方 agentTeams 提供；原型用 run.tasks 缓存/模拟，字段保持可映射。 */
  function normalizeTask(raw, index) {
    if (!isPlainObject(raw)) return null;
    const id = trim(raw.id || raw.taskId);
    if (!id) return null;
    const dependencies = Array.isArray(raw.dependencies)
      ? raw.dependencies.map(trim).filter(Boolean)
      : (Array.isArray(raw.dependsOn) ? raw.dependsOn.map(trim).filter(Boolean) : []);
    return {
      id: id,
      title: trim(raw.title || raw.subject) || id,
      description: str(raw.description),
      status: TASK_STATUSES.includes(raw.status) ? raw.status : 'pending',
      assigneeMemberId: trim(raw.assigneeMemberId || raw.assignee),
      assigneeName: trim(raw.assigneeName),
      dependencies: Array.from(new Set(dependencies)),
      kind: str(raw.kind, 'work'),
      startedAt: isIso(raw.startedAt) ? raw.startedAt : null,
      endedAt: isIso(raw.endedAt) ? raw.endedAt : null,
      output: str(raw.output),
      verdict: raw.verdict == null ? null : str(raw.verdict),
      attempt: num(raw.attempt, 1),
      order: num(raw.order, index),
      simulated: bool(raw.simulated, false)
    };
  }

  /** 消息模型（与 07-collab-spec §1 同形）。缺 ts / 引用非法 → 返回 null（不生成消息）。 */
  function normalizeMessage(raw, context) {
    if (!isPlainObject(raw)) return null;
    const ctx = context || {};
    const id = trim(raw.id);
    const ts = raw.ts;
    const from = trim(raw.from);
    const to = Array.isArray(raw.to) ? raw.to.map(trim).filter(Boolean).slice(0, 32) : [];
    const text = str(raw.text);
    if (!id || !isIso(ts) || !from || !to.length || !text.trim()) return null;
    const truncated = bool(raw.truncated, false) || text.length > 8000;
    const kind = MESSAGE_KINDS.includes(raw.kind) ? raw.kind : 'direct';
    const deliveryState = DELIVERY_STATES.includes(raw.deliveryState) ? raw.deliveryState : 'delivered';
    const evidence = Array.isArray(raw.evidence) ? raw.evidence.slice(0, 8).filter(e => isPlainObject(e) && trim(e.type) && trim(e.ref)).map(e => ({
      type: trim(e.type), ref: trim(e.ref), at: isIso(e.at) ? e.at : null, note: str(e.note)
    })) : [];
    return {
      schemaVersion: SCHEMA_VERSION,
      id: id,
      teamId: trim(raw.teamId) || trim(ctx.teamId),
      runId: raw.runId === null ? null : (trim(raw.runId) || trim(ctx.runId) || null),
      ts: ts,
      tsSource: TS_SOURCES.includes(raw.tsSource) ? raw.tsSource : 'local',
      from: from,
      fromSessionId: trim(raw.fromSessionId) || null,
      to: to,
      toSessionIds: Array.isArray(raw.toSessionIds) ? raw.toSessionIds.map(trim).filter(Boolean) : [],
      kind: kind,
      subtype: trim(raw.subtype) || null,
      taskId: trim(raw.taskId) || null,
      text: truncated ? text.slice(0, 8000) : text,
      truncated: truncated,
      deliveryState: deliveryState,
      evidence: evidence,
      sourceKey: trim(raw.sourceKey) || null
    };
  }

  function normalizeTimelineEvent(raw, index) {
    if (!isPlainObject(raw)) return null;
    const ts = raw.ts;
    if (!isIso(ts)) return null;
    const type = TIMELINE_EVENT_TYPES.includes(raw.type) ? raw.type : null;
    if (!type) return null;
    return {
      id: trim(raw.id) || ('ev_' + index),
      seq: num(raw.seq, index + 1),
      ts: ts,
      type: type,
      taskId: trim(raw.taskId) || null,
      memberId: trim(raw.memberId) || null,
      label: str(raw.label),
      source: trim(raw.source) || 'runlog'
    };
  }

  function normalizeStage(raw, index) {
    if (!isPlainObject(raw)) return null;
    const id = trim(raw.id) || ('stage-' + (index + 1));
    const taskIds = Array.isArray(raw.taskIds) ? raw.taskIds.map(trim).filter(Boolean) : [];
    if (!taskIds.length) return null;
    return { id: id, title: trim(raw.title) || id, taskIds: taskIds };
  }

  function attachProjectAlias(snapshot) {
    if (!snapshot || !isPlainObject(snapshot.project)) return snapshot;
    if (!Object.getOwnPropertyDescriptor(snapshot, 'workspace')) {
      Object.defineProperty(snapshot, 'workspace', {
        get() { return this.project; },
        set(value) { this.project = value; },
        enumerable: false,
        configurable: true
      });
    }
    return snapshot;
  }

  function emptySnapshot(workspacePath) {
    return attachProjectAlias({
      schemaVersion: SCHEMA_VERSION,
      now: nowIso(),
      project: {
        key: workspaceKeyForPath(workspacePath || 'D:\\Projects'),
        path: workspacePath || 'D:\\Projects',
        title: workspaceTitle(workspacePath || 'D:\\Projects')
      },
      teams: [],
      roles: [],
      runs: []
    });
  }

  function workspaceTitle(path) {
    const parts = trim(path).replace(/\//g, '\\').split('\\').filter(Boolean);
    return parts.length ? parts[parts.length - 1] : 'workspace';
  }

  // ---------------------------------------------------------------- route helpers
  function normalizeRoute(route) {
    if (!isPlainObject(route)) return null;
    const provider = trim(route.provider);
    const model = trim(route.model);
    if (!provider || !model) return null;
    const entry = findModel(provider, model);
    return {
      provider: provider,
      model: model,
      reasoningEffort: trim(route.reasoningEffort) || (entry && entry.efforts[0]) || 'medium',
      fast: bool(route.fast, entry ? !!entry.fast : false)
    };
  }
  function routeEqual(a, b) {
    if (!a || !b) return a === b;
    return a.provider === b.provider && a.model === b.model &&
      (a.reasoningEffort || 'medium') === (b.reasoningEffort || 'medium') && !!a.fast === !!b.fast;
  }

  // ---------------------------------------------------------------- lookups
  function findTeam(snapshot, teamId) {
    return (snapshot && snapshot.teams ? snapshot.teams : []).find(t => t.id === teamId) || null;
  }
  function findRole(snapshot, roleId) {
    if (!roleId) return null;
    return (snapshot && snapshot.roles ? snapshot.roles : []).find(r => r.id === roleId || r.roleName === roleId) || null;
  }
  function findMember(team, memberId) {
    return (team && team.members ? team.members : []).find(m => m.id === memberId) || null;
  }
  function findRun(snapshot, runId) {
    return (snapshot && snapshot.runs ? snapshot.runs : []).find(r => r.runId === runId) || null;
  }
  function findModel(provider, model) {
    return TC.fixtures.MODELS.find(m => m.provider === provider && m.model === model) || null;
  }
  function modelLabel(routeOrProvider, maybeModel) {
    let provider = routeOrProvider;
    let model = maybeModel;
    if (isPlainObject(routeOrProvider)) { provider = routeOrProvider.provider; model = routeOrProvider.model; }
    if (!provider) return '跟随角色';
    const entry = findModel(provider, model);
    return entry ? entry.label : provider + '/' + model;
  }
  function routeText(route) {
    if (!route) return '跟随角色';
    return route.provider + '/' + route.model + ' · ' + (route.reasoningEffort || 'medium') + (route.fast ? ' · fast' : '');
  }
  function roleOptions(snapshot) {
    return (snapshot.roles || []).slice().sort((a, b) => {
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
      return a.displayName.localeCompare(b.displayName, 'zh-Hans-CN');
    });
  }
  function roleUsage(snapshot, roleId) {
    const out = [];
    (snapshot.teams || []).forEach(team => {
      const members = (team.members || []).filter(m => m.roleId === roleId);
      if (members.length) out.push({ team: team, members: members });
    });
    return out;
  }
  function roleUsageCount(snapshot, roleId) {
    return roleUsage(snapshot, roleId).reduce((n, x) => n + x.members.length, 0);
  }

  function runsForTeam(snapshot, teamId, workspaceKey) {
    return (snapshot.runs || [])
      .filter(r => r.teamId === teamId && (!workspaceKey || r.projectKey === workspaceKey))
      .sort((a, b) => timeValue(b.startedAt) - timeValue(a.startedAt));
  }
  function latestRunForTeam(snapshot, teamId, workspaceKey) {
    return runsForTeam(snapshot, teamId, workspaceKey)[0] || null;
  }
  function runMemberStatus(run, memberId) {
    if (!run) return null;
    const row = (run.members || []).find(m => m.memberId === memberId);
    return row ? row.status : null;
  }
  function teamRunSummary(snapshot, team, workspaceKey) {
    if (team.state === 'archived') return { key: 'archived', label: '已归档', tone: 'muted', run: null };
    const run = latestRunForTeam(snapshot, team.id, workspaceKey);
    if (!run) return { key: 'not-run', label: '未运行', tone: 'muted', run: null };
    const meta = RUN_STATE_META[run.state] || RUN_STATE_META.staged;
    return { key: run.state, label: meta.label, tone: meta.tone, run: run };
  }
  function memberEffectiveTools(member, role) {
    const base = role ? role.tools.slice() : [];
    const deny = new Set((member.overrides.tools && member.overrides.tools.deny) || []);
    let allowed = base.filter(t => !deny.has(t));
    const allow = member.overrides.tools && member.overrides.tools.allow;
    if (Array.isArray(allow)) allowed = allowed.filter(t => allow.includes(t));
    return Array.from(new Set(allowed.concat(TEAM_TOOLS)));
  }
  function memberEffectiveSkills(member, role) {
    const base = role ? role.skills.slice() : [];
    return Array.from(new Set(base.concat(member.overrides.skills || [])));
  }
  function teamMemberModel(snapshot, team, member) {
    const role = findRole(snapshot, member.roleId);
    if (member.overrides.model) return { route: member.overrides.model, source: '成员覆盖' };
    if (role) return { route: { provider: role.provider, model: role.model, reasoningEffort: role.reasoningEffort, fast: role.fast }, source: '角色默认' };
    return { route: team.defaults.model, source: '团队默认' };
  }
  function roleColor(name) {
    const palette = ['#3f5fd6', '#17734f', '#8a5a00', '#b3261e', '#6b3fa0', '#1f5f9e', '#a04a1f', '#2f6d5a'];
    let sum = 0;
    for (let i = 0; i < String(name).length; i += 1) sum = (sum * 31 + String(name).charCodeAt(i)) >>> 0;
    return palette[sum % palette.length];
  }

  // ---------------------------------------------------------------- validation
  function validateTeamName(name, teams, excludeId) {
    const value = trim(name);
    if (!value) return '团队名不能为空';
    if (value.length > LIMITS.teamName) return '团队名最多 ' + LIMITS.teamName + ' 个字符';
    return '';
  }
  const RESERVED_MEMBER_NAMES = ['user', 'system', 'captain', '队长', '我', '本人', 'human', 'human-user', 'operator', 'owner'];
  function normalizeMemberName(name) {
    return trim(name).toLowerCase();
  }
  function isReservedMemberName(name) {
    return RESERVED_MEMBER_NAMES.includes(normalizeMemberName(name));
  }
  function validateMemberName(name, team, excludeId) {
    const value = trim(name);
    if (!value) return '成员名不能为空';
    if (value.length > LIMITS.memberName) return '成员名最多 ' + LIMITS.memberName + ' 个字符';
    if (isReservedMemberName(value)) return '该名称是系统/人类保留名，请换一个';
    if ((team.members || []).some(m => m.id !== excludeId && m.displayName.trim().toLowerCase() === value.toLowerCase())) {
      return '团队内已有同名成员（忽略大小写）';
    }
    return '';
  }
  function validateRoleName(name, roles, excludeId) {
    const value = trim(name);
    if (!value) return '分发名不能为空';
    if (value.length > LIMITS.roleName) return '分发名最多 ' + LIMITS.roleName + ' 个字符';
    if (!/^[a-z][a-z0-9-]*$/.test(value)) return '分发名只能用小写字母、数字和连字符，且以字母开头';
    if ((roles || []).some(r => r.id !== excludeId && (r.roleName === value || r.id === value))) return '分发名已被占用';
    return '';
  }
  function validateRoute(route) {
    const errors = {};
    if (!isPlainObject(route)) return { route: '模型路由无效' };
    if (!trim(route.provider)) errors.provider = '请选择供应商';
    if (!trim(route.model)) errors.model = '请选择模型';
    else if (!findModel(route.provider, route.model)) errors.model = '模型不在目录中：' + route.provider + '/' + route.model;
    else if (route.fast && !findModel(route.provider, route.model).fast) errors.fast = '该模型未启用 Fast 路由';
    return errors;
  }
  function validateTeamDraft(draft, snapshot, team) {
    const errors = {};
    const defaults = isPlainObject(draft.defaults) ? draft.defaults : draft;
    const nameError = validateTeamName(draft.displayName, snapshot.teams, team ? team.id : null);
    if (nameError) errors.displayName = nameError;
    if (trim(draft.description).length > LIMITS.teamDesc) errors.description = '描述最多 ' + LIMITS.teamDesc + ' 个字符';
    if (trim(draft.goal).length > LIMITS.teamGoal) errors.goal = '目标最多 ' + LIMITS.teamGoal + ' 个字符';
    const tags = Array.isArray(draft.tags) ? draft.tags : [];
    if (tags.length > LIMITS.tags) errors.tags = '标签最多 ' + LIMITS.tags + ' 个';
    if (tags.some(t => trim(t).length > LIMITS.tagLength)) errors.tags = '单个标签最多 ' + LIMITS.tagLength + ' 个字符';
    const max = Number(defaults.maxMembers);
    if (!Number.isInteger(max) || max < 1 || max > LIMITS.maxMembers) errors.maxMembers = '成员上限需为 1–' + LIMITS.maxMembers + ' 的整数';
    else if (team && team.members.length > max) errors.maxMembers = '已有 ' + team.members.length + ' 个成员，上限不能低于该数量';
    if (trim(defaults.projectHint) && !isAbsoluteWorkspacePath(defaults.projectHint)) {
      errors.projectHint = '项目提示需为绝对路径（如 D:\\Projects），或留空';
    }
    const routeErrors = validateRoute(defaults.model);
    Object.keys(routeErrors).forEach(k => { errors['model.' + k] = routeErrors[k]; });
    const rp = defaults.reviewPolicy || {};
    ['requirementsMinRounds', 'requirementsMaxRounds', 'codeMaxRounds', 'maxRepairAttempts'].forEach(key => {
      const v = Number(rp[key]);
      if (!Number.isInteger(v) || v < 1 || v > 20) errors[key] = '需为 1–20 的整数';
    });
    if (!errors.requirementsMinRounds && !errors.requirementsMaxRounds &&
        Number(rp.requirementsMaxRounds) < Number(rp.requirementsMinRounds)) {
      errors.requirementsMaxRounds = '需求最大轮次不能小于最小轮次';
    }
    if (draft.requireApproval === false && draft.requireApproval !== 0) {
      // 布尔值允许；这里不做处理，保留可读性
    }
    return errors;
  }
  function validateRoleDraft(draft, snapshot, existingId) {
    const errors = {};
    if (!existingId) {
      const nameError = validateRoleName(draft.roleName, snapshot.roles);
      if (nameError) errors.roleName = nameError;
    }
    const display = trim(draft.displayName);
    if (!display) errors.displayName = '显示名不能为空';
    else if (display.length > LIMITS.roleDisplayName) errors.displayName = '显示名最多 ' + LIMITS.roleDisplayName + ' 个字符';
    if (!trim(draft.description)) errors.description = '职责描述不能为空（供模型判断何时使用该角色）';
    else if (trim(draft.description).length > LIMITS.roleDesc) errors.description = '职责描述最多 ' + LIMITS.roleDesc + ' 个字符';
    if (!trim(draft.prompt)) errors.prompt = '提示词不能为空';
    else if (str(draft.prompt).length > LIMITS.prompt) errors.prompt = '提示词最多 ' + LIMITS.prompt + ' 个字符';
    const routeErrors = validateRoute(draft);
    Object.keys(routeErrors).forEach(k => { errors['route.' + k] = routeErrors[k]; });
    const fallbacks = Array.isArray(draft.fallbacks) ? draft.fallbacks : [];
    if (fallbacks.length > LIMITS.fallbacks) errors.fallbacks = '回退链最多 ' + LIMITS.fallbacks + ' 条';
    const seen = new Set();
    fallbacks.forEach((r, i) => {
      const e = validateRoute(r);
      const first = Object.keys(e)[0];
      if (first) errors['fallbacks.' + i] = '回退 #' + (i + 1) + '：' + e[first];
      const key = [r.provider, r.model, r.reasoningEffort || 'medium', !!r.fast].join('|');
      if (seen.has(key)) errors['fallbacks.' + i] = '回退 #' + (i + 1) + ' 与前面的路由重复';
      seen.add(key);
    });
    const tools = Array.isArray(draft.tools) ? draft.tools : [];
    const unknownTools = tools.filter(t => !TC.fixtures.TOOL_BY_NAME[t]);
    if (unknownTools.length) errors.tools = '未知工具：' + unknownTools.join('、');
    else if (!tools.length) errors.tools = '至少勾选 1 个工具';
    const teamTools = tools.filter(t => TEAM_TOOLS.includes(t));
    if (teamTools.length) errors.tools = '团队协作工具由平台注入，不从角色白名单勾选：' + teamTools.join('、');
    const skills = Array.isArray(draft.skills) ? draft.skills : [];
    if (skills.length > LIMITS.skills) errors.skills = '技能最多 ' + LIMITS.skills + ' 个';
    const unknownSkills = skills.filter(s => !TC.fixtures.SKILL_BY_NAME[s]);
    if (unknownSkills.length) errors.skills = '未知技能：' + unknownSkills.join('、');
    return errors;
  }
  function validateMemberDraft(draft, team, snapshot, excludeId) {
    const errors = {};
    const nameError = validateMemberName(draft.displayName, team, excludeId);
    if (nameError) errors.displayName = nameError;
    const role = findRole(snapshot, draft.roleId);
    if (!trim(draft.roleId)) errors.roleId = '必须绑定角色';
    else if (!role) errors.roleId = '角色不存在，请重新选择';
    const overrides = draft.overrides || {};
    if (str(overrides.promptAppend).length > LIMITS.memberPromptAppend) errors.promptAppend = '追加提示词最多 ' + LIMITS.memberPromptAppend + ' 字符';
    if (overrides.model) {
      const e = validateRoute(overrides.model);
      const first = Object.keys(e)[0];
      if (first) errors.model = e[first];
    }
    const tools = overrides.tools || {};
    const allow = Array.isArray(tools.allow) ? tools.allow : null;
    const deny = Array.isArray(tools.deny) ? tools.deny : [];
    if (role) {
      if (allow) {
        const outside = allow.filter(t => !role.tools.includes(t));
        if (outside.length) errors.tools = '不能扩权：角色白名单外：' + outside.join('、');
        if (allow.some(t => TEAM_TOOLS.includes(t))) errors.tools = '团队协作工具不可通过允许清单重复声明';
      }
      const denyOutside = deny.filter(t => !role.tools.includes(t));
      if (denyOutside.length) errors.tools = '只能收窄角色已有工具：' + denyOutside.join('、');
    }
    const deniedTeamTools = deny.filter(t => TEAM_TOOLS.includes(t));
    if (deniedTeamTools.length) errors.tools = '团队协作工具不可禁用：' + deniedTeamTools.join('、');
    const skills = Array.isArray(overrides.skills) ? overrides.skills : [];
    const unknownSkills = skills.filter(s => !TC.fixtures.SKILL_BY_NAME[s]);
    if (unknownSkills.length) errors.skills = '未知技能：' + unknownSkills.join('、');
    if (role && skills.some(s => role.skills.includes(s))) errors.skills = '该技能已由角色提供，只能追加新技能';
    if (Array.isArray(overrides.writeScopes) && overrides.writeScopes.length > LIMITS.writeScopes) errors.writeScopes = '写范围最多 ' + LIMITS.writeScopes + ' 条';
    return errors;
  }
  function hasErrors(errors) { return Object.keys(errors || {}).length > 0; }

  // ---------------------------------------------------------------- preflight / health
  function preflight(team, snapshot) {
    team.defaults = team.defaults || {};
    if (team.defaults.maxMembers === undefined) team.defaults.maxMembers = 8;
    const errors = [];
    const warnings = [];
    if (team.state === 'archived') errors.push({ code: 'tc/archived', title: '团队已归档', detail: '归档团队不可拉起；请先恢复为启用状态。' });
    const members = team.members || [];
    const enabled = members.filter(m => m.enabled);
    if (!members.length) errors.push({ code: 'tc/validation', title: '没有成员', detail: '至少添加 1 个成员并绑定角色。' });
    else if (!enabled.length) errors.push({ code: 'tc/validation', title: '所有成员均已停用', detail: '至少启用 1 个成员。' });
    if (members.length > team.defaults.maxMembers) errors.push({ code: 'tc/validation', title: '成员数超过上限', detail: '当前 ' + members.length + ' 人，上限 ' + team.defaults.maxMembers + ' 人。' });
    enabled.forEach(m => {
      m.overrides = m.overrides || {};
      m.overrides.tools = m.overrides.tools || {};
      const role = findRole(snapshot, m.roleId);
      if (!role) {
        errors.push({ code: 'tc/validation', title: '成员「' + m.displayName + '」角色不存在', detail: 'roleId=' + m.roleId + '，请重新绑定角色。' });
      } else if (!role.enabled) {
        errors.push({ code: 'tc/validation', title: '成员「' + m.displayName + '」角色已停用', detail: '角色「' + role.displayName + '」需先在角色库启用。' });
      } else if (!(role.tools || []).length) {
        errors.push({ code: 'tc/unknown-tool', title: '角色「' + role.displayName + '」工具白名单为空', detail: '至少保留 1 个工具。' });
      }
      const unknownTools = ((m.overrides.tools && m.overrides.tools.allow) || []).filter(t => !role || !(role.tools || []).includes(t));
      if (unknownTools.length) errors.push({ code: 'tc/tool-escalation', title: '成员「' + m.displayName + '」尝试扩权', detail: unknownTools.join('、') });
      if (m.overrides.tools && m.overrides.tools.deny && m.overrides.tools.deny.some(t => TEAM_TOOLS.includes(t))) {
        errors.push({ code: 'tc/tool-escalation', title: '成员「' + m.displayName + '」禁用了团队协作工具', detail: m.overrides.tools.deny.join('、') });
      }
      if (!role && !trim(m.overrides.promptAppend)) {
        warnings.push({ code: 'tc/validation', title: '成员「' + m.displayName + '」没有角色也没有追加提示词', detail: '拉起后没有行为约束。' });
      }
    });
    if (!team.defaults.model) warnings.push({ code: 'tc/model-unset', title: '团队默认模型未配置', detail: '成员可跟随角色模型；请在设置中补齐默认模型。' });
    else if (!findModel(team.defaults.model.provider, team.defaults.model.model)) {
      errors.push({ code: 'tc/unknown-model', title: '团队默认模型不在目录中', detail: routeText(team.defaults.model) });
    }
    if (team.defaults.requireApproval) warnings.push({ code: 'tc/approval', title: '该团队要求先审后跑', detail: '拉起会先创建 staged 运行，需点「批准并启动」才真正开始（模拟）。' });
    return { errors: errors, warnings: warnings };
  }

  function healthIssues(team, snapshot, workspaceKey) {
    const issues = [];
    const pre = preflight(team, snapshot);
    pre.errors.forEach(e => issues.push({ id: e.code + ':' + e.title, severity: 'error', title: e.title, detail: e.detail }));
    if (team.defaults.projectHint && workspaceKey && workspaceKeyForPath(team.defaults.projectHint) !== workspaceKey) {
      issues.push({ id: 'project-hint', severity: 'info', title: '项目提示与当前项目不同', detail: '团队定义只是提示：' + team.defaults.projectHint + '；运行记录按实际启动目录隔离。' });
    }
    const disabledRoles = Array.from(new Set((team.members || []).map(m => m.roleId))).filter(id => {
      const r = findRole(snapshot, id);
      return !!r && !r.enabled;
    });
    if (disabledRoles.length) issues.push({ id: 'disabled-roles', severity: 'warn', title: disabledRoles.length + ' 个角色已停用', detail: '拉起时这些成员的会话会被拒绝。' });
    const run = latestRunForTeam(snapshot, team.id, workspaceKey);
    if (run) {
      const meta = RUN_STATE_META[run.state] || { label: run.state || '未知', tone: 'muted' };
      issues.push({ id: 'run', severity: run.state === 'failed' || run.state === 'partial' ? 'warn' : 'info', title: '当前项目最近运行：' + meta.label, detail: 'runId ' + run.runId + ' · ' + formatShortTime(run.startedAt) + '（' + run.projectKey + '）' });
    } else if (team.state === 'active') {
      issues.push({ id: 'no-run', severity: 'info', title: '当前项目还没有运行记录', detail: '团队定义可以跨项目复用；运行记录按项目隔离。' });
    }
    if (team.tags && team.tags.some(t => t === 'sample') || team.ext && team.ext.sample) {
      issues.push({ id: 'sample', severity: 'info', title: '这是示例数据', detail: '可在「数据与设置」一键清空示例团队。' });
    }
    if (!issues.length) issues.push({ id: 'ok', severity: 'ok', title: '定义检查通过', detail: '成员、角色与工具白名单均可用（预检为模拟）。' });
    return issues;
  }

  function roleHealth(role, snapshot) {
    const issues = [];
    if (!role.enabled) issues.push({ id: 'disabled', severity: 'warn', title: '角色已停用', detail: '停用角色不能拉起，但已启动成员的快照不受影响。' });
    if (!findModel(role.provider, role.model)) issues.push({ id: 'model', severity: 'warn', title: '模型不在目录中', detail: role.provider + '/' + role.model });
    if (!role.tools.length) issues.push({ id: 'tools', severity: 'error', title: '工具白名单为空', detail: '至少保留 1 个工具。' });
    const usage = roleUsageCount(snapshot, role.id);
    if (usage) issues.push({ id: 'usage', severity: 'info', title: usage + ' 个成员正在使用', detail: '改角色只影响之后的启动；已启动成员持有启动快照。' });
    if (!issues.length) issues.push({ id: 'ok', severity: 'ok', title: '角色配置完整', detail: '' });
    return issues;
  }

  function formatShortTime(iso) {
    if (!isIso(iso)) return '—';
    const d = new Date(iso);
    const pad = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  // ---------------------------------------------------------------- import normalization
  function normalizeSnapshot(raw) {
    const errors = [];
    const warnings = [];
    if (!isPlainObject(raw)) {
      errors.push({ path: '$', message: '文件内容不是 JSON 对象' });
      return { ok: false, errors: errors, warnings: warnings, data: null };
    }
    if (raw.schemaVersion != null && raw.schemaVersion !== SCHEMA_VERSION) {
      errors.push({ path: '$.schemaVersion', message: '未知 schemaVersion=' + raw.schemaVersion + '（当前 ' + SCHEMA_VERSION + '）' });
    }
    if (!Array.isArray(raw.teams)) errors.push({ path: '$.teams', message: '缺少 teams 数组' });
    if (!Array.isArray(raw.roles)) errors.push({ path: '$.roles', message: '缺少 roles 数组' });
    if (raw.runs != null && !Array.isArray(raw.runs)) errors.push({ path: '$.runs', message: 'runs 必须是数组' });
    if (errors.length) return { ok: false, errors: errors, warnings: warnings, data: null };
    if (raw.teams.length > LIMITS.teams) errors.push({ path: '$.teams', message: '团队数量超过上限 ' + LIMITS.teams });
    if (raw.roles.length > LIMITS.roles) errors.push({ path: '$.roles', message: '角色数量超过上限 ' + LIMITS.roles });

    const roles = [];
    raw.roles.forEach((r, i) => {
      const path = '$.roles[' + i + ']';
      if (!isPlainObject(r)) { errors.push({ path: path, message: '不是对象' }); return; }
      const id = trim(r.id || r.roleName);
      const roleName = trim(r.roleName || r.id);
      if (!id) { errors.push({ path: path + '.id', message: '缺少 id' }); return; }
      if (!/^[a-z][a-z0-9-]{0,63}$/.test(id)) errors.push({ path: path + '.id', message: 'id 不合法：' + id });
      if (roleName && roleName !== id) errors.push({ path: path + '.roleName', message: '原型要求 id 与 roleName 一致（Host 允许分离，需额外迁移）' });
      if (roles.some(x => x.id === id)) errors.push({ path: path + '.id', message: '角色 id 重复：' + id });
      const route = normalizeRoute({ provider: r.provider, model: r.model, reasoningEffort: r.reasoningEffort, fast: r.fast });
      if (!route) errors.push({ path: path + '.model', message: '缺少 provider/model' });
      else if (!findModel(route.provider, route.model)) warnings.push(path + '：模型 ' + routeText(route) + ' 不在 fixture 目录');
      const tools = Array.isArray(r.tools) ? r.tools.filter(t => typeof t === 'string') : [];
      const unknownTools = tools.filter(t => !TC.fixtures.TOOL_BY_NAME[t]);
      if (unknownTools.length) errors.push({ path: path + '.tools', message: '未知工具（成员作用域目录）：' + unknownTools.join('、') });
      const skills = Array.isArray(r.skills) ? r.skills.filter(s => typeof s === 'string') : [];
      const unknownSkills = skills.filter(s => !TC.fixtures.SKILL_BY_NAME[s]);
      if (unknownSkills.length) errors.push({ path: path + '.skills', message: '未知技能：' + unknownSkills.join('、') });
      if (str(r.prompt).length > LIMITS.prompt) errors.push({ path: path + '.prompt', message: '提示词超过 ' + LIMITS.prompt + ' 字符' });
      const fallbacks = (Array.isArray(r.fallbacks) ? r.fallbacks : []).map(normalizeRoute).filter(Boolean);
      if (fallbacks.length > LIMITS.fallbacks) errors.push({ path: path + '.fallbacks', message: '回退链超过 ' + LIMITS.fallbacks + ' 条' });
      roles.push(createRole({
        id: id, roleName: roleName || id, displayName: r.displayName, description: r.description, prompt: r.prompt,
        enabled: bool(r.enabled, false), provider: route ? route.provider : r.provider, model: route ? route.model : r.model,
        reasoningEffort: route ? route.reasoningEffort : r.reasoningEffort, fast: route ? route.fast : r.fast,
        fallbacks: fallbacks, tools: tools, skills: skills,
        createdAt: isIso(r.createdAt) ? r.createdAt : nowIso(), updatedAt: isIso(r.updatedAt) ? r.updatedAt : nowIso(),
        revision: num(r.revision, 1), legacy: r.legacy
      }));
    });

    const teams = [];
    raw.teams.forEach((t, i) => {
      const path = '$.teams[' + i + ']';
      if (!isPlainObject(t)) { errors.push({ path: path, message: '不是对象' }); return; }
      const id = trim(t.id);
      const displayName = trim(t.displayName);
      if (!id) { errors.push({ path: path + '.id', message: '缺少 id' }); return; }
      if (!/^t_[0-9a-f]{8}$/.test(id)) errors.push({ path: path + '.id', message: '团队 id 需匹配 t_[0-9a-f]{8}：' + id });
      if (!displayName) errors.push({ path: path + '.displayName', message: '缺少团队名' });
      else if (displayName.length > LIMITS.teamName) errors.push({ path: path + '.displayName', message: '团队名超过 ' + LIMITS.teamName + ' 字符' });
      if (teams.some(x => x.id === id)) errors.push({ path: path + '.id', message: '团队 id 重复：' + id });
      ['workspaceKey', 'workspacePath', 'sessionId', 'runId'].forEach(key => {
        if (Object.prototype.hasOwnProperty.call(t, key)) errors.push({ path: path + '.' + key, message: '团队定义中不允许运行态字段 ' + key + '（02 §9.2 规则 7）' });
      });
      const state = TEAM_STATES.includes(t.state) ? t.state : 'active';
      const defaults = defaultDefaults();
      if (isPlainObject(t.defaults)) {
        const route = normalizeRoute(t.defaults.model);
        if (route) defaults.model = route;
        else if (t.defaults.model) errors.push({ path: path + '.defaults.model', message: '默认模型路由无效' });
        defaults.projectHint = trim(t.defaults.projectHint != null ? t.defaults.projectHint : t.defaults.workspaceHint);
        if (defaults.projectHint && !isAbsoluteWorkspacePath(defaults.projectHint)) warnings.push(path + '.defaults.projectHint：不是绝对路径，只作提示');
        defaults.maxMembers = num(t.defaults.maxMembers, defaults.maxMembers);
        defaults.requireApproval = bool(t.defaults.requireApproval, defaults.requireApproval);
        if (isPlainObject(t.defaults.reviewPolicy)) Object.assign(defaults.reviewPolicy, t.defaults.reviewPolicy);
      }
      if (!Number.isInteger(defaults.maxMembers) || defaults.maxMembers < 1 || defaults.maxMembers > LIMITS.maxMembers) {
        errors.push({ path: path + '.defaults.maxMembers', message: 'maxMembers 需为 1–' + LIMITS.maxMembers });
      }
      const members = [];
      (Array.isArray(t.members) ? t.members : []).forEach((m, j) => {
        const mp = path + '.members[' + j + ']';
        if (!isPlainObject(m)) { errors.push({ path: mp, message: '不是对象' }); return; }
        const memberId = trim(m.id || m.memberId);
        const memberName = trim(m.displayName);
        if (!memberId) { errors.push({ path: mp + '.id', message: '缺少成员 id' }); return; }
        if (!/^m_[0-9a-f]{8}$/.test(memberId)) errors.push({ path: mp + '.id', message: '成员 id 需匹配 m_[0-9a-f]{8}：' + memberId });
        if (!memberName) errors.push({ path: mp + '.displayName', message: '缺少成员名' });
        if (members.some(x => x.id === memberId)) errors.push({ path: mp + '.id', message: '成员 id 重复：' + memberId });
        if (members.some(x => x.displayName.toLowerCase() === memberName.toLowerCase())) errors.push({ path: mp + '.displayName', message: '成员名重复（忽略大小写）：' + memberName });
        const roleId = trim(m.roleId);
        if (!roleId) errors.push({ path: mp + '.roleId', message: '缺少 roleId' });
        else if (!roles.some(r => r.id === roleId)) warnings.push(mp + '：角色 ' + roleId + ' 不存在，导入后需重新绑定');
        members.push(createMember({
          id: memberId, displayName: memberName, roleId: roleId,
          roleName: trim(m.roleName) || roleId,
          overrides: m.overrides, enabled: bool(m.enabled, true), order: num(m.order, j),
          createdAt: isIso(m.createdAt) ? m.createdAt : nowIso(),
          updatedAt: isIso(m.updatedAt) ? m.updatedAt : nowIso()
        }));
      });
      if (members.length > defaults.maxMembers) warnings.push(path + '：成员数超过上限，拉起时会被拦截');
      teams.push(createTeam({
        id: id, displayName: displayName, description: t.description, goal: t.goal, tags: t.tags,
        defaults: defaults, members: members, state: state,
        archivedAt: isIso(t.archivedAt) ? t.archivedAt : null,
        createdAt: isIso(t.createdAt) ? t.createdAt : nowIso(),
        updatedAt: isIso(t.updatedAt) ? t.updatedAt : nowIso(),
        revision: num(t.revision, 1),
        audit: Array.isArray(t.audit) ? t.audit.slice() : [],
        ext: isPlainObject(t.ext) ? t.ext : {}
      }));
    });

    const runs = [];
    (Array.isArray(raw.runs) ? raw.runs : []).forEach((r, i) => {
      const path = '$.runs[' + i + ']';
      if (!isPlainObject(r)) { errors.push({ path: path, message: '不是对象' }); return; }
      const runId = trim(r.runId);
      const teamId = trim(r.teamId);
      let workspacePath = trim(r.projectRoot != null ? r.projectRoot : r.workspacePath);
      let workspaceKey = trim(r.projectKey != null ? r.projectKey : r.workspaceKey);
      if (!runId) { errors.push({ path: path + '.runId', message: '缺少 runId' }); return; }
      if (!teams.some(t => t.id === teamId)) { warnings.push(path + '：团队 ' + teamId + ' 不存在，运行记录被忽略'); return; }
      if (!workspaceKey && workspacePath) workspaceKey = workspaceKeyForPath(workspacePath);
      if (!workspaceKey) { errors.push({ path: path + '.projectKey', message: '缺少 projectKey（02 要求不可为空）' }); return; }
      if (!workspacePath) { errors.push({ path: path + '.projectRoot', message: '缺少 projectRoot' }); return; }
      if (!RUN_STATES.includes(r.state)) errors.push({ path: path + '.state', message: '未知运行状态：' + r.state });
      const runMembers = (Array.isArray(r.members) ? r.members : []).map(m => ({
        memberId: trim(m.memberId),
        displayName: trim(m.displayName),
        roleId: trim(m.roleId),
        roleName: trim(m.roleName),
        sessionId: trim(m.sessionId),
        roleSnapshot: isPlainObject(m.roleSnapshot) ? clone(m.roleSnapshot) : { prompt: '', promptSha256: '', provider: '', model: '', tools: [], skills: [] },
        selection: isPlainObject(m.selection) ? clone(m.selection) : null,
        status: MEMBER_RUN_STATUSES.includes(m.status) ? m.status : 'idle',
        activity: MEMBER_ACTIVITIES.includes(m.activity) ? m.activity : 'unknown',
        tokens: isPlainObject(m.tokens) ? clone(m.tokens) : null,
        memoryCount: m.memoryCount == null ? null : num(m.memoryCount, null),
        audit: isPlainObject(m.audit) ? clone(m.audit) : null,
        output: str(m.output),
        order: num(m.order, 0)
      }));
      runs.push({
        schemaVersion: SCHEMA_VERSION,
        runId: runId,
        teamId: teamId,
        projectKey: workspaceKey,
        projectRoot: workspacePath,
        captainSessionId: trim(r.captainSessionId),
        state: RUN_STATES.includes(r.state) ? r.state : 'staged',
        startedAt: isIso(r.startedAt) ? r.startedAt : nowIso(),
        endedAt: isIso(r.endedAt) ? r.endedAt : null,
        members: runMembers,
        tasks: (Array.isArray(r.tasks) ? r.tasks : []).map(normalizeTask).filter(Boolean),
        messages: (Array.isArray(r.messages) ? r.messages : []).map(m => normalizeMessage(m, { teamId: teamId, runId: runId })).filter(Boolean),
        events: (Array.isArray(r.events) ? r.events : []).map(normalizeTimelineEvent).filter(Boolean).sort((a, b) => a.seq - b.seq),
        stages: (Array.isArray(r.stages) ? r.stages : []).map(normalizeStage).filter(Boolean),
        pausedAt: isIso(r.pausedAt) ? r.pausedAt : null,
        epoch: num(r.epoch, 0),
        ownerRestarted: bool(r.ownerRestarted, false),
        ext: isPlainObject(r.ext) ? clone(r.ext) : {},
        revision: num(r.revision, 1)
      });
    });

    const workspaceRaw = isPlainObject(raw.project) ? raw.project : (isPlainObject(raw.workspace) ? raw.workspace : null);
    const workspacePath = workspaceRaw && isAbsoluteWorkspacePath(workspaceRaw.path) ? trim(workspaceRaw.path) : 'D:\\Projects';
    const data = attachProjectAlias({
      schemaVersion: SCHEMA_VERSION,
      now: nowIso(),
      project: {
        key: workspaceKeyForPath(workspacePath),
        path: workspacePath,
        title: workspaceTitle(workspacePath)
      },
      teams: teams,
      roles: roles,
      runs: runs
    });
    return { ok: errors.length === 0, errors: errors, warnings: warnings, data: data };
  }

  // ---------------------------------------------------------------- command parsing
  const COMMAND_PATTERNS = [
    { intent: 'launch', re: /^(?:请)?(?:拉起|启动|运行|launch)\s*(?:团队)?\s*[：:]?\s*(.+)$/i, label: '拉起已有团队' },
    { intent: 'create-launch', re: /^(?:新建|创建|create)\s*(?:团队)?\s*[：:]?\s*(.+?)(?:[，,；;]\s*成员\s*[：:]\s*(.+))?$/i, label: '新建团队并进入启动向导' },
    { intent: 'add-member', re: /^(?:给|为)\s*(.+?)\s*(?:添加|增加|加)\s*(?:成员)?\s*[：:]?\s*(.+)$/i, label: '给团队加成员' },
    { intent: 'stop', re: /^(?:结束|停止|stop|中止)\s*(?:团队|运行)?\s*[：:]?\s*(.+)$/i, label: '结束团队运行' },
    { intent: 'pause', re: /^(?:暂停|pause)\s*(?:团队|运行)?\s*[：:]?\s*(.+)$/i, label: '暂停团队运行' }
  ];

  function stripSample(name) {
    return trim(name).replace(/^示例\s*[·•]\s*/, '');
  }

  function parseCommand(text, snapshot, workspaceKey) {
    const raw = trim(text);
    if (!raw) return { ok: false, intent: 'unknown', message: '命令为空。示例：拉起团队 量化系统重构' };
    let parsed = null;
    for (const p of COMMAND_PATTERNS) {
      const m = raw.match(p.re);
      if (m) { parsed = { intent: p.intent, label: p.label, match: m }; break; }
    }
    if (!parsed) {
      return {
        ok: false, intent: 'unknown',
        message: '没识别出意图。支持：拉起团队 <名称> / 新建团队 <名称>，成员：<角色…> / 给 <团队> 添加 <角色> / 暂停 <团队> / 结束 <团队>'
      };
    }
    const teams = snapshot.teams || [];
    const roles = snapshot.roles || [];
    const result = { ok: true, intent: parsed.intent, label: parsed.label, raw: raw, team: null, members: [], role: null, warnings: [], missingRoles: [] };

    if (parsed.intent === 'launch' || parsed.intent === 'stop' || parsed.intent === 'pause') {
      const name = trim(parsed.match[1]);
      const exact = teams.find(t => t.displayName === name);
      const fuzzy = exact || teams.find(t => stripSample(t.displayName) === name) ||
        teams.find(t => t.displayName.includes(name) || stripSample(t.displayName).includes(name));
      if (!fuzzy) {
        result.ok = false;
        result.message = '没有找到名称匹配「' + name + '」的团队';
        result.suggestNew = parsed.intent === 'launch';
        result.teamName = name;
        return result;
      }
      result.team = fuzzy;
      const run = latestRunForTeam(snapshot, fuzzy.id, workspaceKey);
      result.run = run;
      if (parsed.intent === 'launch') {
        if (fuzzy.state === 'archived') result.warnings.push('团队已归档，需先恢复才能拉起。');
        const pre = preflight(fuzzy, snapshot);
        if (pre.errors.length) result.warnings.push('预检未通过：' + pre.errors.map(e => e.title).join('；'));
      } else {
        if (!run || (run.state !== 'running' && run.state !== 'paused')) {
          result.warnings.push('当前项目没有运行中的记录，操作会失败。');
        }
      }
      return result;
    }

    if (parsed.intent === 'create-launch') {
      const name = trim(parsed.match[1]);
      result.teamName = name;
      if (!name) { result.ok = false; result.message = '团队名不能为空'; return result; }
      if (teams.some(t => t.displayName === name)) result.warnings.push('已存在同名团队，创建后会有两个同名团队。');
      const roleText = parsed.match[2] ? trim(parsed.match[2]) : '';
      if (roleText) {
        roleText.split(/[、,，;；\s]+/).filter(Boolean).forEach(token => {
          const role = roles.find(r => r.id === token || r.roleName === token || r.displayName === token || r.displayName.includes(token));
          if (role) result.members.push(role);
          else result.missingRoles.push(token);
        });
      }
      if (!result.members.length) {
        const preferred = roles.filter(r => ['architect', 'frontend-engineer', 'qa-engineer'].includes(r.id)).slice(0, 2);
        result.members = preferred;
        result.warnings.push('未指定成员，将按默认角色添加 ' + (preferred.map(r => r.displayName).join('、') || '（角色库为空）'));
      }
      if (result.missingRoles.length) result.warnings.push('未匹配到角色：' + result.missingRoles.join('、') + '（将被忽略）');
      return result;
    }

    if (parsed.intent === 'add-member') {
      const teamName = trim(parsed.match[1]);
      const token = trim(parsed.match[2]);
      const team = teams.find(t => t.displayName === teamName) || teams.find(t => stripSample(t.displayName) === teamName) || teams.find(t => t.displayName.includes(teamName));
      if (!team) { result.ok = false; result.message = '没有找到团队「' + teamName + '」'; return result; }
      const role = roles.find(r => r.id === token || r.roleName === token || r.displayName === token || r.displayName.includes(token));
      if (!role) { result.ok = false; result.message = '没有找到角色「' + token + '」'; return result; }
      result.team = team;
      result.role = role;
      result.memberName = role.roleName.replace(/-engineer$|-reviewer$|-researcher$/, '') || role.roleName;
      if (team.members.some(m => m.displayName.toLowerCase() === result.memberName.toLowerCase())) {
        result.memberName = result.memberName + '-' + (team.members.length + 1);
        result.warnings.push('成员名已存在，将使用 ' + result.memberName);
      }
      if (team.members.length >= team.defaults.maxMembers) {
        result.ok = false;
        result.message = '团队已达成员上限（' + team.defaults.maxMembers + '），请先在设置里调高上限';
      }
      return result;
    }

    result.ok = false;
    result.message = '暂不支持的命令';
    return result;
  }

  TC.model = {
    SCHEMA_VERSION, STORAGE_KEY, THEME_KEY, UI_KEY, INSTANCE_KEY, LIMITS,
    TEAM_STATES, RUN_STATES, MEMBER_RUN_STATUSES, MEMBER_ACTIVITIES, TASK_STATUSES,
    MESSAGE_KINDS, DELIVERY_STATES, TS_SOURCES, TIMELINE_EVENT_TYPES,
    TEAM_STATE_META, RUN_STATE_META, MEMBER_RUN_STATUS_META,
    TEAM_TOOLS, ROUTE_DEFAULT,
    isPlainObject, str, num, bool, clone, trim,
    nowIso, isoFrom, isIso, timeValue, maxIso,
    sha256Hex, normalizeWorkspacePath, isAbsoluteWorkspacePath, workspaceKeyForPath, projectKeyForPath, workspaceTitle,
    genTeamId, genMemberId, genRunId,
    defaultDefaults, defaultReviewPolicy, defaultMemberOverrides,
    createTeam, createMember, createRole, createRun, emptySnapshot, attachProjectAlias,
    normalizeRoute, routeEqual,
    normalizeMetrics, normalizeTask,
    normalizeMessage, normalizeTimelineEvent, normalizeStage,
    findTeam, findRole, findMember, findRun, findModel,
    modelLabel, routeText, roleOptions, roleUsage, roleUsageCount, roleColor,
    runsForTeam, latestRunForTeam, runMemberStatus, teamRunSummary,
    memberEffectiveTools, memberEffectiveSkills, teamMemberModel,
    RESERVED_MEMBER_NAMES, isReservedMemberName,
    validateTeamName, validateMemberName, validateRoleName, validateRoute,
    validateTeamDraft, validateRoleDraft, validateMemberDraft, hasErrors,
    preflight, healthIssues, roleHealth, formatShortTime,
    normalizeSnapshot, parseCommand, stripSample
  };
})();
