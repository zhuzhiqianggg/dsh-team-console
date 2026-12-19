# Batch2 拆分设计（只读，不改代码）

> 任务 `t215` · 目标：巨型文件拆成可维护模块，**行为不变**；为后续独立测试铺路
> 基线：`docs/refactor-baseline.md`（253 tests / verify 5/5，Batch1 后）；本文全部行号为 2026-12-19 当前实测
> 当前体量：`app.js` 1719、`views-team.js` **1408**（任务写的 1548 为旧值）、`views-board.js` 1156、`views-collab.js` 1107、`views-teams.js` 847、`plugin/index.js` 1998

## 1. 目标模块图（prototype/assets）

| 新文件 | 从 app.js 迁入（行号） | 导出（挂 `TC.core.*`） | 依赖方向 |
|---|---|---|---|
| `core/poll.js` | 新增 | `set/clear/clearPrefix/stopAll/debug` 单例 | 无（只依赖 document） |
| `core/status.js` | 850–1092（stale/statusbar/rightrail/strip/hostVersion/agentSummary/activity/health/attention/approvals） | `init(ctx)`；`renderStatusBar/renderStatusStrip/renderRightRail/renderStaleBanner/refreshAttention/openAttentionPanel/refreshAgentSummary/openActivityPanel/refreshHealthLights/refreshStatusExtras/refreshPendingApprovals` | → ctx（host/snapshot）、`TC.ui`、`TC.poll`；**不依赖 router/topbar** |
| `core/dialogs.js` | 1151–1306（notices、focusCommand、openCreateTeam、showHelp） | `init(ctx)`；`notice/renderNotices/focusCommand/openCreateTeam/showHelp` | → ctx.navigate/render；`TC.ui`；不依赖 status |
| `core/topbar.js` | 86–106 主题、1307–1662 顶栏+语言+⌘K、159–196 `isEnglish/updateNav` | `init(ctx)`；`bindTopbar/bindKeyboard/applyTheme/toggleTheme/currentTheme/applyLanguage/translateDom/watchTranslation/isEnglish/updateNav` | → 只依赖 ctx（navigate/render）与 `TC.ui`；不 import router/status |
| `core/router.js` | 108–158 路由工具 + 697–848 render/redirect/scrub + 1093–1150 错误页 | `init(ctx)`；`parseHash/titleFor/render/errorView/bootErrorView/scrubRemoteSimulation` | → ctx、status、dialogs、views（`TC.views.*`）；导航高亮/语言经 `ctx.topbar.updateNav/applyLanguage` 注入，不 import topbar |
| `core/boot.js` | 9–84 state/app/liveCache、35–50 loadUI/saveUI、1663–1719 boot | `boot()`；创建 ctx、装配 5 模块、订阅/定时器 | → 以上全部（组合根） |
| `views-projects.js` | 198–696（projectsPage/newProjectPage/projectWorkspace/renderMarkdown/architecturePage/sessionsPage） | 挂 `TC.views.projects = {projectsPage,newProjectPage,projectWorkspace,architecturePage,sessionsPage}` | → `app` 参数、`TC.ui/model/actions`；不依赖 core |

**依赖规则（禁止循环）**：模块间**不直接 import**，`boot` 是唯一组合根：`boot → {router, topbar, status, dialogs, views-*}`；`router` 只通过 `ctx.topbar.updateNav/applyLanguage` 调用顶栏；`topbar` 只通过 `ctx.navigate/ctx.render` 调用路由；`status/dialogs` 只依赖 ctx 回调。任何模块不得在顶层读 `TC.app`（boot 最后赋值），不得直接调用另一模块内部函数。

## 2. app.js 拆分步骤

| 步骤 | 迁出内容 | 落点 | 风险 | 验证 |
|---|---|---|---|---|
| S3 | 850–1092 状态条/右栏/attention | `core/status.js` | 低（纯 DOM/只读） | verify + 顶栏/右栏截图 |
| S4 | 1151–1306 notices/help/⌘K | `core/dialogs.js` | 低 | ⌘K、?、通知条点击 |
| S5 | 198–696 项目页 | `views-projects.js`；render 中 `projectsPage/newProjectPage/projectWorkspace/architecturePage/sessionsPage` 改为 `TC.views.projects.*` | 中（async view、项目页数据） | 项目列表/新建/详情/架构/会话五页 |
| S6 | 159–196 `isEnglish/updateNav` + 1307–1662 顶栏/语言/键盘 | `core/topbar.js` | 中（事件绑定） | 导航、主题、中/EN、⌘K、收件箱 |
| S7 | 108–158 + 697–848 + 1093–1150 | `core/router.js` | 中（重定向/滚动） | baseline §2 路由矩阵 + 滚动位置 |
| S8 | 9–84 + 1663–1719 | `core/boot.js`；`app.js` 只留 `<script>` 引导（或删除） | 中（初始化顺序） | 冷启动、hash 变更、首屏无闪 |

## 3. views 拆分点

### views-team.js（1408）

| 新模块 | 行号/函数 | 说明 |
|---|---|---|
| `views/team/shared.js` | 19–91 `runBadge/latestRun/primaryAction/header` + 203–211 `memberStatusBadge` | 纯渲染/选择器 |
| `views/team/overview.js` | 92–202 `overview` | 概览 tab |
| `views/team/members.js` | 212–722 `toolPicker/profileForm/membersTab/setExpandedMember/memberMasterDetail/loadMemberProfile/changeMemberRole/openMemberThread/openMemberDialog` | 成员 tab |
| `views/team/runs.js` | 723–966 `runDetail/openReplay/show/runsTab` | 运行 tab（含回放动画，迁 `TC.poll`） |
| `views/team/settings.js` | 967–1167 `settingsTab/showErrors/contextPanel/saveAsTemplate/memoryPanel/load` | 设置 tab |
| `views/team/tabs.js` | 1195–1258 `TABS/render`；1168–1194 `projectsTab` 删除（TABS 无 projects，路由已重定向，当前不可达） | 组合 tab |
| `views/chat/chat.js` | 1280–1407 `TC.views.chat` | 与 `views-collab.renderChat` 二选一（见 §6 合并项） |

### views-board.js（1156）

| 新模块 | 行号/函数 |
|---|---|
| `views/board/auto.js` | 49–106 `stopAuto/bindNarrow/bindEsc/startAuto`（startAuto 改 `TC.poll`） |
| `views/board/metrics.js` | 149–277 `ringCard/membersCard/tokenCard/cacheCard/buildMetrics/buildStrip` |
| `views/board/dag.js` | 107–148 + 278–370 `svgEl/truncate/computeLayers/scaleSvg/computeFit/roundedOrthogonalPath/buildDagSvg` |
| `views/board/table.js` | 371–423 `buildTaskList` |
| `views/board/drawer.js` | 424–508 `buildDrawer` |
| `views/board/panels.js` | 509–677 + 1016–1105 `buildOverview/buildMembers/buildControls/buildHeader/buildGoalCard/buildQualityGate/proof helpers` |
| `views/board/render.js` | 679–1015 `render`（组合以上） |

### views-collab.js（1107）

| 新模块 | 行号/函数 |
|---|---|
| `views/collab/drawer.js` | 38–89 `closeDrawer/openDrawer` |
| `views/collab/members.js` | 90–301 `memberOfTeam/taskTitleOf/taskChip/openTaskDrawer/memberName/openMemberDrawer/activityBadge/memberCards` |
| `views/collab/feed.js` | 302–496 `renderMessages/syncFilters/paint/feedRow/timeText`（`timeText` 删，改 `U.fmtTime`） |
| `views/collab/timeline.js` | 489–630 `timeline/normalizeTimelineData/renderTimelinePage` |
| `views/collab/chat.js` | 631–1107 `deliverChatCommand/renderChat/parseCommandPreview/insertAtCursor/insertMention/currentTask/syncTaskChip/openMentionPopover/openTaskPopover/sendChat/chatBubble` |

## 4. index.js：最小拆分步骤

| 步 | 内容 | 目标文件 | 风险 | 验证 |
|---|---|---|---|---|
| H1 | 把 1505–1872 的 `switch(method)` 改为查表：`dispatch(service).call(method,args)`；未知方法返回 `{found:false}`，路由层保持原 400 文案 | `lib/dispatch.js`（约 380 行，纯搬迁） | 低 | `verify` + `audit-bridge` + curl 未知方法返回 400 原文 |
| H2 | 把 1131–1406 `registerTools` 移到 `lib/tools/register.js`，导出 `registerTools(ctx,deps)` | `lib/tools/register.js`（约 275 行） | 低 | 工具列表快照、`team_console_launch/approve/status` 冒烟 |
| H3（不在本批） | createService 145–884 再拆 `lib/service/*`；`apply` 只做装配 | Batch3 | 高 | 全量 API 契约测试 |

**H1 注意**：不要改任何 case 的参数归一/错误码；`normalizeArgs` 仍由路由层调用；`tc/validation` 的 400 分支保留。

## 5. 统一轮询：`TC.poll`

```js
TC.poll.set(key, fn, ms, { immediate=false, visible=true, inFlight='skip' })
TC.poll.clear(key)          // 或 clearPrefix('activity:')
TC.poll.stopAll()           // 页面卸载/测试
```

- 单例 250ms tick；`document.hidden && visible` 跳过；同一 key 的 `fn` 在途时 `skip`（不叠加请求）；异常 `logger` 一次并继续；`debug()` 返回 `{key,ms,lastAt,inflight}`。
- 迁移顺序：① `views-board.js:84` 自动推进 → `board:auto`；② `views-teams.js:841` 活动页 → `activity:page`；③ `app.js:990` 活动弹窗 → `activity:dialog`（与页共用 `app.liveAgents` 缓存）；④ `app.js:1693` attention 30s → `attention`；⑤ `views-team.js:836` 回放动画 → `team:replay`，`{visible:false}`，结束即 `clear`。
- 删除对应 `setInterval`/`clearInterval`；`stopAuto` 改为 `poll.clear('board:auto')`。

## 6. 统一格式化：`plugin/ui/format.js` 为唯一源

- 扩充 `ui/format.js`：补 `fmtClock/fmtDate/timeValue`（保留现有 `fmtTime/relTime/fmtNum/truncate/stateLabel/stateTone/initial`）。
- 生成 `prototype/assets/format.js`（供 `<script>` 引入）；`ui.js:206-240` 改为 `const F=TC.format; function fmtTime(...) { return F.fmtTime(...) }` 的同名门面，**call site 不改**。
- 替换清单：`ui.js:206-240`（定义→门面）、`actions.js:371`/`app.js:547`（已用 `U.fmtClock`，保留）、`views-collab.js:489 timeText`（删，用 `U.fmtTime`）、`views-collab.js:33 timeValue` 与 `model.js:93-94` 合并为 `TC.format.timeValue`、`ui.js:126 toLocaleString` 统一为 `F.fmtDate`+时间。
- `build-client --check` 保证 `client.js` 与 `ui/format.js` 同步；`check-public-assets` 保证 prototype 生成物不漂移。

## 7. 单一前端源：评估与推荐

| 方案 | 优点 | 缺点 | 结论 |
|---|---|---|---|
| **A. 构建复制（推荐）** | prototype 仍是唯一源；产物自包含；可 `--check`；不依赖平台 | 多一份磁盘产物；改动后需跑 build | **采用**：`scripts/build-public.mjs` 复制 `index.html + assets/*` → `plugin/public/`；`--check` 比对 sha256；保留 `scripts/check-public-assets.mjs` 并纳入 verify 第 5 项 |
| B. 软链/junction | 无复制 | Windows 打包/`plugin_manager` 安装可能不跟随；跨机失效 | 否 |
| C. 运行时直接服务 prototype | 零复制 | 安装包不含 `../prototype`，生产必坏 | 否 |

**落地**：`npm run build:public`（新）；`verify` 中 `check-public-assets --quiet` 保持；CI/发布前必须 build。`index.html` 的 `?v=` 原样复制，不在此批改版本号。

## 8. 建议实施顺序（先低耦合后高耦合）

| # | 步骤 | 预估 | 回滚点 | 验证 |
|---|---|---|---|---|
| 0 | H1 dispatch 抽离（Host，独立） | 0.5d | 删 `dispatch.js`，恢复 switch | verify + audit-bridge |
| 1 | H2 registerTools 抽离 | 0.5d | 同上 | 工具冒烟 |
| 2 | `TC.poll` + format 源 + build-public 脚本（地基） | 1.5d | 保留旧 setInterval/旧 format | verify 5/5 + 客户端 check |
| 3 | `core/status.js` | 1d | 保留 app.js 原函数，删除新文件 | 右栏/状态条截图 |
| 4 | `core/dialogs.js` | 1d | 同上 | ⌘K/?/通知 |
| 5 | `views-projects.js` + router 调用切换 | 1.5d | 恢复 app.js 内联页面 | 项目五页 |
| 6 | `core/router.js` | 1.5d | 恢复 app.js render | 路由矩阵 |
| 7 | `core/topbar.js` | 1d | 恢复绑定 | 导航/主题/语言 |
| 8 | `core/boot.js`（app.js 收口） | 1d | 恢复 app.js 启动 | 冷启动/首屏 |
| 9 | `views/collab/*` | 1.5d | 恢复单文件 | 消息/成员/时间线/群聊 |
| 10 | `views/board/*` | 1.5d | 恢复单文件 | DAG/看板/抽屉/证据 |
| 11 | `views/team/*` + `views/chat` 合并 | 2d | 恢复单文件 | 5 tab + 会话 |
| **合计** |  | **~12–14 人日** | 每步独立 commit | 每步 verify |

> 任务里 views-team 1548 为旧值；当前 1408，拆分后目标：`views/team/*` 单文件 ≤450，`views/board/*` ≤400，`views/collab/*` ≤400，`core/*` ≤350（boot 除外）。

## 9. 验收与红线

- 每步：`node scripts/verify.mjs`（5/5）；涉及 ui/format/client 加 `npm run check:client`；涉及 Host 加 `node scripts/audit-bridge.mjs`。
- 行为锚点：`docs/refactor-baseline.md §2` 全量点击；项目/运行/团队/成员/数据/顶栏/390 窄屏；console error/exception=0。
- 数据：改前 `data.export`，改后导入对比 sha256/counts；`runs/<key>` 字节 diff。
- **不改**：Host 桥 106 方法及错误码、所有 hash 路由、`team.json/run.json/project.json/WORKFLOW.md` 格式、`team_task_*` 语义、文案/视觉；不引入框架/打包器；prototype 仍是唯一前端源。
- 回滚：每步单独 commit；失败 revert 该步（新文件 + `<script>` 引用），不跨步混合；Batch2 全部完成前不删除旧 app.js。*本文档只读，未改代码。*

> **t216 进展（0.10.42）**：H1 已完成——lib/dispatch.js 查表 113 个方法（由原 switch 机械抽取，行为/参数/400 形状不变），index 桥改为 dispatch(service, method, args)；新增 scripts/build-public.mjs（--check 只比对，实测 STALE→exit 1、重建后 VERIFIED→exit 0）；udit-bridge 改为读 dispatch 表；	est/t216.test.mjs 2 例；verify 5/5、npm test 255/255。

> **t220 进展（0.10.43）**：H2 已完成——registerTools 抽到 lib/tools/register.js（export registerTools(ctx,deps)，4 个工具：launch/approve/status/ask，名称/描述/schema/文案逐字保留）；index 仅调用。提取时发现并修复一处原有缺陷：team_console_ask 的注册用了未定义变量 tools → 改为 ctx.tools.register（此前该工具实际未被注册）。test/t220.test.mjs 2 例；npm test 257/257、verify 5/5。
