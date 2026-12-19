# 49 · IA 重构：项目为主、团队接管

> 任务 `t173`（arch）· 只读设计，不改代码；依据现有实现：`plugin/public/assets/app.js:108-124`（路由）、`public/index.html:36-44`（导航）、`views-team.js:11-18`（团队页 TABS）、`views-teams.js:49-71`（项目筛选）、`views-team.js:1289-1310`（会话树）、`lib/project.js:88-113`（project.json）。
> 目标：用户先关心「哪个项目被谁接管、现在怎么样」，团队退为可复用资产。

## 0. 结论

1. **一级导航 5 项 + 「…」**：项目 / 团队 / 会话 / 角色库 / 数据与设置；活动、用量、需求进「…」或项目详情。
2. **Project 成为一等对象**（`projects/<key>/project.json` 扩展 `takeoverTeamId` 等字段）；Team 只定义能力，Run 是“某团队对某项目的一次接管”，Session 是 Run 内成员的对话。
3. **团队页不再承载运行**：运行/看板/沟通/群聊/项目 5 个 tab 与全部拉起按钮移到项目详情；旧路由 `#/teams/:id/runs` 重定向到项目。

## 1. 导航：每个页面回答唯一的问题

| 一级 | 路由 | 页面/组件 | 唯一回答的问题 |
|---|---|---|---|
| 项目 | `#/projects` | `ProjectsPage` | 哪些项目在被接管？各自状态/接管团队？ |
| 团队 | `#/teams` | `TeamsPage`（现有 `views-teams.js`） | 有哪些团队可复用？由谁组成、能做什么？ |
| 会话 | `#/sessions` | `SessionsPage` | 现在有哪些项目会话在进行？谁在说？ |
| 角色库 | `#/roles` | 现有 `views-roles.js` | 有哪些角色/提示词/工具可复用？ |
| 数据与设置 | `#/data` | 现有 `views-data.js` | 数据存在哪、如何导入导出/迁移？ |
| 「…」活动 | `#/activity` | 现有 `views-teams.js` activity | 成员 agent 此刻在做什么？ |
| 「…」用量 | `#/usage` | 现有 `views-data.js` usage | 花了多少 token/成本？ |
| 「…」需求 | `#/projects?filter=needs` | `ProjectsPage` needs 过滤 | 哪些项目有待处理需求？ |

`index.html` 导航改为：`#/projects`、`#/teams`、`#/sessions`、`#/roles`、`#/data` + `topbar-more` 内放 `#/activity`、`#/usage`、`#/projects?filter=needs`。

## 2. 对象关系与不变量

```
Project 1 ──< Run >── 1 Team（Team 1 ──< Run 可接管多项目）
Run 1 ──< Session（captainSessionId + members[].sessionId）
```

| 对象 | 关键字段 | 说明 |
|---|---|---|
| Project | `projectKey, displayName, root/normalizedRoot, state(active/archived), takeoverTeamId, takeoverAt, lastRunId, lastActivityAt, revision` | `projectKey=ws1_+sha256(root)`；一个项目同时只被一个团队接管（`takeoverTeamId`） |
| Team | `id, displayName, members[], roles, defaults, templates` | 只定义能力；可被 0..N 个项目引用 |
| Run | `runId, teamId, projectKey, state, captainSessionId, members[].sessionId, createdAt` | 一次接管执行；`active = staged/running/pausing/paused/resuming/partial` |
| Session | `sessionId, kind(captain/member), runId, memberId, status` | 由 Run 派生，不单独建表 |

**不变量**：① 同一 projectKey 同时最多 1 条 active run（接管锁）；② 换团队只能在没有 active run 时改 `takeoverTeamId`，否则先结束当前 run 或把新团队存为“待接管”；③ 一个团队可接管多个项目；④ 会话必须挂在 run 上，禁止 `team+member` 裸会话。

## 3. 核心流程

1. **新建项目**：`#/projects/new` 填显示名 + 根目录；实时预览 `projectKey`；创建 `project.json`（state=active, takeover=空）。
2. **选团队**：项目详情点「选择接管团队」→ 选团队（或“用此团队接管…”从团队页发起）→ 写 `takeoverTeamId`。
3. **自动 staged run**：立即 `runs.launch({projectKey, teamId, mode:'staged'})`，只建 Run 记录，不激活成员；项目详情显示「待审批」。
4. **批准/开始**：`runs.approve(runId)` 真正拉起成员；项目详情展示 run 状态、captainSession、成员会话、待处理问题。
5. **不重复拉起**：`runs.launch` 先查 `active run for projectKey`：
   - 同 team → **复用**，返回已有 runId，前端跳转，不新建；
   - 不同 team → 弹「接管冲突」：结束当前 run 后再接管 / 取消；不静默建第二条。
6. **换团队**：项目设置里改 `takeoverTeamId`（无 active run 时立即生效；有则保存为 `pendingTakeoverTeamId`，当前 run 结束后提示确认）。

## 4. 路由表（新增 + 旧路由重定向）

| 路由 | 组件 | 行为 |
|---|---|---|
| `#/projects` | `ProjectsPage` | 项目卡片/表格：名称、根路径、接管团队、状态、最近活动；空态“新建项目” |
| `#/projects/new` | `NewProjectWizard` | 建项目；`?team=` 预选团队 |
| `#/projects/:key` | `ProjectDetail` | 概览：接管团队、run 状态、成员会话摘要、待处理 |
| `#/projects/:key/runs` | `ProjectRunsTab` | 运行历史 + 当前 run + 看板（复用 `views-board.js`） |
| `#/projects/:key/sessions` | `ProjectSessionsTab` | 该项目各 run 的会话（复用 `views-team.js` chat 三栏） |
| `#/projects/:key/needs` | `ProjectNeedsTab` | 需求（`views-teams.js` demandPanel 迁入） |
| `#/projects/:key/settings` | `ProjectSettingsTab` | 改名/根路径/接管团队/归档/导出 |
| `#/sessions` | `SessionsPage` | 活跃项目会话（见 §7） |
| `#/teams`、`#/teams/:id/:tab` | `TeamsPage` / `TeamDefinitionPage` | `tab ∈ overview/members/roles/templates/settings` |
| `#/roles`、`#/data`、`#/activity`、`#/usage` | 现有 | 不变 |
| **旧** `#/teams/:id/runs[/...]` | → `#/projects/:key/runs` | 解析该团队最近 active/last run 的 projectKey；无 run → `#/teams/:id?notice=no-project` |
| **旧** `#/teams/:id/board` | → `#/projects/:key/runs?tab=board` | 同上 |
| **旧** `#/teams/:id/messages|chat` | → `#/projects/:key/sessions?view=messages|chat` | 同上 |
| **旧** `#/chat/:teamId/:memberId` | → `#/projects/:key/sessions?member=:memberId` | projectKey 取该 team 最近 run；无 run → `#/teams/:id` |
| **旧** `#/teams/:id/projects` | → `#/teams/:id` | 团队页不再有“项目”tab |
| **旧** `#/demand` | → `#/projects?filter=needs` | 需求归项目 |
| 未知路由 | → `#/projects` | 不再落 `#/teams` |

## 5. 组件清单（新增/改动/复用）

- **新增** `public/assets/views-projects.js`：`ProjectsPage`、`NewProjectWizard`、`ProjectDetail`、`ProjectHeader`、`ProjectRunsTab`、`ProjectSessionsTab`、`ProjectNeedsTab`、`ProjectSettingsTab`、`TakeoverDialog`、`BindLegacyProjectDialog`。
- **改动** `app.js:108-138`：`parseHash/titleFor/updateNav/render` 增 `projects|sessions` 分支，旧路径重定向（用 `history.replaceState` 保留返回栈）。
- **改动** `index.html:36-44`：5 项导航 + `topbar-more` 收纳活动/用量/需求。
- **改动** `views-team.js:11-18`：TABS 收敛为 `overview/members/roles/templates/settings`；删运行/看板/沟通/群聊/项目 tab 与全部运行按钮（`runs.launch/approve/pause/resume`）。
- **改动** `views-teams.js`：团队卡片只显示“接管 N 个项目”（只读，链接到 `#/projects?team=`）；`demandPanel` 迁至 `ProjectNeedsTab`。
- **改动** `actions.js`：新增 `projectPath()/launchTakeover()/approveTakeover()/reuseOrConflict()`；`teamPath()` 保留仅用于团队资产页。
- **改动** `host.js`/`model.js`：`console.snapshot` 增 `projects[]`（含 takeover/activeRunId）；`runs.launch` 接受 `projectKey` 并做幂等；新增 `sessions.list({active:true})`；`task` 选择器从“每 run”改为“每项目 active run”。
- **复用**：`views-board.js`（看板/DAG）、`views-collab.js`（消息/群聊）、`metrics.js`、right rail、`ui.js`。
- **Host 方法**：`projects.list/create/get/update/assignTeam/archive/bindLegacy`；`runs.launch/approve/pause/resume`；`sessions.list`。

## 6. 团队页职责

**移除**：`运行`、`看板`、`沟通`、`群聊`、`项目` 5 个 tab；顶部 `拉起团队/批准并启动/暂停/恢复/再次拉起/结束运行` 全部按钮；`runBadge`、当前项目运行面板、其他项目运行计数。
**保留/新增**：概览（名称/描述/目标/默认值 + “被 N 个项目接管”只读链接，现有）、成员（增删改/改名/角色/模型/工具/写范围，现有）、设置（上限/质量闸/先审后跑/导出/归档/删除，现有）；**新增** 角色（绑定/镜像，现由成员抽屉承担）与模板（套用/另存，现入口在团队列表）两个 tab，均只读定义、不含运行数据。
**新增**：概览页右上「用此团队接管项目…」→ 打开项目选择器或 `#/projects/new?team=:id`。

## 7. 会话页

- 数据源 `sessions.list({active:true})`，一行 = **一个项目 × 当前接管团队 × active run**，不是“一个 run 一行”，也不显示历史 run。
- 行字段：项目名 + 根路径、团队名、run 状态徽章、captain 会话状态、成员 `running/idle`、未答问题数、最近活动；按项目分组，支持状态/团队筛选。
- 点击行 → `#/projects/:key/sessions?run=:runId`，进入项目工作区；不在会话页展开对话。
- 空态：“当前没有进行中的项目接管”，按钮 `#/projects`。

## 8. 迁移与兼容

1. **旧数据（有 run 无 project.json）**：snapshot 构建时 `ensureProject(run.projectKey, run.projectRoot)`；`takeoverTeamId` 取最近 run.teamId 回填；失败只告警，不阻断页面。
2. **只有 teamId、无项目/无 root 的历史 run**：进入 `#/projects?filter=unbound` 的“未绑定项目”伪分组（不写 project.json）；提供「为团队建项目」动作；**历史 run 不改 projectKey**（避免伪造路径），从下一次 run 起归入新项目。
3. **旧链接**：按 §4 重定向；`#/teams/:id/runs` 找不到 run 时落到团队页并提示 `notice=no-project`；所有重定向保留 `member/run/filter` 查询参数。
4. **迁移脚本**：`plugin/scripts/migrate-layout-v2-projects.mjs`（一次）：扫描 `projects/` 与 `runs/`，补 `takeoverTeamId/lastRunId`，写迁移报告；失败可回滚（先备份 project.json）。
5. **兼容窗口**：保留旧路由 2 个版本；`#/teams/:id/runs` 在控制台发一次 `notice` 告知“运行已移到项目”，不静默跳。

## 9. 验收清单（qa 勾选）

- [ ] 01 一级导航为 项目/团队/会话/角色库/数据与设置，「…」含活动、用量、需求；无死链。
- [ ] 02 项目列表显示名称、根路径、接管团队、状态；空态可新建。
- [ ] 03 新建项目 → 选团队 → 生成 staged run；未批准前无成员会话。
- [ ] 04 批准后项目详情显示 run 状态、captain/成员会话；团队页无运行按钮与运行 tab。
- [ ] 05 同项目同团队重复拉起 → 复用原 runId，不新建；不同团队 → 冲突弹窗（结束/取消）。
- [ ] 06 团队页仅 概览/成员/角色/模板/设置；「用此团队接管项目」可用。
- [ ] 07 会话页一行 = 项目×团队×active run，点击进入项目工作区；无“每 run 一行”。
- [ ] 08 `#/teams/:id/runs`、`/board`、`/messages`、`#/chat/:team/:member` 均正确重定向并保留参数。
- [ ] 09 只有 teamId 的旧数据显示在“未绑定项目”，可建项目；历史 run 不被改 key。
- [ ] 10 `console.snapshot` 含 `projects[]` 且 takeover/activeRunId 正确；旧页面功能不回归。

*本文档为设计，不改代码；实现时以本路由表与组件清单为准，先在 iframe 原型验证再进 Host。*
