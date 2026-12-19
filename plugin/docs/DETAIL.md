# 团队控制台（@local/dsh-team-console）· M2-b 持久化层 + M2-g 只读 Client

M2-a 交付了插件骨架（左栏入口 + 三行面板）；M2-b 把 **持久化层**接上：
原子写、revision CAS、单写者锁、quarantine、layoutVersion 自检、200 条审计窗口。
M2-g 阶段 1 把左栏面板从骨架换成控制台（只读）；阶段 2 接入团队/成员/审计/数据写操作；
数据经同一包 Host 的 `/api/team-console/api` 桥读取 `teamConsole.console.snapshot` /
`teams.list|get` / `projects.list` / `runs.list|get`，不复制业务逻辑、不写盘。

## Client（M2-g 阶段 2）

- 视图：**团队列表 / 概览 / 成员（含成员卡）/ 看板 / 沟通 / 时间线 / 群聊 / 设置审计**，
  带团队/成员写操作、数据入口与一句话建团队/修改。
- 已搬：团队新建 / 重命名 / 复制 / 归档 / 删除、成员新增 / 编辑 / 停用 / 删除、审计读取、
  数据导出/导入（merge/overwrite）、项目筛选、一句话建团队逐项编辑草案（builder.apply 原子落库）；
  列表、概览、成员表、看板空态 / 指标 / 条带 / DAG；沟通流（5 类筛选/搜索/未读）、
  成员卡（交付/失败/取消/进行中/进度/task chips/详情）、时间线（依赖层/事件折叠）、
  群聊（@/#//team 面板，真实 Host runs.sendMessage，@all 返回成功/失败名单）。
- 运行/角色/数据写操作已接 Host t51：团队物理删除（archive→remove）、角色 CRUD/副本/绑定、
  data export/import(merge/overwrite)/clearSample（含导入前团队冲突预览）；DAG 已支持拖拽平移、
  Ctrl+滚轮缩放/适应/收起、≤900px 依赖层列表与 hover 全文/「?」图例。仍缺：运行页完整
  selftest 生命周期点击验收、T2 LLM（按设计关闭）/访谈结构化落库、截图证据。
- 主题：只用 `--dsw-alias-*`；暗色由宿主主题切换。空库显示「还没有团队」；
  Host 服务或桥不可达显示具体错误与「重试」，不显示假数据。
- Client 源码在 `ui/format.js`、`ui/dag.js`、`ui/teams.js`、`ui/board.js`、`ui/collab.js`、`ui/panel.js`，
  `client.js` 由这些模块装配（当前为无构建的静态 bundle）。
- **数据桥**：`index.js` 的 `/api/team-console/api` 是唯一 Client→Host 桥（t65：Connection 只派发 `/api` 前缀的 exact Fetch 路由，path 必须自带前缀），POST + Connection 认证；不新增业务 Service 方法。

## 数据目录

`$TC = $DSH_HOME/data/team-console`（= `dshPath('data','team-console')`）。
覆盖顺序：`config.dataDir` → `TEAM_CONSOLE_DATA_DIR` 环境变量 → 默认值。

```text
$TC/
├─ layout.json                     # {schemaVersion:2, layoutVersion:2, producer, createdAt, updatedAt,
│                                  #  lastWriter, migrations[], incidents[]}   ← incidents 保留 200 条
├─ index.json                      # 团队索引（写穿透缓存 + revision CAS，可重建）
├─ owner.json                      # 单写者锁（ownerId/pid/startedAt/beatAt，心跳 30s 过期）
├─ teams/
│  └─ <teamId>/                    # t_ + 8 hex
│     ├─ team.json                 # 定义（members[] 内嵌；revision CAS；auditSummary）
│     ├─ audit.jsonl               # 审计，append-only，活跃窗口 200 条
│     ├─ audit.1.jsonl             # 轮转归档（只追加、永不删除；超窗时才有）
│     └─ learnings.jsonl           # 团队 learnings（append-only，M2-c 接写入）
├─ roles/                          # roles/<roleId>.json（M2-c 接服务，本层只建目录）
├─ projects/<projectKey>/          # 项目状态（M2-c）
├─ members/<memberId>/<projectKey>/ # 成员×项目（upsert 带 projectKey 时写 member.json）
├─ runs/<projectKey>/              # 运行记录（M2-c）
└─ quarantine/<ts>-<路径>.json     # 坏文件隔离区
```

## Host 服务（`teamConsole`）

| 方法 | 说明 |
|---|---|
| `console.snapshot()` | 首屏快照：`layoutVersion / readOnly / indexRevision / counts / teams[] / incidents(尾 5 条) / warnings` |
| `console.rebuildIndex()` | 扫描 `teams/*/team.json` 重建索引（文件为准：补缺、剔孤儿） |
| `teams.list()` | 索引列表（目录与索引条数不一致时自动重建） |
| `teams.get(id)` | 单个团队（含 `members[]` 全量、`revision`） |
| `teams.create(input)` | `{displayName, description?, goal?, tags?, members?, ext?}`；`actor` 可选 |
| `teams.update(id, patch, {expectedRevision})` | 改名/改描述/目标/标签 |
| `teams.archive(id, {expectedRevision})` | 归档（幂等） |
| `members.upsert({teamId, member, expectedRevision, projectKey?})` | 新增或整体替换成员；带 `projectKey` 时同时写 `members/<id>/<key>/member.json` |
| `members.remove({teamId, memberId, expectedRevision})` | 移除编制（保留 `members/<id>/` 历史） |
| `audit.append({teamId, entry, expectedRevision?})` | 只追加；超 200 条把最旧的整体移入 `audit.1.jsonl`。**会 bump 团队 revision**（`auditSummary` 在 `team.json` 内） |
| `audit.read(teamId, {limit, includeArchived})` | 读审计（归档 + 活跃，按写入顺序） |
| `health()` | 只读体检：`{ok, version, dataDir, layoutVersion, readOnly, warnings, initError}` |
| `roles.mirrorPreview()` | 只读镜像预览（清单 + sha256 对比，不写盘） |
| `runs.resume(projectKey, runId)` | 恢复：只唤醒有未收尾任务（官方板 owner）的成员 |
| `runs.stop(projectKey, runId)` | 停止：中断全部成员，Run → stopped |
| `runs.messages(projectKey, runId)` | 读 `messages.jsonl`（prompt / result / user-message） |
| `runs.events(projectKey, runId)` | 读 `events.jsonl`（状态迁移序列） |

错误码（`TcError.code`，`status` 只给 HTTP 语义）：

| code | status | 触发点 |
|---|---|---|
| `tc/validation` | 400 | 入参/契约不合法（含 import 版本/校验和/schema、builder 成员字段） |
| `tc/not-found` | 404 | 团队/成员/角色/运行不存在 |
| `tc/conflict` | 409 | revision CAS 撞车（`details.currentRevision`） |
| `tc/read-only` | 409 | 写锁不在本进程（只读模式） |
| `tc/lock-busy` | 409 | 抢锁时锁被其他进程持有（`owner.json` 存活）；当前实现降级为 `tc/read-only` + `layout.incidents{kind:'read-only'}`，此码为兼容/诊断保留 |
| `tc/layout-version` | 409 | `layoutVersion` 不匹配（拒绝写入，不自动迁移） |
| `tc/not-archived` | 409 | `teams.remove` 时团队未归档 |
| `tc/role-read-only` | 409 | 试图删除/原地改镜像角色 |
| `tc/role-in-use` | 409 | 删除仍被成员引用的角色（`details.members[]`） |
| `tc/role-not-found` | 404 | `builder.apply` 指定角色不存在（`details.known`） |
| `tc/role-disabled` | 409 | 角色 `enabled !== true` 时被派给成员 |
| `tc/tool-not-allowed` | 400 | 成员 tools 超出角色白名单（`details.outside/allowed`） |
| `tc/reserved-name` | 400 | 成员名是保留名（user/system/captain…） |
| `tc/project-leak` | 400 | `promptAppend` 含项目文本（`details.leak`） |
| `tc/no-session` | 404 | `runs.sendMessage` 目标会话不存在/未激活/已结束 |
| `tc/audit-archive-failed` | 500 | `teams.remove` 归档审计失败（已中止删除） |
| `tc/import-failed` | 500 | `data.import` 写入失败（已整体回滚，`details.rollbackErrors`） |
| `tc/build-failed` | 500 | `builder.apply` 写入阶段意外失败（未落库） |
| `tc/corrupt` | 422 | 持久化文件解析/形状不合法 |
| `tc/too-large` | 413 | 单条/文件超出上限 |
| `tc/internal` | 500 | 其它内部错误（原子写重命名等） |

## Host 方法总表（roles / data / runs / builder / inbox / approvals / usage / gates 补充）

### t133 S4-G6/G12（Run Goal / 记忆治理）

| 方法 | 说明 |
|---|---|
| `runs.setGoal({runId, goal})` / `runs.getGoal({runId})` | 存 `runs/<k>/<runId>/goal.json`；验收项 `pending|passed|failed`，整体状态由验收项推导；`setGoal` 按 id 合并（逐条勾选，未提及项保留）；`getGoal` 不存在 `tc/not-found`；`run.json` 存轻量快照 + `run.goal` 事件；`runs.launch({includeGoal:true})` 首轮提示词带 goal 摘要 |
| `memory.list/delete/export/audit` | scope `team/member/project` 读 `learnings.jsonl` / `members/<mid>/<k>/memory.jsonl`；`delete` 只删指定行（先 `.bak` 再原子重写，路径白名单，**绝不删团队/角色/运行**），并写 `$TC/memory-audit.jsonl` 删除审计；`export` 返回 Markdown |
### t124 成员页后端（upsert 扩展 / get 聚合）

| 方法 | 说明 |
|---|---|
| `members.upsert` 扩展字段 | `displayName`（改名，团队内唯一）、`enabled`、`skills[]`、`fallbacks[]`、`limits{maxTurns,maxTokens,timeoutMs}`、`notes`（≤4000）；全部可选、校验失败 `tc/validation` |
| `members.get({teamId,memberId})` | 聚合：member（含契约 model/tools/writeScopes/skills/fallbacks/limits/notes）+ role 默认 + memory（团队/成员 learnings 行数、审计条数）+ 最近 5 条 audit + lastRun{sessionId,state}；未知成员 `tc/not-found`，不新增存储 |
### t115 S3 后端（成员换角色 / 模板库 / CSV / 上下文）

| 方法 | 说明 |
|---|---|
| `members.setRole({teamId,memberId,roleId,expectedRevision?})` | 更新 roleId/roleName + 按新角色重解析 tools/skills；`ext.roleHistory` 追加；**不触碰任何 run.json**（历史 roleSnapshot 不变）；角色须存在且 enabled |
| `templates.list/save/apply/delete` | `$TC/templates/<id>.json` 存团队定义快照（不含 run/audit）；apply 走 `store.create` 并留 `ext.templateId` 溯源 |
| `data.exportCsv({kind,projectKey?})` | 固定表头 CSV（teams/members/runs/audit），RFC4180 转义、ISO 时间、空数据给表头、UTF-8 BOM |
| `context.summary({teamId,projectKey?})` | projectRoot/projectHint/injectedSections/memory/leaks；systemPrompt 注入读不到 → `injectedSectionsUnknown:true` + reason，不编造 |
### t104 P0 后端（收件箱 / 审批卡 / 用量预算 / 质量闸）

| 方法 | 说明 |
|---|---|
| `inbox.list/ack/markAll` | 收件箱：`runs/<k>/<runId>/inbox.json`，来源 member.result/member.error/run.paused/run.stopped，**500 条轮转**；`ack` 未知 id → `tc/not-found` |
| `approvals.list/answer/reject` | messages 的 `kind:'question'` + 官方任务板 pending；接不到 → `unsupported:true`+`reason`（不伪造）；`approvalPolicy:'never'` 的成员无法回问（需 answerer 接管） |
| `usage.summary` / `budget.get/set` | 用量 derived（`result.usage`，缺失 → `available:false` 不估算）；成本默认 N/A，`settings/pricing.json` 配置后才 `configured:true`；预算超限只 `alert:true` 不阻断 |
| `tasks.gate` | 质量闸：任务板可取则给 verdict/findings；取不到 → `unknown:true` 按未配置闸处理 |

| 方法 | 说明 |
|---|---|
| `roles.list()` / `roles.get(id)` | 镜像角色带 `readOnly:true`、用户角色 `source:'user'` |
| `roles.create(input)` | 只写 store，`source:'user'`、`revision 1` |
| `roles.update(id, patch)` | 用户角色原地 +1；镜像角色复制为 `<id>-copy`（本体不动） |
| `roles.delete(id)` | 镜像 → `tc/role-read-only`；被引用 → `tc/role-in-use` |
| `roles.duplicate(id)` / `roles.bind({teamId,memberId,roleId})` | 新 id 复制；换角色（连带 `roleName`，走团队 CAS + 审计） |
| `data.export()` / `data.import({payload,mode})` / `data.clearSample()` | 版本+sha256 导出；merge/overwrite 导入（失败整体回滚）；只清 `ext.sample` |
| `runs.launch({teamId,projectRoot?,projectKey?,goal?})` | 只建 `staged`（第二道闸第一道） |
| `runs.approve(projectKey,runId,{agent?})` | 真激活（非阻塞，约 300 ms 返回 sessionId） |
| `runs.pause/resume/stop` | 中断全部 / 只唤醒有未收尾任务者 / 停止 |
| `runs.get/list/readEvents/readMessages` | 运行快照、索引、事件流、消息流 |
| `runs.sendMessage({runId,projectKey,text,to?})` | 真实投递（队长 / 成员 / `@all` 逐个），失败落盘 |
| `runs.delete(projectKey,runId)` | 先摘索引再删目录（running 需先 stop） |
| `builder.apply({draft})` | 原子建团队 + 成员（先校验后写） |
| `GET /api/team-console/ui/*` | **静态 UI 路由**（t78）：`plugin/public/`（`prototype/` 原样）经 `ctx.webServer.register({kind:'prefix', auth:'anonymous'})` 服务；`cache-control: no-store`、MIME 白名单、`..`/符号链接穿越防护、仅 GET/HEAD。`anonymous` 的依据是 iframe 子资源（script/link）拿不到 Bearer，与 DSH 静态前端同口径；**数据仍走 `/api/team-console/api`（未认证 401）** |

<!-- 说明：`layout.json.producer` 是「创建者版本」（写入时固定，不随升级重写）；
     `owner.json.producer` 是「当前写者版本」，每次激活抢锁时刷新。两者都**不是**陈旧值。 -->

## 并发协议

1. **原子写**（`lib/fsx.js` `atomicWriteText`）：同目录 `.<file>.<pid>.<ts>.tmp` →
   写入 → `fsync`（数据）→ `rename` 覆盖 → 尽力 `fsync` 目录。Windows 的
   `EPERM/EBUSY/EACCES/EEXIST/ENOENT` 重试 **3 次**（10/20ms 退避），失败清 tmp 再抛。
2. **进程内**：per-team 串行队列（`#serial`）+ 全局索引队列（`#updateIndex`，CAS 重试 5 次）。
3. **跨调用**：写请求带 `expectedRevision`，不匹配 → `tc/conflict`（409），不落盘。
4. **跨进程**：`owner.json` 独占创建；已存在时按「心跳 > 30s 或 pid 已消失」判陈旧并夺锁；
   抢不到 → **只读模式**（写抛 `tc/read-only`），并在 `layout.incidents[]` 记 `read-only`。
   写操作会刷新心跳；插件卸载释放锁（不会误删别人的锁）。
5. **失败语义**：先追加审计 → 再写 `team.json`（revision+1）→ 再写穿透索引。
   审计写失败则定义不写；索引写失败时团队文件仍然有效，下次 `list()` 会检测
   「目录数 ≠ 索引条数」并重建。

## 校验与恢复

- **坏 JSON**：解析失败 → 文件移入 `quarantine/<ts>-<路径>.json`（保留原字节）→
  `layout.json.incidents[]` 追加 `{at, kind:'corrupt-json', file, detail, quarantinedTo}` →
  该条目从索引剔除，其余团队照常列出。
- **只读模式**：不移动任何文件（避免与锁持有者抢写），只在内存 `incidents` + `warnings` 记录。
- **索引**：缺失即首次写穿透生成；损坏则隔离后重建。
- **启动自检**：目录缺失则建（含 `teams/roles/projects/members/runs/quarantine`）；
  `layoutVersion != 2` → **拒绝写入**并提示人工迁移（不自动迁移）；
  上次崩溃残留的 `*.tmp` 只清点上报（`tmpLeftovers`），不参与读取、不自动删。
- **审计窗口**：活跃文件 > 200 条时，最旧的 N 条整体追加到 `audit.1.jsonl`，
  活跃文件重写为最近 200 条（唯一的重写且只移动不删除）。

## 测试

```powershell
cd D:\Projects\_planning\team-console\plugin
npm test                       # 等价于 node --test <10 个测试文件>：57/57
node scripts/check.mjs         # 15 项静态自检（清单/槽位/版本/locale/图标/持久化不变量）
```

覆盖（10 个测试文件）：初始化目录树 · 创建-更新-归档-删除（含审计归档） · CAS 冲突(409) ·
成员增删与成员×项目目录 · 索引重建 · **100 并发创建** · 审计 200 窗口与轮转 · 坏 JSON 隔离 +
incidents · 半写 tmp 被忽略 · layoutVersion 不匹配只读 · 写锁占用只读 · 角色镜像幂等 ·
角色 CRUD（镜像复制 / in-use 拒绝 / duplicate / bind） · 多项目分区（A/B 并发索引互不覆盖、
删除隔离、团队计数、跨项目 derived） · v1→v2 迁移（幂等 + 回滚） · 拉起状态机（staged→approve→
running→pause→resume→stop，含失败不假 running） · 官方任务板工具注入与 waitForLiveParent ·
runs.sendMessage（队长/成员/@all、失败落盘） · builder.apply（原子性 + 保留名/tools/project-leak 拒绝） ·
首轮 prompt 完整性（无 `\t`/`\team_` 损坏） · 版本/测试脚本一致性守卫。

## 角色只读镜像（M2-c）

**定位：只读镜像，不是迁移。** 源 `$DSH_HOME/agent-roles/roles.json` 仍是唯一真源，
`@delthin/dsh-agent-roles` 继续负责 `spawn_role`（**不要停用它**）。本插件只把 8 个角色
**复制**进 store，供「团队控制台」将来的角色页读取与对比；镜像文件带
`mirror.readOnly = true`，任何写路径都不会回写源文件。

```powershell
cd D:\Projects\_planning\team-console\plugin
node scripts/mirror-roles.mjs                 # ① dry-run：清单 + sha256 对比，不写盘
node scripts/mirror-roles.mjs --apply         # ② 人工确认后落盘
node scripts/mirror-roles.mjs --json          # 机器可读（测试/CI 用）
#   --source <roles.json>   --data-dir <store 根>
```

落盘位置：`$TC/roles/<roleId>.json`、`$TC/roles/index.json`；
变更时追加 `$TC/roles/<roleId>.history.jsonl`（旧 revision + 旧 prompt 全文 + 旧 sha + 时间 + 来源 sha）。

### 镜像字段

| 字段 | 来源 | 说明 |
|---|---|---|
| `schemaVersion` / `id` / `revision` / `createdAt` / `updatedAt` | 生成 | `schemaVersion:1`；`id` 不可变；`revision` 每次内容变更 +1 |
| 
ame` / `roleName` | `roles.json.roles[].name` | 两者相同；`roleName` 是分发名（`spawn_role`），创建后不可改 |
| `displayName` / `description` | 同名字段 | `displayName` trim 后写入 |
| `prompt` | 同名字段 | **逐字节保留**（不 trim、不换行归一） |
| `promptSha256` | 计算 | `sha256(UTF-8(prompt))`，幂等比较的第一依据 |
| `provider` / `model` / `reasoningEffort` / `fast` / `fallbacks` | 同名字段 | 原样镜像；不做模型可用性校验（M2 不接 llm 服务） |
| `tools` / `skills` / `enabled` | 同名字段 | **原样保留**：本阶段不做 §7.4.2 的工具名映射（那属于「切真源」动作） |
| `legacy` | 生成 | `{source:'agent-roles', sourcePath, sourceRevision, sourceSha256, migratedAt, tools}` |
| `mirror` | 生成 | `{readOnly:true, source, sourceRevision, sourceSha256, syncedAt}` |

### 幂等与变更

- 比较 12 个镜像字段的规范签名 + `prompt` 全等 + `promptSha256`：全等 → `skip`，
  **不写文件、不 bump revision、不写 history、不 bump `roles/index.json`**。
- 任一字段变 → 写 `revision+1`（`createdAt` 保留），旧版本先入 history。
- 源 `roles.json` 的 `revision` 变化但角色内容没变（例如别人只改了别的角色）→ 仍然 skip。
- 只读保证：镜像不写 `agent-roles/`；`--apply` 之后自动复算一次，若仍有差异则退出码 1。

### 何时可以停用 `@delthin/dsh-agent-roles`（切换真源的前置条件）

**M2 阶段不停用。** 满足下列**全部**条件后，才可提交一次「切换真源」的独立评审：

1. 自研派发可用：本插件能自己对每个角色下发成员会话（`subagents.startActivation` +
   角色提示词 / 工具白名单 / 模型路由），且 `spawn_role` 的所有使用点都有替代路径；
2. 镜像与源**零漂移**：连续 N 天 `mirror-roles.mjs` 都是「全部 skip」，且
   `roles/index.json` 的 `promptSha256` 与源一致（可用 `--json` 挂巡检）；
3. 回滚方案就绪：把 `@delthin/dsh-agent-roles` 行改回 `disabled:false` 后，
   其 `roles.json` / `runs.json` 原样可用（本插件从未修改它们）；
4. 角色页的写入路径已实现**且**写的是 store 而不是 `roles.json`（写源会造成双写冲突）；
5. 用户明确同意「团队/角色定义改由本插件持有」，并已知 `agent-roles` 的 6 条历史
   `runs.json` 不会迁入（02 §11 待定项）。

在此之前：**roles.json 是唯一真源，本插件只读镜像。**

## 真拉起（M2-d）

**任务板只认官方 `agentTeams`（`team_task_*`）**：本插件不建板、不写 team/task 事件，
只读/建/派官方任务；没有第二块板。

### 实测 API（DSH 0.3.0-rc.1，`cordis_inspect` 2026-12-14）

```js
// 1) 起成员：会话 id 由调用方预留，才能在 agent/created 里按 id 注入角色
subagents.startActivation({
  provider,                    // 探测：spawn → in-process → fork → subagent-spawn
  label: `tc:${runId}:${成员名}`,
  childId,                     // 预留的 SessionId（randomUUID）
  prompt: [{ type: 'text', text }],
  parent,                      // agents.list() 里 depth 0 的根会话
  signal,                      // AbortController.signal
  delivery: 'parent',
  agentOptions: { provider, model, reasoningEffort },  // 角色镜像路由
}) // → { childId, name, messageId?, result: Promise<SubagentResult>, dispose() }

// 2) 角色注入（0.3.0 起 `persona/toolFilter` 不被 startActivation 接受）：
ctx.on('agent/created', ({ agent }) => {
  agent.ctx.systemPrompt.section({ name, order, text })   // 角色提示词段 + 项目上下文段
  agent.ctx.tools.restrict({ allow, deny })               // Tier-A 白名单 + 团队四件套
  agent.ctx.tools.guard(exec => string | { reason } | undefined)
})

// 3) 暂停 / 唤醒 / 深度
subagents.interrupt(childId, { kind: 'ancestor', agent: parent })
subagents.sendMessage(parent, childId, [{ type: 'text', text }], { signal })
subagents.resolveMaxDepth()
```

**两个实测坑（原样记录）**：

1. `startActivation({ maxDepth: 0 })` → `subagent depth 1 exceeds maxDepth 0`：
   `maxDepth` 限制的是**本次创建**的绝对深度，不能拿它当「禁止成员再委派」；深度交给宿主
   `subagent.maxDepth`（默认 1）。
2. `tools.restrict({ deny: ['run_code'] })` → `tools.restrict() cannot name reserved PTC
   program entry "run_code"; restrict the tools programs call instead`：保留名不能出现在
   allow/deny 里。

### 官方任务板的两处行为差异（t50 实测，勿踩）

1. `team_task_list(unowned=true)` **过滤不可靠**：同一时刻全量显示无主、`unowned=true` 却返回 0 条；
   插件内部一律**全量拉取 + 本地按 owner 过滤**，成员提示词也这么写。
2. `team_task_update(complete)` **不持久化 note/description**：要留验收备注必须再补一次 `action=edit`，
   会多消耗一个 revision；`agent-host.completeTaskWithNote()` 封装成两步并返回 revision 链。

### 状态机（与 06 一致）

```text
launch  ──▶ staged ──approve──▶ running ──pause──▶ paused ──resume──▶ running ──stop──▶ stopped
                                  └──────────── approve 失败 ──▶ failed（已起会话被中断，绝不 running）
```

- `launch` 只写 `runs/<projectKey>/<runId>/run.json`（`state: staged`，成员 `sessionId: null`）。
- `approve` 才真正 `startActivation`；任一成员失败 → 中断已起会话、`state: failed`、
  `error.message` 存原文，服务抛 `tc/launch-failed`（**不会出现没起会话却 running**）。
- `pause` 逐个 `interrupt`，成员 `status: paused`；`resume` 只对官方板上
  「owner=该成员且 status∈{pending,in_progress}」的任务数 > 0 的成员 `sendMessage` 唤醒。
- `stop` 中断全部成员，会话保留（可事后查日志）。

### 记录

```text
runs/<projectKey>/<runId>/
├─ run.json       # state/revision/parentSessionId/时间戳 + members[{memberId,roleId,displayName,
│                 #  sessionId,status,startedAt,messageId,model,tools,error}]
├─ events.jsonl   # run.staged / member.started / run.running / member.result / run.error /
│                 #  member.interrupted / run.paused / member.resumed / run.resumed / run.stopped
└─ messages.jsonl # from(memberId) / kind(prompt|result) / content / stopReason
```

### 验收自检（默认关闭）

两种触发方式（激活时读一次）：

```powershell
# A) 标记文件（推荐，不改 profile 配置；跑完自动删除）
'{"mode":"launch-2"}' | Set-Content "$env:DSH_HOME\data\team-console\selftest\request.json" -NoNewline
# B) 插件行 config: { selfTest: 'launch-2' }
```

自检流程：建 2 人团队（architect + qa-engineer）→ `launch`(staged) → `approve`(真起两个
subagent) → 官方板派 1 个任务 → `pause` → `resume` → 等成员消息 → `stop`，结果写
`$TC/selftest/last-run.json`（步骤级 ok/错误原文/sessionId）。

## 多项目分区（M2-e）

- **键**：`projectKey = 'ws1_' + sha256(归一化路径).slice(0,12)`（
ormalizeProjectRoot`：绝对化 →
  `/` 分隔 → 去尾斜杠 → Windows 小写）。写路径按 `projectRoot` 自动派生；也接受显式 `projectKey`。
- **目录**：`runs/<projectKey>/index.json`（该项目唯一运行索引，只 CAS 本文件）、
  `runs/<k>/<runId>/{run.json,events.jsonl,messages.jsonl}`、
  `projects/<k>/{project.json,context.json}`（context 只读快照，真源在项目仓）、
  `members/<memberId>/<k>/memory.jsonl`。
- **团队级只放计数**：`console.teamCounts()` → `{projects, runs, active, lastRunAt}`；
  **token / 耗时 / 任务数不跨项目求和**。跨项目 `console.crossProject()` 是显式只读聚合，
  返回 `derived: true`，只有计数。
- **并发**：`updateRunsIndex` 进程内按 projectKey 串行 + 「写前重读校验 revision」重试 6 次；
  两个项目同时建 run 时各写各的索引，互不覆盖（35 例测试含并发用例）。
- **自愈**：`index.json` 缺失时 `readRunsIndex` 扫描 `runs/<k>/*/run.json`（只读），
  下一次状态迁移写穿透补齐。
- **删除隔离**：`runs.delete(projectKey, runId)` 先摘索引再删目录；running 必须先 stop。
- **写序（t70）**：同一 run 的写操作走 `#mutate`（per-run 串行 + 读盘最新 + revision+1）；`#save` 带 CAS，
  磁盘 revision 更大时**放弃写入**——曾因 approve 的异步结果回写把过期内存副本整份覆盖，
  导致「events 有 run.paused、run.json 却回到 running」。
- **projectKey 回填**：`pause/resume/stop/delete/readEvents/readMessages` 以 runId 定位；UI 传错项目也能工作，
  并回填 `run.projectKey`（不失败）。
- **迁移 v1→v2**：`scripts/migrate-layout-v1-v2.mjs`（默认 dry-run，`--apply` 复制+改名，
  **v1 文件原地保留**，写 `backups/migrate-<ts>-manifest.json`；`--rollback <manifest>`
  删除本次新建的 v2 文件并恢复 layout 备份；重复 `--apply` 全 skip）。

### 首轮 refusal 的定位（t34，未闭环）

现象：成员首轮 `stopReason=refusal`、0 字。证据：
- `refusal` 是宿主对 `TurnEndReason 'blocked'` 的映射（`dsh-subagent/index.js:217`）；
- 子会话日志**只有 `session` 头事件**，没有 `turn/start` / 消息 / error；
- 6 个受控变体（空白 / 仅 section / 仅 restrict / 全量 / preset=父 / preset=standard）
  全部在 244–650 ms 内 refusal → 与我们的注入、preset、provider、prompt 都无关；
- 补 `agents.withInitiator(parent, …)` 后仍 refusal。

结论（t37 修正）：真正原因是**父会话已归档**——宿主 `archived-session-gate` 拦掉该激活并映射成 refusal；`pickParent` 已改为只选未归档根会话，选不到抛 `tc/no-live-parent`。
可选修法：①把激活放进一个**在回合内执行**的 Host 工具；②在 `dsh-agent-loop` 里定位
`turn/end{reason:'blocked'}` 的触发条件。诊断入口：`{"mode":"diag-1"}` → `$TC/selftest/diag.json`。

## 回合内 Host 工具（t35，M2-d 路径①）

`@local/dsh-team-console` 注册三个工具，由 agent 在**自己的回合内**调用（`exec.agent` 即
initiator，避开「回合外插件调用被宿主 block」）：

| 工具 | 用途 | 关键点 |
|---|---|---|
| `team_console_launch` | 建 staged Run | 不激活任何成员；返回 `runId/projectKey/members/next` |
| `team_console_approve` | 真正激活（**非阻塞**，~300 ms 返回） | `runs.approve` 后立即返回 `sessionId`；结果用 `team_console_status` 轮询。**发起方会话必须保持存活**，否则成员会被宿主中止（父会话归档 = archived-session-gate） |
| `team_console_status` | 只读查询 | 状态、成员 sessionId、最近 result 摘要 |

父代理取 `subagents.rootOf(caller)`（根会话，depth 0），子代理落在深度 1。
**已知限制**：agent-teams 拉起的成员会话带固定工具白名单，看不到这三个工具；
验证/使用须由**根会话（队长）**调用（见 03 §17.3）。

## Host 补口（t51）：teams.remove / roles CRUD / data

| 方法 | 说明 |
|---|---|
| `teams.remove(teamId, {expectedRevision})` | 仅已归档可物理删；删除前把 `audit.jsonl`/`audit.1.jsonl` 复制到 `archive/teams/<id>/`（失败则中止删除，`tc/audit-archive-failed`）；写审计 + `layout.incidents.team-removed{auditArchive}`；未归档 → `tc/not-archived` |
| `roles.list/get/create/update/delete/duplicate/bind` | 只写 store `roles/<id>.json`；镜像角色只读，编辑自动复制成 `<id>-copy`(source:user)；被引用删除 → `tc/role-in-use` |
| `data.export/import/clearSample` | 导出含 `schemaVersion`+`sha256`；导入 merge/overwrite，校验版本+校验和+schema，失败整体回滚（`tc/import-failed`）；clearSample 只清 `ext.sample` |

桥 `/api/team-console/api` 已加入上述方法白名单；认证/同源校验仍由 Connection 层负责（未新增鉴权实现）。

| `runs.sendMessage({runId,projectKey,text,to?})` | 真实投递：默认投队长根会话（followup→inject→send→subagents 自投），`to=memberId` 走 `subagents.sendMessage`，`@all` 逐个投递返回 `{delivered,failed}`；每次投递写 `messages.jsonl`（失败落错误原文）；会话不存在 → `tc/no-session` |
| `builder.apply({draft})` | 对话式建团队：先校验后写（角色存在且 enabled / tools ⊆ 角色 / 保留名 / project-leak），任一成员非法整体不落库；返回 `{teamId,members[{memberId,name,roleId}],revision}` |

## 已知限制

| # | 限制 | 影响 / 下一步 |
|---|---|---|
| 1 | Client 已接团队/成员/角色/数据写操作、运行控制、群聊真实投递、builder.apply、审计/项目筛选 | `/api/team-console/api` 桥；仍待运行 selftest 生命周期点击验收与 T2（按设计关闭，见 03 §20.12） |
| 2 | `roles/`、`projects/`、`runs/` 只建目录 | 角色/项目/运行态服务是 M2-c 范围 |
| 3 | `audit.append` 会 bump 团队 revision | 因为 `auditSummary` 在 `team.json`；高频审计时 UI 需重新取 revision（实测每次约 30 ms，fsync 主导） |
| 4 | 索引写失败不做自动重试队列 | 团队文件仍有效，`list()` 用「目录数 ≠ 条数」自愈；后续可加 dirty 标记 |
| 5 | 未声明 `Config`（schemastery 在 link 试装下解析不到） | `dataDir` 用 config/环境变量覆盖；正式分发时补 `engines.dsh` + Config |
| 6 | 单文件体积/条数上限只做审计 200 条 | learnings 1000 行、run 500 条等上限随对应服务实现 |
| 7 | 卸载插件不清理 `$TC` | 数据目录是用户资产；需要时手动删（见下方回滚） |

## 安装 / 回滚

```powershell
# 安装（本地 link）
#   plugin_manager action=install_bundle target=link:D:\Projects\_planning\team-console\plugin
# 卸载插件（数据目录保留）
#   plugin_manager action=remove_bundle target=@local/dsh-team-console
#   [System.IO.Directory]::Delete("$env:DSH_PROFILE_DIR\node_modules\@local\dsh-team-console", $false)
# 清空数据（确认不要了再执行）
#   Remove-Item -Recurse -Force "$env:DSH_HOME\data\team-console"
```
