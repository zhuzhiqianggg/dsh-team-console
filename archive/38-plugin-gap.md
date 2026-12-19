# 38 · 竞品功能对比：团队类插件 vs 团队控制台

> 任务：`t102`（arch）· **只读**：未修改 `plugin/`、`prototype/`、任何插件或 `00`–`35`；仅新增本文件
> 对比对象与来源（本机与 npm registry 实读，非记忆）：
> - **`[nm]` `@nanmicoder/dsh-agent-teams@0.1.33`**（本机 profile 已装）：README_ZH、`lib/*.js`、`client.js.map` 还原源码（见 `01-research.md §3`、`07-collab-spec.md`）
> - **`[off]` 官方 `dsh-agent-team` / `dsh-tool-agent-team` / `dsh-client-ui-agent-team@0.3.0-rc.1`**（asar 内源码，见 `01-research.md §2`）
> - **`[roles]` `@delthin/dsh-agent-roles`**：**本机已卸载**，事实取自 `01-research.md §4` 的 0.9.0 完整源码快照（`store.js`/`index.js`/`client.js`）；不冒充当前安装状态
> - **`[team-bots]` `dsh-team-bots@0.3.154`**：npm registry README（2026-12-15 实读；`https://registry.npmjs.org/dsh-team-bots`）
> - **`[bots]` `dsh-bots@0.2.70`**：npm registry README（同法实读）；`@kadaliao/dsh-bots@0.25.5` 的 README 只有导语，未展开，故不据此评功能
> - **`[worktable]` `dsh-worktable@0.6.0`**（本机已装）：本地 README
> - **`[ours]` `@local/dsh-team-console@0.9.3`**：`plugin/docs/DETAIL.md`、`29-delivery.md`、`32/35-iframe*.md`，以及本轮对 `plugin/lib`、`plugin/public/assets` 的关键字探针
> - 说明：`web_search` 因 API 余额不足（HTTP 402）不可用；GitHub raw 被 ECONNRESET；以上 `dsh-bots`/`dsh-team-bots` 事实均来自 npm registry 元数据与 README，未读源码，标记为「README 级」证据。

---

## 0. 结论（先看这 6 条）

1. **我们已经是「团队资产 + 运行控制 + 协作视图」最完整的一个**：改名/克隆/归档/导入导出、多项目隔离、官方任务板闭环、DAG/时间线/群聊/审计，四项竞品里没有任何一个同时具备（`[ours] 29-delivery`）。
2. **我们缺的不是「更多团队功能」，而是「运行时的三件套」**：**收件箱/通知、审批与提问卡片、成本与预算**。这三样是 `[team-bots]` 的核心竞争力，也是团队跑起来后用户最常需要的「介入通道」。
3. **质量闸我们只有「配置层」**：`[team-bots]` 有 review 结论/验收台账/Goal 版本化并强制引用；我们只存了 round 配置，任务级 verdict/findings 没有执行面（`[ours] team-defaults.js:5` 仅字段）。
4. **「成员角色切换」是我们自己数据模型的硬限制**：`roleId` 不可变（02 §3.2），换角色=删了重加；用户明确要「成员可增删改重命名并定义角色」，这是 P1 必须解。
5. **不要抄 `[bots]` 的多 Bot 工作台**：它是「外部 bot 蜂群 + SSE 网关 + 技能市场」的另一个产品面；我们跑的是 DSH 原生 subagent 团队，接进来只会引入第二套身份/会话/权限模型。
6. **`[worktable]` 不是竞品而是可选的宿主容器**：它的分栏/终端/网页窗格对「团队控制台」没有增量，最多 P2 做「把团队页嵌进工作台项目」。

---

## 1. 功能矩阵（46 项）

图例：`✓` 完整；`◐` 部分/有限；`✗` 无；`—` 不适用。`*` = README 级证据（未读源码）；`?` = 未逐项验证。

| # | 功能 | [nm] AgentTeams | [off] 官方 | [roles] | [team-bots]* | [bots]* | 我们 0.9.3 |
|---|---|---|---|---|---|---|---|
| **A. 团队与资产** | | | | | | | |
| 1 | 团队实体（独立 id/名字） | ✗（name=id） | ✗（Team=根会话） | — | ✓（项目即团队） | ✗ | **✓** |
| 2 | 团队改名 | ✗ | ✗ | — | ✓ | ◐（会话改名） | **✓** |
| 3 | 团队模板 / 一键克隆 | ◐（profiles 配置） | ✗ | — | ◐ | ✗ | **✓**（clone + NL 模板） |
| 4 | 归档 / 恢复 / 删除 | ✓ | ✗ | — | ✓ | ✓（删除） | **✓** |
| 5 | 导入/导出（含校验和/版本） | ✗ | ✗ | ✗ | ✗* | ✗ | **✓** |
| 6 | 多项目并行隔离 | ✗（按 workspace 目录） | ✗ | ✗ | ✓（项目即团队） | ◐（每 bot 工作区） | **✓** |
| 7 | 项目上下文注入 | ✗ | ✗ | ✗ | ✓（项目上下文/记忆） | ◐（工作区/笔记） | **◐**（有运行上下文段：团队/项目键+任务板说明；未注入 `context.json` 内容，待 M3） |
| 8 | 项目/成员记忆治理 | ✗ | ✗ | ✗ | ✓（写/审/冻结/归档） | ◐*（记忆页） | **◐**（文件+展示占位，无 propose/accept） |
| 9 | 团队 learnings / 自我演化 | ✗ | ✗ | ✗ | ✓（evolution proposal + canary） | ✗ | **✗**（仅 `learnings.jsonl` 空文件占位，无 API/UI/提案） |
| **B. 成员与角色** | | | | | | | |
| 10 | 成员增删改 | ✓ | ◐（只能 spawn subagent） | ◐（spawn_role） | ✓ | ✓ | **✓** |
| 11 | 成员重命名 | ✗（名字不可复用） | ✗ | ✗ | ✓? | ✓（会话改名） | **✓** |
| 12 | 成员角色切换 | ✗（role 仅标签） | ✗ | ✗（一 bot 一角色） | ◐（改角色指令需提案） | ◐（persona） | **✗**（roleId 不可变） |
| 13 | 角色库（提示词/模型/工具/skills） | ◐（profiles 在 yml） | ✗ | ✓ | ✓（bot 角色/指令） | ◐（persona/技能） | **✓** |
| 14 | 模型 fallback 链 | ✓（成员 fallback） | ✗ | ✓（≤15 项） | ✗ | ✗ | **✓** |
| 15 | 工具白名单/收窄 | ◐（toolPolicies 只能部署方声明） | ✗ | ✓（静态 14 项） | ✓? | ✓（能力组） | **✓** |
| 16 | Skills 注入 | ✗ | ✗ | ✓ | ✓（共享+项目技能+提案） | ✓（共享技能+哈希） | **✓** |
| 17 | 角色预置模板 | ◐（profiles） | ✗ | ✓（5 个预置） | ◐ | ◐ | **✓**（研发/评审/量化模板） |
| 18 | 保留名/身份校验 | ◐ | ✓（agent 名规则） | ◐ | ◐ | ◐ | **✓**（user/system/captain 保留） |
| **C. 任务与运行** | | | | | | | |
| 19 | 任务板（创建/认领/更新/证据） | ✓ | ✓ | ✗ | ✓（7 状态） | ✗ | **✓**（官方 `team_task_*`） |
| 20 | 任务依赖 DAG 可视化 | ✓ | ✗（平铺） | ✗ | ◐（父子/依赖，非图） | ✗ | **✓**（SVG 分层图） |
| 21 | 质量闸（verdict/findings/独立评审） | ✓ | ✗ | ✗ | ✓（review + 台账） | ✗ | **◐**（仅轮次配置） |
| 22 | 先审后跑（staged→approve） | ✓ | ✗ | ✗ | ◐（审批卡片） | ✗ | **✓** |
| 23 | 运行暂停/恢复/停止/归档 | ✓ | ✗ | ✗ | ◐（时间预算中止） | ◐（停止生成） | **✓** |
| 24 | 运行回放 / 事件流查看 | ◐（历史归档） | ◐（session log） | ◐（runs.json） | ✓（trajectory/事件） | ◐（转录） | **◐**（时间线 derived，无回放器） |
| 25 | 任务级 Token/耗时 | ◐（成员遥测） | ✗ | ◐（request audit） | ✓（每卡用量） | ✗ | **✗**（`N/A`） |
| 26 | 成本 / 预算（单价、上限） | ✗ | ✗ | ✗ | ✓（成本页/价格规则/时间预算） | ✗ | **✗**（`team.budget` 字段未用） |
| 27 | Goal / 验收标准版本化 | ◐（acceptance 在闸里） | ✗ | ✗ | ✓（Goal vN + C1..Cn + 引用校验） | ◐（目标即对话） | **◐**（run.goal 纯文本） |
| 28 | 写范围调度（重叠即串行） | ◐（advisory） | ◐（advisory） | ✗ | ✓（scope 锁 + 并行调度） | ✗ | **◐**（仅提示） |
| 29 | 看板拖拽改状态 | ◐（staged 编辑） | ✗ | ✗ | ✓（kanban DnD） | ✗ | **✗** |
| 30 | 运行前后自检/预检 | ◐ | ✗ | ◐ | ✓（review 台账/漂移检查） | ◐ | **✓**（预检 + 任务板前置检查） |
| **D. 协作与通知** | | | | | | | |
| 31 | 沟通流 / 消息审计 | ✓（feed 5 筛选） | ◐（inbox 事件） | ✗ | ◐（群聊消息） | ✓（转录） | **✓** |
| 32 | 群聊 / @ / 频道 | ✓ | ◐（send_message） | ✗ | ✓（群聊 3 种回复模式） | ✓（单聊/群聊） | **✓**（run 频道 + `@`/`#`） |
| 33 | 收件箱 / 待办中心 | ◐（队长收件箱） | ✗ | ✗ | ✓（Inbox） | ◐（未读） | **✗** |
| 34 | 桌面通知 | ✗ | ✗ | ✗ | ✓（默认开） | ✗ | **✗** |
| 35 | 审批 / 提问卡片 | ✗ | ◐（approval 服务） | ✗ | ✓（审批/提问/密钥卡） | ◐? | **✗** |
| 36 | @owner 升级 / 人工介入 | ✗ | ✗ | ✗ | ✓（owner 保留名） | ✗ | **✗** |
| **E. 监控与数据** | | | | | | | |
| 37 | 树形 / 成员监控 | ✓ | ◐（subagents 面板） | ✗ | ◐（dispatch 视图） | ◐（侧栏状态） | **✓** |
| 38 | Token/缓存统计 | ✓（四桶+命中） | ◐（session stats） | ◐（audit） | ✓（usage） | ✗ | **✓**（四桶+命中率 derived） |
| 39 | 用量页（按模型/项目/CSV） | ◐（inspector） | ✗ | ✗ | ✓ | ✗ | **✗** |
| 40 | 运行状态灯/控制室 | ✓（dock/panel） | ◐（session 面板） | ✗ | ◐ | ◐ | **◐**（面板徽章；无全局灯） |
| **F. 体验与工程** | | | | | | | |
| 41 | 键盘快捷键/命令面板 | ◐? | ✓（宿主） | ✗ | ◐ | ◐ | **✓**（Ctrl+K/N/? 等） |
| 42 | 搜索/筛选 | ✓ | ◐ | ✓ | ◐ | ✓ | **◐**（有搜索筛选，无分页） |
| 43 | 暗色/浅色 | ✓ | ✓（宿主主题） | ✓ | ✓ | ✓ | **✓** |
| 44 | i18n（中/英） | ◐（zh/en locales） | ✓（8 语言） | ◐（zh/en） | ◐（README 双语） | ✓（中英） | **✗**（中文单语） |
| 45 | 变更审计 | ◐（事件记录） | ◐（session log） | ✗ | ✓（task/goal 事件） | ✗ | **✓**（audit.jsonl，200 条窗口） |
| 46 | 权限/身份、限流、安装回滚 | ✓/✓/✓ | ✓/✓/✓ | ✓/◐/✓ | ✓/◐/✓* | ✓/◐/✓* | **✓/✓/✓** |

> 矩阵读法：`[nm]` 的 ✓ 主要来自 `01 §3`（工具/状态机/快照）与 `07 §7`；`[team-bots]` 的 ✓ 来自其 README 的功能段落，**不代表我们验证过其行为**；`[bots]` 的 ✓ 仅 README 级。空 `?` 项不写结论。

---

## 2. 差距清单（只列「值得做」的）

评分：价值 V（1–5，用户可感知）÷ 成本 C（1–5，人日级）→ 排序；**同优先级内按 V/C 降序**（序号即建议顺序）。P0 = 下一里程碑必做，P1 = 紧随，P2 = 有余力。

| 序 | 缺口 | 竞品证据 | V | C | 优先级 | 验收（可测） |
|---|---|---|---|---|---|---|
| G1 | **收件箱/待办中心**（审批、提问、提案、失败、@owner 汇总） | `[team-bots]` Inbox；`[nm]` 队长收件箱 | 5 | 2 | **P0** | 首页/侧栏出现「收件箱 3」；点开可逐条跳到运行/消息；已读后角标消失；刷新保留 |
| G3 | **成本/用量页 + 预算**（单价配置、按模型/项目、上限告警） | `[team-bots]` usage/cost/CSV/时间预算 | 4 | 2 | **P0** | 设置页可配 3 个单价；用量页按 Run/项目出 token/成本；超预算拉起被拦或告警 |
| G2 | **审批/提问卡片**（成员 ask 不再被静默拒绝） | `[team-bots]` 审批卡；官方 approval 服务 | 5 | 3 | **P0** | 成员发起 ask → 会话出现卡片；批准后工具继续、拒绝有原因；决定落审计 |
| G4 | **质量闸执行层**（task 级 verdict/findings、评审人独立性） | `[nm]` 质量闸；`[team-bots]` review 台账 | 4 | 3 | **P0** | review 任务不填 verdict 不能完成；implementation 必须带 acceptance/verify；同人不能自审 |
| G5 | **成员角色切换**（换角色=下一次 Run 生效，不删成员） | 用户原话；`[roles]` 一 bot 一角色（可重建） | 4 | 2 | **P1** | 成员编辑可换角色；已有 Run 的成员快照不变；审计记录 before/after |
| G10 | **用量/审计 CSV 导出** | `[team-bots]` CSV | 2 | 1 | **P1** | 用量页/审计页「导出 CSV」；字段稳定、UTF-8 BOM |
| G8 | **团队模板库**（把当前团队另存为模板/从模板新建） | `[nm]` profiles；`[roles]` presets | 3 | 2 | **P1** | 设置页「另存为模板」；新建向导可选模板；模板改动不影响已建团队 |
| G13 | **项目上下文注入可视化**（当前注入哪些文件/摘要/截断） | `[team-bots]` context manifest | 3 | 2 | **P1** | 运行详情显示 context 文件列表+sha256+截断标记；点开看快照 |
| G6 | **Goal / 验收标准（轻量版）** | `[team-bots]` Goal vN + C1..Cn | 3 | 3 | **P1** | Run 可写 goal+≤5 条验收；任务完成时逐条勾选/证据；不要求版本化 |
| G7 | **写范围串行调度**（同项目 scope 重叠时排队） | `[team-bots]` scope locks | 3 | 3 | **P1** | 两个 Run 同项目且 scope 重叠 → 第二个 `queued` 并显示原因；不重叠可并行 |
| G14 | **全局状态灯/控制室**（哪些团队在跑、哪些等你） | `[worktable]` 状态小灯；`[nm]` dock | 3 | 2 | **P2** | 侧栏图标角标=运行中数量；悬停列出「等你决定」项 |
| G9 | **运行回放查看器**（事件流按时间轴回放） | `[team-bots]` trajectory；官方 session log | 3 | 3 | **P2** | 运行详情「回放」页：播放/暂停/步进；缺事件显示 N/A |
| G11 | **i18n 英文化** | 官方 8 语言；`[bots]` 中英 | 2 | 2 | **P2** | 语言切换后主要页面文案全英；无硬编码中文（除业务名） |
| G12 | **记忆/learnings 治理 UI**（proposal→review→accept→supersede） | `[team-bots]` memory 审/冻/档 | 4 | 4 | **P2** | 提案列表可接受/拒绝；接受后注入可见；supersede 链可查（依赖 11 模型落地） |
| G15 | **任务看板拖拽改状态** | `[team-bots]` kanban DnD | 2 | 3 | **P2** | 拖拽改状态写官方任务板并 CAS；失败回弹 |

> 共 15 条；P0 4 条、P1 6 条、P2 5 条。**建议 M3 只做 P0 + G5/G13**，其余按季度排。

---

## 3. 整合建议（每条可直接变任务）

> 约定：`Host 方法` 均为现有 `teamConsole` 服务的扩展；「新表/新字段」= 需要回写 02/06/07 的数据契约。

### G1 收件箱（P0，≈3 人日）
- **页面/组件**：`ConsoleShell` 顶部栏加「收件箱」按钮 + 右侧抽屉（`InboxDrawer`）；团队列表页顶部显示未读角标。
- **数据**：`inbox.list(projectKey?)` / `inbox.ack(ids)`；条目来源 = ①`Message(kind='system', subtype='approval|question|escalated')` ②运行 `paused/failed` 事件 ③提案。
- **新表/字段**：不新增实体；在 `runs/<projectKey>/<runId>/inbox.json` 存 `{id,kind,ref,readAt}`（索引可重建）；`Message` 已有 `deliveryState`，不重复造。
- **验收**：见 G1 行；未读计数与消息 `readAt` 一致。

### G2 审批/提问卡片（P0，≈4 人日）
- **页面/组件**：群聊/沟通流里渲染 `ApprovalCard`（批准/拒绝/输入答案）；与官方 `approval` 服务对接。
- **Host 方法**：`approvals.list(runId)` / `approvals.respond(runId, cardId, decision, note?)`；底层 `ctx.approval.request` 的 answerer 注册在成员 `agent.ctx`。
- **新表/字段**：`Message.subtype` 增加 `approval|question`；`approval` 决定写进 `audit.jsonl`（不新表）。
- **注意**：成员当前是 `approvalPolicy:'never'`（官方委派默认），需改为由我们的 answerer 接管，否则仍自动拒绝。

### G3 成本/预算（P0，≈3 人日）
- **页面/组件**：设置页新增「用量与成本」区块（单价表）；Run 详情指标带加「成本」；用量页（按 Run/项目/成员）。
- **Host 方法**：`usage.prices.get/set`（存 `settings/pricing.json`：`{provider/model → {inputPerMTok, outputPerMTok, cacheReadPerMTok, currency}}`）；`usage.summary({runId?|projectKey?})` 复用 `tokenUsage` 四桶；`runs.launch` 预检预算。
- **新表/字段**：`Team.budget {tokens?, cost?, onExceed:'warn'|'block'}`（回写 02）；`settings/pricing.json` 新文件（不是实体）。
- **不做**：自动抓供应商价格（无公开稳定接口）；缺价显示 `—`。

### G4 质量闸执行层（P0，≈5 人日）
- **页面/组件**：任务抽屉加「质量闸」区块（kind/round/verdict/findings/评审人）；团队设置已有轮次配置沿用。
- **Host 方法**：`tasks.gate(taskId)`、`tasks.completeWithGate(taskId, {verdict, findings, acceptanceResults})`；工具 `team_console_*` 封装 `team_task_update`。
- **新表/字段**：`TaskNode.gate`（06 §1.2 已有派生字段）；`Run.gatePolicy` 存启动时冻结的策略；官方板不支持的字段放我们的 run 缓存（不改官方事件）。
- **规则**：review/requirements 必须 `verdict=pass`；implementation/repair 必须带 `inScope+verify`；评审人 ≠ 实施人（沿用 `[nm] quality-gates` 规则）。

### G5 成员角色切换（P1，≈2 人日）
- **页面/组件**：成员编辑抽屉的「角色」下拉恢复可改（仅当该团队无运行中 Run，或提示「下一次 Run 生效」）。
- **Host 方法**：`members.setRole(teamId, memberId, roleId, expectedRevision)`；`roleId` 从不可变改为「有运行中 Run 时不可改，否则可改」。
- **新表/字段**：02 §3.2 `roleId` 语义调整 + `audit` 记 before/after；已启动成员的 `roleSnapshot` 不变。

### G6 Goal/验收（P1，≈3 人日）
- **页面/组件**：启动向导增加「目标 + ≤5 条验收标准」；任务抽屉显示并逐条勾选。
- **Host 方法**：`runs.setGoal(runId, {statement, criteria[]})`（已有 `run.goal` 文本字段，扩展为对象）。
- **新表/字段**：`Run.goal {statement, criteria[]}`；不强制版本化（与 `[team-bots]` 的 Goal vN 区分，后者不做）。

### G7 写范围串行调度（P1，≈3 人日）
- **页面/组件**：运行列表显示 `queued` 与「等待 Run X 释放 src/**」；启动预检提示冲突。
- **Host 方法**：`runs.launch` 内计算 `projects/<k>/locks.json`（由运行中 Run 的 `members[].writeScopes` 派生），重叠则 `queued`；Run 结束时释放。
- **新表/字段**：`runs/<k>/locks.json` 派生索引（可重建）；`Run.state` 增 `queued`（06 状态机）。

### G8 团队模板库（P1，≈2 人日）
- **页面/组件**：团队设置「另存为模板」；新建团队对话框模板下拉。
- **Host 方法**：`templates.list/save/delete`；数据存 `templates/<templateId>.json`（`{name, description, team: 定义去掉 id/时间戳}`）。
- **新表/字段**：新目录 `templates/`；不新增 Team 字段。

### G9 运行回放（P2，≈3 人日）
- **页面/组件**：运行详情「回放」抽屉：时间轴 + 播放/步进 + 事件详情。
- **Host 方法**：`runs.events(runId, {afterSeq?})`（读 `events.jsonl`）；复用 07 `TimelineEvent`。
- **新表/字段**：无；事件已是真源。

### G10 CSV 导出（P1，≈1 人日）
- **页面/组件**：用量页/审计页「导出 CSV」按钮。
- **Host 方法**：`usage.csv(scope)` / `audit.csv(teamId)` 返回文本；客户端 Blob 下载。
- **新表/字段**：无。

### G11 i18n（P2，≈2 人日）
- **页面/组件**：`locale/zh.json`/`en.json` 字典 + `t()`；先覆盖导航/按钮/空态，业务文案后补。
- **Host 方法**：无（Client locale 服务）。
- **新表/字段**：无。

### G12 记忆/learnings 治理（P2，≈4 人日）
- **页面/组件**：团队详情新增「记忆/学习」页签：提案列表、接受/拒绝、supersede 链、注入预览。
- **Host 方法**：`memory.list/propose/accept/reject`、`learnings.list/append`（按 11 §3/§4 的 Memory 模型）。
- **新表/字段**：`projects/<k>/memory/*`、`members/<mid>/<k>/memory.jsonl`、`Team.learnings`（11 已定义，需回写 02）。

### G13 上下文注入可视化（P1，≈2 人日）
- **页面/组件**：运行详情「上下文」区块：文件列表、sha256、截断标记、查看快照。
- **Host 方法**：`runs.context(runId)`（读 `context.json` + `snapshots/`）。
- **新表/字段**：`Run.context {files[], digest, truncated}`（06 §1.1 已有）。

### G14 全局状态灯（P2，≈2 人日）
- **页面/组件**：`sidebar.panellist` 图标角标 + 悬停列表；控制台顶部「等你决定 N」。
- **Host 方法**：`console.status()`（聚合运行/收件箱计数）。
- **新表/字段**：无。

### G15 拖拽改状态（P2，≈3 人日，可选）
- **页面/组件**：看板/列表拖拽到分组改状态。
- **Host 方法**：复用 `tasks.update`（官方 CAS）；失败回弹。
- **新表/字段**：无；注意官方任务板没有 `backlog/in_review`（若要做，需在我们的 6 态映射上做，不写官方）。

---

## 4. 明确不做（有但对我们没价值）

| 不做项 | 来源 | 理由 |
|---|---|---|
| 多 Bot 工作台 / SSE 网关 / 外部 bot 蜂群 | `[bots]` | 我们是「DSH 原生 subagent 团队」；接外部网关会引入第二套身份、会话、权限与计费模型，且与本插件「官方任务板唯一真源」冲突 |
| 技能市场 / GitHub 技能安装 / 共享技能确认流 | `[bots]` | 宿主已有 skill 目录与插件；再做一套市场=重复造轮子，安全面（安装脚本）也不是本插件职责 |
| Bot 工作区监狱（macOS Seatbelt）、1Password vault、MCP 应用托管 | `[bots]` | 属于宿主/安全层；插件不应持有沙盒与凭据 |
| 个人微信通道 | `[team-bots]` | 与团队控制台无关，且涉及外部账号/合规；P2 之后也不做 |
| 以拖拽看板作为任务板主入口（kanban-first） | `[team-bots]` | 官方任务板才是真源；把看板做成主入口会诱导双写。只做「映射状态的可视化」，P2 |
| Goal 版本化 + 每条验收标准强制引用（Goal vN/C1..Cn） | `[team-bots]` | 对研发团队过重；我们做「轻量 goal+验收清单」即可（G6），不引入版本机与 review 引用校验 |
| 强制 subagent 验收台账 / 自动审核代理 | `[team-bots]` | 与我们的质量闸重叠；再叠一层等于两个真源，先做 G4 单层闸 |
| 群聊三种回复模式 / responder 选举 / 16 人硬上限 | `[team-bots]` | 我们群聊是「run 频道 + @」，成员是 subagent 不是常驻 bot；模式切换会改变派工语义 |
| 多级审批链 | — | DSH approval 是单级；自造多级会绕开官方 answerer 与审计 |
| 完整会话转录回放（含 token 流） | `[bots]`/官方 | 官方 session 查看器已提供；我们只做事件级回放（G9） |
| 分栏工作区/终端/网页窗格 | `[worktable]` | 宿主已有终端与工作台；我们嵌入会抢宿主能力，且维护成本高（P2 只考虑「嵌入工作台项目」） |
| 运行沙盒/工作区隔离 | `[bots]` | 宿主 `workingDirectory` + sandbox 负责；插件只传 `projectRoot` |
| 多语言全量翻译（8 语言） | 官方 | 团队用户以中文为主；P2 只做中英（G11） |

---

## 5. 我们当前的真实状态（避免矩阵被误读）

- **能力基线**：`0.9.3`（`plugin/package.json`）；Host 方法/持久化/官方任务板闭环见 `29-delivery.md`；Client 通过 **iframe + postMessage 桥**承载原型 UI（`32/35`）。
- **已知未闭环（来自 35 复核）**：`data.stats` 白名单、remote `persistence`、Host 版本不一致三处；症状是首屏列表可见但创建/数据页报 `tc/forbidden`（0.9.1 时点）。**矩阵里的 ✓ 是功能存在性，不代表该版本全绿**；交付前需按 35 的 F1–F3 复验。
- **Client 形态**：`DETAIL.md` 标题仍写「M2-g 只读 Client」，但 0.9.x 已用 **iframe UI** 承载写操作（新建团队等经 postMessage 白名单 → Host `teamConsole.*`）；以 `29-delivery`/`35-iframe-recheck` 的实测为准，不要把旧标题当现状。
- **质量闸/记忆/成本**三项在 UI 有字段或占位，但**没有执行层**——这是本文件 P0/P1 的主要来源。

---

## 6. 未验证与来源局限

| # | 事项 | 状态 | 说明 |
|---|---|---|---|
| 1 | `dsh-bots` / `dsh-team-bots` 的实际行为 | **README 级**（未读源码、未安装） | npm registry README 实读；`@kadaliao/dsh-bots` README 仅导语，未评 |
| 2 | `[nm]` 的快捷键/分页/i18n 细节 | 未逐项验证 | 矩阵中标 `◐?`；不影响差距结论 |
| 3 | `[roles]` 当前版本（本机已卸载） | 0.9.0 源码快照 | 若重新安装升级，fallback/skills 细节可能变化 |
| 4 | 成本预算的单价来源 | 无公开稳定接口 | 只做「用户配置单价」，缺价 `—` |
| 5 | 审批卡片与成员 `approvalPolicy:'never'` 的交互 | 未实测 | G2 需先确认官方 answerer 注入点，再做 UI |
| 6 | `[team-bots]` 的 review 台账/Goal 校验细节 | README 级 | 仅作为「值得借鉴的方向」，不照抄实现 |

---

## 7. 建议执行顺序（M3 拆包）

1. **S1（P0，1 周）**：G1 收件箱 + G3 成本/预算（数据/页面都轻，先让用户「看得见、管得住」）。
2. **S2（P0，1.5 周）**：G2 审批卡片 + G4 质量闸执行层（运行时信任的关键）。
3. **S3（P1，1 周）**：G5 角色切换 + G10 CSV + G8 模板库 + G13 上下文可视化。
4. **S4（P1/P2）**：G6/G7，随后 G14/G9/G11/G12/G15。
5. 每包完成即回写 02/06/07（本文件第 3 节的「新表/字段」清单）并跑 35 的 iframe 复验。

---

*本文档只读产出：未修改 `plugin/`、`prototype/`、`00`–`35` 或任何插件；外部竞品信息来自 npm registry README（已标注证据级别）。*
