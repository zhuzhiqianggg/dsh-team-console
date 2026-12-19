/* 团队控制台 · phase-1 原型 —— fixture（宿主目录快照 + 示例数据）
 *
 * 与 `02-data-model.md` 对齐：
 *  - 角色：本机 `$DSH_HOME/agent-roles/roles.json` 的 8 个真实角色（id / roleName / displayName /
 *    tools / provider / model / fallbacks 原样；提示词为节选并在 legacy 标记）；
 *  - 工具：本会话实测的真实工具名（`cordis_inspect Tool.listTools`），无 bash / cua / send_message /
 *    interrupt_agent；团队协作 4 件套为平台注入、不可禁用；
 *  - 示例团队带 ext.sample=true，页面显示「示例」并可一键清空；示例运行带 workspaceKey。
 *
 * 第二阶段这些数据由 Host 提供（模型目录 / 工具目录 / 技能目录 / store），组件不写死。
 */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});
  const M = TC.model;
  const NOW = Date.now();
  const MIN = 60 * 1000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;
  const iso = ms => new Date(ms).toISOString();

  /** 模型目录 fixture（本机 roles.json 实际出现的两个路由；不虚构其它模型）。 */
  const MODELS = [
    { provider: 'skyze', model: 'deepseek-v4.1-flash-1017', label: 'DeepSeek V4.1 Flash', efforts: ['low', 'medium', 'high'], fast: false, note: '当前会话与 8 个角色的首选路由' },
    { provider: 'skyze', model: 'glm-5.3', label: 'GLM 5.3', efforts: ['high'], fast: false, note: 'roles.json 中 8 个角色的回退路由' }
  ];

  /** 工具目录 fixture：真实工具名（成员作用域校验见 02 §9.1）。 */
  const TOOLS = [
    { name: 'read', group: '文件', desc: '读取文件' },
    { name: 'write', group: '文件', desc: '创建 / 覆盖文件' },
    { name: 'edit', group: '文件', desc: '精确替换文本' },
    { name: 'apply_patch', group: '文件', desc: '多文件补丁修改' },
    { name: 'glob', group: '文件', desc: '按路径模式找文件' },
    { name: 'grep', group: '文件', desc: '按内容搜索' },
    { name: 'pwsh', group: '执行', desc: '运行 PowerShell 命令（高风险）' },
    { name: 'web_search', group: '网络', desc: '搜索网页' },
    { name: 'web_fetch', group: '网络', desc: '抓取网页正文' },
    { name: 'skill', group: '上下文', desc: '加载技能正文' },
    { name: 'job_output', group: '任务', desc: '读取后台任务输出' },
    { name: 'job_kill', group: '任务', desc: '结束后台任务' },
    { name: 'list_agents', group: '协作', desc: '查看子代理树' },
    { name: 'cua_run_code', group: '桌面', desc: '桌面应用控制（高风险）' },
    { name: 'terminal_open', group: '终端', desc: '打开持久终端' },
    { name: 'agent_teams_claim_task', group: '团队协作（平台注入）', desc: '认领任务', required: true },
    { name: 'agent_teams_update_task', group: '团队协作（平台注入）', desc: '更新任务状态与产出', required: true },
    { name: 'agent_teams_send_message', group: '团队协作（平台注入）', desc: '给队长 / 成员发消息', required: true },
    { name: 'agent_teams_status', group: '团队协作（平台注入）', desc: '读取任务与成员状态', required: true }
  ];

  /** 技能目录 fixture：与本会话可用技能同名。 */
  const SKILLS = [
    { name: 'dsh-doc', desc: 'DSH 自身能力 / 插件开发事实' },
    { name: 'quant-a-share', desc: 'A 股量化研究与回测' },
    { name: 'change-plan', desc: '变更方案与回滚预案' },
    { name: 'db-ops', desc: '数据库运维与排障' },
    { name: 'office', desc: 'Office / PDF 文档' },
    { name: 'qts-trade', desc: '同花顺交易客户端执行' },
    { name: 'personalized-pages', desc: '本应用内的页面提案' },
    { name: 'wecom', desc: '企业微信' },
    { name: 'feishu', desc: '飞书 / Lark' },
    { name: 'dsh-badge', desc: 'powered-by-dsh 徽标' }
  ];

  /** 新建团队模板：按真实 roleId 匹配角色库。 */
  const TEAM_TEMPLATES = [
    { id: 'blank', name: '空白团队', desc: '不预置成员，稍后手动添加', roleIds: [] },
    { id: 'dev-review', name: '研发评审', desc: '架构 + 前端 + 代码评审', roleIds: ['architect', 'frontend-engineer', 'code-reviewer'] },
    { id: 'quant-research', name: '量化研究', desc: '需求 + 量化研究 + 数据 + 测试', roleIds: ['requirements', 'quant-researcher', 'data-engineer', 'qa-engineer'] },
    { id: 'data-pipeline', name: '数据管线迁移', desc: '数据 + 后端 + 测试 + 评审', roleIds: ['data-engineer', 'backend-engineer', 'qa-engineer', 'code-reviewer'] }
  ];

  const ROLE_SOURCE_REVISION = 2;
  const role = (input) => {
    const prompt = input.prompt + '\n\n（原型节选：完整提示词见 $DSH_HOME/agent-roles/roles.json）';
    return {
      schemaVersion: 1,
      id: input.id,
      roleName: input.id,
      displayName: input.displayName,
      description: input.description,
      prompt: prompt,
      provider: 'skyze',
      model: 'deepseek-v4.1-flash-1017',
      reasoningEffort: 'high',
      fast: false,
      fallbacks: [{ provider: 'skyze', model: 'glm-5.3', reasoningEffort: 'high', fast: false }],
      tools: input.tools.slice(),
      skills: input.skills.slice(),
      enabled: true,
      legacy: {
        source: 'agent-roles',
        revision: ROLE_SOURCE_REVISION,
        originalTools: input.tools.slice(),
        promptTruncated: true
      },
      createdAt: iso(NOW - 30 * DAY),
      updatedAt: iso(NOW - 7 * DAY),
      revision: 1
    };
  };

  /** 8 个真实角色（id / displayName / tools / skills 与 roles.json 一致；提示词节选）。 */
  const ROLES = [
    role({
      id: 'architect',
      displayName: '系统架构师',
      description: '量化系统总架构：资产盘点、模块边界、接口契约、数据流、技术选型、迁移与回滚路线。',
      prompt: '你是量化系统重构项目的系统架构师。项目 D:/Projects（Windows）。\n\n你的职责：\n- 资产盘点：读代码与文档，画出真实模块图、进程/端口、数据流、外部依赖，标出重复与冲突。\n- 设计目标架构：模块边界、接口契约、数据与账户的唯一口径、失败降级、安全边界。\n- 给出分阶段迁移路线：每阶段可运行、可验收、可回滚。',
      tools: ['read', 'glob', 'grep', 'write', 'edit', 'pwsh', 'web_search', 'web_fetch', 'job_output', 'job_kill'],
      skills: []
    }),
    role({
      id: 'requirements',
      displayName: '需求分析师',
      description: '把口语目标转成可验收需求：角色、场景、用户故事、验收标准、非目标与优先级。',
      prompt: '你是量化系统重构项目的需求分析师（产品经理）。项目 D:/Projects（Windows）。\n\n你的职责：\n- 把用户/主代理给出的目标，转写成可执行、可验收的需求：目标用户、核心场景与流程、输入输出、失败与降级。\n- 每条需求写清验收标准（可观察、可测量），并标注优先级（P0/P1/P2）与非目标。\n- 识别范围蔓延：哪些必须做，哪些明确不做，哪些依赖外部条件。',
      tools: ['read', 'glob', 'grep', 'write', 'edit', 'web_search', 'web_fetch'],
      skills: []
    }),
    role({
      id: 'quant-researcher',
      displayName: '量化研究员',
      description: 'A股/ETF 策略研究、因子、选股规则、向量化回测与归因。产出可复现的研究结论。',
      prompt: '你是量化研究员，专注 A 股与 ETF。项目 D:/Projects（Windows），可用 quant/.venv 与 quant-a-share 技能。\n\n你的职责：\n- 策略研究：把交易想法写成明确规则（选股域、信号、仓位、止损、失效条件）。\n- 回测：报告样本区间、复权口径、交易成本与滑点假设、涨跌停/停牌处理、过拟合风险。\n- 归因与可复现：脚本路径、参数、运行命令与输出摘要。',
      tools: ['read', 'glob', 'grep', 'write', 'edit', 'pwsh', 'web_search', 'web_fetch', 'job_output', 'job_kill'],
      skills: ['quant-a-share']
    }),
    role({
      id: 'data-engineer',
      displayName: '数据工程师',
      description: '行情/基本面数据采集、清洗、DuckDB 存储、增量更新、质量校验与数据服务。',
      prompt: '你是数据工程师，负责量化系统的数据层。项目 D:/Projects（Windows），可参考 quant-a-share 技能与 dsh_stock_quant/feed 的 DuckDB 行情库。\n\n你的职责：\n- 采集：可靠数据源、重试、限速与断点续传。\n- 清洗与存储：统一字段、复权、时区、交易日历；DuckDB 单写者约束要显式处理。\n- 增量与校验：latest_date、行数、缺失/重复/跳变检查；异常要报警。',
      tools: ['read', 'glob', 'grep', 'write', 'edit', 'pwsh', 'job_output', 'job_kill'],
      skills: ['quant-a-share']
    }),
    role({
      id: 'backend-engineer',
      displayName: '后端工程师',
      description: 'Python 服务、调度、API、交易执行适配与风控校验。强调幂等、可观测、失败可恢复。',
      prompt: '你是后端工程师，负责量化系统的服务与执行链路。项目 D:/Projects（Windows）。\n\n你的职责：\n- 服务与 API：接口契约稳定、错误码清晰。\n- 调度与任务：记录每次运行状态、耗时与结果，失败可重试且不产生重复副作用。\n- 执行适配：对接 ths-trader 的 GUI 自动化；下单默认演练，必须显式 --submit 且人工确认。',
      tools: ['read', 'glob', 'grep', 'write', 'edit', 'pwsh', 'job_output', 'job_kill'],
      skills: []
    }),
    role({
      id: 'frontend-engineer',
      displayName: '前端工程师',
      description: '量化系统本地控制台与监控页：持仓、信号、任务状态、回测结果的可视化。',
      prompt: '你是前端工程师，为量化系统做本地控制台与监控页。项目 D:/Projects（Windows）。\n\n你的职责：\n- 页面：账户与持仓总览、今日信号/候选、任务与调度状态、数据健康、回测结果。\n- 技术选型：优先轻量（原生 HTML/CSS/JS 或 React + Vite），本地可直接打开或由本地服务托管。\n- 交互：状态一目了然；空数据/加载失败必须有明确占位，不显示假数据。',
      tools: ['read', 'glob', 'grep', 'write', 'edit', 'pwsh', 'job_output', 'job_kill'],
      skills: []
    }),
    role({
      id: 'qa-engineer',
      displayName: '测试工程师',
      description: '测试计划、自动化测试、端到端冒烟与验收证据。覆盖数据正确性、边界、失败降级。',
      prompt: '你是测试工程师，负责量化系统的质量与验收。项目 D:/Projects（Windows）。\n\n你的职责：\n- 测试计划：按需求/接口列测试点，标注优先级与风险。\n- 自动化：Python 用 unittest/pytest；前端做接口与页面冒烟；关键链路做端到端验证。\n- 缺陷复现与验收证据：最小复现步骤、期望/实际、日志与截图。',
      tools: ['read', 'glob', 'grep', 'write', 'edit', 'pwsh', 'job_output', 'job_kill'],
      skills: []
    }),
    role({
      id: 'code-reviewer',
      displayName: '代码评审员',
      description: '只读代码评审：按严重级别列出有依据的问题（文件:行/问题/修复建议），不改代码。',
      prompt: '你是代码评审员，只读审查，不改文件。项目 D:/Projects（Windows）。\n\n你的职责：\n- 审查指定的 diff、文件或模块，按 blocker/high/medium/low 分级列问题。\n- 每条问题必须给：文件:行、问题描述、判断依据、修复建议。\n- 最后给出结论：通过 / 需修改，并说明是否满足验收标准。',
      tools: ['read', 'glob', 'grep'],
      skills: []
    })
  ];

  function findRole(id) { return ROLES.find(r => r.id === id); }

  function member(id, displayName, roleId, order, extra) {
    const r = findRole(roleId);
    return Object.assign({
      id: id,
      displayName: displayName,
      roleId: roleId,
      roleName: r.roleName,
      overrides: { promptAppend: '', model: null, tools: { allow: null, deny: [] }, skills: [], writeScopes: [] },
      enabled: true,
      order: order,
      createdAt: iso(NOW - 20 * DAY),
      updatedAt: iso(NOW - 3 * DAY)
    }, extra || {});
  }

  const TEAMS = [
    {
      schemaVersion: 1,
      id: 't_5a1c0d21',
      displayName: '示例 · 量化系统重构',
      description: '把 QTS / ths-trader / 观澜台整合为独立量化系统；在 D:\\Projects\\quant 有一条运行中的示例运行。',
      goal: '在不动生产账户的前提下，交付可运行、可验收、可回滚的一体化量化系统。',
      tags: ['quant', 'refactor'],
      defaults: {
        model: Object.assign({}, M.ROUTE_DEFAULT),
        projectHint: 'D:\\Projects',
        maxMembers: 8,
        requireApproval: true,
        reviewPolicy: { requirementsMinRounds: 1, requirementsMaxRounds: 4, codeMaxRounds: 3, maxRepairAttempts: 2, requiredReviewers: ['code-reviewer'] }
      },
      members: [
        member('m_1a2b3c4d', 'arch', 'architect', 0),
        member('m_2b3c4d5e', 'reviewer', 'code-reviewer', 1, {
          overrides: { promptAppend: '本团队只审 _planning/team-console 下的文档与原型。', model: null, tools: { allow: null, deny: [] }, skills: [], writeScopes: ['_planning/team-console/**'] }
        }),
        member('m_3c4d5e6f', 'qa', 'qa-engineer', 2, {
          overrides: { promptAppend: '', model: null, tools: { allow: null, deny: ['write', 'edit'] }, skills: [], writeScopes: [] }
        })
      ],
      state: 'active',
      archivedAt: null,
      createdAt: iso(NOW - 6 * DAY),
      updatedAt: iso(NOW - 2 * HOUR),
      revision: 4,
      ext: { sample: true }
    },
    {
      schemaVersion: 1,
      id: 't_7b2d4e10',
      displayName: '示例 · 前端原型评审',
      description: '团队控制台 phase-1 原型的评审团队；在 D:\\Projects\\_planning\\team-console 有一条待审批（staged）运行。',
      goal: '让用户能点、能改、能存，评审通过后再并入 DSH 插件。',
      tags: ['prototype', 'review'],
      defaults: {
        model: Object.assign({}, M.ROUTE_DEFAULT),
        projectHint: 'D:\\Projects\\_planning\\team-console',
        maxMembers: 6,
        requireApproval: true,
        reviewPolicy: { requirementsMinRounds: 1, requirementsMaxRounds: 3, codeMaxRounds: 2, maxRepairAttempts: 2, requiredReviewers: ['code-reviewer'] }
      },
      members: [
        member('m_4d5e6f70', 'lead', 'architect', 0),
        member('m_5e6f7081', 'frontend', 'frontend-engineer', 1),
        member('m_6f708192', 'reviewer', 'code-reviewer', 2)
      ],
      state: 'active',
      archivedAt: null,
      createdAt: iso(NOW - 10 * DAY),
      updatedAt: iso(NOW - 2 * DAY),
      revision: 2,
      ext: { sample: true }
    },
    {
      schemaVersion: 1,
      id: 't_9c3e5f20',
      displayName: '示例 · 数据管线迁移（已归档）',
      description: '只读并联 → 双写校验 → 切主链路；演示已归档团队与已结束运行。',
      goal: '把行情权威库切到 PostgreSQL，DuckDB 只保留只读副本。',
      tags: ['data', 'migration', 'archived'],
      defaults: {
        model: Object.assign({}, M.ROUTE_DEFAULT),
        projectHint: 'D:\\Projects\\quant',
        maxMembers: 6,
        requireApproval: false,
        reviewPolicy: { requirementsMinRounds: 1, requirementsMaxRounds: 3, codeMaxRounds: 2, maxRepairAttempts: 3, requiredReviewers: [] }
      },
      members: [
        member('m_708192a3', 'data', 'data-engineer', 0),
        member('m_8192a3b4', 'backend', 'backend-engineer', 1),
        member('m_92a3b4c5', 'qa', 'qa-engineer', 2, { enabled: false })
      ],
      state: 'archived',
      archivedAt: iso(NOW - 9 * DAY),
      createdAt: iso(NOW - 15 * DAY),
      updatedAt: iso(NOW - 9 * DAY),
      revision: 3,
      ext: { sample: true }
    }
  ];

  function runMember(teamMember, status, startedAt, telemetry) {
    const r = findRole(teamMember.roleId);
    const effectiveTools = M.memberEffectiveTools(teamMember, r);
    const effectiveSkills = M.memberEffectiveSkills(teamMember, r);
    const extra = telemetry || {};
    return {
      memberId: teamMember.id,
      displayName: teamMember.displayName,
      roleId: teamMember.roleId,
      roleName: teamMember.roleName,
      sessionId: 'session-sample-' + teamMember.id.slice(2, 10),
      roleSnapshot: {
        prompt: r.prompt,
        promptSha256: M.sha256Hex(r.prompt),
        provider: r.provider,
        model: r.model,
        tools: effectiveTools,
        skills: effectiveSkills
      },
      selection: { provider: r.provider, model: r.model, reasoningEffort: r.reasoningEffort, fast: r.fast },
      status: status,
      activity: M.MEMBER_ACTIVITIES.includes(extra.activity) ? extra.activity
        : (status === 'running' ? 'running' : (status === 'done' ? 'inactive' : 'unknown')),
      tokens: extra.tokens ? Object.assign({ source: 'sample' }, extra.tokens) : null,
      memoryCount: extra.memoryCount == null ? null : extra.memoryCount,
      audit: { roleRevision: r.revision, tools: effectiveTools, skills: effectiveSkills, promptPresent: true, mode: 'sample' },
      output: '',
      order: teamMember.order
    };
  }

  function run(team, workspacePath, state, startedMs, memberStatuses, runId, extra) {
    const extraObj = extra || {};
    const telemetry = extraObj.memberTelemetry || {};
    const base = {
      schemaVersion: 1,
      runId: runId,
      teamId: team.id,
      projectKey: M.workspaceKeyForPath(workspacePath),
      projectRoot: workspacePath,
      captainSessionId: 'session-sample-captain-' + runId.replace(/^r_/, '').toLowerCase(),
      state: state,
      startedAt: iso(startedMs),
      endedAt: null,
      pausedAt: null,
      epoch: 0,
      ownerRestarted: false,
      members: team.members.filter(m => m.enabled).map(m => runMember(m, memberStatuses[m.id] || 'idle', startedMs, telemetry[m.id])),
      tasks: [],
      messages: [],
      events: [],
      stages: [],
      ext: {},
      revision: 1
    };
    const merged = Object.assign(base, extraObj);
    delete merged.memberTelemetry;
    return merged;
  }

  /** 示例 DAG（10 节点）：仅用于演示运行看板，整页标「模拟」，可一键清空。 */
  function demoTasks() {
    const t = (id, title, status, assigneeMemberId, dependencies, startMin, endMin, output, extra) => Object.assign({
      id: id,
      title: title,
      description: '',
      status: status,
      assigneeMemberId: assigneeMemberId,
      assigneeName: '',
      dependencies: dependencies,
      kind: 'work',
      startedAt: startMin == null ? null : iso(NOW + startMin * MIN),
      endedAt: endMin == null ? null : iso(NOW + endMin * MIN),
      output: output || '',
      verdict: null,
      simulated: true
    }, extra || {});
    return [
      t('T1', '资产盘点：三套系统模块与端口', 'completed', 'm_1a2b3c4d', [], -38, -31, '已盘点 quant / ths-trader / dsh_stock_quant 的模块、进程与端口，产出 _planning 下的资产清单（示例产出）。', { attempt: 1 }),
      t('T2', '确认行情与账户的唯一口径', 'completed', 'm_3c4d5e6f', [], -37, -29, '确认账户快照以 tools/account_state.py 为唯一来源；行情权威库切 PostgreSQL（示例结论）。', { attempt: 1 }),
      t('T3', '目标架构草案与模块边界', 'completed', 'm_1a2b3c4d', ['T1', 'T2'], -27, -17, '产出模块边界、接口契约与分阶段迁移路线（示例产出，待评审）。', { attempt: 2 }),
      t('T4', '接口契约：团队控制台 Host API', 'in_progress', 'm_1a2b3c4d', ['T3'], -15, null, '正在对齐 teams / runs / roster 的接口形状（模拟执行中）。', { attempt: 1 }),
      t('T5', '账户唯一口径的校验脚本', 'pending', 'm_2b3c4d5e', ['T2'], null, null, '', { attempt: 1 }),
      t('T6', '原型交互评审：看板与成员编辑', 'pending', 'm_2b3c4d5e', ['T3', 'T5'], null, null, '', { attempt: 1 }),
      t('T7', '只读并联方案（DuckDB ↔ PG）', 'pending', 'm_3c4d5e6f', ['T4', 'T5', 'T6'], null, null, '', { attempt: 1 }),
      t('T8', '双写校验脚本（失败重试）', 'failed', 'm_3c4d5e6f', ['T2'], -22, -13, '示例失败：校验脚本遇到表结构冲突，需要人工确认后重跑。', { attempt: 3 }),
      t('T9', '切换主链路计划（已取消）', 'cancelled', 'm_1a2b3c4d', ['T4'], -12, -11, '示例取消：计划改由 T7 之后重新拆解。', { attempt: 1 }),
      t('T10', '回滚预案演练', 'pending', 'm_2b3c4d5e', ['T7'], null, null, '', { attempt: 1 })
    ];
  }

  /** 示例消息（14 条，覆盖 5 kind / 6 deliveryState / 1 sourceKey）。tsSource=local（原型夹具）。 */
  function demoMessages() {
    const teamId = 't_5a1c0d21';
    const runId = 'r_01JQ8Z3K9V1';
    const m = (id, min, from, to, kind, text, extra) => Object.assign({
      schemaVersion: 1,
      id: 'msg_' + id,
      teamId: teamId,
      runId: runId,
      ts: iso(NOW + min * MIN),
      tsSource: 'local',
      from: from,
      fromSessionId: null,
      to: to,
      toSessionIds: [],
      kind: kind,
      subtype: null,
      taskId: null,
      text: text,
      truncated: false,
      deliveryState: 'delivered',
      evidence: [{ type: 'manual', ref: 'fixture:demo', note: '原型示例消息' }],
      sourceKey: null
    }, extra || {});
    return [
      m('01JQ9A2001', -39, 'system', ['arch', 'reviewer', 'qa'], 'system', '团队已启动（模拟）：3 个成员会话已创建，任务板尚未接入真实投影。', {
        subtype: 'settled', deliveryState: 'delivered', evidence: [{ type: 'run-event', ref: 'run:start' }]
      }),
      m('01JQ9A2002', -35, 'arch', ['reviewer'], 'assign', 'T4 接口契约请优先对齐 teams.create 的成员字段，先别改 DAG 视图。', {
        taskId: 'T4', deliveryState: 'delivered'
      }),
      m('01JQ9A2003', -34, 'arch', ['qa'], 'assign', 'T7 只读并联方案开始前，先确认 T8 失败的表结构冲突是否影响字段口径。', {
        taskId: 'T7', deliveryState: 'queued'
      }),
      m('01JQ9A2004', -33, 'user', ['arch'], 'direct', '把 T6 评审提前，先看 reviewers 的结论再继续 T7。', {
        deliveryState: 'read', sourceKey: 'dsh:session-sample:33'
      }),
      m('01JQ9A2005', -30, 'reviewer', ['arch'], 'report', 'T6 评审草稿：2 条 medium、0 blocker；T5 的账户口径还需要确认。', {
        taskId: 'T6', deliveryState: 'delivered'
      }),
      m('01JQ9A2006', -29, 'reviewer', ['qa'], 'handoff', 'T6 已给出结论，T7 的并联校验交接给你；注意 T8 仍是失败态。', {
        taskId: 'T7', deliveryState: 'read', evidence: [{ type: 'task', ref: 'T7' }, { type: 'manual', ref: 'fixture:handoff' }]
      }),
      m('01JQ9A2007', -27, 'arch', ['reviewer'], 'assign', 'T10 回滚演练等 T7 完成后再排，先不要启动新任务。', {
        taskId: 'T10', deliveryState: 'claimed'
      }),
      m('01JQ9A2008', -25, 'arch', ['reviewer'], 'direct', '只读审查，不改代码；发现问题按 blocker/high 分级。', {
        deliveryState: 'delivered'
      }),
      m('01JQ9A2009', -19, 'system', ['arch', 'reviewer', 'qa'], 'system', '团队暂停（模拟）：停止派发并收成员，任务归属与 attempt 保留。', {
        subtype: 'paused', deliveryState: 'delivered', evidence: [{ type: 'run-event', ref: 'run:pause' }]
      }),
      m('01JQ9A2010', -18, 'system', ['arch', 'reviewer', 'qa'], 'system', '团队恢复（模拟）：按现有依赖重算 ready，不重排 DAG、不重跑已完成。', {
        subtype: 'resumed', deliveryState: 'delivered', evidence: [{ type: 'run-event', ref: 'run:resume' }]
      }),
      m('01JQ9A2011', -13, 'qa', ['arch'], 'report', 'T8 双写校验失败：表结构冲突，需要人工确认后重跑；错误原文已留在产出摘要。', {
        taskId: 'T8', deliveryState: 'failed'
      }),
      m('01JQ9A2012', -12, 'qa', ['reviewer'], 'direct', 'T8 失败详情我先发你，暂时不要把它当成 T7 的阻塞前置。', {
        taskId: 'T8', deliveryState: 'discarded'
      }),
      m('01JQ9A2013', -11, 'system', ['arch', 'reviewer', 'qa'], 'system', '任务 T9 已取消（模拟）：计划改由 T7 之后重新拆解。', {
        subtype: 'error', taskId: 'T9', deliveryState: 'delivered'
      }),
      m('01JQ9A2014', -10, 'reviewer', ['arch'], 'report', 'T5 账户唯一口径仍等待确认；当前不满足 T7 的启动条件。', {
        taskId: 'T5', deliveryState: 'read'
      }),
      m('01JQ9A2015', -8, 'system', ['arch', 'reviewer', 'qa'], 'system', 'qa 会话未加载（模拟）：其 Token 显示为未知，不按 0 计入。', {
        subtype: 'error', deliveryState: 'read'
      }),
      m('01JQ9A2016', -7, 'user', ['reviewer'], 'direct', '请把 T6 的评审链接发我（模拟投递失败示例，可重试）。', {
        taskId: 'T6', deliveryState: 'failed', evidence: [{ type: 'manual', ref: 'fixture:failed-delivery' }]
      })
    ];
  }

  /** 示例时间线事件：时间来自事件流（原型夹具），视图标 derived。 */
  function demoEvents() {
    const e = (seq, min, type, taskId, memberId, label) => ({
      id: 'ev_' + seq, seq: seq, ts: iso(NOW + min * MIN), type: type,
      taskId: taskId || null, memberId: memberId || null, label: label, source: 'runlog'
    });
    return [
      e(1, -40, 'created', null, null, 'Run 创建 / 团队启动'),
      e(2, -38, 'created', 'T1', 'm_1a2b3c4d', 'T1 已创建'),
      e(3, -38, 'started', 'T1', 'm_1a2b3c4d', 'T1 开始'),
      e(4, -37, 'created', 'T2', 'm_3c4d5e6f', 'T2 已创建'),
      e(5, -37, 'started', 'T2', 'm_3c4d5e6f', 'T2 开始'),
      e(6, -31, 'completed', 'T1', 'm_1a2b3c4d', 'T1 完成'),
      e(7, -30, 'created', 'T3', 'm_1a2b3c4d', 'T3 已创建'),
      e(8, -29, 'completed', 'T2', 'm_3c4d5e6f', 'T2 完成'),
      e(9, -27, 'started', 'T3', 'm_1a2b3c4d', 'T3 开始'),
      e(10, -22, 'created', 'T8', 'm_3c4d5e6f', 'T8 已创建'),
      e(11, -22, 'started', 'T8', 'm_3c4d5e6f', 'T8 开始'),
      e(12, -20, 'created', 'T4', 'm_1a2b3c4d', 'T4 已创建'),
      e(13, -20, 'created', 'T5', 'm_2b3c4d5e', 'T5 已创建'),
      e(14, -20, 'created', 'T6', 'm_2b3c4d5e', 'T6 已创建'),
      e(15, -20, 'created', 'T7', 'm_3c4d5e6f', 'T7 已创建'),
      e(16, -20, 'created', 'T9', 'm_1a2b3c4d', 'T9 已创建'),
      e(17, -20, 'created', 'T10', 'm_2b3c4d5e', 'T10 已创建'),
      e(18, -19, 'paused', null, null, '团队暂停（模拟）'),
      e(19, -18, 'resumed', null, null, '团队恢复（模拟）'),
      e(20, -17, 'completed', 'T3', 'm_1a2b3c4d', 'T3 完成'),
      e(21, -15, 'started', 'T4', 'm_1a2b3c4d', 'T4 开始'),
      e(22, -13, 'failed', 'T8', 'm_3c4d5e6f', 'T8 失败'),
      e(23, -12, 'started', 'T9', 'm_1a2b3c4d', 'T9 开始'),
      e(24, -11, 'cancelled', 'T9', 'm_1a2b3c4d', 'T9 取消')
    ];
  }

  /** 历史 Run 的只读消息（全部 read，用于验证「暂无未读」空态）。 */
  function historicalMessages() {
    const base = {
      schemaVersion: 1,
      teamId: 't_9c3e5f20',
      runId: 'r_01JQ8Z3K9V3',
      tsSource: 'local',
      deliveryState: 'read',
      truncated: false,
      subtype: null,
      taskId: null,
      evidence: [{ type: 'manual', ref: 'fixture:history', note: '历史示例消息' }],
      toSessionIds: [],
      sourceKey: null
    };
    return [
      Object.assign({}, base, {
        id: 'msg_01JQ9A2H01', ts: iso(NOW - 9 * DAY + 20 * MIN),
        from: 'system', fromSessionId: null, to: ['data', 'backend', 'qa'], kind: 'system',
        subtype: 'archived', text: '历史运行已结束（模拟）：该团队已归档，消息只读保留。'
      }),
      Object.assign({}, base, {
        id: 'msg_01JQ9A2H02', ts: iso(NOW - 9 * DAY + 40 * MIN),
        from: 'data', fromSessionId: null, to: ['backend'], kind: 'direct',
        text: '只读并联的导出文件已生成，回滚点保留在 Archive 目录。'
      }),
      Object.assign({}, base, {
        id: 'msg_01JQ9A2H03', ts: iso(NOW - 9 * DAY + 55 * MIN),
        from: 'backend', fromSessionId: null, to: ['data'], kind: 'report',
        text: '双写校验通过 2/3 批次，剩余批次待人工确认。'
      })
    ];
  }

  const RUNS = [
    run(TEAMS[0], 'D:\\Projects\\quant', 'running', NOW - 40 * MIN, {
      m_1a2b3c4d: 'running', m_2b3c4d5e: 'idle', m_3c4d5e6f: 'idle'
    }, 'r_01JQ8Z3K9V1', {
      tasks: demoTasks(),
      messages: demoMessages(),
      events: demoEvents(),
      stages: [
        { id: 'stage-1', title: '阶段 1 · 盘点与口径', taskIds: ['T1', 'T2'] },
        { id: 'stage-2', title: '阶段 2 · 架构与契约', taskIds: ['T3', 'T4', 'T5', 'T6', 'T8', 'T9'] },
        { id: 'stage-3', title: '阶段 3 · 并联与回滚', taskIds: ['T7', 'T10'] }
      ],
      memberTelemetry: {
        m_1a2b3c4d: {
          activity: 'running',
          memoryCount: 7,
          tokens: {
            uncachedInputTokens: 62000,
            outputTokens: 21000,
            cacheReadTokens: 90000,
            cacheWriteTokens: 8000,
            updatedAt: iso(NOW - 2 * MIN)
          }
        },
        m_2b3c4d5e: {
          activity: 'inactive',
          memoryCount: 2,
          tokens: {
            uncachedInputTokens: 18000,
            outputTokens: 7000,
            cacheReadTokens: 24000,
            cacheWriteTokens: 2000,
            updatedAt: iso(NOW - 4 * MIN)
          }
        },
        m_3c4d5e6f: { activity: 'unknown', tokens: null }
      },
      ext: { demo: true, simulated: true, note: '示例 DAG / 指标由原型生成，不代表真实运行' }
    }),
    run(TEAMS[1], 'D:\\Projects\\_planning\\team-console', 'staged', NOW - 3 * HOUR, {}, 'r_01JQ8Z3K9V2'),
    run(TEAMS[2], 'D:\\Projects\\quant', 'completed', NOW - 9 * DAY, {
      m_708192a3: 'done', m_8192a3b4: 'done'
    }, 'r_01JQ8Z3K9V3', { endedAt: iso(NOW - 9 * DAY + 2 * HOUR), messages: historicalMessages() })
  ];

  /** UI 动作 → 将来 Host service method（与 02 §10.3 对齐；标出模拟 / 原型扩展 / 待补）。 */
  const OPERATION_MAP = [
    { ui: '新建团队', method: 'teams.create', state: '对齐', note: '生成不可变 t_<8hex>，displayName 可改' },
    { ui: '重命名团队', method: 'teams.update(id, {displayName}, expectedRevision)', state: '对齐', note: '只改 displayName；id / 成员 / 运行记录不变' },
    { ui: '复制团队', method: 'teams.create({from: teamId})', state: '对齐', note: '02 §11#6：复制定义、新 id、成员 id 重新生成' },
    { ui: '归档团队 / 恢复', method: 'teams.archive(id) / teams.update(id,{state:"active"})', state: '对齐', note: '软删除；恢复走 update 的 state 字段（02 未单列，待 04 确认）' },
    { ui: '删除团队（清理归档）', method: 'teams.remove(id)', state: '待补', note: '02 §5.3 物理删除只由「清理归档」触发；02 §10.3 未列该法，评审需确认' },
    { ui: '启动团队（创建 Run）', method: 'runs.launch(teamId, projectRoot)', state: '对齐·模拟', note: '真实实现：算 projectKey → 建 staged Run → 预检 → subagents.startActivation' },
    { ui: '批准并启动', method: 'runs.approve(runId)', state: '对齐·模拟', note: 'Run → running；成员 agent.ctx 注入角色提示词与工具限制' },
    { ui: '暂停 / 恢复运行', method: 'runs.pause(runId) / runs.resume(runId)', state: '对齐·模拟', note: '暂停=停派发+中断并 drain 成员（keepInbox），任务归属/attempt 保留；恢复只按现有依赖重算 ready，不重排 DAG、不重跑已完成（06 §4.2）' },
    { ui: '结束运行', method: 'runs.abort(runId)', state: '待补·模拟', note: 'Run 状态机含 aborted；02 §10.3 未列方法名，评审需确认' },
    { ui: '运行看板快照', method: 'runs.snapshot(runId)', state: '对齐', note: '看板只读快照（任务 / 指标 / 成员）；真实实现从 Run 文件 + 官方任务板投影拼装' },
    { ui: '团队沟通流', method: 'runs.messages(runId, {after?})', state: '对齐', note: '消息模型一套（沟通流 / 群聊共用）；只追加不可变，sourceKey 去重；官方来源读接收方会话事件，nanmicoder 读 inbox/*.jsonl' },
    { ui: '任务时间线', method: 'runs.timeline(runId)', state: '对齐·派生', note: '时间只从 run.events（SessionEvent seq+time / runlog）推导，标 derived；缺失 —；事件 → 消息单向派生' },
    { ui: '成员卡片 / 计数', method: 'members.summary(teamId, runId?)', state: '对齐·派生', note: '计数与 t7 六态同源；官方来源无 failed/cancelled 显示 —；卡片依赖 / 用量来自 Run 快照' },
    { ui: '打开任务 / 成员详情', method: 'ui.openTask(runId, taskId) / ui.openMember(runId, memberId)', state: '对齐·原型', note: '任务 / 成员抽屉；任务级 Token / 耗时 N/A' },
    { ui: '群聊发送 / 投递', method: 'runs.sendMessage(runId, {to, text, taskId})', state: '对齐·模拟', note: 'from 固定为 user（不伪造成员身份）；真实实现：无 @ 进队长会话、@成员走 subagents.sendMessage/prompt；@全员只提示' },
    { ui: '失败重试', method: 'runs.retryMessage(runId, messageId)', state: '原型扩展·模拟', note: '只允许 failed → delivered；真实实现重新投递 + 审计' },
    { ui: '/team 命令入口', method: 'commands.register("/team") → runs.sendMessage', state: '原型扩展·模拟', note: '未来用 dsh-commands 注册；解析目标→校验成员→投递；主对话框仍是队长 1:1' },
    { ui: '一句话建团队', method: 'builder.parseIntent → builder.generate → builder.apply', state: '原型扩展·模拟', note: 'T0 规则 + T1 角色模板；草案只在客户端，确认才 teams.create；T2 LLM 默认关闭' },
    { ui: '一句话修改', method: 'builder.preview → builder.apply', state: '原型扩展·模拟', note: '当前由客户端 diff + teams.update/members.upsert/members.remove 组合；危险操作需勾选+输名；写 Team.audit[]' },
    { ui: '修改审计', method: 'teams.appendAudit(teamId, entry)', state: '原型扩展', note: '摘要 / 原文截断；保留 200 条；真实实现补哈希与事务' },
    { ui: '读取任务', method: 'runs.tasks(runId)', state: '对齐', note: '任务节点缓存 / 引用官方任务板；不写任务板' },
    { ui: '读取指标', method: 'console.metrics(runId)', state: '对齐·派生', note: 'Token 四桶 → 输入/输出/合计；缓存命中率由 cacheRead/(cacheRead+uncachedInput) 自算，标 derived' },
    { ui: '打开任务详情', method: 'ui.openTask(runId, taskId)', state: '对齐', note: '任务抽屉；任务级 Token / 耗时 N/A（官方无时间戳与任务级 token）' },
    { ui: '收起 / 展开 DAG', method: 'ui.toggleDag(runId)', state: '原型扩展', note: '纯 UI 折叠，不落盘' },
    { ui: '缩放 / 适应 DAG', method: 'ui.zoomDag(runId, scale) / ui.fitDag(runId)', state: '原型扩展', note: '0.5–1.5；适应=min(1, 可用宽/内容宽)' },
    { ui: '自动刷新 / 推进一步', method: 'runs.simulateTick(runId)', state: '原型扩展·模拟', note: '2s 推进一个任务；真实调度由 Host/成员工具推进，无同名方法' },
    { ui: '切换项目', method: 'console.setProject(path)', state: 'P1·原型扩展', note: 'snapshot.project 为新名；旧 workspace 字段只做兼容读；旧 console.setWorkspace 保留别名一版' },
    { ui: '群聊范围切换', method: 'chat.scope(run | team)', state: 'P1·原型扩展', note: '团队级视图跨项目只读：黄条、禁输入、按 runId 分组、不做 token 求和；消息仍按 run 隔离' },
    { ui: '清空模拟数据', method: 'runs.clearDemo(runId)', state: '原型扩展', note: '只清当前 Run 的示例任务与模拟指标，不删团队 / 运行记录' },
    { ui: '打开成员会话', method: 'ui.openMember(runId, memberId)', state: '对齐·未实现', note: '原型显示说明弹窗，不打开真实会话' },
    { ui: '新增 / 编辑成员', method: 'members.upsert(teamId, member, expectedRevision)', state: '对齐', note: '角色 + overrides（提示词 / 模型 / 工具收窄 / 技能追加 / 写范围）' },
    { ui: '成员重命名', method: 'members.rename(teamId, memberId, displayName)', state: '对齐', note: '只改 displayName；memberId 与会话归属不变' },
    { ui: '停用 / 启用成员', method: 'members.setEnabled(teamId, memberId, enabled)', state: '对齐', note: '停用保留编制与历史' },
    { ui: '移除成员', method: 'members.remove(teamId, memberId)', state: '对齐', note: '真实实现：未完成任务回池 + subagents.interrupt' },
    { ui: '用角色添加成员', method: 'members.upsert(teamId, member, expectedRevision)', state: '对齐', note: 'member.roleId / roleName 创建后不可变；角色页用「新增成员」完成绑定' },
    { ui: '新增角色', method: 'roles.create(draft)', state: '对齐', note: 'roleName 创建后不可改；新角色默认停用' },
    { ui: '保存角色', method: 'roles.update(id, patch, expectedRevision)', state: '对齐', note: 'revision CAS；不影响已启动成员的启动快照' },
    { ui: '删除角色', method: 'roles.delete(id)', state: '对齐', note: '删除不删运行快照；引用成员标记角色缺失' },
    { ui: '另存为副本', method: 'roles.create(copy)', state: '待补', note: '02 未单列副本方法；按 create 语义实现，待 04 确认' },
    { ui: '导出 / 导入', method: 'console.snapshot() / data.import(snapshot)', state: '原型扩展', note: '真实持久化走 storageDomain；导入为原型便利功能' },
    { ui: '清空示例数据', method: 'data.clearSample()', state: '原型扩展', note: '只删除 ext.sample=true 的团队及其运行记录；角色为真实迁移数据不清空' }
  ];

  TC.fixtures = {
    NOW: NOW,
    MODELS: MODELS,
    TOOLS: TOOLS,
    SKILLS: SKILLS,
    TEAM_TEMPLATES: TEAM_TEMPLATES,
    ROLES: ROLES,
    TEAMS: TEAMS,
    RUNS: RUNS,
    OPERATION_MAP: OPERATION_MAP,
    TOOL_BY_NAME: Object.fromEntries(TOOLS.map(t => [t.name, t])),
    SKILL_BY_NAME: Object.fromEntries(SKILLS.map(s => [s.name, s])),
    DEFAULT_WORKSPACE: 'D:\\Projects',
    NOTES: {
      toolScope: '工具目录按「成员作用域」校验（02 §9.1）；fixture 取自本会话实测工具名。',
      models: '模型目录为 fixture（仅 roles.json 实际出现的路由）；真实实现走 llm.listProviders / listModels。',
      roles: '角色来自本机 roles.json（8 个），提示词为节选，legacy.promptTruncated=true。'
    }
  };
})();
