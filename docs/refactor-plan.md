# 重构方案（只读评估 → 分批执行）

> 任务 `t210` · 对象：`D:\Projects\_planning\team-console`（插件 `@local/dsh-team-console@0.10.41` + `prototype/` UI）
> 基线：`docs/refactor-baseline.md`（249 pass、verify 全绿、client up to date、layoutVersion 2）。本轮**不改代码**。
> 复核（2026-12-19）：`node scripts/verify.mjs` → 4/4 PASS（test 34.7s + check + audit-bridge + build-client check）。

## 1. 取证摘要

| 维度 | 数字/证据 |
|---|---|
| Host 入口 | `plugin/index.js` **1998 行**、47 imports、113 个 `case`；`createService` 145–884、`registerTools` 1131–1406、`apply` 1407–1998、dispatch switch 1505 |
| Host 模块 | `lib/` **52 个**、10,714 行；最大 `launch.js` 1401、`store.js` 950 |
| 测试 | `test/` **52 个**、8,196 行；`lib` 中 **18 个模块无直接 import 测试**（部分经 `index.js` 间接覆盖，如 project-lifecycle 由 t172） |
| iframe UI | `prototype/assets` **20 个文件 / 874.3 KB**，与 `plugin/public/assets` **逐字节完全相同**（20/20 hash 相等） |
| 前端体量 | `app.js` 1719、`views-team.js` 1548、`views-board.js` 1156、`views-collab.js` 1107、`views-teams.js` 874、`host.js` 1232、`model.js` 1116；JS 合计 13,795 行 |
| Client | `plugin/client.js` **2238 行**（由 `ui/*.js` 9 个源生成，`build:client --check` 守护） |
| CSS | `app.css` 2106 行、121 个自定义属性、**128 个裸 hex**；`:root` 两块（6、2000）；`panel.css.js` 另 150 个 class（与 app.css 无重叠） |

## 2. 具体问题（按证据）

| # | 问题 | 证据 |
|---|---|---|
| P1 | 两套前端副本无生成关系 | `prototype/assets/*` = `plugin/public/assets/*`（hash 全等）；`scripts/audit-bridge.mjs:20` 读 prototype，但运行时 `lib/ui-static.js` 服务 public → 漂移时审计测错代码 |
| P2 | Host 单文件职责过多 | `index.js:145-884` 业务 + `:1131-1406` 工具注册 + `:1407-1998` HTTP/API 分发混在一起；113 个 case |
| P3 | app.js 巨型单文件 | `app.js:108-1092` 路由+状态栏+右栏；`:1199-1306` 对话框/快捷键；`:1307-1662` 顶栏；`:1663-1719` 启动；单文件 1719 行 |
| P4 | views 巨型单文件 | `views-team.js` 1548（5 个 tab：概览/成员/角色/模板/设置）；`views-board.js` 1156（DAG+看板+抽屉）；`views-collab.js` 1107（feed/成员卡/时间线/群聊） |
| P5 | 时间格式化三套 + 两处内联 | `prototype/assets/ui.js:206/213/220`；`plugin/ui/format.js:4/12`（再生成到 `client.js:44/52`）；内联 `actions.js:371`、`app.js:547` |
| P6 | 语言检测重复 | `app.js:163` 与 `app.js:1577` 两段完全相同的 `const en = (...)`；`EN_MAP:1444`、`translateDom:1498` 同文件 |
| P7 | active run 状态集合 5 套且不一致 | `project.js:353`、`project-aggregate.js:11/129`、`project-lifecycle.js:21/299`、`launch.js:568` 为 `staged|running|paused`；`project-lifecycle.js:77`、`app.js:682` 含 `pausing|resuming|partial`；`actions.js:280`、`views-team.js:873` 只有 `staged|running|paused|partial` |
| P8 | 重复轮询/重复活动视图 | `app.js:990` 活动弹窗 3s、`app.js:1693` attention 30s、`views-board.js:84` simulateTick、`views-teams.js:868` 活动页 3s、`views-team.js:976` 回放；活动 UI 另在 `app.js:948-991` 与 `views-teams.js:598-634` 各一份 |
| P9 | 死代码 | `app.js:143 routeKey`、`views-team.js:246 memberEditor`、`views-teams.js:49 ProjectFilter`：全仓仅定义、无引用 |
| P10 | CSS token 债 | `app.css:6` 与 `:2000` 两个 `:root`（基础 token + 视觉收敛 token）；128 裸 hex（`#ffffff`×6、`#fff`×4、`#646f7d`×3、`#f0bf63`×3）；`--accent-weak` 在 2003/2005 覆盖 |
| P11 | 测试缺口 | 18/52 lib 无直接测试（agent-host、errors、inbox-message、jsonl、layout、lock、member-detail、member-profile、member-write、pricing、project-lifecycle、quarantine、selftest-evidence、selftest-log、team-ops、templates、worktree、write-scheduler；project-lifecycle 经 t172 间接覆盖）；前端 0 单测，仅靠 `verify` + 人工锚点（baseline §2） |
| P12 | 大模块拆分候选 | `launch.js` 1401、`store.js` 950（Batch3） |

## 3. Batch1（低风险，1–2 人日）

| 项 | 位置 | 改法 | 风险 | 验证 |
|---|---|---|---|---|
| B1-1 删死代码 | `app.js:143`、`views-team.js:246`、`views-teams.js:49` | 删 3 个函数；确认无字符串/动态引用 | 极低 | 全仓 `Select-String` 计数=1→0；`verify` |
| B1-2 语言检测去重 | `app.js:163`、`:1577` | 抽 `isEnglish()` 到 boot 前，仅保留一处 `URLSearchParams/localStorage` 读取 | 低 | 中/EN 切换、`?lang=en` 快照；`verify` |
| B1-3 时间格式化去内联 | `actions.js:371`、`app.js:547`；`ui.js:206` | 新增 `U.fmtClock(iso)`（HH:mm:ss）并替换两处 `new Date(...).toLocaleTimeString` | 低 | 单测 `fmtClock` 边界；页面时间渲染截图 |
| B1-4 Host 状态常量 | `project.js:353`、`project-aggregate.js:11/129`、`project-lifecycle.js:21/299`、`launch.js:568` | 新建 `lib/run-states.js` 导出 `ACTIVE_RUN_STATES=['staged','running','paused']`，替换 5 处；**不动**含 pausing/partial 的超集（留 B2-7） | 低（集合完全一致） | 新单测断言 5 处引用同一常量；`verify` |
| B1-5 CSS token 收敛 | `app.css:6/2000`、hex 热点 | 合并两个 `:root` token 块（保留主题覆盖）；把 `#ffffff/#fff/#646f7d/#f0bf63` 等映射到 `--bg-elevated/--text-muted/--warn` 等现有变量 | 中低（视觉） | 1440/900、light/dark 截图对照；`app.css` 裸 hex 数下降（目标 ≤80） |
| B1-6 副本漂移守卫 | `prototype/assets` ↔ `plugin/public/assets` | 新增 `scripts/check-public-assets.mjs`（逐文件 sha256），加入 `verify.mjs`；先不改生成方式 | 低 | 故意改一份 → 脚本 fail；复原 → pass；`verify` |
| B1-7 补直接测试 | `test/t210-helpers.test.mjs` | 覆盖 `ACTIVE_RUN_STATES`、`fmtClock`、`check-public-assets` 逻辑 | 低 | `node --test test/t210-helpers.test.mjs`；`verify` |

**Batch1 验收**：`verify` 4/4；死函数引用=0；副本 hash 全等；CSS 截图仅 token 归一化差异；对外 API/数据/路由零变化。

## 4. Batch2（中风险，6–10 人日）

| 项 | 位置 | 改法 | 风险 | 验证 |
|---|---|---|---|---|
| B2-1 拆 app.js | `app.js:108-1092` / `:1199-1306` / `:1307-1662` / `:1663-1719` | 抽 `ui/router.js`（parseHash/navigate/title）、`ui/status.js`（状态栏/右栏/健康灯）、`ui/dialogs.js`（命令面板/对话框）、`ui/topbar.js`（导航/主题/语言）；`app.js` 只留 boot 与装配 | 中（全局初始化顺序） | `verify` + baseline §2 路由矩阵 + 截图 |
| B2-2 拆 views | `views-team.js`（5 tab）、`views-board.js`、`views-collab.js` | 按 tab/区块拆 `views/team/*.js`、`views/board/{dag,table,drawer}.js`、`views/collab/{feed,members,timeline,chat}.js`；抽出 `memberCard()`/`timeline()` 单实现 | 中（事件委托/闭包） | 各 tab 点击矩阵；`verify`；行数目标各 ≤700 |
| B2-3 拆 index.js | `index.js:145-884`、`:1131-1406`、`:1407-1998`、`:1505` | 业务拆 `lib/service/{teams,runs,projects,members,roles,data,system}.js`；dispatch 用表驱动 `lib/dispatch.js`；`apply` 只做注册与路由 | 中（错误码/参数归一） | `audit-bridge` + 249 测试 + API 冒烟（106 方法清单） |
| B2-4 单一前端源 | prototype/public | `scripts/build-public.mjs`：prototype/assets → plugin/public/assets（hash+版本）；删除手工副本；`ui-static` 路径不变 | 中（打包/安装） | `check-public-assets` + 安装后 iframe 200 + `verify` |
| B2-5 统一轮询 | `app.js:990/1693`、`views-board.js:84`、`views-teams.js:868` | 引入 `TC.poll(fn, ms, {visible})`：单一定时器、页面隐藏暂停、同 key 去重；活动 UI 合并为 `views/activity.js` 一份 | 中（刷新节奏） | Network 面板：同一时刻仅 1 个 snapshot 轮询；`verify` + 截图 |
| B2-6 统一格式化 | `ui.js` vs `ui/format.js` | 抽 `shared/format.js` 作为唯一源；`build-client` 与 prototype `<script>` 都引用生成物；`fmtClock` 并入 | 中（构建链） | `build:client --check`；两端时间格式单测 |
| B2-7 状态集合语义 | `launch.js:42`、`model.js:43`、`project-lifecycle.js:77`、`app.js:682`、`actions.js:280`、`views-team.js:873` | 定义 `RUN_STATES`/`ACTIVE_RUN_STATES`（含 pausing/resuming/partial）为唯一语义；补测试后替换 | 中高（行为边界） | 状态机单测（staged→…→stopped）；t172/t51 回归；`verify` |
| B2-8 测试补口 | 18 个未直测模块 | 优先直测 `project-lifecycle`、`agent-host`、`inbox/approvals`、`workflow/worktree`、`write-scheduler`；不引入新依赖 | 低 | 覆盖率清单 18→≤8；`verify` |

**Batch2 验收**：`verify` 4/4 + audit-bridge；baseline §2 全部锚点点击通过；导出/导入、项目/运行 JSON 字节级不变；单文件行数达标；无新增依赖。

## 5. Batch3（高风险，本轮不做，15–20 人日）

- **统一 UI 栈**：现在 iframe（prototype/public，13,795 行）与 React client（`ui/*`→`client.js`，2238 行）各一套成员卡/时间线/格式实现；二选一或抽共享 view-model，删除另一套。需产品确认视觉与交互归属。
- **拆 launch.js/store.js**：RunManager 1401 行拆 run-lifecycle/worktree/proof/blocked/gc；store 950 行拆 team/role/project 存储；引入显式状态机与迁移测试。
- **类型与依赖注入**：JS→JSDoc/TS 渐进；Host 服务注册表替代 `ctx.get` 散落；API 请求/响应 schema 生成。
- **仓库/打包边界**：Host/Client 分包、public 产物发布流程、证据目录不进运行时。以上涉及数据迁移与外部 API 稳定性，**必须单独立项**。

## 6. 明确不改（红线）

- Host 桥 **106 个方法**的命名/参数/错误码；`audit-bridge` 白名单。
- 数据格式：`team.json/run.json/project.json/roles/WORKFLOW.md`、`layoutVersion 2`、`runs/<key>/<runId>/` 布局；不写迁移。
- 路由：`#/projects*`、`#/teams*`、`#/chat*`、`#/roles*`、`#/data`、`#/activity`、`#/usage`、`#/demand` 的现有 URL 与重定向。
- 官方任务板 `team_task_*` 语义、成员/队长会话命名、审批/阻塞行为。
- 视觉与文案：除 B1-5 的 token 归一化外不改设计；不新增依赖/框架。

## 7. 验收与回滚

1. 每批提交前：`cd plugin && node scripts/verify.mjs`（4 项全 PASS）；`npm run check:client`。
2. 行为锚点：baseline §2 的 12 组页面/操作逐项点击；console error/exception=0。
3. 数据不变：改前导出 `data.export`，改后导入并对比 `sha256` 与 counts；`runs/<key>` 文件字节级 diff。
4. 视觉：1440/900 + light/dark 截图对照；B1-5 允许 token 归一化差异，其他像素差=0。
5. 回滚：每批独立 commit；失败即 revert 该批，不跨批混合。Batch1 不改变任何导出符号，可安全回滚。

## 8. 工作量与优先级

| 批次 | 内容 | 预估 | 前置 |
|---|---|---|---|
| Batch1 | 死代码/语言/时间/状态常量/CSS token/副本守卫/小测试 | **1–2 人日** | 无（可立即做） |
| Batch2 | app.js、views、index.js 拆分；单一前端源；统一轮询/格式化；状态语义；测试补口 | **6–10 人日** | Batch1 完成、baseline 锚点确认 |
| Batch3 | 统一 UI 栈、拆 launch/store、类型/DI、打包边界 | **15–20 人日** | 产品决策 + 独立设计与迁移方案 |

*建议顺序：B1-1/2/3/4/6（纯代码）→ B1-5/7（视觉+测试）→ B2-1/3/5（低耦合拆分）→ B2-2/4/6/7/8 → Batch3 另行立项。*

> **Batch1 Host/守卫进展（t212，0.10.41）**：B1-4（`lib/run-states.js` 统一 5 处，超集未动）、B1-6（`scripts/check-public-assets.mjs` 已接入 `verify`，5 项检查）、B1-7（`test/t210-helpers.test.mjs` 覆盖 run-states 与 check-public 逻辑）已完成；B1-1/2/3/5 属前端，留给 ui 批次。