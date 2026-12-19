# 16 · M2-f 文档回写报告（02 / 06 / 07 收敛 + 校验）

> 任务：`t30`（arch）· 只改 `_planning/team-console/` 下 `02-data-model.md`、`06-monitor-spec.md`、`07-collab-spec.md` 与 `03-prototype-notes.md`（追加回写记录）；**未改 `prototype/`、任何插件、profile 或 11 文档**
> 依据：`11-multi-project-model.md §6`（W1–W12）＋ `10-multi-project-requirements.md`（t16 R1–R18）＋ 队长裁决（项目文本不进 `promptAppend`、频道按 Run、用量按 Run 分账、项目事实禁入 memory、`Team.audit[]` 200 条）
> 时间：2026-12-14 · 本报告是 M2 开工前的收口物之一

---

## 0. 结论

- **12 条清单（W1–W12）＋ 2 项配套（W0 示例反例、W13 03 回写记录）全部处理完**：**11 项 P0 已改、2 项 P1 的文档部分已改**（W9 成员卡记忆入口、W8 的 `chat.scope` 标注；对应原型实现仍留 P1）。
- 另顺带收敛 4 处相邻漂移（不改范围，仅同一段内）：`02 §9.2` 新增 `tc/project-leak` / `tc/audit-immutable` 两条校验；`02 §10.2` `snapshot.workspace → project`；`02 §10.3` `runs.launch(teamId, projectRoot)`；`02 §5.4` 增审计/learnings 上限。
- **补记（队长 2026-12-14 裁决）**：`tc/project-leak` 范围落为两档 + 开关，已写入 `02 §9.5`（拒绝：绝对路径/已注册项目根及子路径/密钥；告警：项目名；不拦：泛指目录片段；`leakPolicy{denyAbsPath,denyRegisteredRoot,warnProjectName}` 默认全开）。UI 侧 P1 改法见 `17-ui-p1-checklist.md`（8 行、三列）。
- **一致性校验 8 组全绿**：旧频道写法、旧求和公式、`promptAppend` 里的项目字面量、`runs/<ws>` 路径均为 0 命中；保留的 `workspaceKey/workspaceHint` 命中全部落在「兼容别名/迁移映射」行（已逐行列明）。
- 未做项集中在 P1（§5）：02 的真源矩阵 4 行、方法表 4 个方法、§11 待定项；06/07 的跨项目只读视图；原型的项目改名与记忆入口。

---

## 1. 范围与方法

| 项 | 内容 |
|---|---|
| 只读对象 | `11`、`10`、`01`、`04/05/07/08/09` 评审记录、`prototype/`（未改） |
| 可写对象 | `02-data-model.md`、`06-monitor-spec.md`、`07-collab-spec.md`、`03-prototype-notes.md`（仅追加 `t30` 小节） |
| 方法 | 逐条按 11 的 W 表定位章节 → 用 `apply_patch` + 小范围 `edit` 修改 → 每文件改完整段 grep 自检 → 最后统一跑 §4 的 8 组校验 |
| 文件规模变化 | `02` 704→757 行；`06` 478→484 行；`07` 408→415 行；`03` 714→728 行（追加 14 行） |
| 行号口径 | 下表行号为 **t30 本轮编辑后**的行号；后续追加小节（`02 §9.5`、t33 的 §4.2 扩写）会让之后行号漂移，引用时请**以章节号定位**（如 §10.2/§10.3），不要依赖本表行号 |

---

## 2. 可勾选表（给用户过目；状态为本轮结果）

图例：P0 = M2 前必须改；P1 = 可随 M2 一起做。`[x]` = 本轮已完成。

| # | 文件 | 章节 | 改法 | 验收（grep / 字段） | 优先级 | 状态 |
|---|---|---|---|---|---|---|
| W0 | 02 | §8.1 示例 | 删掉 `promptAppend` 里的项目专有文本，改为中性「遵守启动时注入的项目上下文约定」；`workspaceHint` → `projectHint: null` | `promptAppend.{0,120}(_planning/\|D:\\\|team-console)` = 0；示例不再出现项目路径 | P0 | [x] |
| W1 | 06 | §1.1 | `workspaceKey/workspacePath` → `projectKey/projectRoot`；新增 `taskSeq`、`context{files,digest,truncated}` | 06 中 `projectKey` ≥1；`taskSeq`、`context` 行存在 | P0 | [x] |
| W2 | 06 | §2.2 | 明确「任何 token/耗时/进度不得相加」；补「跨项目只给计数」「跨项目视图黄条且只读」 | `团队用量 = Σ` = 0；§2.2 出现「不得相加」「只给计数」 | P0 | [x] |
| W3 | 06 | §5.1/§5.2 | 筛选轴「工作区」→「项目（projectKey）」；徽章/断言改为按 `projectKey` 重述 | 06 §5 出现「其他项目」；断言 1–2 使用 `projectKey` | P0 | [x] |
| W4 | 06 | §6.2 | 追加 12/13 两条回写（t30 的键改名与计数规则） | §6.2 行数 ≥13 | P0 | [x] |
| W5 | 07 | §5.1 | `team:<teamId>` → `run:<runId>`；团队聚合 = 显式只读视图（黄条+禁输入） | `team:<teamId>` = 0；`run:<runId>` ≥2 | P0 | [x] |
| W6 | 07 | §6.1 C2/C3 | 消息落 `runs/<projectKey>/<runId>/messages.jsonl`；聚合只在派生视图，不合并写 | `runs/<workspaceKey>` = 0；C2/C3 含 `runId` 分区 | P0 | [x] |
| W7 | 07 | §2.4/§5.5 | 「团队用量」→「Run 用量」；团队/项目级只给计数；用量卡同步 | `团队用量` 正向公式 = 0；§2.4 有「团队/项目级只给计数」行 | P0 | [x] |
| W8 | 07 | §8 | 增 `chat.scope`（run/project 切换）、黄条、禁输入；补两条验收点 | `chat.scope` ≥1；§8 含黄条/禁输入 | P0 | [x]（文档） |
| W9 | 07 | §3.1 | 成员卡增「记忆」行（该成员×本项目 accepted 条数，0→`—`） | §3.1 表含「记忆」行 | P1 | [x]（文档） |
| W10 | 02 | §3.1/§4.5 | Team 增 `auditSummary{count,lastId,lastAt,window}`；新增 §4.5 团队变更审计（字段/200 条/轮转/只追加） | `auditSummary` ≥2；`audit.jsonl` ≥1；`tc/audit-immutable` ≥1 | P0 | [x] |
| W11 | 02 | §4 | 布局树改为 layoutVersion 2：`teams/<id>/`、`projects/<k>/`、`members/<mid>/<k>/`、`runs/<k>/<runId>/`；manifest 增 `layoutVersion` | 树含 `teams/<teamId>/team.json`、`runs/<projectKey>/<runId>/run.json`；`runs/<ws>` = 0 | P0 | [x] |
| W12 | 02 | §3.1/§6 | `workspaceHint→projectHint`、`workspaceKey→projectKey`、`workspaces.json→projects/index.json`；新增 §4.6 兼容别名（仅一版） | `projectKey` ≥20；`workspaceKey` 仅出现在兼容行 | P0 | [x] |
| W13 | 03 | 文末 | 追加 `t30` 回写记录（7 条原型差异，标明「先这样/未实现」） | `03` 含 `t30` 小节 | P0 | [x] |

---

## 3. 逐条 diff 摘要

### 3.1 `02-data-model.md`

| 位置（改后行号） | 改动 |
|---|---|
| L17/L19（头部表） | 「一团队一文件…`runs/<workspaceKey>/<runId>.json`」→「一团队一目录…`runs/<projectKey>/<runId>/run.json`（layoutVersion 2）」；「零 workspace 字段」→「零项目字段」 |
| L71/L74（§2 图） | `workspaceKey` → `projectKey`；「按工作区隔离」→「按项目隔离」；一句话规则同步 |
| L97 | `defaults.workspaceHint` → `defaults.projectHint`，保留一行「旧字段名只做兼容读（§4.6）」 |
| L106 | 新增 `auditSummary` 行（窗口 200） |
| L163–200（§4 树） | 旧扁平树（`teams/<id>.json`、`workspaces.json`、`runs/<k>/<id>.json`）整块替换为 v2 树（teams 目录 + audit/learnings/shared-rules、projects/、members/、runs 目录 + messages/events/metrics），并加一行指向 `11 §5` 的迁移说明 |
| L206（§4.1） | 索引规则改为「写穿透缓存 + CAS，可重建，文件为真源」 |
| L218–219（§4.2） | manifest 增 `schemaVersion:2`、`layoutVersion:2`，补「读兼容 1/2，写永远 2」 |
| L228–266（§4.3） | Run 路径改 `runs/<projectKey>/<runId>/run.json`；字段 `workspaceKey/workspacePath` → `projectKey/projectRoot`；新增 `taskSeq`、`context{files,digest,truncated}` 示例；备注索引改为 `runs/<k>/index.json` |
| L268（§4.4） | 原标题改为「请求详情 `audit`（成员级）」，加一句与团队变更审计的区分 |
| L278–289（新 §4.5） | 新增团队变更审计：JSON 示例（id/at/actor/sourceText/intent/diffHash/summary/projectKey）、触发时机、指向 `11 §2.5` |
| L291–298（新 §4.6） | 新增兼容别名表：`workspaceHint`、`workspaceKey/Path`、旧文件路径、`workspaces.json`；规则「读旧写新、不并存」 |
| L333–348（§5.4） | 上限表拆为 `runs/<k>/index.json`、单项目 run、`audit.jsonl` 200 条/256 KB、`learnings.jsonl` 1000 行/1 MB |
| L350–390（§6） | 6.1 三条原则改「项目字段/projectKey」；6.2 算法改 `projectKey`（注明沿用旧算法与前缀）、注册表改 `projects/index.json`、加「taskSeq 在 Run 内」；6.3 启动绑定改 `projectKey/projectRoot`；6.4 断言改 `runs/<k>/` 与运行态字段清单（加 `taskSeq`） |
| L480–540（§8.1） | 示例 `projectHint: null`；`promptAppend` 改为中性句；代码块后新增一段「为什么这里不再出现项目目录/项目名」并指向 `tc/project-leak` |
| L571–590（§8.3/8.4） | 索引示例改为 `runs/<k>/index.json`（项目分片）；fixture 字段 `workspace`→`project`，路径与 teams 目录同形 |
| L622–632（§9.2） | 运行态字段清单加 `taskSeq`；新增规则 8（`tc/project-leak`，指向 §9.5）、规则 9（`tc/audit-immutable`）；另补 §9.5 `leakPolicy` 两档校验（队长裁决） |
| L677–695（§10.2） | `ConsoleSnapshot.workspace` → `project`（旧名兼容读）；组件 `WorkspaceFilter` 标注 M2 改名 `ProjectFilter` |
| L712（§10.3） | `runs.launch(teamId, workspacePath)` → `runs.launch(teamId, projectRoot)`，并补「建 staged → 读上下文 → 预检 → 批准后才 spawn」 |

### 3.2 `06-monitor-spec.md`

| 位置 | 改动 |
|---|---|
| L16 | 第 5 条改「跨项目严格隔离」，补「DSH 工作区降为父级分组」 |
| L23 | §1.1 标题「一个工作区里的一次启动」→「一个项目里的一次启动」 |
| L30–32 | Run 表：`workspaceKey/workspacePath` → `projectKey/projectRoot`（兼容读旧字段）；新增 `taskSeq`、`context` 两行 |
| L177–184（§2.2） | 原「团队级不聚合」扩为三条：不得相加 / 跨项目只给计数 / 跨项目视图黄条只读 |
| L190 | 刷新表「切换 Run / 工作区」→「切换 Run / 项目」 |
| L359–380（§5） | 标题与 5.1/5.2 全面改「项目（projectKey）」；徽章、入口、断言 1–3 同步 |
| L398/L406/L477 | 事件日志路径 `runs/<ws>/…` → `runs/<projectKey>/<runId>/events.jsonl` |
| L401–408（§6.2） | 追加第 12、13 条回写（键改名/布局、跨项目计数规则） |

### 3.3 `07-collab-spec.md`

| 位置 | 改动 |
|---|---|
| L18（§0-4） | 「团队用量 = 队长 + 成员之和」→「Run 用量 = 本次 Run 队长 + 成员」；团队/项目级只给计数 |
| L156–165（§2.4） | 标题改「Run 与成员用量」；「团队用量」行改为「Run 用量」；新增「团队/项目级只给计数」行 |
| L183–193（§3.1） | 成员卡元素表新增「记忆」行（条数，0→`—`） |
| L274–291（§5.1/5.2） | 频道 `team:<teamId>` → `run:<runId>`；团队聚合 = 显式只读视图（黄条 + 禁输入）；补「作用域」一条（默认只渲染本 Run，聚合不提供输入） |
| L311–315（§5.5） | 用量卡补「团队/项目级不显示合计，只显示 N 个项目 · M 次运行」 |
| L335–345（§6.1 C2/C3） | 消息路径改 `runs/<projectKey>/<runId>/messages.jsonl`；C3 聚合改「派生只读、按 runId 分组、不落盘」 |
| L373–396（§8） | `data-action` 增 `chat.scope` 并写黄条/禁输入要求；验收点加「频道隔离」「不做求和」两条 |

### 3.4 `03-prototype-notes.md`

- 文末追加 `### 2026-12-14 · t30`：7 条原型差异表（`snapshot.workspace`、文案「工作区」、群聊频道、成员记忆入口、`teams.appendAudit` 字段、运行记录分组、`workspaceHint`），逐条标注「原型先这样，M2 改」或「原型未实现，P1」。未改动 03 既有任何章节。

---

## 4. 一致性校验（命令 + 结果）

工作目录 `D:\Projects\_planning\team-console`；PowerShell `Select-String`。

```powershell
$d='D:\Projects\_planning\team-console'
$f02="$d\02-data-model.md"; $f06="$d\06-monitor-spec.md"; $f07="$d\07-collab-spec.md"
```

| # | 命令（核心 pattern） | 期望 | 实测 |
|---|---|---|---|
| V1 | `Select-String $f07 -Pattern 'team:<teamId>'` | 0 | **0**（旧频道写法已清） |
| V2 | `Select-String $f02 -Pattern 'promptAppend.{0,120}(_planning/\|D:\\\|team-console)'` | 0 | **0**（示例不再带项目字面量） |
| V3 | `Select-String $f02 -Pattern '_planning/team-console'` | 0 | **0** |
| V4 | `Select-String $f07 -Pattern '团队用量\s*=\s*Σ'` | 0 | **0**（旧求和公式已清） |
| V5 | `Select-String $f02,$f06,$f07 -Pattern 'runs/<workspaceKey>\|runs/<ws>'` | 0 | **0** |
| V6 | `Select-String $f02,$f06,$f07 -Pattern 'workspaceKey\|workspacePath'` | 仅兼容/迁移行 | **4 处，全部为兼容说明**：`02:296`（§4.6 别名表）、`02:364`（§6.2 注明「沿用旧算法」）、`06:30`（Run 表「旧字段只做兼容读」）、`06:414`（§6.2 第 12 条回写映射） |
| V7 | `Select-String $f02,$f06,$f07 -Pattern 'workspaceHint'` | 仅兼容行 | **3 处**：`02:97`（兼容读说明）、`02:295`（§4.6 别名表）、`06:414`（映射） |
| V8a | `Select-String $f02 -Pattern 'auditSummary\|audit\.jsonl\|tc/audit-immutable'` | ≥1 各 | **auditSummary 2**（`02:106,280`）、**audit.jsonl 5**、**tc/audit-immutable 2**（`02:280,632`） |
| V8b | `Select-String $f02 -Pattern 'runs/<projectKey>/<runId>/run\.json'` | ≥1 | **1**（`02:17`，另 §4 树与 §4.3 用同路径写法） |
| V8c | `Select-String $f02,$f06 -Pattern 'projectKey'` | ≥1 | **02: 26 处；06: 9 处** |
| V8d | `Select-String $f07 -Pattern 'chat\.scope\|run:<runId>'` | ≥1 / ≥2 | **chat.scope 2**；**run:<runId> 3**（`07:276,290,340`） |
| V8e | `Select-String $d\03-prototype-notes.md -Pattern 't30'` | ≥1 | **1**（`03:716`） |
| V9 | 旧「团队总 Token」命中检查 | 仅否定句 | **2 处，均为禁止性表述**：`06:180`「列表页不显示…」、`07:396`「任意页面都不出现…」 |

**结构性检查**（人工）：

- `02 §4` 树中每个新目录都有对应写者（§2.1/§4.5/§6.3 一致）；`runs/<k>/index.json` 是唯一运行索引（`projects/` 下无索引），与 `11 §2.2` 一致。
- `06 §5` 的筛选轴、`07 §5.1` 的频道键、`02 §6.2` 的 `projectKey` 三处术语一致（均为「项目」，`ws1_` 前缀保留）。
- JSON 示例均标注为 `jsonc`（含注释），**未做机器解析**（见 §6）。

---

## 5. 剩余 P1（本轮未做，已排期）

| # | 位置 | 内容 | 原因 |
|---|---|---|---|
| P1-1 | `02 §7.1` | 真源矩阵追加 4 行：项目上下文（仓内）、项目记忆/提案（store）、团队 learnings（store 追加）、token 账本（Run） | 属 t16 R8，不在 11 的 12 条内；与 §2/§4 已一致，补表即可 |
| P1-2 | `02 §10.3` | 方法表补 `projects.list/register/archive`、`memory.list/propose/accept`、`learnings.list`、`console.export/import` | t16 R9；需要与 13 的 builder 方法一起定稿 |
| P1-3 | `02 §11` | 待定项补「项目实体 vs 扩字段」「成员记忆镜像开关代价」等（部分已在 11 §9） | 待 11 评审后合并 |
| P1-4 | `02 §12` | 落地清单补 `metrics.ts`/`dag.ts`（06 的 11 条）与 `store.ts` 的 layoutVersion 迁移函数 | M2 编码前补 |
| P1-5 | `06 §7` | 6 能力对照表未含协作面（沟通流/时间线/群聊），建议指向 `07 §7` | 避免两份对照表重复维护 |
| P1-6 | `07 §5.1` | 跨项目只读聚合视图本身（黄条 + 禁输入 + 按 runId 分组） | P1 才实现；本轮只把规则写死 |
| P1-7 | `07 §3.1` | 成员卡「记忆」入口的数据来源（`members/<mid>/<k>/memory.jsonl` 的 accepted 计数） | 依赖 11 的 Memory 实现 |
| P1-8 | `03` | 7 条原型差异的实际代码修改（项目改名/`console.setProject`、审计字段、记忆入口、频道文案） | 本轮明确「不改原型」；留给 M2/原型任务 |

---

## 6. 风险与未验证

| # | 事项 | 说明 |
|---|---|---|
| R1 | 文档已按 layoutVersion 2 写，原型仍是 v1 语义（`snapshot.workspace`、localStorage 单文档） | 这是有意的：`03` t30 小节已标注 7 条差异；M2 前不会有人按旧布局落盘 |
| R2 | `02 §8.1` 示例是 `jsonc`（含注释），未做机器解析 | 若 M2 要用它做 fixture，需先转纯 JSON 并跑一次 schema 校验 |
| R3 | 审计字段 `diffHash` 的规范化算法（键排序/省略空值）未定 | 11 §2.5 只定「对规范化变更集取 sha256」；实现时需固定 canonical JSON，否则同一变更两次哈希不同 |
| R4 | 06/07 的「项目」术语与原型 UI 的「工作区」暂时不一致 | 用户可见文案在 `03` t30 表已列；M2 一次性改名，避免半套 |
| R5 | `tc/project-leak` 的正则范围 | **已裁决（队长 2026-12-14，落 `02 §9.5`）**：两档——拒绝（绝对路径 / 已注册项目根及其子路径 / 密钥）、告警（项目名，`tc/project-name-hint`）、不拦（泛指目录片段）；配置 `leakPolicy{denyAbsPath,denyRegisteredRoot,warnProjectName}` 默认全开；注册表不可读时规则 2 降级告警、规则 1/3 仍生效。~~原建议~~ |
| R6 | 本轮校验是 grep + 结构核对，**不是** lint/schema 执行 | 未验证：`02 §4` 树与实际 store 代码一致性（代码未写）；`06/07` 的 JSON 示例字段拼写 |

---

## 7. 追加：存储元文件改名 `manifest.json` → `layout.json`（t33，2026-12-14）

**背景**：be 的 M2-b 实现（`plugin/lib/layout.js`）用 `layout.json`（含 `migrations[]`/`incidents[]`），而 02 §4.2 仍写 `manifest.json`。本轮只改文档、不改代码。

### 7.1 改动清单

| 文件 | 位置 | 改动 |
|---|---|---|
| `02` | 目录树 L163 | `manifest.json` → `layout.json`，注释补全 8 个字段（含 `migrations[]`/`incidents[]`） |
| `02` | §4.2 L228–254 | 标题与示例改名；改为**字段表**（8 字段语义与 `plugin/lib/layout.js` 对齐）；加「启动自检」段：目录不存在则建、`layout.json` 缺失→写 v2、解析失败→隔离并由上层重建、`layoutVersion ∉ [1,2]`→只读 + `tc/layout-version`、不自动迁移；**旧名 `manifest.json` 仅只读兼容**（1 处） |
| `02` | §5.2 L336 | 锁描述与实现对齐：改为 `owner.json` 独占锁（`wx`、`ownerId/pid/startedAt/beatAt`、心跳 30s 或 pid 不存在→陈旧可夺），不再写「对 manifest.json 加锁」 |
| `02` | §9.4 L657 | 启动自检改为与 `plugin/lib/layout.js` 一致的描述（目录不存在则建；旧名兼容规则指向 §4.2，避免重复） |
| `06` / `07` | — | 全文 **0 处** `manifest.json`，无需改动（已 grep 确认） |
| `11` | L37 / L120 / L412 | 同一概念的延伸修正：目录树 `layout.json`（补字段）、锁改为 `owner.json`、导出 bundle 的 `manifest.json` 明确标注「与存储 `layout.json` 不是同一文件」 |
| `03` | — | 未改：`816`/`924` 两处是 M2-b 实现说明与 t26 历史记录（明确写「manifest.json → layout.json」），保留为证据 |

### 7.2 §4.2 字段对齐（与 `layout.js` 一致）

| 字段 | 契约 |
|---|---|
| `schemaVersion` | 当前 `2`；缺省补 2；仅记录数据形状版本，当前不据此拒绝加载 |
| `layoutVersion` | 只支持 `1`（旧扁平，只读）与 `2`（唯一写入值）；`∉ [1,2]` → 只读 + `tc/layout-version`，不自动迁移 |
| `producer` | 写入方，如 `team-console/0.2.0` |
| `createdAt` / `updatedAt` | ISO；每次落盘刷新 `updatedAt` |
| `lastWriter` | 当前恒 `host` |
| `migrations[]` | 迁移记录；本轮恒 `[]`；每条由迁移器写入（建议 `{id,from,to,at,result}`，字段由迁移器定义） |
| `incidents[]` | 事故账本，FIFO **≤200**；每条至少 `{at,kind}`，常见 `file/detail/quarantinedTo`；超出丢最旧 |

### 7.3 校验（命令 + 结果）

```powershell
$d='D:\Projects\_planning\team-console'
Select-String -Path "$d\02-data-model.md","$d\06-monitor-spec.md","$d\07-collab-spec.md" -Pattern 'manifest\.json'
Select-String -Path "$d\11-multi-project-model.md" -Pattern 'manifest\.json'
Select-String -Path "$d\02-data-model.md" -Pattern 'layout\.json|owner\.json|启动自检'
```

| # | 检查 | 期望 | 实测 |
|---|---|---|---|
| C1 | `manifest.json` in 02/06/07 | 仅 1 处兼容说明 | **1 处**：`02:253`（§4.2「旧名仅只读兼容」） |
| C2 | `manifest.json` in 11 | 仅 bundle 清单（不同概念） | **1 处**：`11:412`（已标注「bundle 自带清单…与 layout.json 不是同一文件」） |
| C3 | `layout.json` in 02/06/07 | ≥4 | **5 处**（全部在 02：树、§4.2 标题/正文/启动段、§5.2 锁说明） |
| C4 | 02 §4.2 八字段覆盖 | 全命中 | `schemaVersion/layoutVersion/producer/createdAt/updatedAt/lastWriter/migrations/incidents` = **8/8 true** |
| C5 | 锁文件 | `owner.json`（非 manifest.json） | **`02:336`**，并写明 `wx`/心跳 30s/pid 判定 |
| C6 | 启动自检 | 与实现一致 | **`02:253`、`02:657`**（目录不存在则建/缺失写 v2/失败隔离重建/版本不符只读） |
| C7 | `03` 的 `manifest.json` | 保留（实现说明/历史） | **2 处**：`03:816`、`03:924`，未改 |

### 7.4 剩余与说明

- `10:175`、`10:251` 的 `manifest.json` 指**导出 bundle 清单**（与存储布局不同概念），不改；`11:412` 已加同义标注，避免后续再混。
- `02 §4.2` 的 `migrations[]` 条目形状是**建议契约**（实现当前只写 `[]`），迁移器落地时需按实际字段回填，否则会再次漂移。
- 本轮**未改任何代码**：`plugin/lib/layout.js` 的 `LAYOUT_FILE`/`LEGACY_MANIFEST_FILE`、`lock.js` 的 `LOCK_FILE` 均原样。

---

## 8. 追加：协作工具口径改为官方 `team_task_*`（t40，2026-12-15）

**背景**：M2-d 首次真实运行 `r_mxnh2sctddde5d` 中，qa-engineer 只拿到 `agent_teams_status / list_agents / send_message / wait_agent`，**没有官方任务板 `team_task_*`**，无法读/认领任务（自述「通道未开放」）。07 原文把「协作 4 件套」写成第三方 `agent_teams_claim_task/update_task/send_message/status`，与「官方任务板为唯一真源」矛盾。

### 8.1 改动

| 文件 | 位置 | 改动 |
|---|---|---|
| `07` | 新增 §6.3 | 明确「任务板唯一通道 = 官方 `team_task_create/list/get/update`」；协调用 `list_agents/send_message/wait_agent`；第三方 `agent_teams_*` **不参与任务板**、仅启用 AgentTeams 时补充、不得作必需；附 M2-d 实测 |
| `13` | §3.2 表 + 说明 | 「团队协作 4 件套」行改为官方任务板 4 件套（平台注入、不可禁）；说明改为「`team_task_*` 与协调工具不进入角色白名单勾选；第三方不参与任务板」 |
| `02` | §9.2 规则 4 | 不可禁集合改为官方 `team_task_*` + `list_agents/send_message/wait_agent`；第三方补一句「不参与任务板、不作为必需项」 |
| `02` | §10.5 第 3 行 + 脚注 | 必选集合改为官方 4 件套 + 协调工具；加 t40 更新脚注说明 M2-d 暴露的问题 |
| `06` | §2.1 表后 | 加一句工具口径：`agent_teams_status` 仅指「启用 nanmicoder 时读快照」的回退来源，不是成员必需工具 |

### 8.2 校验（命令 + 结果）

```powershell
$d='D:\Projects\_planning\team-console'
$fs=@("$d\02-data-model.md","$d\06-monitor-spec.md","$d\07-collab-spec.md","$d\13-nl-team-builder.md")
Select-String -Path $fs -Pattern 'agent_teams_claim_task|agent_teams_update_task'
Select-String -Path $fs -Pattern 'agent_teams_'
Select-String -Path $fs -Pattern 'team_task_'
```

| # | 检查 | 期望 | 实测 |
|---|---|---|---|
| G1 | `agent_teams_claim_task\|agent_teams_update_task` in 02/06/07/13 | **0** | **0** |
| G2 | 其余 `agent_teams_*` 引用 | 仅「第三方补充/不参与/回退来源」说明 | **11 处**：`02:646`（规则 4 声明不参与）、`02:764/768/770`（§10.5 历史实测/对比）、`02:774`（t40 脚注）、`06:164/165/177`（nanmicoder 快照来源 + t40 口径注）、`07:364/366`（§6.3 第三方行 + M2-d 实测）、`13:219`（生成器说明） |
| G3 | `team_task_` 出现次数 | ≥6 | **10 处**：`02:418/646/770/774`、`06:177`、`07:362/364/366`、`13:215/219` |

**结论**：02/06/07/13 中已无「第三方任务工具作为必需」的表述；官方 `team_task_*` 成为唯一任务板通道口径。代码侧由 be 在成员作用域开放这 4 个工具（本轮不改代码）。

---

*本报告只读 `10/01/04/05/07/08/09` 与 `prototype/`；修改过 `02/06/07`、`03`（追加）、`11`（t33 同一概念两处 + bundle 标注）、`13`（t40 协作工具口径）与本文件。所有校验命令可在本机复跑。*
