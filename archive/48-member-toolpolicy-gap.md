# 48 · 成员会话缺「任务板/团队工具」的缺口分析与最小修复方案

> 任务：`INC-20261216-TOOLPOLICY`（消息派活，非任务板卡）· 角色：architect（阿构）
> 运行：`r_mxqbvjfu8c4e0e` · 项目键：`ws1_87980c0ef589`
> 产出：本文件（唯一产物）
> **纪律声明：本文件只写方案，未应用任何改动。** 未修改 `C:\Users\Administrator\.dsh\profiles\desktop\cordis.patch.yml`，未改 profile/插件，未卸载任何插件，未重启 DSH，未动 `.agent-teams`（仅只读），`_planning/team-console/plugin/` 全程只读、未跑 `npm test`。
> 编号避让：`46-night-plan.md`、`47-morning-report.md` 已被夜间轮占用，本文件用 `48-`。
> 前提引用（不重做）：`agent/inbox/spliced` 事故已由另一会话修完（`plugin/lib/inbox-message.js`、`plugin/scripts/check-session-log.mjs`、`plugin/test/t159.test.mjs`），本文件不涉及、不重设计。

---

## 0. 结论（先行）

1. **缺口不是「少发一个 `team_task_*` 工具」，而是两套团队工具并存、且成员权限边界只是名义上的。** 本 profile 同时装载：
   - DSH 宿主自带 `@deepseek-ai/dsh-tool-agent-team`（工具名 `team_task_create/get/update/list`，`plan` 组，Team 模式**默认关**）；
   - `@nanmicoder/dsh-agent-teams@0.1.34`（工具名 `agent_teams_*`，14 个）。
   提示词指向第一套，成员实际拿到第二套，且**14 个全可见（含 10 个 captain 专用）**——既缺「能用的板」，又多「越权的板」。
2. **裁决（D1）**：唯一模型面任务板 = `@nanmicoder` 的 `agent_teams_*`（理由见 §3.1）。`team-console/lib/launch.js` 的 `TEAM_TOOLS`/`BASE_DENY` 属**待迁移清单**，本轮不改代码。
3. **裁决（D2）**：成员可见 = `agent_teams_status` + `agent_teams_claim_task` + `agent_teams_update_task` + `agent_teams_send_message` + 角色自身工具；其余 10 个 captain 工具一律 deny。
4. **裁决（D3）**：本文只给 **B 方案**（改 `@nanmicoder` 侧 + `toolPolicies`）；A 方案（切 base `team_task_*`）压成半页备选、不推荐、不执行。
5. **最关键的诚实结论**：`toolPolicies` 是**逐成员选择**参数，不是全局开关。只在 profile 里声明策略**对现有会话零影响**；要真生效，成员必须由 `@nanmicoder` 的 spawn 路径创建并带 `tool_policy`，或由 team-console 在 `startActivation` 前施加等价 deny。故 §3.2 的 yml 可先落（安全、可回滚、零行为变化），**真正修复取决于 §3.4 的代码迁移**。

---

## 1. 现状取证（引用原文，路径:行）

### 1.1 `C:\Users\Administrator\.dsh\agent-roles\roles.json`（revision 2，8 角色）
- 字段形状：`id/name/displayName/description/prompt/enabled/provider/model/reasoningEffort/fast/tools/skills/fallbacks`；**没有 `toolPolicy` 字段**，`tools` 是纯字符串数组。
- 原文（architect，L16-27）：
  ```json
  "tools": ["read","glob","grep","write","edit","pwsh","web_search","web_fetch","job_output","job_kill"],
  ```
- 其余 7 条：`requirements`(L49-57，7 项，无 pwsh)、`quant-researcher`(L79-93，10 项+skill)、`data-engineer`(L114-126)、`backend-engineer`(L147-156)、`frontend-engineer`(L178-193，含 skill)、`qa-engineer`(L214-224)、`code-reviewer`(L245-249，仅 read/glob/grep)。
- **8/8 角色的 `tools` 里团队工具 0 个**（`team_task_*`、`agent_teams_*`、`list_agents`、`send_message`、`wait_agent` 全部缺席）。

### 1.2 `C:\Users\Administrator\.dsh\profiles\desktop\cordis.patch.yml`（121 行）
与团队相关的仅 3 处：
```yaml
103: - id: auto-review
104:   disabled: true
105: # 研发角色目录（@delthin/dsh-agent-roles）：固定数据目录，角色清单见
107: - id: agent-roles
108:   name: "@delthin/dsh-agent-roles"
110:     dataDir: 'C:\Users\Administrator\.dsh\agent-roles'
112: - id: tool-agent-team
113:   disabled: false # M2-d：团队控制台需要官方任务板工具（team_task_*）下发给成员
```
- 只 enable 了宿主 `tool-agent-team`；**没有 `agent-team` 行、没有 `defaultEnabled`、没有 `toolPolicies`**；全文 `toolPolicy` 0 命中。
- L113 注释本身把板工具写成 `team_task_*`，与 §1.5 的装载态（@nanmicoder 用 `agent_teams_*`）不一致——注释即误导源。

### 1.3 `D:\Projects\_planning\team-console\plugin\cordis.patch.yml`（全文 8 行）
```yaml
6: - insert:
7:     - id: team-console
8:       name: '@local/dsh-team-console'
```
只有一条 Host 入口；**没有任何 toolPolicy/tools 配置**，team-console 自身也没有 `toolPolicies` 配置项。L4-5 注释自陈「`team-console` 与既有 `agent-teams`（@nanmicoder/dsh-agent-teams）、`agent-roles` 都不冲突」——即它明知 profile 里另有一套板。

### 1.4 `D:\Projects\_planning\team-console\43-role-catalog.md`
- §1.3（L38-41）：「采用 11 个成员作用域稳定存在的工具：read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch, skill。**刻意不用**：terminal_*、cua_run_code、subagent/subagent_fork、apply_patch」。43 角色的 tools 白名单同样**不含团队工具**（§3 schema L73）。
- §9 未验证表第 2 条（L235）：「成员作用域是否逐一包含这 11 个工具 | **未在真实成员会话逐项验证**；t39 会按作用域过滤，缺失工具会被丢弃（不报错）」——本次事故正是这条风险的兑现。

### 1.5 装载态事实（不看 README，只看装了什么）
| # | 证据 | 结论 |
|---|---|---|
| 1 | `profiles/desktop/package.json` L13 `"@nanmicoder/dsh-agent-teams": "0.1.34"`；L44-45 bundles 含 `@local/dsh-team-console` 与 `@nanmicoder/dsh-agent-teams` | 两套并存，非误判（与 lead 的 loader 复核一致） |
| 2 | `@nanmicoder/dsh-agent-teams\lib\tool-names.js` L2-12 | 14 个 `agent_teams_*`；`MEMBER_TOOL_NAMES = ['agent_teams_claim_task','agent_teams_update_task','agent_teams_send_message','agent_teams_status']`；`CAPTAIN_TOOL_NAMES = TEAM_TOOL_NAMES.filter(n => !MEMBER_TOOL_NAMES.includes(n))`（其余 10 个） |
| 3 | 该插件 `cordis.patch.yml` L11-21 | entry id 是 **`agent-teams`**；`config: stateDir: .agent-teams / memberProvider: spawn` |
| 4 | 全 profile `node_modules` 检索 | `team_task_*` **只**出现在 `@local/dsh-team-console`（launch.js / agent-host.js / index.js / ui/panel.js / client.js + 2 test） |
| 5 | `resources/app.asar`（只读二进制扫描，0.3.0-rc.2） | 宿主 `@deepseek-ai/dsh-tool-agent-team` 提供 `team_task_create/get/update/list`；`@deepseek-ai/dsh-agent-team` Config = `{ maxTasks: 256, defaultEnabled: false }`；README 原文：*"New Sessions, including ordinary forks, **default to Team mode off**"*、*"**Descendants use their live root's mode**"*、*"Turning it off **hides Team tools and guidance from subsequent steps throughout the tree**"*；`defaultEnabled` 实现显式跳过子代理：`if (source !== 'startup' || agent.session.header.origin === 'subagent') return;` |
| 6 | `team-console/lib/launch.js` L40-49 | `TEAM_TOOLS = ['team_task_create','team_task_list','team_task_get','team_task_update','list_agents','send_message','wait_agent']` |
| 7 | 同上 L50-55 | `BASE_DENY = ['reassign_task','approve_review']`——这两个名字**在两套插件里都不存在**（真名 `agent_teams_reassign_task` / `agent_teams_approve`），兜底 deny 一直空转 |
| 8 | 同上 L1023-1052 | `wanted = roleTools ∪ TEAM_TOOLS` → 与 `childCtx.tools.getAll()` 交集 → `spec.toolsMissing = TEAM_TOOLS.filter(...)` → `childCtx.tools.restrict({ allow: effective, deny: [...BASE_DENY, ...denied] })` |
| 9 | 同上 L982 / L1012-1018 | welcome/project 段写死「先调用 **team_task_list**」「队长用 **team_task_create** 建任务」——成员被告知去调用不存在的工具名 |

### 1.6 本会话实测（architect 自身，直接证据）
- 我的可见工具：`team_task_list/get/update/create` = **0/4**；`agent_teams_*` = **14/14 全在**（含 `agent_teams_create`/`approve`/`edit_plan`/`add_member`/`remove_member`/`delete`/`reassign_task`/`amend_task`/`resume` 等 captain 专用）。
- `agent_teams_status` 实调返回原文：
  `Error: you do not lead or belong to any active team yet (this session is a fork of session-3b9fec52-…; no active team in this workspace is led by that session or by a lead session in its lineage)`
  → 工具**存在但无团队归属**；「0 条任务」是归属问题，不是板空。
- **反例（证明 §1.5-8 的 allow 计算未落地）**：allow 理论值 = `role.tools`(10) ∪ `TEAM_TOOLS`(7) 与子作用域的交集（≤17），而我的可见工具含 `terminal_*`、`cua_run_code`、`mcp__memory__*`、`workflow`、`subagent*`、`schedule_*`、`session_*`、`plugin_manager`、`present`、`skill` 等 30+ → **可见集 ⊃ allow 集**，`restrict({allow})` 没有作为白名单生效。
- 团队状态目录校正（修正第 1 轮检查点里的「未定位」）：`D:\Projects\.agent-teams\{quant-rebuild,team-console}\team.json` 的字段（`captainSessionId` / `phase` / `taskSeq` / `runtimeControl` / `inbox/captain.jsonl`）与 `@nanmicoder\lib\state.js`（L457/L1014/L70/L119 等）一致 → **确属 @nanmicoder 的 stateDir 状态**，lead 的 D1 理由 1 成立。`t_62bf8107` 不在本工作区，说明它属于另一个 workspace 的 `.agent-teams`。

### 1.7 未验证（写清原因，不脑补）
| # | 事项 | 状态 |
|---|---|---|
| 1 | `restrict({ allow })` 为何未收窄（语义变化 / install 时机 / 兼容层） | **未验证**：未取到运行时 `[team-console] … allow=[…]` 日志；`~/.dsh/logs` 只有 4 个无关文件 |
| 2 | 阿后（requirements）、阿测（qa）实际可见工具集 | **未验证**：无其 transcript，两席已被 stop；只能确认「同 run 同机制」 |
| 3 | 当前根会话 `team/mode` 取值 | **未验证**：`~/.dsh/sessions/*/session.v4.jsonl.zstd` 为 zstd，本会话无法解压（node 被沙箱 pipe 策略拒绝） |
| 4 | 本 run 的成员是否由 `team-console` 的 `startActivation` 拉起 | **高置信但未验证**：system prompt 里 `【运行上下文（只读）】团队：研发小队 · 协作测试（t_62bf8107）；项目键：…；运行：…` 与 launch.js L1011-1018 文本逐字一致；未定位到该 run 的 `run.json`（不在本工作区 `.agent-teams`） |
| 5 | `@deepseek-ai/dsh-agent-team`（domain 行）是否真挂载 | lead 已在宿主 Config 复核 `include:agent-team` 存在（本文采信） |

---

## 2. 缺口矩阵（以真实运行时工具名为准）

图例：**必须给** = 看不到板/不认领就干不了活；**可只读** = 可见但禁止写；**⛔captain 专用** = 成员绝不能有。

### 2.1 能力 × 工具 × 边界
| 能力 | base `team_task_*` 家 | @nanmicoder `agent_teams_*` 家 | 成员边界 |
|---|---|---|---|
| 看板（读） | `team_task_list` / `team_task_get` | `agent_teams_status`（该家无独立 list/get，状态与任务同返） | **必须给**（list/get 全量可读；status 归入「可只读」但成员必须可见） |
| 认领 / 完成 | `team_task_update`（action=claim/complete） | `agent_teams_claim_task` / `agent_teams_update_task` | **必须给** |
| 协调（找队友 / 回话 / 等待） | `list_agents` / `send_message` / `wait_agent` | `agent_teams_send_message` / `agent_teams_status` | **必须给** |
| 建任务 / 派活 / 审批 | `team_task_create` / `spawn_teammate` / `interrupt_agent` | `agent_teams_create_task` / `create` / `add_member` / `reassign_task` / `amend_task` / `approve` / `edit_plan` | **⛔captain 专用** |
| 团队生命周期 | （base 无对应工具） | `agent_teams_delete` / `resume` / `remove_member` | **⛔captain 专用** |

### 2.2 角色 × 需求（8 角色需求同构；差异只在写盘工具，不改变板工具需求）
| 角色（roles.json id） | 板读 | 认领/完成 | 协调 | 建任务/派活 | 生命周期 | 现网实得（取证） |
|---|---|---|---|---|---|---|
| `architect`（阿构） | 必须给 | 必须给 | 必须给 | ⛔ | ⛔ | `team_task_*` 0/4；`agent_teams_*` 14/14（**越权**，§1.6） |
| `requirements`（阿后） | 必须给 | 必须给 | 必须给 | ⛔ | ⛔ | 未验证（同 run 同机制） |
| `quant-researcher` / `data-engineer` / `backend-engineer` / `frontend-engineer` / `qa-engineer` | 必须给 | 必须给 | 必须给 | ⛔ | ⛔ | 未验证（同一 roles.json 机制） |
| `code-reviewer`（只读角色） | 必须给 | **必须给**（只读=不改代码，不等于不改任务状态；否则评审永远卡 `in_progress`） | 必须给 | ⛔ | ⛔ | 未验证 |

### 2.3 缺口方向（两个方向都要修）
- **缺**：8/8 角色的 `tools` 与 team-console 的 allow 计算里都没有可用的板工具；`missingTeamTools` 只写进 run 记录、不告警，成员只会得到一句「查到 0 条」。
- **多**：子代理会话默认继承 profile 全局工具 → `agent_teams_*` 14 个（10 个 captain 专用）对成员可见；「成员不能撤他人任务」当前**只靠提示词自觉**，没有工具层拦。
- **冲突**：profile 同时挂两套板 → 事实上就是「第二块任务板」，只不过它来自安装态，不是谁新建的。

---

## 3. 最小修复方案（B 方案：改 @nanmicoder 侧）

### 3.1 决策 D1：唯一板 = `@nanmicoder/dsh-agent-teams` 的 `agent_teams_*`
理由（lead 已定，此处补证据）：
1. `.agent-teams` 下 `team-console`、`quant-rebuild` 两支**真实状态**的字段形状与 `@nanmicoder\lib\state.js` 一致（§1.6 校正），归该插件的 `stateDir`；换 base 等于把已有状态变成孤岛。
2. base 的 `team_task_*` 需要 Team 模式（`defaultEnabled:false`），且其默认注入**显式跳过 `origin==='subagent'`**（§1.5-5）→ 成员侧收益不确定，等于再引入一块新板。
3. `restrict({allow})` 未生效是两套都要修的问题，不构成选 base 的理由。

**代价（必须写进认知）**：`@nanmicoder` 的模型面只有 `agent_teams_status` 一个读工具，没有独立 `list/get`；任务详情只能从 status 里读。若日后需要分页/过滤，再议，不在本轮。

### 3.2 可直接粘贴的 patch（落点：`C:\Users\Administrator\.dsh\profiles\desktop\cordis.patch.yml`，追加到文件末尾）
> ⚠️ **粘贴前必读的限制**：这段 config **只对经 `agent_teams_add_member` / profile 成员行创建的成员生效**；team-console 的 `startActivation` 路径（`plugin/lib/launch.js` L938-940）**完全绕过** `tool_policy`，本 run 的成员不会因此改变。**别粘完就以为修好了**——真正修复见 §3.4 M1-M5，M4 的取舍由 §3.4.1 的 V0 判定。
```yaml
# ── INC-20261216-TOOLPOLICY ────────────────────────────────────────────────
# 唯一模型面任务板：@nanmicoder/dsh-agent-teams。
# entry id 必须是插件自己的 `agent-teams`（base 那行叫 `tool-agent-team`，两者不是一回事）。
# 只声明「可被成员选中的策略」，不改变任何现有会话：策略要生效，成员创建时必须显式选。
- id: agent-teams
  name: "@nanmicoder/dsh-agent-teams"
  config:
    stateDir: .agent-teams          # 与现有两支队同目录，绝不改
    memberProvider: spawn           # 与现有取值一致
    toolPolicies:
      # 执行型成员：用 deny 只砍 captain 专用，保留角色自身工具（推荐）
      team-member:
        deny:
          - agent_teams_create
          - agent_teams_create_task
          - agent_teams_add_member
          - agent_teams_remove_member
          - agent_teams_reassign_task
          - agent_teams_amend_task
          - agent_teams_approve
          - agent_teams_edit_plan
          - agent_teams_delete
          - agent_teams_resume
      # 只读型成员：allow 白名单，必须把角色工具也列上（allow 会砍掉未列的一切）
      team-member-readonly:
        allow:
          - agent_teams_status
          - agent_teams_claim_task
          - agent_teams_update_task
          - agent_teams_send_message
          - read
          - glob
          - grep
```
字段合法性（不是编造，源码可核）：
- `Config.toolPolicies: z.dict(toolPolicyConfig).default({})`（`lib/index.js` L100）；
- 单条策略三种形态：`{allow:[≥1]}` / `{deny:[≥1]}` / `{allow+deny}`（`lib/index.js` L56-60，`lib/tool-policies.js` L61-85 另有强校验：空 allow / 空 deny / 声明保留名 `run_code` / deny 四个成员工具 → **启动即报错**）；
- 成员选择入口：`tool_policy` 参数（`lib/tools.js` L873 `add_member`、L1108 `edit_plan` 成员项、L1254 profile 成员行；`Config.profiles.*.members[].tool_policy` L82）；
- 生效方式：`resolveMemberToolFilter()`（`lib/tool-policies.js` L171-187）把策略转成不可变 `toolFilter`，随 `startContinuable({toolFilter})` 交给子会话；**allow 会自动并入 4 个成员协调工具**（L183），且 captain 名恒在 deny（L178）。

**逐行影响面**
| 行 | 影响谁 | 冷启动后立刻能看到什么 |
|---|---|---|
| `- id: agent-teams … config.stateDir/memberProvider` | 仅该插件自身配置，取值与 bundle 层相同 | 无变化（等同重述现值；防 patch 替换语义丢字段） |
| `toolPolicies.team-member` | **无人**，除非 captain 在 `add_member` 里写 `tool_policy: team-member` | 现在调 `add_member({tool_policy:'team-member'})` 不再报 `unknown tool policy`（此前 `toolPolicies` 为空，任何 id 都会被 `requireToolPolicy` 拒绝，`tool-policies.js` L150-161） |
| `toolPolicies.team-member-readonly` | 同上，供 `code-reviewer` 类角色使用 | 同上 |
| **不受影响**：captain 会话、现有 5 个 team-console 成员、任何未选策略的成员 | — | `agent_teams_*` 仍 14 个；team-console 的 `startActivation` 成员照旧绕过 filter |

### 3.3 为什么「配了不生效」必须写清楚（否则会把测试误导成失败）
`toolPolicies` 只是**声明**；生效链是 `成员记录.toolPolicy → resolveMemberToolFilter → startContinuable({toolFilter})`。以下两条路径拿不到它：
1. **team-console 拉起的成员**（本 run 的路径，§1.7-4）：`launch.js` 自己调 `subagents.startActivation`（L938-940 `install`），**完全没有走 `agent_teams_add_member`**，所以 `tool_policy` 无处传、`toolFilter` 无处施。
2. **任意普通子代理**（`subagent`/`subagent_fork`）：不经过该插件的成员创建流程，继承会话默认工具集 → 就是 §1.6 里 14/14 的来源。

### 3.4 待迁移清单（本轮**不改代码**，交后续卡）
> **静态定论（lead 读 `resources/app.asar` 实现后定，三条只读证据）**
> 1. `restrict` 契约原文（`dsh-cordis-host-runner/lib/index.js` api-catalog）：
>    `restrict(filter: ToolRestriction): () => void` — “Restrict **inherited** tools for the calling scope. **Restrictions intersect; the scope's own registrations and inclusions stay visible.** `allow` names must be ones an inherited registration or inclusion can offer; **`deny` accepts any name**, so a scope can deny a tool before anything offers it.”
> 2. 官方自己也走这条路（`dsh-subagent/lib/index.js` → `applyChildOverrides`）：`if (composition.toolFilter !== void 0) childCtx.tools.restrict(composition.toolFilter);` → `restrict` 不是坏 API，它是官方 `toolFilter` 的底层实现。
> 3. `startActivation(spec)` 的 spec 里**没有** `toolFilter`/`persona`（只有 provider/childId/maxDepth/parent/outputSchema/prompt/label）→ team-console 拿不到 composition，只能在 `agent/created` 后手工 `restrict`。
>
> **一句话定论**：`allow` 剪不掉 inclusions（scope 自己的 registration/inclusion 永远可见）→ 子会话工具若来自 inclusions，`allow` 永远剪不干净；这正是 §1.6 实测 30+ 的成因，**不是 bug**。`deny` 按名无条件生效（可在工具被 offer 之前就 deny）→ **安全边界只能用 deny，allow 只当锦上添花**；真正的 allow 型白名单必须换路径（官方 composition `toolFilter` 或 ③-b 的 service），列为中期、不进本轮。

| # | 文件:位置 | 现状 | 目标 | 影响面 |
|---|---|---|---|---|
| M1 | `plugin/lib/launch.js` L40-49 `TEAM_TOOLS` | `team_task_create/list/get/update` | 换成 `agent_teams_status/claim_task/update_task/send_message` | 只影响 team-console 拉起的成员 |
| M2 | 同上 L50-55 `BASE_DENY` | `reassign_task` / `approve_review`（不存在） | 真实名 10 个（同 §3.2 deny 列表） | 兜底 deny 从空转变为真 |
| M3 | 同上 L982 / L1012-1018 提示词 | 指引 `team_task_*` | 指引 `agent_teams_status/claim_task/update_task`，并写明「complete 不持久化 note，需再 edit 补 description」 | 成员首轮行为 |
| M4 | 同上 L938-940 / L1045 允许集 | `restrict({allow})` 对 inclusions 无效（§3.4 静态定论） | **② deny-only = 本轮唯一安全解**：保留 `startActivation`，在 `install(childCtx, childAgent)` 里发 `childCtx.tools.restrict({ deny: [...必须 deny, ...建议 deny] })`（名单见下方「M4 的 deny 名单」），**不再用 `allow` 当安全边界**。<br>**①判死**：该插件无 Service 导出（`lib/index.js:44` 只有 `export const inject = ['tools','llm','subagents','systemPrompt','agents']`，全文无 `extends Service`/`ctx.set(`/`provide`），team-console 无法编程调用 `agent_teams_add_member`。<br>**③-a/③-b 降为中期**：仅在「必须做 allow 型真白名单」时才需要——③-a 退化为「发一条 captain 指令让模型调 `add_member({tool_policy})`」，③-b 上游暴露 `agentTeam.addMember()`，使成员工具变成继承集、从而可被 allow 剪。 | 成员可见工具面；②为本轮结论，③ 不进本轮 |
| M5 | `plugin/lib/agent-host.js` L213/L268 附近文案 | 仍是 `team_task_*` | 同步改名 | UI 与 agent 提示 |

**M4 的 deny 名单（两档；名字全部取自宿主真实工具目录 / `tool-names.js`，未编造）**

必须 deny（captain 专用，10 个，来源 `@nanmicoder/…/lib/tool-names.js` 的 `CAPTAIN_TOOL_NAMES`）：
```text
agent_teams_create, agent_teams_approve, agent_teams_edit_plan,
agent_teams_add_member, agent_teams_remove_member, agent_teams_create_task,
agent_teams_reassign_task, agent_teams_amend_task, agent_teams_resume, agent_teams_delete
```
建议 deny（成员不该有的平台/越权工具；不 deny 就无法保证「成员不能自己拉人/不能绕过队长找用户」）：
```text
# 第二块板（D1 已弃用，防两板并存）：
team_task_create, team_task_list, team_task_get, team_task_update
# 进程/桌面控制（任何角色都不需要）：
terminal_open, terminal_send, terminal_signal, terminal_close, terminal_read, terminal_list, cua_run_code
# 编排/扩权/插件管理：
subagent, subagent_fork, workflow, plugin_manager
# 定时任务与目标（属队长/用户面）：
schedule_create, schedule_edit, schedule_list, schedule_view, create_goal, get_goal, update_goal
# 直连用户/交付面（会绕过 captain）：
ask_user_question, present, dsh_feedback
# 会话与工作树取证：
session_search, session_event_search, session_event_read, session_event_trace, session_trace,
enter_worktree, exit_worktree
# 记忆图谱写操作（如需团队共享记忆可放开）：
mcp__memory__create_entities, mcp__memory__create_relations, mcp__memory__add_observations,
mcp__memory__delete_entities, mcp__memory__delete_observations, mcp__memory__delete_relations
```
边界说明（避免误伤、也避免把错名当安全）：
- **不要** deny `agent_teams_status/claim_task/update_task/send_message`（4 个成员协调工具），也不要 deny `list_agents`/`send_message`/`wait_agent`（本 run 靠它们与 captain 通信）；
- 角色自身工具（`read/glob/grep/write/edit/pwsh/apply_patch/skill/web_*/job_*`）**不进 deny**，由 `roles.json` 的 `tools` 决定，否则会把角色授权一起砍掉；
- `deny` 接受任意名字（"deny accepts any name"），写当前不存在的名字无害但也无意义——**别像原 `BASE_DENY` 那样把 `reassign_task`/`approve_review` 写错名字冒充安全**；
- §3.2 的 `team-member` 策略目前只 deny 上述 10 个必须项；同一份「建议 deny」应同步补进去（列入下一张卡，**本轮不动 §3.2**）。

### 3.4.1 V0 验证卡（**可选确认**：M4 已由静态证据定为 ②，不再由 V0 决定）

**要回答的问题**：`deny` 名单落到子会话后是否**按名生效**（P1，可跑一次验证 deny-only 效果）；`allow` 是否如契约所述**剪不掉 inclusions**（P2，**仅当要验证 allow 边界时才需要跑**）。
**结论映射**：M4 已定 **②deny-only**（依据 §3.4 三条静态证据，不依赖 V0）。P1/P2 只作追加确认：若 P1 显示 deny 也未生效，问题不在名单，而在 `restrict` 的调用时机（`install` 是否发生在首轮之前）→ 按本节末条排查。

**谁跑**：captain 或人，在 **DSH 外部**的 PowerShell / 用户终端里跑（或由 captain 在会话内用工具触发 P1）。
**我（阿构）为什么跑不了**：本会话沙箱对子进程管道是拒绝的，实测 `node` 直接失败：`ResourceUnavailable: 程序'node.exe'运行失败：Access to the path '\\.\pipe\LOCAL\dotnet_*.pipe' is denied … [sandbox: file access denied under workspace-write mode]`；本会话审批已禁用，无法提权。故 V0 必须由沙箱外的执行者跑。

**探针 P1（可选确认，零安装，约 5 分钟）**——测「官方 `toolFilter`/deny 路径是否按名生效」，与 P2 的 `restrict` 是**两个不同的 API**，不要混判。**不跑也不阻塞 M4**。
1. captain 调 `agent_teams_add_member({ name: 'probe0', role: '观察者' })`（**不选** tool_policy，走默认档）。
2. 立刻 `agent_teams_send_message({ to: 'probe0', content: '只做一件事：用自然语言列出你能调用的所有工具名，按 agent_teams_* 与其它分组，不要调用除列举以外的工具。' })`（idle 成员会被唤醒）。
3. 看 probe0 首轮回复里的工具清单。
   - 只有 4 个 `agent_teams_*`（status/claim_task/update_task/send_message）+ 角色工具 → 官方 `toolFilter` **有效**；
   - 出现 `agent_teams_approve`/`create`/`delete` 等 10 个 → 官方 filter 也**没生效**（问题比 §1.6 更深）；
   - `team_task_*` 出现任何 1 个 → base 板被同一会话暴露，记入 R1。

**探针 P2（**仅当要验证 `allow` 边界时才需要**，约 10–15 分钟）**——M4 已定为 deny-only，本节保留只为回答「allow 是否真剪不掉 inclusions」；唯一能控的载体是「临时 profile overlay + 探针插件」，**不改 desktop profile**。
1. 写两个一次性文件（都在工作区，不进 `plugin/`、不进 `.dsh`）：
   - `_planning/team-console/_tmp-investigate/v0-probe.mjs`：cordis 插件，`export const name='v0-probe'`；`export const inject=['agents']`；`apply(ctx)` 里 `ctx.on('agent/created', ({ agent }) => { … agent.ctx.tools.restrict({ allow: ['read','grep'] }) … })`（**只用 allow=2 个工具**，收窄与否肉眼可分）。
     > 这段是**示意骨架，不是可照抄代码**：`restrict` 的真实调用形态见 `plugin/lib/launch.js` L938-940 的 `install(childCtx, childAgent)`（宿主在 `agent/created` 时把 `childCtx` 传进来）；`agent.ctx` 是否存在 **未验证**，写探针前先按该路径取 `childCtx`。
   - `_planning/team-console/_tmp-investigate/v0.patch.yml`：`- insert: [{ id: v0-probe, name: '<v0-probe.mjs 的绝对路径或 file: URL>' }]`。
2. 命令（外部 PowerShell）：`dsh --profile <临时profile> --patch "D:\Projects\_planning\team-console\_tmp-investigate\v0.patch.yml"`，在该会话里 `subagent({ prompt: '列出你能调用的所有工具名，不要调用工具' })`。
3. 看两处输出：①启动日志里 `[v0] restrict allow=[read,grep] applied to subagent` 是否出现（出现=restrict 被调用且未抛错）；②子会话自报的清单是否**只有** `read`/`grep`（或调用 `agent_teams_approve` 时报 `unknown tool`）。

**判定表（仅作追加确认；M4 已定 ②，不再由本表决定）**
| 观测 | 判定 | 对 M4 的影响 |
|---|---|---|
| P2：子会话只见 `read`/`grep`；且调 `agent_teams_approve` 报工具不存在 | `allow` 在该载体上意外收窄了 | 无（M4 仍是 ②）；记下「该载体工具来自继承集」，可作 ③-b 的佐证 |
| P2：子会话仍见 30+/14 个工具 | 与契约一致：`allow` 剪不掉 inclusions | 无（正是 ② 的依据） |
| P2 无法进行（CLI 无 `--patch` / insert 不接受文件路径） | **未完成**，不算通过也不算失败 | 无（M4 不依赖 P2） |
| P1：probe0 恰 4 个 `agent_teams_*` | 官方 filter 有效 | 支持 ③-a 作为中期；不影响 ② |
| P1：probe0 14 个（deny 也未生效） | 问题在 `restrict` 调用时机（`install` 是否早于首轮），不是名单 | ② 的实施要为「首轮前完成 restrict」单独验证（见 §4 V6） |

**未验证（写清，别让人以为能照抄）**
- `dsh` CLI 是否接受 `--patch` overlay：依据仅 `profiles/desktop/cordis.yml` L1-3 注释「then any `--patch` overlays」，**本人未执行验证**；
- `insert` 的 `name` 是否接受 `.mjs` 绝对路径（还是必须 npm 包名）：**未验证**；若必须包名，P2 改用临时 workspace 包 + 临时 profile 安装（会新增 `.dsh/profiles/<v0>` 目录，触碰「不改 .dsh 下任何文件」禁令 → **需 lead 明确授权**，否则只做 P1）；
- 现有反例（§1.6 我自己的 30+ 工具）只是**倾向证据**：单 run、spawn 路径未定位（§1.7-4），不能替代 P2。

> M1-M5 全部在 `plugin/` 内，当前该目录有并发编辑（另一会话在改 `client.js`/`test/t162.test.mjs`），故本轮只登记不实施。

### 3.5 回滚
- 回滚方式：删除 `cordis.patch.yml` 末尾「INC-20261216-TOOLPOLICY」这整段（约 32 行）→ 重启 DSH。
- 回滚代价：零。该段只新增「可选策略声明」，不改 `stateDir`、不迁移数据、不触碰 `.agent-teams`，回滚后行为与今日完全一致。
- 回滚验证：`add_member({tool_policy:'team-member'})` 应重新报 `unknown tool policy "team-member" (no toolPolicies are configured in this deployment)`（`tool-policies.js` L156-158 原文口径）。

### 3.6 备选 A（切 base `team_task_*`）：**不推荐、不执行**
- 做法：profile 保留/补 `- id: agent-team`（`config.defaultEnabled: true; maxTasks: 256`）+ `- id: tool-agent-team disabled:false`，team-console 的 `TEAM_TOOLS` 保持现状即「自动正确」。
- 不执行的原因：①base 的默认注入跳过 subagent（§1.5-5），成员仍要靠 root 的 Team 模式继承，收益不确定；②现有两支队状态在 @nanmicoder 的 `stateDir` 下，切换会造成状态孤岛或需要迁移脚本；③`team_task_*` 只有 4 个工具，没有成员/队长边界模型（没有 policy 概念），cut captain 工具只能靠 team-console 自己的 `restrict`——而那正是 §1.6 已证伪的路径。④再开 Team 模式等于**又引入一块新板**，与「唯一任务板」原则冲突。

---

## 4. 验收（冷启动后逐步判定，不写「应该能」）

> 前置：应用 §3.2（本轮未应用）→ **重启 DSH**（本轮不做）。宿主没有 `Tool.listTools` 这个工具（0.3.0-rc.2 工具目录无此名），因此用下面三条**可执行**观察点替代。

| 步 | 动作（谁做） | 通过判据 | 失败判据 |
|---|---|---|---|
| V1 | captain：`agent_teams_add_member({name:'probe', role:'架构师', tool_policy:'team-member'})` | 调用成功；返回里该成员带 `tool_policy: 'team-member'`（`tools.js` L1338） | 报 `unknown tool policy` → §3.2 没落 / YAML 缩进错 / 该行 id 写成了 `tool-agent-team` |
| V2 | captain：`agent_teams_status`，看 probe 条目 | 条目里回显 `tool_policy`（`tools.js` L1064） | 无该字段 → 选择没被持久化（`members.js` 写入链问题），不是策略问题 |
| V3 | probe 首轮：要求它「列出你能调用的 `agent_teams_*` 工具名」 | `agent_teams_*` 恰为 4 个：`status / claim_task / update_task / send_message`；`team_task_*` = 0 | 仍能列出/调用 `agent_teams_approve`、`agent_teams_create`、`agent_teams_delete` 等 → **判定失败** |
| V4 | 失败时的三处排查（按序） | ① entry id 是 `agent-teams` 且 `toolPolicies` 被启动接受（写错会启动即抛 `tool policy "x" has an empty allow list` 之类，`tool-policies.js` L61-85）；② 该插件是否读到 `toolPolicies`（`index.js` L100/134，`parseToolPolicies` 在 mount 时校验）；③ 成员是否真带 `tool_policy` 且由**该插件** spawn（`team.json` 的 `member.toolPolicy` 非空；若是 team-console 拉起则必然为空 → 走 §3.4-M4） | — |
| V5 | captain 自身回归 | captain 会话 `agent_teams_*` 仍 **14 个**（`toolFilter` 只作用于 member 的 `startContinuable`，不影响 captain） | captain 少工具 → 说明误把策略写到了全局/root 层 |
| V6 | team-console 成员回归（M1-M4 完成前） | 预期**仍 14 个**（未迁移，属已知未修），不得据此判 §3.2 失败 | 若此时已只剩 4 个 → 说明另有全局过滤在生效，需重新定位（会推翻 §3.3 的第 1 条） |
| V7 | 迁移完成后的最终判据（M1-M4 落地后） | team-console 拉起的成员同样只剩 4 个；`agent_teams_status` 能列全量任务并按 `owner` 过滤出无主任务 | — |

失败报错特征（贴给后续会话时直接引用）：
- `unknown tool policy "team-member" (no toolPolicies are configured in this deployment)` → §3.2 未生效；
- `tool policy "tm" has an empty allow list` / `denies required member coordination tool …` → 策略写错，属启动期硬失败；
- 成员侧仍见 `agent_teams_approve` → 该成员不是 `@nanmicoder` 的 spawn 成员（§3.3）。

---

## 5. 风险与假设

| # | 类型 | 内容 | 处置 |
|---|---|---|---|
| R1 | 风险 | **双板并存**：base `tool-agent-team` 仍 enable（profile L112-113），captain 侧可能同时看到 `team_task_*` 与 `agent_teams_*` | 本轮不动该行（移除会让 captain 少一块板，需先确认无人依赖）；登记为「点位债」，迁移后按 D1 收敛 |
| R2 | 风险 | `restrict({allow})` 失效原因未知（§1.7-1），若 M4 选方案②，deny 是否生效同样需实测 | M4 优先选①（走 `add_member`），不赌 `restrict` 语义 |
| R3 | 风险 | `team-member` 用 deny-only 时，若将来插件改名（如 `agent_teams_approve` → 新名），`tool-policies.js` L134-141 规定**owner 声明的 deny 名永不放宽** → 成员 spawn 会硬失败而不是静默 | 视为**特性**（fail loud）；升级插件时同步改 yml，写进升级 checklist |
| R4 | 风险 | `team-member-readonly` 用 allow 时，allow 会砍掉未列的一切（含 `skill`、`job_output`） | 只给 `code-reviewer` 用；角色工具变更时必须同步 yml，否则评审角色会「能认领但读不了文件」 |
| R5 | 风险 | team-console 的 M1-M5 改动落在并发编辑目录（另一会话正在写 `client.js`/`t162`） | 本轮不改；迁移前先与该会话对齐写入窗口 |
| H1 | 假设 | 本 run 成员由 team-console `startActivation` 拉起（§1.7-4） | 文本逐字一致 + 代码路径成立；未拿到 run.json 佐证 |
| H2 | 假设 | 宿主没有 `Tool.listTools` 工具 | 由本会话工具目录（30+ 项）核对；若宿主另有该工具，V3 可用它直接取 schema |
| H3 | 假设 | `@deepseek-ai/dsh-agent-team` domain 行已挂载 | 采信 lead 的 loader 复核（`include:agent-team`） |

---

## 6. 可复跑的证据命令（PowerShell，只读）

```powershell
# 1) 8 角色的 tools 里有没有团队工具（期望 8 条，且都不含 team_task_/agent_teams_）
Select-String -Path 'C:\Users\Administrator\.dsh\agent-roles\roles.json' -Pattern '"tools": \[' -Context 0,3

# 2) profile 的团队相关行（期望只看到 tool-agent-team / agent-roles，无 toolPolicies）
Select-String -Path 'C:\Users\Administrator\.dsh\profiles\desktop\cordis.patch.yml' -Pattern 'team|toolPolic'

# 3) 两套插件的工具名（期望：nanmicoder 14 个 agent_teams_*；team_task_* 只在 team-console 出现）
Select-String -Path 'C:\Users\Administrator\.dsh\profiles\desktop\node_modules\@nanmicoder\dsh-agent-teams\lib\tool-names.js' -Pattern 'agent_teams_|MEMBER_TOOL_NAMES|CAPTAIN_TOOL_NAMES'
Get-ChildItem -Recurse -File 'C:\Users\Administrator\.dsh\profiles\desktop\node_modules' -Include *.js | Select-String -Pattern 'team_task_' -List | Select-Object Path

# 4) toolPolicies schema 与「逐成员选择」证据
Select-String -Path 'C:\Users\Administrator\.dsh\profiles\desktop\node_modules\@nanmicoder\dsh-agent-teams\lib\index.js' -Pattern 'toolPolicyConfig|toolPolicies|defaultEnabled'
Select-String -Path 'C:\Users\Administrator\.dsh\profiles\desktop\node_modules\@nanmicoder\dsh-agent-teams\lib\tools.js' -Pattern "tool_policy: \{ type: 'string'"

# 5) team-console 的错名与 allow 计算
Select-String -Path 'D:\Projects\_planning\team-console\plugin\lib\launch.js' -Pattern 'TEAM_TOOLS|BASE_DENY|tools.restrict|toolsMissing'
```

---

*本文件为 `INC-20261216-TOOLPOLICY` 第 1-4 段产物；只写方案，未应用任何改动。*
