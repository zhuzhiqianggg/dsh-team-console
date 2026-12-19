# 41 · dsh-bots 源码研究与迁移清单（Top5）

> 任务：`t141`（arch）· **只读**：未修改 `plugin/`、`prototype/`、任何插件或 profile；仅新增本文件
> 取证方式：`npm pack` 到临时目录解包（**未安装进 profile**），读 `lib/*.mjs` 源码与 README；`web_search` 不可用（HTTP 402），GitHub raw 被 ECONNRESET，故全部证据来自 **npm 包内文件**
> 取证对象（2026-12-16）：
> - **`@kadaliao/dsh-bots@0.26.1`**（MIT；tarball 829 KB；`npm pack` → `%TEMP%\dsh-bots-src\kadaliao\package`）——功能最全，本文 Top5 的主要来源
> - **`dsh-bots@0.2.70`**（MIT；dushaobindoudou；tarball 352 KB；同路径 `dsh-bots\package`）——网关桥接型，仅用于「未读数」「技能桥」参考
> - `dsh-team-bots@0.3.154` 已在 `38-plugin-gap.md` 以 README 级评过，本文件不重复
> 注意：`@kadaliao/dsh-bots` 的 peerDependency 是 `@deepseek-ai/dsh-tools >=0.1.0-rc.6 <0.3.0`（`package.json`），**不含我们运行的 0.3.0-rc.1**；因此本文只建议**借鉴纯逻辑/数据模型**，不直接复用其插件入口。

---

## 0. 结论（先看这 5 条）

1. 它不是「团队插件」，而是「**个人 AI 团队工作台**」：调度员 + 多 bot + 需求看板 + 任务会话 + 讨论串 + 四层记忆 + 手机/IM 渠道 + 用量。功能广度远超我们，但**架构底座不同**：`@kadaliao/dsh-bots` 的成员是自有运行时的 bot（每个任务一个独立会话，`lib/tickets.mjs:85`），不是 DSH 的父子 subagent 团队；`dsh-bots` 更进一步桥接**外部 sdk-bots 网关**（`multibot-sdk` peer）。
2. 最值得搬的是 **四个纯逻辑模块**：`needs`（需求卡）、`tickets`（任务/工单状态机）、`usage` + `prices`（成本账本）、`memory`（分 scope 记忆）；它们不依赖它的网关，可独立复刻。
3. **最该先做的是「人工介入通道」**：它的 `question/blocked` 报告 + `needs.waiting` + 推送通知，正好补我们 `38-plugin-gap` 的 P0（审批/提问、收件箱、通知）。
4. **不要搬它的私有架构**：sdk-bots 网关/SSE、手机 SSH/tailnet、launchd、macOS Seatbelt 狱、IM 渠道适配器、应用/MCP 市场——这些依赖它自己的引擎与外部服务，维护成本远超收益。
5. 许可证 MIT，允许借鉴与改写，但**复制代码需保留版权声明**；本文建议按「数据模型 + 纯函数」重写，不引入其依赖。

---

## 1. 它是什么（两个包，别混）

| 包 | 定位 | 关键事实 |
|---|---|---|
| `dsh-bots@0.2.70`（dushaobindoudou） | DSH 侧边栏「多 Bot 工作台」，桥接外部 **sdk-bots 网关**（`multibot-sdk` peer） | 单聊/群聊/SSE 转录/未读/技能桥/工作区狱；README 明确要求运行中的网关（`~/.dsh-bots/gateway.json`） |
| `@kadaliao/dsh-bots@0.26.1` | 更完整的「AI 团队工作台」：调度员、团队模板、看板、工单、讨论串、四层记忆、用量、手机 App、IM 渠道 | 纯 Host 插件 + React Client（根目录 `client.js`）；数据落在自己的 cache 目录（`tickets.json`/`needs.json`/`push.json`/`usage.jsonl`）；自带 bot 运行时（含 CLI agents），不依赖 sdk-bots（README 未提网关） |

> 用户口中的「dsh-bots」更像后者（功能页/手机 App/团队模板都在后者 README）。本文**证据主体是 `@kadaliao/dsh-bots`**，`dsh-bots` 只取「未读数」与「技能桥」两条参考。

---

## 2. 功能清单（30 项，逐项标证据）

证据级别：**源码** = 包内 `lib/*.mjs` 行号；**README** = 包内 README 行号；**README+源码** = 两者互证。

| # | 功能 | 证据 | 级别 |
|---|---|---|---|
| 1 | 四套团队模板、一键雇用（人设/技能/应用/定时任务全套） | `README.md:13,47-52`；`lib/teams.mjs:48`（`TEAMS`）、`:298`（`teamView`） | README+源码 |
| 2 | 自定义组队、团队负责人 | `README.md:13`；`lib/teams.mjs:333`（`ownTeamView`）、`:350`（`teamIdFor`） | README+源码 |
| 3 | 调度员（router）拆需求、派给负责人/成员 | `README.md:72`；`lib/threads.mjs:230`（`routeInbound`） | README+源码 |
| 4 | Bot 人设/头像/每 bot 模型 | `README.md:5,21`；`lib/models.mjs`（模型目录/覆盖） | README+源码 |
| 5 | 任务=工单，每个任务独立会话 | `README.md:15`；`lib/tickets.mjs:50`（STAGES）、`:85`（`ticket-<id>` 会话）、`:286`（`createTickets`） | 源码 |
| 6 | 并发槽位：默认 4 个并行，人插队多 1 格 | `lib/tickets.mjs:147-169`（`createSlots`） | 源码 |
| 7 | 看门狗：5 分钟巡检、临时错误重试、停滞标记 | `README.md:16`；`lib/watchdog.mjs` | README+源码 |
| 8 | 看板：每件事一张卡、项目编号 `OPC-12`、四列 | `README.md:17,76-79`；`lib/needs.mjs:1-33,41-56` | README+源码 |
| 9 | 待办/先后顺序/归档恢复 | `lib/needs.mjs:17-25,49,193-223` | 源码 |
| 10 | 讨论串：回复任意消息即开串，bot 只看该消息及之前 | `README.md:18`；`lib/threads.mjs:56-127,230` | README+源码 |
| 11 | 图片/电脑文件引用/交付文件卡片预览 | `README.md:18-19,39`；`lib/images.mjs`、`lib/files.mjs`、`lib/delivered.mjs` | README+源码 |
| 12 | 四层记忆（个人/团队/小队/项目）+ 自动总结 + 每晚整理 | `README.md:20`；`lib/memory.mjs:29-43`（kind/caps/budget）、`:231-262`（prompt）、`:321+`（reflection） | README+源码 |
| 13 | 用量：按 bot/模型/任务/日期统计 tokens 与费用 | `README.md:25`；`lib/usage.mjs:39-58,118-133,179-278`；`lib/prices.mjs:14-87` | README+源码 |
| 14 | 手机推送（加密 Web Push，按「提问/任务/消息」订阅） | `README.md:38`；`lib/push.mjs:16-20,129-277` | README+源码 |
| 15 | IM 渠道：飞书/Telegram/Slack/Discord | `README.md:7,83-85`；`lib/channels.mjs:70-71` + `lib/channels/*` | README+源码 |
| 16 | GitHub issue 派活 | `README.md:23-24`；`lib/channels/github.mjs` | README+源码 |
| 17 | 应用库（20+ 应用）+ 任意 MCP 服务 + Key 全队共用 | `README.md:23`；`lib/apps.mjs`、`lib/mcp-import.mjs` | README+源码 |
| 18 | 技能：用 Harness 已装技能、从 GitHub 导入 | `README.md:23`；`lib/skills.mjs:21,72,109,143,227,290` | README+源码 |
| 19 | 手机 App：SSH 密钥/同 tailnet 扫码、多电脑、文件预览 | `README.md:28-41`；`lib/mobile.mjs`、`lib/qr.mjs` | README+源码 |
| 20 | 权限：只允许配对过的人说话（配对码 6 位/10 分钟） | `README.md:36,84`；`lib/channels.mjs:78-79,207` | README+源码 |
| 21 | CLI agents 当 bot（Claude Code / Antigravity CLI） | `README.md:21-22`；`lib/cli-agents.mjs` | README+源码 |
| 22 | 定时任务（模板自带、按 bot 管理） | `README.md:16,47-52` | README |
| 23 | 项目（projectId `pj…`）与卡片归属 | `lib/needs.mjs:50-51,56-57`；`lib/projects.mjs` | 源码 |
| 24 | 多语言（zh/en 字典；记忆按用户语言写） | `locale/zh.json`、`locale/en.json`；`lib/memory.mjs:284` | 源码 |
| 25 | 存储：JSON 全量写 + 临时文件 rename + 损坏文件 setAside | `lib/tickets.mjs:287-304`；`lib/needs.mjs:230-292`；`lib/push.mjs:146-156` | 源码 |
| 26 | 运行状态细分：`question/blocked/failed/stalled/queued/working/done` | `lib/tickets.mjs:17-38,50-51,126-137` | 源码 |
| 27 | 任务级用量（一次任务的所有调用 + 成本） | `lib/usage.mjs:289-313`（`ticketUsage`） | 源码 |
| 28 | 未读数（dsh-bots 包）：持久化 `lastReadAtMs`，只算人可见消息 | `dsh-bots/lib/unread.js:2-16` | 源码 |
| 29 | 技能桥（dsh-bots 包）：把 Harness 技能根以 live pointer 暴露给引擎 | `dsh-bots/lib/skill-bridge.js:1-16` | 源码 |
| 30 | 健康/版本兼容自检（dsh-bots 包）：Cordis/semver 预检、启动可见化 | `dsh-bots/lib/version.js`、`lib/launchd.js:1-14` | 源码 |

---

## 3. 与我们对比（0.9.3）

| 能力 | 它 | 我们 | 判定 |
|---|---|---|---|
| 团队/成员/角色/模型/工具 | ✓ | ✓ | **已实现** |
| 团队模板/克隆 | ✓（4 套内容） | ◐（克隆 + NL 模板，无内容库） | **部分** |
| 任务板/依赖/评审 | ✓（tickets/看板） | ✓（官方 `team_task_*` + DAG） | **已实现**（底座不同） |
| 需求层（人话→一张卡） | ✓（needs） | ✗（仅 run.goal 文本） | **缺** |
| 讨论串 | ✓ | ✗（单层消息） | **缺** |
| 审批/提问/等人 | ✓（question/blocked + 卡） | ✗ | **缺**（P0） |
| 收件箱/待处理 | ✓（needs.waiting + 看板列） | ✗ | **缺**（P0） |
| 推送通知 | ✓（Web Push） | ✗ | **缺**（P0/P1） |
| 成本/用量 | ✓（价格表/账本/报表） | ✗（仅 token 四桶） | **缺**（P0） |
| 分 scope 记忆 | ✓（四层+预算+秘密过滤） | ◐（11 模型有，UI 占位） | **部分** |
| 外部 IM 渠道 | ✓ | ✗ | **不做** |
| 手机 App | ✓ | ✗ | **不做** |
| 应用/MCP 市场 | ✓ | ◐（宿主 MCP 管理器） | **不做** |
| 技能导入/GitHub | ✓ | ◐（宿主技能） | **不做**（宿主已有） |

---

## 4. 值得迁移的 Top 5

排序按「用户价值 ÷ 实现成本」：**T1 成本/用量 → T2 人工介入+收件箱 → T3 通知 → T4 记忆 → T5 需求看板**。

### T1 成本与用量账本（P0，≈3 人日）

- **它的实现思路**
  - 价格：用户表优先，再查 LiteLLM 公开价目（`lib/prices.mjs:14-16` 两个源；`:66-80` 按 full id → 每段 `/` 后缀 → 最长裸名前缀匹配，标 `approximate`）；`costOf` 按四桶算钱（`:83-87`）。
  - 账本：每次模型调用一行 `usageRow`（`lib/usage.mjs:39-54`：`t/b/s/k/tk/r/p/m/i/o/cr/cw`），追加到 `usage.jsonl`；超过窗口/条数才整体压缩（`:98-114`）；任务行另存 `tasks.jsonl`（`:118-133`）。
  - 报表：`report` 按 bot/model/kind/task/ticket/series 聚合，带 `prev` 环比、`cacheRate`、`unpriced`（`:179-278`），并单列 `tickets`（`:274-278`）；`ticketUsage` 给单任务全程成本（`:289-313`）。
- **我们落点**
  - 数据：`settings/pricing.json`（`provider/model → {input, output, cacheRead?, cacheWrite?, currency}`）+ `usage.jsonl`（按 projectKey 或 run 目录）。
  - Host：`usage.prices.get/set`、`usage.summary({range, projectKey?})`、`usage.ticket(runId)`；launch 预检 `Team.budget`。
  - 页面：设置页「用量与成本」+ Run 详情指标带「成本」+ 团队/项目用量页（可 CSV 导出）。
- **验收**
  1. 配 3 个模型单价 → 某 Run 成本 = 手算值（误差 0）；
  2. 未配价模型显示 `unpriced`，不按 0 计；
  3. 按模型/成员/Run 三维聚合与 `usage.jsonl` 逐行核对一致；
  4. 超 `Team.budget` 时拉起被拦或告警（可配）。
- **风险**：拉价目需要网络（离线时用缓存 + `—`）；币种混用；token 口径必须与我们 `input=uncached+cacheRead+cacheWrite` 一致；MIT 代码可参考但需重写以适配 0.3.0 API。

### T2 人工介入通道（审批/提问 + 收件箱）（P0，≈4 人日）

- **它的实现思路**
  - 工单报告状态含 `question` / `blocked`（`lib/tickets.mjs:50-53`）；`stageOf` 把「最新报告是未回答的 question/blocked」判为 `question`/`failed`（`:126-137`）；人一回复（`touch`）即清空并回到 `working`（`:622-643`）。
  - 需求层把「有任务在等人」汇总成 `waiting` 列表（`lib/needs.mjs:193-223`），看板列「等你处理」直接来自它（README:76-79）。
  - 通知类型分为「提问/任务/消息」三类（`lib/push.mjs:16-20`），仅这三类推送。
- **我们落点**
  - 数据：不新建实体；`Message` 增 `subtype: 'question'|'approval'`；`runs/<k>/<runId>/inbox.json` 存 `{id,kind,ref,readAt}`。
  - Host：`inbox.list/ack`、`questions.ask/answer`；给成员加 `team_console_ask` 工具（写 inbox + 结束本轮，owner 回答后用 `subagents.sendMessage` 唤醒），并把它加进成员必需的 `TEAM_TOOLS` 集合。
  - 页面：Console 顶栏「收件箱」抽屉 + 群聊内卡片（批准/拒绝/填写答案）；团队列表角标。
- **验收**
  1. 成员调用 ask → 运行详情/收件箱出现卡片；
  2. 回答后成员收到消息并继续，原问题标记已答；
  3. 拒绝有原因、落审计；未回答时角标常驻；
  4. 4 个成员同时问不串（按 runId+memberId 隔离）。
- **风险**：若沿用官方委派默认（`approvalPolicy:'never'`），成员的工具审批会被自动拒绝；本方案的 `ask` 是**团队级提问**，与工具审批分开。不能阻塞成员回合过久（会占容量）；回答注入要走 `subagent.sendMessage` 而不是伪造会话。

### T3 通知（P1，≈2 人日做本地；Web Push 再 +3）

- **它的实现思路**
  - `push.json` 存订阅（endpoint/p256dh/auth/name/lang/kinds），原子写 + 0600（`lib/push.mjs:129-156`）；订阅校验 https + P-256 公钥 + auth ≥16B（`:168-196`）。
  - 发送：AES128GCM 加密 + VAPID 头（`:206-245`）；404/410 自动删订阅（`:226-231`）；失败累计后放弃（`:246-254`）；有 `test` 接口（`:264-274`）。
  - `dsh-bots` 包的未读模型（`lib/unread.js:2-16`）也值得参考：只把「人可见消息」计未读，持久化 `lastReadAtMs`，不被读取动作清空。
- **我们落点**
  - P0：**浏览器本地通知**（Client `Notification` + 轮询/投影），按 inbox/审批/失败三类，页面隐藏才弹、按 id 去重；不引入服务端密钥。
  - P1：自托管 Web Push（Service Worker + VAPID，`push.json` 0600，订阅接口 `/api/team-console/push/subscribe`）；**不自建中继**，只直连浏览器 push endpoint。
- **验收**
  1. 页面隐藏时收到「提问」通知，前台不弹；
  2. 同一事件不重复弹；已读后不再弹；
  3. 权限拒绝/不支持时降级为角标，不报错；
  4. （P1）VAPID 轮换后旧订阅自动清理。
- **风险**：Web Push 需 HTTPS（localhost 例外）；密钥管理；浏览器兼容；若做手机端就是另一个产品，明确不做。

### T4 分 scope 记忆（P1，≈4 人日）

- **它的实现思路**
  - 六类 kind + 四层 scope + 容量：`lib/memory.mjs:29-43`（`fact/preference/person/project/procedure/lesson`，bot 150 / team 100 / squad 60 / project 60，prompt 预算 6000/4000/3000/3000）。
  - 模型产出 → 结构操作：`normalizeOps` 支持 `add/update/remove/merge`（`:81-100`）；`applyOps` 去重（按字母数字归一）、pinned 不被机器改、`until` 到期（`:50-63,107-134`）。
  - 注入：`memoryText` 按预算截断，输出「个人/团队/小队/项目/最近工作/团队 digest」段（`:231-262`）；另有 `reflectionPrompt`/`dreamBotPrompt` 做自动总结（`:321+`）。
  - 秘密过滤：`looksSecret` 正则拒收 sk/ghp/AKIA/JWT/PRIVATE KEY（`:41-43`）。
- **我们落点**
  - 复用 `11-multi-project-model.md` 的 Memory 模型（scope/projectKey/memberId/kind/evidence/confidence/supersede），把它的「容量 + 预算 + secret + ops」并进去。
  - 文件：`members/<mid>/<projectKey>/memory.jsonl`、`teams/<id>/learnings.jsonl`、`projects/<k>/memory/*`。
  - Host：`memory.list/save/forget`（带 supersede）；launch 注入 `memoryText` 等价段（总预算 ≤12KB，11 已定）。
  - 页面：成员抽屉「记忆」+ 团队「记忆/学习」页（提案/接受/拒绝/supersede）。
- **验收**
  1. 保存重复内容只留一条（归一化去重）；
  2. 超过 scope 上限拒绝并提示合并；
  3. 含密钥的文本被拒；
  4. 注入不超过预算且带来源标签；`until` 到期不再注入。
- **风险**：与项目仓 `docs/team-memory/` 的真源裁决（11 §0.1）不能破；自动总结要用 T1 模板，不默认开 LLM；隐私。

### T5 需求看板（needs）（P2，≈5 人日）

- **它的实现思路**
  - 需求 = 人话一层（title/asks/origin/tickets/closed），状态由任务反推（`lib/needs.mjs:1-33,193-223`）；看板卡支持 `todo`、`after` 依赖、`startWith`、归档/恢复、项目编号（`:17-25,49,326+`）。
  - 卡片数据与任务双索引：`byTicket` 反查（`:248-251`），回答/通知都从这里取。
- **我们落点**
  - 数据：`projects/<k>/needs.json`（`{version, needs[]}`；0600、tmp+rename、损坏 setAside 照抄思路）；不新增实体，挂在 Team 下、项目分区。
  - Host：`needs.list/create/handOff/archive/restore`；`needs` → 官方 `team_task_create` 的映射（一个 need 可拆多任务）。
  - 页面：团队详情新「需求」页签（看板四列：待办/进行中/等你处理/已完成），卡片详情显示 asks + 关联 Run/Task + 问题。
- **验收**
  1. 建卡带项目编号（如 `TC-12`）；
  2. 从待办拖到进行中 → 生成 Run/staged（需确认）；
  3. `after` 未完成时不能开工；
  4. 归档后列表隐藏、可恢复；卡片能显示未答问题。
- **风险**：与官方任务板形成「两层」——必须明确「need=人的请求，task=执行单元」，不能双写；成本最高，放在 P2。

> **候补第 6（若更看重聊天体验）**：讨论串（`lib/threads.mjs:56-127,230`）。它把「回复某条消息」变成一个 bot 只看该消息及之前内容的上下文，能显著降低群聊噪声。我们当前单层消息，做它需要改消息模型与注入，约 3 人日；建议在 T2/T4 之后评估。

---

## 5. 明确不迁移（理由）

| 不迁移 | 证据 | 理由 |
|---|---|---|
| sdk-bots 网关 / SSE / 多 Bot 引擎 | `dsh-bots/README`、`lib/gateway.js`、`lib/sse.js` | 依赖外部引擎与 `multibot-sdk`，与 DSH 原生 subagent 是两套运行时；接进来会出现第二套身份/会话/计费 |
| 手机 App / SSH / tailnet / 扫码 / QR | `README:28-41`；`lib/mobile.mjs`、`lib/qr.mjs` | 独立 App + 网络安全工程，不是插件职责 |
| Web Push 中继（`dshbots.cclsp.top`） | `lib/push.mjs:16` | 依赖第三方中继；我们只做本地通知/自托管直连 |
| IM 渠道（飞书/Telegram/Slack/Discord/GitHub） | `README:7,83-85`；`lib/channels.mjs:70-71` + `channels/*` | 每平台一套鉴权/轮询/配对/格式适配，维护成本极高；用户可在宿主侧用 MCP/机器人另行接 |
| 应用库 / MCP 导入 / Key 全队共用 | `README:23`；`lib/apps.mjs`、`lib/mcp-import.mjs` | 宿主已有 MCP 管理器与凭据服务；重复造会分裂配置与权限 |
| 技能市场 / GitHub 导入 / Magpie 库 | `README:23`；`lib/skills.mjs:21-361` | 宿主技能系统已覆盖；导入涉及安装脚本与供应链安全 |
| CLI agents 当 bot（Claude Code/Antigravity） | `README:21-22`；`lib/cli-agents.mjs` | 宿主已有 subagent provider；再包一层会失去工具/权限一致性 |
| launchd / macOS Seatbelt 工作区狱 | `dsh-bots/lib/launchd.js:1-14`、`workspace.js:1-16` | macOS 专属 + 引擎拥有；我们的成员跑在 DSH sandbox/workingDirectory |
| 调度员/负责人多级路由架构 | `README:72`；`lib/threads.mjs:230` | 我们以「队长（run 根会话）」为协调者；引入独立 router 会改变派工语义与任务板归属 |
| 4 套团队模板的**代码** | `lib/teams.mjs:39-52` | 可借鉴文案，但模板数据绑定它的 bot/技能/应用；我们用自己的 builder 模板即可 |
| 需求看板作为**主入口**（kanban-first） | `README:17,76-79` | 官方任务板是唯一真源；看板只能是映射视图（T5 已按此约束设计） |

---

## 6. 可直接建的任务卡（给 captain 派工用）

| 卡 | 标题 | 范围（建议） | 依赖 | 验收 |
|---|---|---|---|---|
| TC-41-1 | 用量与成本账本（prices + usage + 报表） | `plugin/lib/usage.js`、`plugin/lib/prices.js`、设置页/用量页、`settings/pricing.json` | 无 | T1 四条 |
| TC-41-2 | 人工介入：提问/审批 + 收件箱 | `plugin/lib/inbox.js`、`team_console_ask` 工具、Console 收件箱抽屉、群聊卡片 | TC-41-1 可选（通知用） | T2 四条 |
| TC-41-3 | 通知（本地优先） | `plugin/client` Notification、`inbox` 去重、设置开关；P1 Web Push | TC-41-2 | T3 四条 |
| TC-41-4 | 分 scope 记忆治理 | `plugin/lib/memory.js`、成员抽屉/团队记忆页、注入段 | 11 模型定稿 | T4 四条 |
| TC-41-5 | 需求看板（needs） | `plugin/lib/needs.js`、团队「需求」页签、`needs→team_task_*` 映射 | TC-41-2（问题展示） | T5 四条 |

> 每卡建议附本文件 §4 的「它的实现思路」行号，让实现者只看对应 100 行源码，不必通读 742 行。

---

## 7. 未验证 / 限制

| # | 事项 | 状态 |
|---|---|---|
| 1 | `@kadaliao/dsh-bots` 在 DSH **0.3.0-rc.1** 上能否安装运行 | **未验证**；其 peer 声明 `<0.3.0`，我们只借鉴逻辑、不安装 |
| 2 | 它的 Client（根目录 `client.js`，883,897 B ≈ 863 KB）UI 细节 | 未读（压缩产物）；本文 UI 结论来自 README + 服务端源码 |
| 3 | 手机 App 的推送链路、SSH/tailnet 配对实现 | 未验证（不在本插件范围） |
| 4 | `dsh-bots@0.2.70` 的网关协议/未读边界 | 只读 `unread.js` 头注释与 `skill-bridge.js` 头注释，未跑 |
| 5 | 记忆的「每晚整理」触发与成本 | 只读 `reflectionPrompt`/`dream*Prompt`，未看调度器实现 |
| 6 | MIT 代码复用边界 | 包内 `LICENSE` 为 MIT；若复制代码需保留版权与许可声明；本文建议重写纯逻辑 |

---

*本文档只读产出：`npm pack` 解包在 `%TEMP%\dsh-bots-src`，未安装进 profile；未修改 `plugin/`、`prototype/`、`00`–`40` 或任何插件。*
