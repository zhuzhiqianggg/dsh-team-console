# 01 · 三套团队插件与官方扩展点调研

> 任务：`t1`（arch）· 只读调研，未修改任何插件/原型代码
> 运行环境：DSH **0.3.0-rc.1**（`cordis_inspect Runtime.getVersion` 实测）
> 被调研版本：`@nanmicoder/dsh-agent-teams@0.1.33`（MIT）、`@delthin/dsh-agent-roles@0.9.0`（Apache-2.0）
> 约定：下文 `文件:行` 均相对「来源根」；根对照表见 §1.2。

---

## 0. 结论先行（给评审的 10 条）

1. **三者解决的是三个不同层面，没有一个是「团队控制台」**：官方只做「会话内的共享任务板」；nanmicoder 做「一次协作团队的运行编排 + 监控」；delthin 做「可复用的角色库 + 按角色拉成员」。我们需要的「团队是长期资产、成员可增删改重命名、角色可定义、跨项目复用」在三者中各缺一块。
2. **官方团队没有「团队」这个持久对象**：`TeamId` 就是根 Session id（`types.ts:7-17`），没有名字、没有成员名册、没有创建/审批/删除入口，开关是会话级 `team/mode` 事件（`types.ts:176-177`、`index.ts:111-118`）。它只适合做「任务板底层」，不适合做产品外壳。
3. **官方 UI 明确不做生命周期控制**：不能 spawn / rename / delete / interrupt（`README.zh.md:90`）；「共享任务」只是会话面板里一个只读分栏（`mount.ts:72-108`）。
4. **nanmicoder 是最完整的「团队运行时」参考**：staged 计划 → 审批 → DAG 调度 → 质量闸 → 跨工作区监控面板，状态机与持久化格式都值得继承（`state.js:1247-1273`、`quality-gates.js:375-400`）。
5. **但 nanmicoder 的团队名就是 id**：`teamId = sanitizeKey(name)`（`tools.js:937`），改名等于换实体；成员名同样不可改（`tools.js:1294-1296`）。**「团队名可改 / 成员可重命名」正是它结构性缺失的能力**，必须我们自己设计。
6. **nanmicoder 的「角色」只是自由文本标签**（`state.js:854`、`members.js:928`），真正提示词是成员级 `executionPrompt`；可复用角色模板只存在于部署方 `cordis.patch.yml` 的 `profiles` 配置里（`index.js:68-99`），UI 不可编辑。
7. **nanmicoder 把状态放在工作区**（`<workspace>/.agent-teams/`，`cordis.patch.yml:17-19`），因此「跨项目复用」只到「控制台里能看见别的工作区的团队」，配置本身不能复用；控制台靠扫描 workspace 注册表聚合（`index.js:190-201`）。
8. **delthin 补上了「角色」这一层，而且是 profile 级持久化**：`$DSH_HOME/agent-roles/roles.json`，带 `revision` 乐观并发、`displayName` 与 `id` 分离（改显示名不影响分发名）、启动快照 `runs.json`（`store.js:35-37, 83-90`、`index.js:132`）。但它**完全没有团队实体**，成员之间不通信、名字不可改、工具白名单是硬编码的 14 项清单（`store.js:6,21`）。
9. **DSH 0.3.0-rc.1 的成员启动 API 已移除 `persona` / `toolFilter`**：`SubagentStartRequest` / `SubagentActivationSpec` 没有这两个字段，两个插件都在启动后通过子代理 `agent.ctx` 装 persona 与工具限制（`harness-compat.js:58-73, 354-370`；delthin `index.js:208-233`）。**我们的实现必须走同一条路：`systemPrompt.section` + `tools.restrict` + `tools.guard`，不要依赖已删除的启动参数。**
10. **建议定位**：团队 = 新的持久实体（稳定 id + 可改显示名）；角色 = profile 级库（借 delthin）；运行编排 + 质量闸 + 监控 = 借 nanmicoder；任务/消息底层 = 复用原生 subagent 与官方任务板，**不另建第二套通信**。

---

## 1. 调研方法与来源

### 1.1 官方包在 asar 内，`grep` 会失败

`app.asar` 是归档文件，不是目录：PowerShell `Get-ChildItem` 与 `rg` 都读不到；但 DSH 的 `read` 工具能直接按 `...\app.asar\dsh\...` 路径读取单文件。需要**列出**归档内文件时，用 Node 解析 asar 头（前 8 字节 pickle，第 12 字节起是 JSON 目录表）：

```js
// 只读：解析 asar 目录表并按正则过滤路径
const fs = require('fs');
const fd = fs.openSync(asarPath, 'r');
const head = Buffer.alloc(16); fs.readSync(fd, head, 0, 16, 0);
const size = head.readUInt32LE(12);
const buf = Buffer.alloc(size); fs.readSync(fd, buf, 0, size, 16);
const header = JSON.parse(buf.toString('utf8').replace(/\0+$/, ''));
// 递归 header.files 即可得到全部路径（本次用它列出了三套官方包与 dsh-doc/references）
```

### 1.2 来源根

| 代号 | 根路径 |
|---|---|
| `[off-team]` | `C:\Users\Administrator\AppData\Local\Programs\DeepSeek Harness\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh-agent-team\` |
| `[off-tool]` | `…\@deepseek-ai\dsh-tool-agent-team\` |
| `[off-ui]` | `…\@deepseek-ai\dsh-client-ui-agent-team\` |
| `[doc]` | `…\@deepseek-ai\dsh-agent-preset\skills\dsh-doc\references\` |
| `[dsh-home]` | `…\@deepseek-ai\dsh-home-paths\src\index.ts` |
| `[nm]` | `C:\Users\Administrator\.dsh\profiles\desktop\node_modules\@nanmicoder\dsh-agent-teams\` |
| `[dt]` | `C:\Users\Administrator\.dsh\profiles\desktop\node_modules\@delthin\dsh-agent-roles\` |

### 1.3 附带收获：从 source map 还原了客户端原始源码

`[nm]lib\client.js.map`（519 KB）带 `sourcesContent`，可 1:1 还原 23 个客户端源文件（`TeamConsole.js` / `TeamList.js` / `ActivityPanel.js` / `StagingPlanEditor.js` / `MemberInspector.js` / `RuntimeControls.js` …）。下文对 nanmicoder UI 的判断都基于还原后的源码，而非压缩产物。命令：

```js
const m = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
m.sources.forEach((s, i) => fs.writeFileSync(outDir + '/' + s.replace(/[\\/]/g, '__'), m.sourcesContent[i]));
```

### 1.4 实机校验（非文档推断）

- `cordis_inspect` host `Service.listService`：确认 `agentTeams`（5 个方法）、`subagents`（`startActivation` / `registerProvider` / `interrupt` / `selectModel` / `drainDescendants`…）、`storageDomain`、`sessionProjections` 均在位。
- `cordis_inspect` client `Slots.listSubTree root=main` / `root=sidebar.panellist`：确认「全局主面板 + 侧栏图标」是现成槽位，且 `agent-teams-console`（order 20）与 `agent-roles`（order 25）已各占一格 —— 我们注册 `team-console` 是新格子，不会顶掉别人。

---

## 2. 官方内置团队（dsh-agent-team / -tool- / -client-ui-）

### 2.1 它是什么

> 「为现有 subagent 树添加持久化共享任务板。成员使用标准 subagent 工具发现和联系彼此。」（`[off-team]README.zh.md:12`）

- **身份模型**：一棵 subagent 树 = 一个 Team；Team 不维护第二套成员权限（`README.zh.md:103`），成员就是 subagent 目录里的行。
- **服务 API**：`isEnabled` / `setEnabled` / `createTask` / `getTask` / `listTasks` / `updateTask`（`[off-team]src\index.ts:94-161`，实测一致）。
- **任务结构**：`{id, revision, subject, description, status: pending|in_progress|completed|deleted, ownerId, ownerName, blockedBy[], writeScopes[]}`，全部 CAS（`revision`）更新（`[off-team]src\types.ts:61-75`）；写范围只是提示，不阻止写入（`README.zh.md:196-198`）。
- **持久化**：只写进 Lead Session 日志的 `team/task` 事件；浏览器投影只有 `{enabled, tasks, failure}`（`[off-team]src\types.ts:98-102, 174-191`）。**磁盘上没有团队文件。**
- **工具**：`team_task_create` / `list` / `get` / `update` 四个（`[off-tool]README.zh.md:53`）。
- **UI**：会话面板新增「共享任务」分栏（`id: 'shared-tasks'`, `order: 250`, `showOnIsland: false`，`[off-ui]src\client\mount.ts:72-108`），只读行 + 展开详情；任务状态映射 `waiting/running/done/attention`（`[off-ui]src\client\TeamBoard.tsx:40-69`）。

### 2.2 好在哪

- **与原生 subagent 运行时零重复**：成员发现/消息/中断都用 `list_agents` / `send_message` / `interrupt_agent`，没有自造邮箱（`[off-team]README.zh.md:69, 128-131`）。
- **CAS + 墓碑语义严谨**：过期更新报 `TEAM_TASK_STALE_REVISION`，删除任务保留 tombstone 不占 `maxTasks`（`README.zh.md:134-140`）。
- **投影是官方范式**：投影 `apply(state,event)` 纯函数、`stateVersion` 可升版、坏数据不拖垮面板（`README.zh.md:142-150`；`[doc]practices.md:26-27`）。
- **对扩展点最诚实**：README 直接列出「无 worktree / 单进程 / 写范围仅提示 / 不会自动释放 owner」（`README.zh.md:196-203`）。

### 2.3 差在哪（对我们）

- **没有团队实体**：无名字、无描述、无「新建团队」这一动作，TeamId = 根 Session（`types.ts:7-17`）→ **改团队名、团队列表、团队复用全部无从谈起**。
- **没有成员模型**：不能给成员配模型/提示词/工具；`maxMembers/maxMessageBytes/disposalTimeoutMs` 已被移除并报错（`index.ts:34-35, 62-69`）。
- **没有生命周期控制**：面板不能 spawn / rename / delete / interrupt（`[off-ui]README.zh.md:90`）；成员关系需要在线根（`[off-team]README.zh.md:201`）。
- **持久化绑会话日志**：跨项目/跨会话无法复用，归档只在 Session 里；不适合「团队是长期资产」的诉求。
- **没有质量闸**：任务只是文本 + 依赖，无 `kind/objective/acceptance/verdict/findings`。

### 2.4 可用的官方扩展点（我们第二阶段要落的地方）

| 扩展点 | 证据 | 用途 |
|---|---|---|
| `main`（keyed）+ `sidebar.panellist`（list） | 实机 `Slots.listSubTree`；`[nm]lib\client\index.js:120-155` 为等价用法 | 「团队控制台」主面板 + 左侧栏图标 |
| `shell.overlay` / `conversation.*` / `conversation.session.panel.*` | `[doc]ui-plugin.md:3-5`；`[off-ui]mount.ts:41-108` | 浮层确认、会话内卡片、会话面板摘要 |
| `ctx.slots.inject(owner, () => ctx.slots.register(...))` | `[doc]practices.md:37` | 注册必须随槽位塌缩自动回收 |
| `ctx.agentTeams`（服务） | 实测；`[off-team]src\index.ts:94-161` | 复用官方任务板（可选，不接管） |
| `ctx.subagents.startActivation / interrupt / sendMessage / selectModel` | 实测 contract | 一键拉起、暂停、换模型、成员直连 |
| `ctx.storageDomain.open(spec)` / `ctx.storage` | 实测；`[doc]practices.md:21` | profile 级持久化的官方姿势（替代手写 JSON 轮子） |
| `ctx.sessionProjections.register` | `[doc]practices.md:26` | 运行态派生视图 |
| `ctx.webServer.register({auth:'required'})` + `ctx.connection.admit` | 实测；`[nm]lib\web-routes.js:125-151` | 控制台数据 API |
| `ctx.configEditor.edit(...)` | `[doc]configuration.md:3-10` | 在 UI 里改插件配置（不能手写 patch 文件） |
| `ctx.locale.register` + `ctx.slots.register({locale})` | `[doc]ui-plugin.md:13` | 中文文案 |
| `theme` tokens `--dsw-alias-*` | `[doc]practices.md:35` | 与宿主一致的外观 |

> **硬约束（必须遵守）**：不要 `require('@deepseek-ai/dsh-client-ui-primitives')` 之类的 Harness Client 包当模块用，自己写控件（`[doc]practices.md:36`）；不要新增 Session 事件 `type`（`practices.md:21`）；用 `sessionProjections` 而不是订阅所有事件重扫（`practices.md:26`）。

---

## 3. @nanmicoder/dsh-agent-teams 0.1.33

### 3.1 状态文件格式（重点）

```
<workspace>/.agent-teams/<teamId>/team.json       # 团队全量记录（原子写）
<workspace>/.agent-teams/<teamId>/inbox/<key>.jsonl  # 每个 agent 一行一条消息
<workspace>/.agent-teams/retired-members.json     # 永不恢复的成员 id 黑名单
<workspace>/.agent-teams/archive/<teamId>/        # 归档（整目录移入）
```

依据：`[nm]lib\state.js:4-8, 28, 388-390, 1351-1359`。

`team.json` 字段（校验函数 `isTeamState`，`[nm]lib\state.js:1247-1273`）：

| 字段 | 说明 |
|---|---|
| `id` / `name` / `description` | `id = sanitizeKey(name)`，二者语义上同一个字符串 |
| `profile` | 可选的团队模板快照：`{name, description, protocol, executionPrompt, fallback, taskPlanning, reviewPolicy}` |
| `captainSessionId` | 队长会话 id（团队存活依赖它在线） |
| `createdAt` / `taskSeq` | 时间与任务自增序号 |
| `members[]` | `{id, name, role, provider, model, reasoningEffort, activeProvider/activeModel, routeSource, fallback, fallbackActive, executionPrompt, toolPolicy, toolFilter{allow,deny}, runtimeSetup{persona,toolFilter}, spawnError, lastError, joinedAt, status: idle\|working\|removed}`（`state.js:848-877`） |
| `tasks[]` | `{id, profileSeedId, subject, description, status: pending\|claimed\|in_progress\|completed\|failed\|cancelled, assignee, dependencies[], output, attempt, attemptId, handoff*, kind, round, verdict, objective, reviewedTaskId, reviewedAttempt, inScope/outOfScope/acceptance/verify/deliverables/nonGoals/changedPaths/sourceFindingIds/coverageOf, findings[], acceptanceResults[], commandsRun[], createdAt, updatedAt}`（`state.js:1039-1152`） |
| `phase` | `staged`（待审）或 `running`（`state.js:1264`） |
| `planReviewState` | `awaiting_review` / `awaiting_feedback` |
| `approvedAt` / `halted` / `haltedAt` / `escalated` | 审批、暂停、升级标记 |
| `runtimeControl` | `{status: running\|pausing\|paused\|resuming\|partial, revision, epoch, ownerId, updatedAt, …}`，`ownerId` 是**进程级随机 id**，重启后跨 owner 的 running 团队自动视为 paused，防静默烧 token（`state.js:30, 97-107`） |
| `reviewPolicy` | `{requirementsMinRounds, requirementsMaxRounds, codeMaxRounds, maxRepairAttempts, requiredReviewers[]}` |

### 3.2 好在哪

- **先审后跑的产品化最完整**：`agent_teams_create(approval=required)` 只落盘 staged，不 spawn、不调度（`[nm]lib\tools.js:859-887`）；放弃草稿时归档并中止队长轮次（`[nm]lib\tools.js:820-857`）；Web 端 `StagingPlanEditor` 能改成员/任务/依赖，再「确认并启动团队」（locale `plan.*`）。
- **DAG 调度 + 依赖解锁**：任务 `dependencies[]`，`scheduler.js` 只派 ready 任务；`taskDepthsById` 给面板算分层（`state.js:1454-1460`）。
- **质量闸是真实现，不是话术**：`kind ∈ {requirements, implementation, verification, review, repair, integration, work}`，`verdict ∈ {pass, needs_revision, reject}`，`findings.severity ∈ {low, medium, high, blocker}`（`lib/types.js:12-21`）；review/requirements 只有 `verdict=pass` 才能完成（`quality-gates.js:375-400, 1180`）；**评审人不能是实施人**（`quality-gates.js:35-42`）；实施类必须有 `inScope + verify`（`[nm]lib\index.js:115`）。
- **快照以磁盘为真值**：面板不信任模型是否记得调 `update_task`，服务端读磁盘 + 活跃度拼快照（`snapshot.js:1-45`）；含 token/上下文遥测、未读消息数、成员进度、`verdictStale`（`snapshot.js:100-226`）。
- **跨工作区控制台**：读 workspace 注册表，逐工作区拼 `stateRoot`，聚合所有团队（`[nm]lib\index.js:184-203`），前端是 `main` 主面板 + 侧栏入口 + 会话行徽标（`[nm]lib\client\index.js:120-155, 190-207`）。
- **运行期控盘齐全**：暂停/恢复/选择性唤醒（partial）/换成员模型/转派/发消息/归档（`index.js:184-760` 一组路由；locale `runtime.*`、`inspector.*`）。
- **官方冲突检测**：同一会话开了官方团队会提示任务板分裂（`snapshot.js:99`；locale `runtime.conflictWarning`）。
- **向后兼容做得很认真**：0.3.0-rc.1 没有 `persona/toolFilter` 时先剥离再经 `installContinuableMemberSetup` 安装（`harness-compat.js:58-73, 354-370`）。

### 3.3 差在哪

| 缺口 | 证据 | 后果 |
|---|---|---|
| 团队名 = id，**不能改名** | `tools.js:937`；同名目录已存在直接报错 `tools.js:962-965` | 改名=换实体；无法「team-console 团队名可改」 |
| **成员不能重命名** | 成员名唯一且不可复用 `tools.js:1294-1296` | 只能删掉重建，历史归属断裂 |
| **角色只是标签** | `role` 是可选字符串 `state.js:854`，persona 里拼一句「with the role: X」`members.js:928` | 没有可复用角色库；每个成员重复写提示词 |
| 角色模板只能改配置文件 | `profiles` 在 `Config` 里（`index.js:68-99`），UI 不可编辑 | 运营方要改 yml 才能换角色 |
| 工具策略只能部署方声明 | `tool-policies.js:1-25`；模型只能选 id，不能传 allow/deny（`index.js:110`） | 产品化 UI 无法「勾选工具」 |
| **状态在工作区，不跨项目** | `cordis.patch.yml:17-19`；`index.js:195` | 换项目要重建团队 |
| 一队长一活跃团队 | `tools.js:951-960`；`README_ZH.md:92` | 不能同时盯两个团队 |
| 单进程串行，无跨进程锁 | `README_ZH.md:93`；`state.js:9-12` | 多窗口并发写不保证 |
| 客户端注入链依赖多个宿主槽位 | `[nm]lib\client\index.js:77-107, 176-230` | 宿主升版要跟随；旧槽位缺失时降级 |
| 面板轮询而非投影 | `team-console-state.js`（`startConsolePolling`） | 与官方「投影驱动」范式不同，长期成本高 |

### 3.4 可直接借用的设计（不借代码）

1. **staged → approve → running** 的审批状态机与「审前不 spawn」语义。
2. **team.json 的字段划分**（成员/任务/运行控制三块），特别是 `runtimeControl.ownerId` 的「重启即暂停」保护。
3. **质量闸契约**（kind/objective/acceptance/verify/verdict/findings + 评审人独立性）。
4. **快照字段**（成员进度、未读、token/上下文、`verdictStale`）。
5. **跨工作区聚合列表**的呈现方式（工作区分组 + 状态徽章 + 进度条）。

---

## 4. @delthin/dsh-agent-roles 0.9.0

### 4.1 角色模型（重点）

```
$DSH_HOME/agent-roles/roles.json     # {version:1, revision, roles:[…]}
$DSH_HOME/agent-roles/runs.json      # {version:1, items:[…]} 成员运行快照
$DSH_HOME/agent-roles/preset-prompts.json  # 可选：本机预置提示词覆盖
```

依据：`[dt]README.md:78-82`；`[dt]store.js:44-61`；`[dt]index.js:132`。

角色字段（`validateRole`，`[dt]store.js:8-37`）：

| 字段 | 约束 |
|---|---|
| `id` | `/^[a-z0-9][a-z0-9-]*$/`，≤64，**不可变** |
| `name` | `/^[a-z][a-z0-9-]*$/`，≤64（**分发名**，主代理用 `spawn_role({role})` 选它） |
| `displayName` | ≤100，**可改**（重命名入口） |
| `description` | ≤4000，给主代理判断「什么时候用这个角色」 |
| `prompt` | ≤100000，角色提示词 |
| `enabled` | 布尔，停用角色不能拉起 |
| `provider` / `model` / `reasoningEffort` / `fast` | 首选路由 |
| `fallbacks[]` | ≤15，有序回退链（每项 provider/model/effort/fast，整体去重） |
| `tools[]` | 只能是 `TOOLS` 白名单里的名字（14 项，`store.js:6`） |
| `skills[]` | ≤64，kebab-case 名称，启动时读取正文注入 |

- **乐观并发**：`change(revision, transform)` 比对 revision，冲突提示「请刷新后重试」（`store.js:83-90`）；≤100 个角色（`store.js:88`）。
- **运行快照**：`{sessionId, parentSessionId, teamProvider, role(快照), skillSnapshot, modelChain, fallbackIndex, fallbackHistory, selection, roleRevision, createdAt, status, audit, output}`（`index.js:186`）；`audit` 记录系统提示词 hash、角色提示词是否包含、实际 provider/model/tools、skills 加载核对（`index.js:331-342`）。**角色改了不影响已启动成员**（README.md:44）。
- **启动方式**：每个角色注册一个 subagent provider（`index.js:172-190`），`spawn_role` 工具只能根代理调用（`index.js:277-299`，`index.js:281` 限制）；成员在全新独立会话，不继承主代理上下文（`roleSystem`，`index.js:29-33`）。
- **生效手段**：子代理 `agent.ctx` 上 `tools.restrict({deny:['skill']})`、`tools.guard`（非白名单工具直接拒）、`systemPrompt.section` 注入 skills 正文与角色提示词（`index.js:228-233`）。
- **API**：单入口 `POST /agent-roles/api`，`action ∈ {list, save, delete, models, skills, modelInfo, run, runs, saveSettings, retryPersistence}`，1 MiB 上限，需 owner 身份（`index.js:348-401`）。

### 4.2 UI（三页签）

- 主面板 + 左侧栏图标（实测 `sidebar.panellist` 占用 `agent-roles`，order 25）。
- 顶部 `SegmentedControl`：**角色 / 子智能体 / 设置**（`[dt]client.js:163`）。
- 角色页：左侧角色列表 + 搜索 +「从预置创建」「新增角色」；右侧编辑器四页签 **基本配置 / 提示词 / 工具·N / 技能·N**（`client.js:171`），基本配置含显示名、分发名、职责描述、供应商/模型/思考强度/备用模型链、启用开关（`client.js:173-181`）。
- 子智能体页：运行列表（名称、角色标签、状态点、时间、预览），展开看完整输出、「请求详情」审计表、模型切换记录（`client.js:109-110, 188`）。
- 设置页：按「主代理模型」配置委派黑名单（`client.js:64-76`）。

### 4.3 好在哪

- **「角色」抽象对了**：id / 分发名 / 显示名三层分离，正好是「可重命名而不破坏引用」的正确做法。
- **profile 级持久化 + 启动快照**：角色改了不影响在跑的成员，回退链冻结在成员上（README.md:57），审计可回溯实际路由。
- **模型校验到位**：保存时校验 provider 已启用、model 在清单里、effort 被该模型支持、Fast 供应商白名单（`index.js:48-56, 380`）。
- **Skills 真的注入**：启动时抓正文快照写进系统提示词，并在 audit 里核对是否加载（`index.js:184, 229, 333`）。
- **API 极简**：一个 POST + action，前端只用 `fetch`，无 Remote/Typert 依赖，易移植。

### 4.4 差在哪

| 缺口 | 证据 | 后果 |
|---|---|---|
| **没有团队实体** | 全仓无 team 概念；`runs.json` 只按 sessionId 平铺 | 无法「团队列表 / 团队名 / 团队设置」 |
| 成员名不可改、无成员名册管理 | 名称在 `startActivation` 时定，`runs` 只读 | 与「成员可重命名」冲突 |
| 成员之间不通信 | README.md:42「成员之间不能互相通信」 | 只能星型走主代理 |
| 工具白名单**硬编码** | `store.js:6`（read…domain_search 14 项） | 新工具/插件工具无法出现在勾选列表 |
| 工具白名单只约束模型调用 | README.md:68：文件/命令仍受全局策略 | 需在 UI 里说明边界，避免误解为沙箱 |
| 客户端 `require` 了 primitives | `[dt]client.js:4` | 官方实践明确不建议（`[doc]practices.md:36`），宿主改版易崩 |
| 无跨进程写锁 | README.md:82 | 多进程需各自 `dataDir` |
| 无任务板/依赖/质量闸 | — | 运行编排能力为零 |

---

## 5. 功能矩阵

图例：✅ 完整　◐ 部分/受限　✗ 无　— 不适用　🎯 我们的目标

| # | 能力 | 官方团队 | nanmicoder | delthin | 🎯 team-console |
|---|---|---|---|---|---|
| 1 | 创建团队（命名 + 描述 + 目标） | ✗（Team=会话） | ◐ 由队长工具创建，UI 无独立入口 | ✗ | ✅ 列表页「新建团队」+ 模板 |
| 2 | **团队重命名** | ✗ | ✗（名即 id） | — | ✅ id 与 displayName 分离 |
| 3 | 团队删除 / 归档 | ✗ | ✅ archive/ 整目录 | — | ✅ 软归档 + 二次确认 |
| 4 | 成员新增 | ✗ | ✅（staged 与运行期都可） | ◐ 只能按角色拉起 | ✅ 选角色 + 覆盖项 |
| 5 | 成员移除 | ✗ | ✅（回收未完成任务、中断） | ✗ | ✅ 同左 + 归档运行记录 |
| 6 | **成员重命名** | ✗ | ✗（名字唯一不可复用） | ✗ | ✅ memberId 稳定，displayName 可改 |
| 7 | 成员级模型覆盖 | ✗ | ✅（含运行期换模型） | ◐ 角色级（成员继承） | ✅ 角色默认 + 成员覆盖 |
| 8 | 可复用角色库（提示词） | ✗ | ✗（成员级 executionPrompt） | ✅ roles.json | ✅ 借 delthin 模型 |
| 9 | 角色工具白名单 | ✗ | ◐ 部署方声明策略，模型选 id | ◐ 硬编码 14 项 | ✅ 从宿主工具目录生成 + 校验 |
| 10 | 角色 Skills | ✗ | ✗ | ✅ | ✅ |
| 11 | 持久化位置 | 会话日志 | 工作区 `.agent-teams/` | `$DSH_HOME/agent-roles/` | 团队/角色库均 profile 级（见 §7.4） |
| 12 | **跨项目复用** | ✗ | ✗（仅控制台可见） | ✅ 角色可复用 | ✅ 团队+角色都可复用，工作目录可覆盖 |
| 13 | 一键拉起 | ◐ `subagent` 工具 | ✅ approve 后自动派工 | ✅ `spawn_role` | ✅ 「启动团队」= 预检+批量启动 |
| 14 | 先审后跑 | ✗ | ✅ staged + 面板编辑 | ✗ | ✅ 默认开启 |
| 15 | 任务依赖 / DAG | ✅（blockedBy） | ✅（dependencies + 调度） | ✗ | ✅ 借 nanmicoder |
| 16 | 质量闸（评审/返工） | ✗ | ✅ 完整契约 | ✗ | ✅ 借 nanmicoder |
| 17 | 监控面板 | ◐ 只读任务分栏 | ✅ 跨工作区控制台 + 详情 | ◐ 成员列表 | ✅ 列表→详情（成员/任务/通信/用量） |
| 18 | 成员直连通信 | ✅ 原生 send_message | ✅ 消息文件 + 直连 | ✗ | ✅ 复用原生 send_message |
| 19 | 暂停 / 恢复 / 换模型 | ✗ | ✅ | ◐ 仅模型回退 | ✅ |
| 20 | 多团队并存 | ✅（每会话一个树） | ✗（一队长一团队） | — | ✅ 团队是资产，通用 |
| 21 | 与官方团队共存 | — | ◐ 检测冲突并提示 | ◐ 复用官方任务板 | ✅ 复用任务板，不抢 UI |
| 22 | 运行审计（实际模型/工具/提示词） | ✗ | ◐ 遥测 | ✅ 最强 | ✅ 借 delthin audit |

---

## 6. 集成什么、放弃什么

### 6.1 集成（设计层面）

| 借什么 | 来源 | 落点 |
|---|---|---|
| staged → 审批 → running 状态机；审前不 spawn | nanmicoder | 团队「启动向导」+ 团队状态机 |
| `team.json` 三段式（成员/任务/运行控制）+ `runtimeControl.ownerId` 重启即暂停 | nanmicoder `state.js:1247-1273, 97-107` | 团队运行记录格式 |
| 质量闸契约与评审人独立性 | nanmicoder `quality-gates.js:35-42, 375-400` | 团队设置「质量闸」区块 + 任务详情 |
| 快照字段（进度/未读/遥测/verdictStale） | nanmicoder `snapshot.js:100-226` | 团队详情的成员卡与运行页 |
| 跨工作区聚合列表的呈现（分组+徽章+进度） | nanmicoder `TeamConsole.js` / `TeamList.js` | 团队列表页 |
| 角色三层命名（id / 分发名 / 显示名）+ revision 乐观并发 | delthin `store.js:16, 35, 83-90` | 角色库 + 团队成员引用 |
| 角色启动快照 + 请求审计 | delthin `index.js:186, 331-342` | 运行详情「请求详情」 |
| 模型校验与回退链 | delthin `index.js:48-77` | 角色编辑器保存校验 |
| Skills 勾选 + 正文注入 | delthin `index.js:184, 229` | 角色编辑器「技能」页 |
| 全局主面板 + 侧栏图标 + 会话内入口 | 官方槽位 + nanmicoder `client/index.js:120-155` | 控制台外壳 |
| `$DSH_HOME` 下的数据根 + `dataDir` 可覆盖 | delthin `index.js:132`；`[dsh-home]index.ts:161-214` | 持久化方案 |

### 6.2 放弃（并说明理由）

1. **放弃「团队名 = 目录名/id」**（nanmicoder）——与「团队名可改」直接冲突；我们改用 `id: t_<8位>` + `displayName`，改名零迁移成本。
2. **放弃「角色 = 自由文本标签」**（nanmicoder）——无法复用、无法版本化；角色升级为一等对象。
3. **放弃「工具白名单只能部署方在 yml 声明」**（nanmicoder `tool-policies.js`）——产品需要 UI 勾选；改为「宿主工具目录 → 校验 → 启动快照」三段式，保存时用 `ctx.tools.getAll(scope)` 校验名字存在。
4. **放弃 delthin 的「成员不能互通、只能星型」**——太重的主代理中转；改用原生 `send_message` / `ctx.subagents.sendMessage`（官方已提供）。
5. **放弃 delthin 客户端 `require` primitives**（`client.js:4`）——违反 `[doc]practices.md:36`；我们自绘控件，只用 `--dsw-alias-*` token。
6. **放弃自建通信/邮箱作为主链路**——nanmicoder 的 `inbox/*.jsonl` 是自造邮箱；官方 subagent 运行时已经负责路由/归属/冷恢复（`[off-team]README.zh.md:69, 128-131`），我们只在审计视图里读消息，不自建投递。
7. **放弃「每会话一个团队」的官方语义作为产品模型**——团队必须是跨会话资产；官方 `agentTeams` 仅作为「任务板底座」可选复用。
8. **放弃轮询面板**（nanmicoder `startConsolePolling`）——改用 `sessionProjections` + Host 数据 API（`[doc]practices.md:26`）。原型阶段用 fixture，接口形态按投影设计。
9. **不复制两插件的源码**：nanmicoder MIT、delthin Apache-2.0（`[dt]README.md:115-117`），改许可与署名成本高于重写；只借设计。

### 6.3 与官方实践的一处显式冲突（需队长裁决）

官方插件开发指南要求：**「先用已安装的插件作为第一版预览，不要先做预览 HTML / mock 外壳 / 设计稿变体」**（`[doc]plugin-development.md:19`）。本团队第一阶段明确要「可审核的前端原型」，与此条相反。

建议的处理方式（写入评审问题）：
- 原型定位为**设计交付物**（可点、可评审、不假装已接入），文件头标注「phase-1 prototype」；
- 原型的组件边界、props、fixture 结构与将来 `main` 槽位组件 1:1 对应，使第二阶段是「替换数据源」而不是「重写 UI」；
- 第二阶段安装 bundle 走 `plugin_manager install_bundle`（需要审批；本会话审批被禁用，届时需人工确认）。

---

## 7. 信息架构草图

### 7.1 入口与层级

```
左侧栏「团队」(main panel key: team-console)          ← sidebar.panellist 一格图标
└─ L0 团队列表  #/teams
   ├─ 新建团队（空白 / 模板）
   └─ L1 团队详情  #/teams/:teamId
      ├─ Tab 概览      #/teams/:teamId/overview
      ├─ Tab 成员      #/teams/:teamId/members      → L2 成员编辑器（右抽屉）
      ├─ Tab 角色      #/teams/:teamId/roles        → L2 角色编辑器（全页/抽屉）
      ├─ Tab 运行      #/teams/:teamId/runs         → L3 运行详情（成员树/依赖/通信/审计）
      └─ Tab 设置      #/teams/:teamId/settings
全局：命令面板 /team 、Chat 内团队卡、会话头部「返回控制台」、侧栏角标（运行中数量）
```

设计原则：**列表永远可见、详情不打断列表**（窄屏折叠列表）；任何编辑都是「草稿 → 保存」，不即时生效；破坏性操作二次确认并说明影响面。

### 7.2 线框：L0 团队列表

```
┌──────────────────────────────────────────────────────────────────────────────┐
│  团队控制台                                        [搜索团队…]  [+ 新建团队]  │
│  跨项目复用 · profile 级持久化 · 点击团队进入详情                            │
├───────────────┬──────────────────────────────────────────────────────────────┤
│ 筛选          │  运行中 (2)                                                  │
│ 全部        8 │  ┌────────────────────────────────────────────────────────┐  │
│ 运行中      2 │  │ ● 量化系统重构     运行中   6 成员 · 12/20 任务         │  │
│ 待审批      1 │  │   架构评审团队     工作区 D:\Projects\quant             │  │
│ 已结束      4 │  │   [\\\\\\\\\\\\\\........] 60%      更新于 3 分钟前      │  │
│ 草稿        1 │  └────────────────────────────────────────────────────────┘  │
│               │  ┌────────────────────────────────────────────────────────┐  │
│ 工作区        │  │ ● 前端原型评审     暂停     3 成员 · 4/9 任务           │  │
│ 全部        8 │  └────────────────────────────────────────────────────────┘  │
│ \Projects\… 5 │  待审批 (1)                                                  │
│ \Projects\… 3 │  ┌────────────────────────────────────────────────────────┐  │
│               │  │ ◐ 数据管线迁移     待确认   5 成员 · 0/11 任务          │  │
│               │  │   [审查计划]                                            │  │
│               │  └────────────────────────────────────────────────────────┘  │
│               │  已结束 (4)  …                                              │
└───────────────┴──────────────────────────────────────────────────────────────┘
```

行信息：状态点+徽章（草稿/待确认/运行中/暂停/部分异常/已结束/已归档）、团队名（可改）、成员数、完成/总任务、进度条、工作区、最后更新时间。空态：无团队 → 主 CTA「新建团队」+ 一句说明；筛选后空 → 「查看全部工作区」。

### 7.3 线框：L1 团队详情（概览 / 成员）

```
┌ 团队控制台 › 量化系统重构 ────────────────────────────────────────────────┐
│  ┌──┐ 量化系统重构 ✎        运行中 · 6 成员 · 3/8 完成                     │
│  │图│ 把 QTS / ths-trader / 观澜台整合为一个系统   工作区 D:\Projects      │
│  └──┘ 队长：arch（会话 ↗）      [暂停] [换模型] [结束] [⋯ 归档/复制/删除]  │
├───────────────────────────────────────────────────────────────────────────┤
│ [概览] [成员] [角色] [运行] [设置]                                        │
├───────────────────────────────────────────────────────────────────────────┤
│ 健康检查  ✓ 3 个角色已启用   ⚠ 1 个成员模型不可用  ✓ 工具白名单已校验     │
│ 成员速览  ┌──────────┐┌──────────┐┌──────────┐   任务依赖（图）           │
│           │arch 队长 ││research  ││reviewer  │   T1→T2→T4               │
│           │运行中 60%││空闲      ││运行中 40%│   T3↗                    │
│           └──────────┘└──────────┘└──────────┘                          │
│ 最近活动  · reviewer 提交 2 条 finding（T4）                              │
│           · research 收到指导「先看 asar 内 README」                      │
└───────────────────────────────────────────────────────────────────────────┘

成员页（表格 + 行内操作）：
┌ 成员 (6)                                     [+ 添加成员]  [批量重命名] ┐
│ 名称✎        角色        模型              工具  状态    当前任务  操作  │
│ arch (队长)  队长        ds/deepseek-v3    全    运行中  T2        —     │
│ research ✎   research    ds/deepseek-v3    只读  空闲    —         ⋯     │
│ reviewer ✎   reviewer    ds/deepseek-r1    只读  运行中  T4 评审   ⋯     │
└─────────────────────────────────────────────────────────────────────────┘
⋯ = 编辑 / 重命名 / 换模型 / 发送指导 / 移除（活动时确认并回收任务）
```

### 7.4 线框：L2 成员/角色编辑

```
成员编辑（右抽屉 480px）                     角色编辑（全页或 720px 抽屉）
┌ 编辑成员 ────────────────────────┐         ┌ 编辑角色 ───────────────────────────┐
│ 显示名  [reviewer            ]   │         │ 显示名 [代码审查      ]  分发名     │
│ 角色    [代码审查 ▾]  ↗ 编辑角色 │         │        [code-review]（创建后不可改）│
│ 模型    ○ 跟随角色  ● 覆盖       │         │ [基本配置][提示词][工具·5][技能·2] │
│         [ds/deepseek-r1     ▾]   │         │ 职责描述 [供主代理判断何时选用…]    │
│ 工具    ☑ 继承角色  ○ 自定义     │         │ 供应商/模型/思考强度 / 备用链(≤15)  │
│ 提示词  ○ 继承角色  ● 追加       │         │ 启用 [开]                           │
│         [「只读审查，不改代码」]  │         │ 提示词  [                          ]│
│ 任务范围（建议）[src/**, docs/**]│         │ 工具    ☑read ☑glob ☑grep …        │
│ [取消]                    [保存] │         │ 技能    ☑dsh-doc ☐quant-a-share     │
└──────────────────────────────────┘         │ [取消] [保存] [另存为副本]         │
                                             └────────────────────────────────────┘
```

编辑规则（写进原型交互）：
- 成员「显示名」1–32 字、团队内唯一，保存后列表与运行记录同步；`memberId` 不变。
- 角色「分发名」kebab-case、全局唯一、创建后不可改；「显示名」可改；已启动成员持有启动快照，改角色只影响之后的启动（提示语要写清楚）。
- 工具勾选来自宿主工具目录（原型用 fixture 列表）；保存时校验：未知工具名拒绝、必选的团队协作工具不可取消。
- 未保存草稿离开要确认；保存中用禁用态与进度；并发冲突提示「已被其他页面修改，刷新后重试」。

### 7.5 线框：L3 运行监控

```
运行详情  run-2026-12-14-19:40
┌ 状态: 运行中  开始 19:40  队长 arch  [暂停][恢复][结束][归档]            ┐
│ 成员时间线        任务依赖                通信流              用量       │
│ research ████░░   T1 完成   T2 运行中     arch→research 19:41  12.3k tok │
│ reviewer ░░████   T3 阻塞   T4 等待评审   reviewer→arch 19:44  上下文 38% │
│ ─ 成员行点击 → 打开成员会话（主面板/侧栏并排），带「返回控制台」          │
└─────────────────────────────────────────────────────────────────────────┘
请求详情（展开）：DSH 系统提示词 ✓ / 角色提示词 ✓ / 实际模型 ds/r1 /
思考强度 high / 工具 read,glob,grep / 技能 dsh-doc ✓ / 配置版本 rev 7 / sha256…
```

### 7.6 原型页面清单与组件映射（为第二阶段铺路）

| 原型页面/区块 | 组件 | 第 2 阶段宿主位置 |
|---|---|---|
| 控制台外壳（标题/工具栏/导航） | `<ConsoleShell>` | `main` 槽位 `key: team-console` |
| 侧栏图标 | `<TeamConsoleIcon>` | `sidebar.panellist` `id: team-console` |
| 团队列表 + 筛选 + 工作区分组 | `<TeamList>` / `<TeamRow>` / `<WorkspaceFilter>` | 同上（主面板内） |
| 团队详情页签 | `<TeamDetail>` + `<TabBar>` | 同上 |
| 成员表 + 编辑抽屉 | `<MemberTable>` / `<MemberDrawer>` | 同上（抽屉用 portal） |
| 角色库 + 编辑器 | `<RoleList>` / `<RoleEditor>` | 同上；也可在会话内以 720px 抽屉复用 |
| 启动向导（预检 + 审批） | `<LaunchWizard>` | `shell.overlay`（确认态） |
| 会话内团队卡 | `<TeamCard>` | `conversation.chat.node`（`key: team-console`） |
| 会话面板摘要 | `<TeamActivity>` | `conversation.session.panel.section` |
| 状态/空态/错误态 | `<Badge>` `<EmptyState>` `<InlineError>` `<Skeleton>` | 自绘，`--dsw-alias-*` |

### 7.7 状态机

```
团队：draft ──提交──▶ staged ──批准──▶ running ──暂停──▶ paused ──恢复──▶ running
                      │                  │                                  │
                      └──放弃──▶ archived ◀──结束/归档────┘        partial（部分异常）↔ running
成员：idle ──派工──▶ starting ──▶ running ──完成──▶ idle
        └──移除──▶ removed（保留运行记录，可从历史恢复为新成员）
运行：pending ─▶ running ─▶ {paused, completed, failed, aborted}
```

### 7.8 数据模型草案（原型 fixture = 将来 Host API 契约）

```jsonc
// teams.json（或 teams/<id>.json，per-record）
{
  "version": 1,
  "teams": [{
    "id": "t_8f3a2c19",              // 不可变；与名字无关
    "displayName": "量化系统重构",     // 可改，1..64
    "description": "…",
    "goal": "把 QTS / ths-trader / 观澜台整合为一个系统",
    "workspaceHint": "D:\\Projects",  // 默认工作目录，可被单次启动覆盖
    "members": [{
      "memberId": "m_1",             // 不可变
      "displayName": "reviewer",     // 可改，团队内唯一
      "roleId": "code-review",       // 引用角色库（可空 = 仅自定义提示词）
      "overrides": { "model": {"provider":"…","model":"…"}, "promptAppend": "…", "writeScopes": ["src/**"] },
      "order": 3
    }],
    "settings": { "maxMembers": 8, "requireApproval": true, "reviewPolicy": {…}, "defaultModelRoute": {…} },
    "state": "draft|staged|running|paused|partial|ended|archived",
    "createdAt": 0, "updatedAt": 0, "revision": 7, "archivedAt": null
  }]
}

// roles.json
{ "version": 1, "revision": 12,
  "roles": [{ "id":"code-review", "name":"code-review", "displayName":"代码审查",
              "description":"…", "prompt":"…", "enabled":true,
              "provider":"…","model":"…","reasoningEffort":"high","fast":false,
              "fallbacks":[…], "tools":["read","glob","grep"], "skills":["dsh-doc"],
              "createdAt":0,"updatedAt":0 }] }

// runs.json（最近 N 次运行索引 + 每次运行快照单独文件）
{ "version":1, "runs":[{ "runId":"r_…", "teamId":"t_…", "captainSessionId":"…",
    "startedAt":0, "endedAt":null, "state":"pending|running|paused|completed|failed|aborted",
    "members":[{ "memberId":"m_1","displayName":"reviewer","sessionId":"…",
                 "roleSnapshot":{…},"skillSnapshot":[…],"selection":{…},
                 "status":"idle|running|failed","audit":{…},"output":"…" }],
    "tasks":[{ "taskId":"…","kind":"review","status":"…","assignee":"m_2",
               "dependencies":[],"verdict":"pass|needs_revision|reject","findings":[] }] }] }
```

**持久化位置建议**：默认 `dshPath('data','team-console')` → `$DSH_HOME/data/team-console/`（`[dsh-home]index.ts:161-214` 的 data 类目），配置项 `dataDir` 可覆盖（形态同 delthin）。理由：团队/角色是用户资产，跨工作区、跨会话、跨重启都要在；不要放工作区（nanmicoder 的痛点）。

**并发与恢复**：单进程内 per-team 串行队列（同 nanmicoder `state.js:157-190`）+ 全量 JSON 的 revision CAS；写用「临时文件 + rename」原子替换（`[dt]store.js:77-81`、`[nm]state.js:714-797`）。运行态加 `runtimeControl.ownerId`（进程随机 id），重启后未结算的运行标为 `paused`，需人工确认后恢复。

**身份规则（写进原型表单校验）**：
- 团队：`id` 创建时生成不可改；`displayName` 可改，无唯一性要求，建议唯一提示。
- 成员：`memberId` 不可改；`displayName` 团队内唯一、可改；改名不重建会话、不改历史归属（历史记录按 memberId 关联）。
- 角色：`id` + 分发名不可改；`displayName` 可改；删除角色不删已运行快照。

---

## 8. 无法确认 / 未验证

| # | 事项 | 现状 | 建议验证方式 |
|---|---|---|---|
| 1 | 0.3.0-rc.1 是否有公开的 `registerContinuableSetup`（nanmicoder 探测使用，服务目录未列出） | **未验证**（`Service.listService` 未出现该方法，推断需走 `agent/created` + `agent.ctx` 兼容路径） | 第二阶段装一个最小插件打印 `typeof ctx.subagents.registerContinuableSetup` |
| 2 | 成员 persona/工具限制在「子代理启动后」安装是否可能漏掉第一帧系统提示词 | **未验证**（delthin 依赖先 `prepareContinuable` 注册 provider，nanmicoder 有「首请求竞态」注释 `harness-compat.js:376`） | 启动成员后立刻抓 `request/header` 与 `system/message` 审计 |
| 3 | 「profile 级」严格语义：`$DSH_HOME/data` 是多 profile 共享，真正 per-profile 需不需要 `DSH_PROFILE_DIR`（有环境变量，未见官方路径 helper） | **未验证** | 问队长：跨 profile 共享是否可接受；若不可，读 `$env:DSH_PROFILE_DIR` 自行拼 |
| 4 | 工具白名单能否覆盖「间接写入」（Bash/格式化/脚本） | **未验证**，官方明确写范围/策略只是提示（`[off-team]README.zh.md:196-198`） | 用 Bash 写文件验证 `tools.restrict/guard` 不拦外部进程 |
| 5 | 归档/删除运行中团队时，成员会话的正确收尾（`interrupt` + `drainDescendants`） | **未验证** | 第二阶段做一次 kill 演练，检查会话可恢复性 |
| 6 | Desktop 打包版的插件安装路径（`plugin_manager` 需审批，本会话审批被禁用） | 未验证（未尝试安装） | 由队长/用户在有审批的会话执行 `install_bundle` |
| 7 | Client HMR 是否需要 `pnpm run dev:web` 才免刷新 | 未验证（本阶段不涉及） | 第二阶段实测 |
| 8 | 官方任务板与自建团队并存时的用户体验（双入口） | **未验证**（只能确认 nanmicoder 会提示冲突，`snapshot.js:99`） | 原型里显式给「任务板来源」开关与说明文案 |
| 9 | `storageDomain.open(spec)` 的 spec 具体字段与版本语义 | 仅读 README（`dsh-storage-json` 支持 single/per-record） | 第二阶段优先用它，避免手写轮子；先 `cordis_inspect` 取 `DomainSpec` |
| 10 | 三套 UI 的窄屏/移动端行为是否够用 | 已读 CSS（`[dt]client.js:21-22`）、nanmicoder 由 `client.js.map` 还原的 `TeamList.js`/`TeamConsole.js`，未实机 | 原型按 600/850 断点做响应式 |

---

## 9. 参考索引

**官方**
- `[off-team]README.zh.md`（217 行）· `[off-team]src\types.ts`（192 行）· `[off-team]src\index.ts`（165 行）
- `[off-tool]README.zh.md`（178 行）· `[off-tool]src\index.ts`
- `[off-ui]README.zh.md`（100 行）· `[off-ui]src\client\mount.ts`（109 行）· `[off-ui]src\client\TeamBoard.tsx`（99 行）
- `[doc]plugin-development.md` / `ui-plugin.md` / `host-plugin.md` / `practices.md` / `configuration.md`
- `[dsh-home]index.ts`（路径类目与 `dshPath`）

**nanmicoder 0.1.33**
- `[nm]README_ZH.md`（111 行）· `[nm]cordis.patch.yml`
- `[nm]lib\state.js`（1481 行，状态格式与锁）· `types.js` · `web-routes.js`
- `[nm]lib\tools.js`（3177 行，14 个工具）· `quality-gates.js`（1865 行）· `snapshot.js` · `scheduler.js` · `tool-policies.js` · `profiles.js` · `members.js` · `harness-compat.js`
- `[nm]lib\index.js`（782 行，Config + 路由）· `[nm]lib\client.js.map`（231 行还原源码）

**delthin 0.9.0**
- `[dt]README.md`（117 行）· `cordis.patch.yml` · `package.json`
- `[dt]store.js`（126 行）· `index.js`（402 行）· `client.js`（194 行）· `skills.js` · `fallback.js` · `runtime.js`

**实机检查**
- `cordis_inspect`：host `Service.listService`（全量服务目录）、`Service.listService{service:"subagents"}`、`Runtime.getVersion`；client `Slots.listSubTree{root:"main"}`、`{root:"sidebar.panellist"}`。

---

*本文档只读调研产物，未修改任何插件、profile 配置或原型代码。*
