/* 团队控制台 · phase-1 原型 —— 对话式建团队（T0 规则 + T1 角色模板）
 *
 * 依据 13-nl-team-builder：生成 ≠ 落库，落库 ≠ 拉起；T2 LLM 默认关闭。
 * 本文件只做解析 / 草稿 / diff / 校验，不碰 DOM 与持久化。
 */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});
  const M = TC.model;

  const TIER_A = ['read', 'glob', 'grep', 'write', 'edit', 'pwsh', 'web_search', 'web_fetch', 'job_output', 'job_kill'];
  const COLLAB = ['agent_teams_claim_task', 'agent_teams_update_task', 'agent_teams_send_message', 'agent_teams_status'];
  const TIER_B = ['apply_patch', 'skill', 'list_agents', 'cua_run_code', 'terminal_open', 'terminal_send', 'terminal_read'];
  const SECRET_PATTERNS = [
    /AKIA[0-9A-Z]{16}/,
    /\bsk-[A-Za-z0-9_-]{16,}/,
    /\bghp_[A-Za-z0-9]{20,}/,
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
    /\bapi[_-]?key\s*[:=]\s*\S+/i,
    /\bpassword\s*[:=]\s*\S+/i,
    /\bBearer\s+[A-Za-z0-9._-]{20,}/i
  ];
  const TEAM_NAME_LIMIT = 64;
  const MAX_TEXT = 2000;

  const EXAMPLES = [
    '我要一个 4 人研发团队，负责一个 Python 后端 + 前端管理页，能自己跑测试',
    '建一个量化研究团队：需求、数据、回测、评审各一人，工具只读为主',
    '给这个团队加一个 qa，写范围限制在 tests/ 和 docs/'
  ];

  const INTERVIEW_QUESTIONS = [
    {
      id: 'goal', title: '团队目标', prompt: '这个团队要达成什么目标？', placeholder: '例如：把 QTS 重构为独立量化系统',
      default: '完成用户描述的目标（待澄清）', assumption: '目标未说明，使用默认目标'
    },
    {
      id: 'roles', title: '角色构成', prompt: '需要哪些角色？', placeholder: '例如：architect、backend-engineer、frontend-engineer、qa-engineer',
      default: 'architect、backend-engineer、qa-engineer', assumption: '角色未说明，使用默认三角色'
    },
    {
      id: 'deliverables', title: '交付物', prompt: '每个角色要交什么？一句话即可。', placeholder: '例如：架构草案、接口、页面、测试报告',
      default: '按角色库默认交付格式', assumption: '交付物未说明，使用角色模板'
    },
    {
      id: 'tools', title: '工具范围', prompt: '工具范围？默认只读 + 必要写工具。', placeholder: '例如：只读；或 read/write/pwsh',
      default: '角色默认工具（Tier-A 白名单，只收窄）', assumption: '工具未说明，使用角色默认工具'
    },
    {
      id: 'writeScopes', title: '写范围', prompt: '允许写哪些路径？', placeholder: '例如：src/**, docs/**, tests/**',
      default: 'src/**, docs/**, tests/**', assumption: '写范围未说明，使用默认路径'
    },
    {
      id: 'launch', title: '是否自动拉起', prompt: '创建后是否自动拉起？', placeholder: '是 / 否（默认否；拉起是第二道闸）',
      default: '否（只创建，不自动拉起）', assumption: '未说明自动拉起，按安全默认不自动拉起'
    }
  ];

  const ROLE_CUES = [
    { re: /(架构|架构师|边界|技术选型|重构设计|architect)/i, id: 'architect' },
    { re: /(需求|产品|用户故事|验收标准|requirements)/i, id: 'requirements' },
    { re: /(量化|回测|因子|选股|策略|quant)/i, id: 'quant-researcher' },
    { re: /(数据|管线|DuckDB|PostgreSQL|采集|清洗|data)/i, id: 'data-engineer' },
    { re: /(后端|服务|API|接口|Python|调度|backend)/i, id: 'backend-engineer' },
    { re: /(前端|页面|管理页|React|Vue|UI|frontend)/i, id: 'frontend-engineer' },
    { re: /(测试|QA|冒烟|验收|pytest|单测|端到端)/i, id: 'qa-engineer' },
    { re: /(评审|review|只读审查|代码审查)/i, id: 'code-reviewer' }
  ];

  function trim(value) { return M.trim(value); }

  function scanSecrets(text) {
    for (const pattern of SECRET_PATTERNS) {
      if (pattern.test(text)) return '检测到疑似密钥 / 凭据（' + pattern.toString().slice(1, 28) + '…）；请删除后重试，生成器不会读取 env/credentials。';
    }
    return null;
  }

  function inferTeamName(text) {
    const countTeam = text.match(/(?:\d+|[一二三四五六七八九十])\s*人\s*([\u4e00-\u9fa5A-Za-z0-9+· ]{2,16}?团队)/);
    if (countTeam) return trim(countTeam[1]).replace(/\s+/g, '');
    const named = text.match(/(?:团队名(?:叫|为|是)?|名为|名字叫)\s*[「“"]?([^，,。；;」”"\s]{2,32})/);
    if (named) return trim(named[1]);
    const team = text.match(/(?:一个|个)\s*([\u4e00-\u9fa5A-Za-z0-9+· ]{2,18}?团队)/);
    if (team) return trim(team[1]).replace(/\s+/g, '');
    if (/量化/.test(text)) return '量化评估团队';
    if (/数据/.test(text)) return '数据工程团队';
    if (/前端|页面/.test(text)) return '前端研发团队';
    if (/后端|Python|API/i.test(text)) return '后端研发团队';
    return '新建团队';
  }

  function inferRoleIds(text, countHint) {
    const ids = [];
    ROLE_CUES.forEach(cue => {
      if (cue.re.test(text) && !ids.includes(cue.id)) ids.push(cue.id);
    });
    if (!ids.length && /研发|开发|全栈/i.test(text)) ids.push('architect', 'backend-engineer', 'qa-engineer');
    if (!ids.length) ids.push('architect', 'backend-engineer', 'qa-engineer');
    const target = Math.max(3, Math.min(5, countHint || ids.length || 3));
    const fillOrder = ['architect', 'backend-engineer', 'frontend-engineer', 'qa-engineer', 'code-reviewer'];
    fillOrder.forEach(id => { if (ids.length < target && !ids.includes(id)) ids.push(id); });
    return ids.slice(0, 5);
  }

  function countHintOf(text) {
    const m = text.match(/(\d+)\s*人/);
    if (m) return Math.max(1, Math.min(5, Number(m[1])));
    const cn = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8 };
    const cm = text.match(/([一二三四五六七八])\s*人/);
    return cm ? (cn[cm[1]] || 3) : null;
  }

  function rolePrompt(role, goal, deliverables) {
    const duty = role.description || role.displayName;
    const lines = [
      { text: '职责：' + duty, provenance: 'role' },
      { text: '交付格式：' + (deliverables || '按角色默认输出；每个结论给文件 / 命令 / 证据。'), provenance: deliverables ? 'user' : 'template' },
      { text: '禁止事项：不得声称自己是其他成员或队长；不得读取 env / credentials；不得扩大工具白名单。', provenance: 'template' },
      { text: '验收标准：' + (goal || '可复现、可验证、有明确证据；失败要说明原因与回退。'), provenance: goal ? 'user' : 'template' }
    ];
    return {
      draft: true,
      text: lines.map(line => line.text).join('\n'),
      lines: lines,
      roleExcerpt: (role.prompt || '').split('\n').slice(0, 4).join('\n')
    };
  }

  function defaultWriteScopes(roleId) {
    if (roleId === 'qa-engineer') return ['tests/**', 'docs/**'];
    if (roleId === 'data-engineer') return ['data/**', 'scripts/**', 'docs/**'];
    if (roleId === 'frontend-engineer') return ['web/**', 'src/**', 'docs/**'];
    if (roleId === 'code-reviewer') return ['docs/**'];
    return ['src/**', 'docs/**', 'tests/**'];
  }

  function makeMember(role, teamName, goal, options) {
    const o = options || {};
    const roleName = role.roleName || role.id;
    const baseName = roleName.replace(/-engineer$|-reviewer$|-researcher$/, '') || roleName;
    const prompt = rolePrompt(role, goal, o.deliverables);
    const tools = (role.tools || []).filter(t => TIER_A.includes(t));
    return {
      draftId: 'draft_' + role.id + '_' + Math.random().toString(36).slice(2, 6),
      displayName: o.displayName || baseName,
      roleId: role.id,
      roleName: role.roleName,
      roleDisplayName: role.displayName,
      model: {
        provider: role.provider || M.ROUTE_DEFAULT.provider,
        model: role.model || M.ROUTE_DEFAULT.model,
        reasoningEffort: role.reasoningEffort || 'high',
        fast: !!role.fast
      },
      tools: tools,
      writeScopes: defaultWriteScopes(role.id),
      promptDraft: prompt,
      promptAppend: o.keepPrompt ? '' : prompt.text,
      draft: true,
      pinned: false,
      generator: 'T1'
    };
  }

  function buildBasis(text, teamName, roleIds) {
    const basis = [];
    const count = countHintOf(text);
    if (count) basis.push({ fragment: count + ' 人', field: '成员数', value: String(count), generator: 'T0' });
    const nameFragment = teamName && text.includes(teamName) ? teamName : (teamName || '（推断）');
    basis.push({ fragment: nameFragment, field: '团队名', value: teamName, generator: 'T0' });
    const roles = roleIds.map(id => {
      const role = TC.fixtures.ROLES.find(r => r.id === id);
      return role ? role.displayName : id;
    });
    basis.push({ fragment: (text.match(/研发|量化|数据|前端|后端|测试|评审/) || ['角色线索'])[0], field: '角色模板', value: roles.join(' / '), generator: 'T1' });
    return basis;
  }

  function generateDraft(text, snapshot, options) {
    const o = options || {};
    const teamName = o.teamName || inferTeamName(text);
    const countHint = countHintOf(text);
    const roleIds = (o.roleIds && o.roleIds.length ? o.roleIds : inferRoleIds(text, countHint));
    const members = [];
    const used = new Set();
    roleIds.forEach(id => {
      const role = (snapshot.roles || []).find(r => r.id === id && r.enabled);
      if (!role || used.has(role.id)) return;
      used.add(role.id);
      let name = (role.roleName || role.id).replace(/-engineer$|-reviewer$|-researcher$/, '') || role.roleName;
      let n = 2;
      while (members.some(m => m.displayName.toLowerCase() === name.toLowerCase())) { name = name + '-' + n; n += 1; }
      members.push(makeMember(role, teamName, o.goal || text, { displayName: name, deliverables: o.deliverables }));
    });
    const warnings = [];
    if (members.length < 3) warnings.push('生成成员少于 3 人：可添加角色或继续创建（0 成员空团队也合法）。');
    if (members.length > 5) warnings.push('生成成员超过 5 人，已截断到 5 人。');
    return {
      ok: true,
      kind: 'create',
      generator: 'T0+T1',
      sourceText: text,
      confidence: members.length >= 3 ? 0.9 : 0.55,
      team: {
        displayName: teamName,
        description: /[。.!！]/.test(text) ? text : '由一句话生成：' + text,
        goal: o.goal || text,
        tags: Array.from(new Set((text.match(/Python|React|量化|数据|前端|后端|测试|AI/gi) || []).map(s => s.toLowerCase()))).slice(0, 6)
      },
      members: members,
      basis: buildBasis(text, teamName, roleIds),
      assumptions: o.assumptions || [],
      warnings: warnings,
      missingSlots: o.missingSlots || []
    };
  }

  function parseCreate(text, snapshot) {
    const trimmed = trim(text);
    if (!trimmed) return { ok: false, error: '请先输入一句话描述你的团队。' };
    if (trimmed.length > MAX_TEXT) return { ok: false, error: '描述最多 ' + MAX_TEXT + ' 字符（当前 ' + trimmed.length + '），请精简后重试。' };
    const secret = scanSecrets(trimmed);
    if (secret) return { ok: false, error: secret };
    if (!/(团队|成员|研发|开发|后端|前端|量化|数据|测试|评审|架构|需求|工程师|项目|角色)/i.test(trimmed)) {
      return { ok: false, error: '没识别出建团队意图。请描述团队目标 / 角色 / 交付，例如「4 人研发团队，负责 Python 后端 + 前端管理页，能跑测试」。' };
    }
    const generic = /^(?:帮我|给我|请)?\s*(?:建|创建|新建|做|搭)?\s*(?:一个|个)?\s*(?:团队|研发团队)\s*[。.!！]?$/.test(trimmed);
    const hasDomain = /(研发|开发|后端|前端|量化|数据|测试|评审|架构|需求|Python|React|API|管理页|服务|人|工程师)/i.test(trimmed);
    const needsInterview = generic || (!hasDomain && !/\d+\s*人|[一二三四五]\s*人/.test(trimmed) && trimmed.length < 40);
    if (/^(?:给|为|把|将).*(?:加|添加|删除|删掉|改名|修改)|(?:改名|改名成|改名到|删除|删掉|移除)/.test(trimmed)) {
      return { ok: false, error: '这是修改指令；请到目标团队的「设置 → 一句话修改」里执行。' };
    }
    if (needsInterview) {
      const base = generateDraft(trimmed, snapshot, {
        teamName: inferTeamName(trimmed), roleIds: ['architect', 'backend-engineer', 'qa-engineer'],
        missingSlots: ['goal', 'roles', 'deliverables', 'tools', 'writeScopes', 'launch'],
        assumptions: ['描述过于笼统，需访谈补全；以下为规则默认值']
      });
      base.needsInterview = true;
      base.confidence = 0.45;
      base.interviewQuestions = INTERVIEW_QUESTIONS.slice();
      base.basis = [{ fragment: trimmed, field: '（不足以生成）', value: '进入引导访谈', generator: 'T0' }];
      return base;
    }
    const draft = generateDraft(trimmed, snapshot, { assumptions: [] });
    draft.interviewQuestions = [];
    return draft;
  }

  function findMember(team, token) {
    const value = trim(token).replace(/^@/, '').toLowerCase();
    if (!value) return null;
    return (team.members || []).find(m => m.displayName.toLowerCase() === value) ||
      (team.members || []).find(m => (m.roleName || '').toLowerCase() === value) ||
      (team.members || []).find(m => (m.roleId || '').toLowerCase() === value) ||
      (team.members || []).find(m => m.displayName.toLowerCase().includes(value));
  }

  function findRole(snapshot, token) {
    const value = trim(token).toLowerCase();
    return (snapshot.roles || []).find(r => (r.id || '').toLowerCase() === value || (r.roleName || '').toLowerCase() === value) ||
      (snapshot.roles || []).find(r => (r.displayName || '').toLowerCase() === value || (r.roleName || '').toLowerCase().includes(value));
  }

  function diffBase(text, team) {
    return {
      ok: true, kind: 'modify', generator: 'T0', sourceText: text, team: team,
      confidence: 0.85, basis: [], assumptions: [], warnings: [], dangerous: false
    };
  }

  function parseModify(text, snapshot, team) {
    const trimmed = trim(text);
    if (!trimmed) return { ok: false, error: '请先输入一句话修改指令。' };
    if (trimmed.length > MAX_TEXT) return { ok: false, error: '描述最多 ' + MAX_TEXT + ' 字符（当前 ' + trimmed.length + '），请精简后重试。' };
    const secret = scanSecrets(trimmed);
    if (secret) return { ok: false, error: secret };
    if (!team) return { ok: false, error: '没有唯一目标团队；请从团队设置页发起修改。' };
    const base = diffBase(trimmed, team);

    if (/(?:团队)?改名|更名为/.test(trimmed)) {
      const m = trimmed.match(/(?:改名为|改名成|改名到|更名为)\s*[「“"]?([^，,。；;」”"\s]+)/) ||
        trimmed.match(/改名\s*[：:]?\s*[「“"]?([^，,。；;」”"\s]+)/);
      if (!m) return { ok: false, error: '没解析出新团队名。示例：团队改名为量化评估组' };
      const after = trim(m[1]).replace(/[。.!！]$/, '');
      if (!after) return { ok: false, error: '新团队名不能为空。' };
      if (after.length > TEAM_NAME_LIMIT) return { ok: false, error: '团队名最多 ' + TEAM_NAME_LIMIT + ' 字符。' };
      return Object.assign(base, {
        op: 'rename_team', teamId: team.id, before: team.displayName, after: after,
        summary: '团队名：' + team.displayName + ' → ' + after,
        basis: [{ fragment: trimmed, field: '团队名', value: after, generator: 'T0' }],
        risky: false
      });
    }

    const removeMatch = trimmed.match(/(?:删掉|删除|移除)\s*(?:成员)?\s*@?([A-Za-z\u4e00-\u9fa5-]+)/);
    if (removeMatch) {
      const member = findMember(team, removeMatch[1]);
      if (!member) return { ok: false, error: '没有找到成员「' + removeMatch[1] + '」；不会猜测目标。' };
      return Object.assign(base, {
        op: 'remove_member', teamId: team.id, memberId: member.id,
        before: member, after: null,
        summary: '删除成员：' + member.displayName + '（' + member.roleName + '）',
        dangerous: true, confirmText: member.displayName, confirmLabel: '我要删除成员',
        basis: [{ fragment: trimmed, field: '成员', value: member.displayName, generator: 'T0' }],
        warnings: ['删除成员会二次确认；任务归属回池（原型记录 tasksReturned 摘要）。']
      });
    }

    const promptMatch = trimmed.match(/(?:把|将)?\s*@?([A-Za-z\u4e00-\u9fa5-]+)\s*(?:改成|改为|设置为|设为)\s*(只读|仅只读|只读评审)/);
    if (promptMatch) {
      const member = findMember(team, promptMatch[1]);
      if (!member) return { ok: false, error: '没有找到成员「' + promptMatch[1] + '」；不会猜测目标。' };
      const before = (member.overrides && member.overrides.promptAppend) || '';
      const addition = '只读：按只读评审执行，不写文件；发现问题按 blocker/high/medium/low 分级。';
      const after = (before ? before + '\n' : '') + addition;
      return Object.assign(base, {
        op: 'set_prompt', teamId: team.id, memberId: member.id, before: before, after: after,
        summary: '提示词：' + member.displayName + ' 改为只读',
        dangerous: true, confirmText: member.displayName, confirmLabel: '我要修改提示词',
        basis: [{ fragment: trimmed, field: '提示词', value: '只读', generator: 'T0' }],
        warnings: ['修改提示词属于危险操作，需勾选并输入成员名。']
      });
    }

    const addMatch = trimmed.match(/(?:给|为)?\s*(?:这个|该)?\s*团队\s*(?:添加|增加|加)(?:一个|一名|个|名)?\s*@?([A-Za-z\u4e00-\u9fa5-]+)/) ||
      trimmed.match(/加(?:一个|一名|个|名)?\s*@?([A-Za-z\u4e00-\u9fa5-]+)/);
    if (addMatch) {
      const role = findRole(snapshot, addMatch[1]);
      if (!role) return { ok: false, error: '没有找到角色「' + addMatch[1] + '」；角色必须来自现有 8 个角色库。' };
      if (!role.enabled) return { ok: false, error: '角色「' + role.displayName + '」已停用，不能添加。' };
      if ((team.members || []).length >= team.defaults.maxMembers) return { ok: false, error: '团队已达成员上限（' + team.defaults.maxMembers + '）。' };
      const member = makeMember(role, team.displayName, team.goal, {});
      let name = member.displayName; let n = 2;
      while (team.members.some(m => m.displayName.toLowerCase() === name.toLowerCase())) { name = member.displayName + '-' + n; n += 1; }
      member.displayName = name;
      return Object.assign(base, {
        op: 'add_member', teamId: team.id, before: null, after: member,
        summary: '添加成员：' + member.displayName + '（' + role.displayName + '）',
        basis: [{ fragment: trimmed, field: '角色', value: role.displayName, generator: 'T1' }],
        warnings: member.tools.length ? [] : ['该角色没有 Tier-A 工具；成员将只有团队协作工具。']
      });
    }

    return { ok: false, error: '没识别出修改意图。支持：给团队加一个 <角色> / 删掉 <成员> / 团队改名为 <名称> / 把 <成员> 改成只读。' };
  }

  function parseIntent(text, snapshot, team) {
    if (team) return parseModify(text, snapshot, team);
    return parseCreate(text, snapshot);
  }

  function generateFromInterview(base, answers) {
    const a = answers || {};
    const text = base.sourceText || '';
    const roleIds = a.roles ? (String(a.roles).match(/[A-Za-z-]+/g) || []).filter(id => (TC.fixtures.ROLES || []).some(r => r.id === id)) : [];
    const goal = a.goal || base.team.goal || text;
    const draft = generateDraft(text, TC.app ? TC.app.snapshot() : { roles: TC.fixtures.ROLES }, {
      teamName: base.team.displayName,
      roleIds: roleIds.length >= 3 ? roleIds : ['architect', 'backend-engineer', 'qa-engineer'],
      goal: goal,
      deliverables: a.deliverables,
      assumptions: (base.assumptions || []).slice()
    });
    if (a.tools) draft.members.forEach(m => {
      const allowed = String(a.tools).split(/[\s,，、/]+/).filter(Boolean).filter(t => TIER_A.includes(t));
      m.tools = allowed.length ? m.tools.filter(t => allowed.includes(t)) : m.tools;
    });
    if (a.writeScopes) draft.members.forEach(m => { m.writeScopes = [String(a.writeScopes)]; });
    draft.team.goal = goal;
    draft.needsInterview = false;
    draft.interviewQuestions = [];
    if (!a.launch || !/^(?:是|yes|自动|拉起)/i.test(String(a.launch))) {
      draft.notes = (draft.notes || []).concat(['不自动拉起：创建后只进入 staged / 待拉起状态（第二道闸仍需人工批准）。']);
    }
    return draft;
  }

  function validateDraft(draft, snapshot, team) {
    const errors = [];
    if (!draft || !draft.team) return ['草案为空'];
    const name = trim(draft.team.displayName);
    if (!name) errors.push('团队名不能为空');
    else if (name.length > TEAM_NAME_LIMIT) errors.push('团队名最多 ' + TEAM_NAME_LIMIT + ' 字符');
    else if ((snapshot.teams || []).some(t => (!team || t.id !== team.id) && t.displayName === name)) errors.push('已存在同名团队：' + name);
    if (!Array.isArray(draft.members) || draft.members.length > 16) errors.push('成员数量无效');
    const roleIds = new Set();
    draft.members.forEach((m, i) => {
      if (!m.displayName || !trim(m.displayName)) errors.push('第 ' + (i + 1) + ' 个成员名不能为空');
      else if (M.isReservedMemberName(m.displayName)) errors.push('成员「' + m.displayName + '」：该名称是系统/人类保留名，请换一个');
      const role = (snapshot.roles || []).find(r => r.id === m.roleId);
      if (!role) errors.push('成员「' + m.displayName + '」角色不存在：' + m.roleId);
      else if (!role.enabled) errors.push('成员「' + m.displayName + '」角色已停用');
      if (roleIds.has(m.roleId)) errors.push('角色「' + (role ? role.displayName : m.roleId) + '」重复');
      roleIds.add(m.roleId);
      (m.tools || []).forEach(t => {
        if (!TIER_A.includes(t) && !COLLAB.includes(t)) errors.push('成员「' + m.displayName + '」包含未知工具：' + t);
      });
      (m.writeScopes || []).forEach(scope => {
        if (/(^|[\\/])\.env|credentials|id_rsa|\.ssh|\.aws/i.test(scope)) errors.push('成员「' + m.displayName + '」写范围命中黑名单：' + scope);
      });
    });
    return errors;
  }

  TC.builder = {
    TIER_A: TIER_A,
    COLLAB: COLLAB,
    TIER_B: TIER_B,
    EXAMPLES: EXAMPLES,
    INTERVIEW_QUESTIONS: INTERVIEW_QUESTIONS,
    parseIntent: parseIntent,
    parseCreate: parseCreate,
    parseModify: parseModify,
    generateDraft: generateDraft,
    generateFromInterview: generateFromInterview,
    validateDraft: validateDraft,
    makeMember: makeMember,
    rolePrompt: rolePrompt,
    scanSecrets: scanSecrets
  };
})();
