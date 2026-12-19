# 11 · 多项目并行：数据模型与存储分区

> 任务：`t17`（arch）· **只读**：未修改 `prototype/`、`01`–`10`、任何插件或 profile 配置；仅新增本文件
> 依据：`10-multi-project-requirements.md`（t16：5 作用域、D1–D17、C1–C12、R1–R18、AC1–AC20、T1–T10）＋ `02`（实体/原子写/`workspaceKey`）＋ `06`（指标/跨项目隔离）＋ `07`（消息/频道）＋ 队长裁决（2026-12-14：项目文本不进 `promptAppend`、频道按 Run、用量按 Run 分账、项目事实禁入全局 memory、`Team.audit[]` 保留 200 条）
> 环境：`$DSH_HOME=C:\Users\Administrator\.dsh`；`$TC = $DSH_HOME\data\team-console`（`dshPath('data','team-console')`，02 §1.2）

---

## 0. 结论与三条不变量

1. **五个作用域原样落盘**（全局 / 团队 / 项目 / 成员 / 成员×项目），每个作用域**只有一个写者**；跨域只读复用，跨域变更只能走「显式导出/导入」或「人审 + Host 写」。
2. **定义向上、状态向下**：`teams/<teamId>/` 与 `roles/` 是定义（无 `projectKey`、无运行字段）；`projects/<projectKey>/`、`members/<memberId>/<projectKey>/`、`runs/<projectKey>/<runId>/` 是状态与项目事实。
3. **账本与频道按 Run 隔离**：`token/成本` 只在 Run 内求和；消息频道键 = `run:<runId>`；团队级只给**计数**（N 个项目 / M 次运行），永不给求和。团队文件里出现任何运行字段即校验失败。

> 三条不变量可直接写成测试（t16 §5.2）：
> T1 `taskId` 只在其 `runId` 内可解析；T2 `teams/<id>/team.json` 不含 `taskSeq|sessionId|runId|projectKey|pausedAt|epoch`；T3 `console.metrics(runA)+console.metrics(runB)` 不出现在任何页面。

### 0.1 与 t16 的两处「内容真源」分歧及裁决

t16 要求项目上下文/记忆「物理落在项目仓内」（P-3、D8/D10/D11），而 t17 要求把它们放进 `projects/<projectKey>/` 与 `members/<memberId>/<projectKey>/`。两者冲突，按**数据性质**分开裁决（不是折中）：

| 数据 | 真源 | 另一处是什么 | 理由 |
|---|---|---|---|
| 项目上下文/规则/决策（人类可读、随代码走） | **项目仓** `<projectRoot>/docs/team-memory/**` | store 只存 **摘要 + 快照 + 索引**（`context.json`/`snapshots/`），只读镜像 | 随 git 版本化、随目录移动、PR 可评审；仓内改了就赢（mtime+sha256 判定） |
| 成员×项目记忆（模型产出、需 supersede/置信度/上限） | **store** `members/<memberId>/<projectKey>/memory.jsonl` | 仓内 `<projectRoot>/docs/team-memory/members/<slug>.md` 是**单向生成镜像**（接受后导出，不反向读）；仓内镜像**默认关闭**（开关代价见 §9 U3：打开即接受双向同步冲突） | md 无法安全表达 supersede 链/CAS/条数上限；反向读会变成第二真相 |
| 团队 learnings | store `teams/<teamId>/learnings.jsonl`（append-only） | — | 需带 `projectKey` 出处、追加写免并发 |
| 团队/角色定义 | store（02 既有） | — | 定义资产 |

> 被否掉的方案：**「全部放 store」**→ 项目上下文换机即丢、且与仓内 AGENTS.md 形成第二真相；**「成员记忆也全放仓」**→ 无法表达 supersede/上限/并发，且模型写仓需文件级锁；两者都会破坏「唯一真源」原则，故选分层而非折中。

---

## 1. 目录与文件命名（完整树）

```
$TC/                                            # $DSH_HOME/data/team-console
├─ layout.json                                  # {schemaVersion:2, layoutVersion:2, producer, createdAt, updatedAt, lastWriter, migrations[], incidents[]}
├─ index.json                                   # 顶层派生索引（只重建不写）：counts/derivedAt/sourceRevisions
├─ teams/
│   ├─ index.json                               # 团队索引（revision CAS，唯一可写索引）
│   └─ <teamId>/                                # 一团队一目录（t17）
│       ├─ team.json                            # Team 定义（原 02 的 teams/<id>.json 迁入，字节不变）
│       ├─ audit.jsonl                          # 团队变更审计（append-only，活跃窗口 200 条）
│       ├─ audit.1.jsonl                        # 轮转归档（超出窗口的旧条目，永不删除）
│       ├─ learnings.jsonl                      # 团队自我完善（append-only，行带 projectKey/runId/status）
│       ├─ learnings.1.jsonl                    # 轮转归档（活跃文件 > 1 MB 时）
│       └─ shared-rules.md                      # 可选：团队级共享规则（唯一允许团队→项目只读注入的文本，T5）
├─ roles/
│   ├─ index.json
│   └─ <roleId>.json                            # 全局角色（02 §3.3，不变）
├─ projects/
│   ├─ index.json                               # 项目注册表（revision CAS）：key/path/displayName/state/previousPath/lastSeenAt
│   └─ <projectKey>/                            # 一个项目 = 一个可启动目录
│       ├─ project.json                         # 项目注册镜像（path/displayName/state/previousPath/createdAt/lastSeenAt）
│       ├─ context.json                         # 上下文索引+摘要（真源在仓内，这里只存路径/mtime/sha256/摘要）
│       ├─ snapshots/
│       │   └─ context-<sha8>.json              # 上下文只读快照（离线可读；标注来源路径+mtime+sha256）
│       ├─ memory/
│       │   ├─ index.json                       # 已接受记忆索引（id/kind/status/hash/updatedAt）
│       │   └─ <memoryId>.json                  # 已接受的项目记忆条目（一条一文件，便于 diff/审计）
│       ├─ proposals/
│       │   └─ <proposalId>.json                # 模型/成员只能写这里（status=proposed）
│       └─ (无运行索引：项目运行索引的唯一位置是 runs/<k>/index.json，避免两份索引)
├─ members/
│   └─ <memberId>/                              # 成员×项目个人记忆
│       ├─ index.json                           # 该成员在各项目的记忆索引（projectKey → 行数/字节/最后更新）
│       └─ <projectKey>/
│           ├─ memory.jsonl                     # append-only：行=Memory（supersede 用新行 + 旧行 supersededBy）
│           └─ export/
│               └─ <slug>.md                    # 接受后一次性导出的仓内镜像（单向，不反向读）
└─ runs/
    ├─ index.json                               # 顶层派生索引（只重建）
    └─ <projectKey>/
        ├─ index.json                           # 项目运行索引分片（唯一权威，CAS，见 §2.3）
        └─ <runId>/                             # 一运行一目录（t17）
            ├─ run.json                        # Run 快照（含 taskSeq/projectKey/members[]/tasks[]；02 §4.3 字段）
            ├─ messages.jsonl                  # 消息（07；频道键 run:<runId>）
            ├─ events.jsonl                    # 运行事件（派工/暂停/恢复/完成/gate/错误），时间线只读它
            └─ metrics.json                    # 运行结束时冻结的指标快照（可重建；缺失→派生）
```

### 1.1 命名与键规则

| 键 | 规则 | 例 |
|---|---|---|
| `projectKey` | `ws1_` + `sha256(normalizePath(projectRoot))[0:12]`（**沿用 02 §6.2 算法与字面值**，只把语义澄清为「项目」） | `ws1_4f7d2c1a90ab` |
| `teamId` / `memberId` / `roleId` | 02 §3.4 不变 | `t_8f3a2c19` / `m_2b91c004` / `code-reviewer` |
| `runId` | `r_<ULID>`（时间有序） | `r_01JQ8Z3K9V` |
| `memoryId` / `proposalId` | `mem_<ULID>` / `prp_<ULID>` | `mem_01JQ9…` |
| 消息频道 | **`run:<runId>`**（队长裁决；团队聚合是 P1 只读派生视图，带黄条、禁输入） | `run:r_01JQ8Z3K9V` |
| 记忆去重键 | `key = sha256([scope, projectKey ?? '', memberId ?? '', kind, slug].join('\u0000')).slice(0,16)` | `a1b2c3d4e5f60718` |
| 文件命名 | 小写 kebab；`<id>` 只用上述前缀 id；索引固定名 `index.json`；日志固定 `*.jsonl`；快照 `context-<sha8>.json` | — |
| 目录/文件上限 | team.json ≤512 KB；role ≤256 KB；run.json ≤512 KB；messages/events 各 ≤5000 行 / 5 MB（超出环形截断并记 `trimmed`）；audit 活跃 200 条 / ≤256 KB | §5.4 |

---

## 2. 唯一真源、写者与并发

### 2.1 写者矩阵

| 数据 | 路径 | 唯一真源 | 谁写 | 何时写 | 机制 |
|---|---|---|---|---|---|
| 团队定义（名册/编排/审计追加） | `teams/<id>/team.json`、`audit.jsonl` | store | **Host（用户操作）** | UI 保存/归档/重命名/成员增删改 | per-team 队列 + `revision` CAS + tmp+fsync+rename（02 §5.1） |
| 团队 learnings | `teams/<id>/learnings.jsonl` | store | Host（**仅追加**，来源可为队长提案） | Run 结束/队长提交提案 → 人审 `accepted` | 追加写（`O_APPEND` 语义）+ 行校验；不重写文件 |
| 角色定义 | `roles/<id>.json` | store | Host（用户） | 保存角色 | 同 02，`revision` CAS |
| 项目注册 | `projects/index.json`、`projects/<k>/project.json` | store | Host | 新建/归档/恢复/迁移 | `projects/index.json.revision` CAS + 合并重试（最多 3 次） |
| 项目上下文 | `<projectRoot>/docs/team-memory/context.md` | **项目仓** | 人（编辑器/PR） | 任何时候 | Host **只读**；`context.json` 记录 mtime+sha256 摘要 |
| 项目规则/决策 | `<projectRoot>/docs/team-memory/{rules,decisions}/*.md` | **项目仓** | 人（PR） | 任何时候 | 同上；索引 + frontmatter 校验 |
| 项目记忆（accepted） | `projects/<k>/memory/<id>.json` | store | **Host，仅在用户「接受提案」后** | 人审通过 | 一条一文件原子写 + index CAS |
| 提案（proposed） | `projects/<k>/proposals/<id>.json` | store | **模型/成员**（唯一允许的写通道） | 运行中/结束时 | 只写新文件（不覆盖），Host 校验 schema + 限流 |
| 成员×项目记忆 | `members/<mid>/<k>/memory.jsonl` | store | Host（接受后追加） | 人审通过 | 追加写；supersede 用新行，旧行不重写 |
| 运行记录/消息/事件 | `runs/<k>/<runId>/*` | store | 该 Run 的 Host 写入路径（单 Run 单写者） | 运行期间 | 只写自己 runId 目录；无跨 Run 竞争 |
| 运行索引 | `runs/<projectKey>/index.json` | store（项目分片） | Host | Run 创建/状态变化 | 项目分片 CAS；顶层 `runs/index.json` **只重建不写** |
| 审计（团队变更） | `teams/<id>/audit.jsonl` | store | Host（每次定义变更后） | 保存成功之后 | 追加 + 200 条窗口轮转 |

### 2.2 原子写与锁（沿用 02，补跨项目规则）

1. **单文件**：`<name>.<uuid>.tmp` → `fsync` → `rename`（Windows EPERM/EBUSY 重试 3×20ms）；失败删临时文件、保留旧内容（02 §5.1）。
2. **索引**：`revision` CAS；不匹配 → `tc/conflict`，UI 提示刷新重试。
3. **单写者**：`owner.json` 独占锁（`wx` 创建；含 `ownerId/pid/startedAt/beatAt`；心跳 30s 或 pid 不存在 = 陈旧可夺），与 `layout.json` 并列；抢不到 → 只读模式（02 §5.2）。
4. **跨项目**：**不存在跨项目共享的可写文件**——这是本方案的核心。可写索引按项目分片（`runs/<k>/index.json`、`members/<mid>/index.json`），团队级文件只有 `teams/<id>/*`（不与项目并发相关）。因此「两个项目同时启动」最多落成两次独立 CAS，不会互阻。
5. **失败语义**：写项目分片失败不影响另一项目；团队文件失败不产生 Run。

### 2.3 顶层索引 = 派生缓存

两层索引，职责不同：

- **命名空间索引**（`teams/index.json`、`roles/index.json`、`projects/index.json`）：写穿透缓存 + `revision` CAS，可随时由目录重建；重建时以文件为准（文件有而索引无 → 补；索引有而文件无 → 剔除并告警）。
- **顶层派生索引**（`runs/index.json`、`$TC/index.json`）：只由**重建**产生（扫描 `runs/<k>/index.json` → 排序 → 原子写，带 `derivedAt` + `sourceRevisions`）；任何写路径**禁止**直接修改它们；重建失败 → 保留上次结果 + `derivedError`，不阻塞启动。

### 2.4 同一团队两项目同时跑的计数（不冲突的聚合）

```
teamStats(teamId) = 读所有 runs/<k>/index.json
                  → filter(run.teamId === teamId)
                  → { projects: distinct(projectKey).size, runs: n,
                      activeRuns: count(state ∈ running|pausing|paused|resuming),
                      lastRunAt: max(startedAt), pendingProposals: 扫描 proposals 计数 }
```

- **只计数，不求和**：`token/成本/耗时/任务数` 一律只在 Run 内；团队列表显示「2 个项目 · 3 次运行」。
- 读路径无写、无锁；结果按 `(各分片 revision)` 缓存到内存，任一 revision 变化即重算。
- 任务计数按 Run：`run.taskSeq`（每 Run 独立自增）；团队级不存在 `taskSeq`。

### 2.5 团队变更审计（`Team.audit[]`，队长裁决落地）

**模型**（回写 02 §3.1：`audit` 字段；落盘为 `teams/<id>/audit.jsonl`，team.json 内只存 `auditSummary {count,lastId,lastAt}`）：

```jsonc
{
  "schemaVersion": 1,
  "id": "aud_01JQ9B7F2K",
  "at": "2026-12-14T12:20:00.000Z",
  "actor": "user",                       // user | captain | host
  "sourceText": "把 reviewer 的提示词加一条：必须先跑测试",   // ≤200 字，过长截断
  "intent": "members.update",            // teams.create|teams.update|teams.archive|members.upsert|members.rename|members.remove|roles.update|memory.accept|run.launch…
  "diffHash": "sha256:9f2c…",            // 对规范化变更集（JSON 排序键）取 sha256；不存正文
  "summary": "reviewer.promptAppend +42 字；影响 1 个成员",   // ≤200 字，人可读
  "projectKey": "ws1_4f7d2c1a90ab"       // 可选：与项目相关的变更（如 archive 时中止的 Run）才带
}
```

| 规则 | 内容 | 失败码 |
|---|---|---|
| 只追加 | 永不重写已有行；修正 = 追加一条新审计（`intent` 相同、`summary` 说明更正） | `tc/audit-immutable` |
| 窗口 | 活跃 `audit.jsonl` 保留最近 **200 条**；超出时把最旧的 N 条**整体移入** `audit.1.jsonl`（追加），活跃文件重写为剩余 200 条（这是唯一的「重写」，且只移动不删除） | — |
| 顺序 | `at` 单调不减；`id` 全局唯一；`diffHash` 与 `id` 唯一对应 | `tc/audit-order` |
| 大小 | 活跃文件 ≤256 KB；单条 `sourceText/summary` ≤200 字 | `tc/too-large` |
| 触发 | 任何 `teams/*`、`members/*`、`roles/*` 成功写入之后（含 apply 事务内最后一步）；**拒绝的操作也记**（`summary` 前缀「已拒绝」） | — |
| 不入审计 | 不存提示词正文、不存密钥、不存消息正文（只存 hash/摘要） | — |

> 命名冲突提示：`RunMember.audit` 是「请求详情」（02 §4.4），与本节的「团队变更审计」不是一回事。UI 文案分别用「请求详情」与「变更审计」，字段各自独立、不得互写。

---

## 3. Memory 实体

### 3.1 字段（一条 = 一行/一文件）

| 字段 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `schemaVersion` | int | ✓ | `1` | |
| `id` | string | ✓ | `mem_<ULID>` | 不可变 |
| `scope` | enum | ✓ | `global｜team｜project｜member｜member_project` | t16 五作用域；本项目只用后 4 个（global 留给角色/技能，不经记忆） |
| `projectKey` | string? | 条件 | `scope∈{project,member_project}` 必填；`member/team` 必须为空 | 项目键 |
| `memberId` | string? | 条件 | `scope∈{member,member_project}` 必填；其余必须为空 | 成员 id（不是名字） |
| `kind` | enum | ✓ | `rule｜lesson｜decision｜context` | 见 3.2 |
| `title` | string? | | ≤120 | 列表展示 |
| `slug` | string | ✓ | `^[a-z0-9][a-z0-9-]{0,63}$` | 去重键成分；同 key 即同一「事实槽位」 |
| `key` | string | ✓ | `sha256([scope,projectKey,memberId,kind,slug].join('\0'))[0:16]` | 去重/supersede 主键（派生但**落盘**，便于索引） |
| `text` | string | ✓ | 1–8000 字 | 记忆正文（markdown 纯文本） |
| `evidence` | Evidence[] | ✓ | 1–8 项 | 见下 |
| `createdAt` / `updatedAt` | ISO | ✓ | UTC | |
| `sourceEventId` | string? | 条件 | `dsh:<sessionId>:<seq>` 或 `run:<runId>:<seq>`；`proposed` **必须**有 | 可追溯锚点 |
| `runId` | string? | | 产生它的 Run | |
| `confidence` | number | ✓ | 0–1；`proposed` 默认 0.5；`accepted` 由人给定（默认沿用） | 不解释为概率，只作排序 |
| `status` | enum | ✓ | `proposed｜accepted｜rejected｜superseded｜stale` | 状态机见 3.3 |
| `supersededBy` / `supersedes` | string? | 条件 | id 引用；链必须无环、单链 | supersede 关系 |
| `review` | object? | | `{by, at, note?}`；`accepted/rejected` 必填 | 人工审核留痕 |
| `tags` | string[]? | | ≤8 × ≤24 | |
| `expiresAt` | ISO? | | 仅 `kind=context`；默认 `createdAt+90d` | 过期只标 `stale`，不删 |
| `bytes` | int | ✓ | utf8 字节数 | 容量核算 |

`Evidence = { type: 'run'｜'message'｜'file'｜'task'｜'decision', ref: string, at?: ISO, note?: string }`
- `run:<runId>`、`message:<messageId>`、`file:<repoRelativePath>#Lx-Ly`、`task:<runId>/<taskId>`。
- `proposed` 的证据里**至少一条**必须是 `run/message/task`（不能只引用另一条 memory/proposal，防自我强化）。

### 3.2 四类 kind 与作用域约束

| kind | 用途 | 允许 scope | 自动注入 |
|---|---|---|---|
| `context` | 项目事实（栈、目录职责、命令） | project | ✅ 启动时注入（只读块，标来源） |
| `rule` | 项目约束（坑、禁止做法） | project / member_project | ✅ 注入（project 全成员；member_project 仅该成员） |
| `lesson` | 经验教训（怎么做得更好） | project / member_project / team(learnings) | project：注入；member_project：仅本人；team：**不自动注入**（T4） |
| `decision` | 决策记录（ADR 摘要） | project / team | 注入为只读「已定决策」 |

### 3.3 状态机、去重与 supersede

```
proposed ──人接受──▶ accepted ──同 key 新 accepted──▶ superseded
    │                    │
    └──人拒绝──▶ rejected  └──90d 未再引用（kind=context）──▶ stale
```

- **去重**：同 `key` 最多 **1 条 `accepted`**。
  1. 新提案与已 accepted 的 `key` 相同 → 必须走 supersede：新条目 `supersedes=<old.id>`；接受时旧条 `supersededBy=<new.id>`、`status=superseded`（旧行保留，可回溯）。
  2. `key` 不同但 `text` 规范化后 sha256 相同（纯重复）→ 拒绝并合并证据（Host 在提案上写 `mergedInto`，不新增条目）。
  3. `key` 相同且文本完全一致 → 只追加证据，不新增条目（更新 `updatedAt` + 追加 `evidence` 尾项）。
- **冲突**（同时两个 proposed 同 key）：先接受者赢；第二个在审核界面标「与 mem_x 冲突」，人可改 slug 或拒绝。
- **不可删**：只允许 `rejected/superseded/stale`；物理删除只随项目清理（P1）。

### 3.4 过期与容量

| 数据 | 条数上限 | 字节上限 | 超出时 |
|---|---|---|---|
| 项目记忆（accepted） | 500 / 项目 | 512 KB（`memory/index.json`） | 拒绝新增，提示先 supersede/归档旧条目 |
| 项目提案 | 100 / 项目 / 7 天；20 / Run | 128 KB | 限流拒绝（`tc/rate-limited`），Run 内超限只记前 20 |
| 成员×项目记忆 | 200 / 成员×项目 | 128 KB | 拒绝，提示「把通用经验提升为团队 learnings」 |
| 团队 learnings | 1000 行 / 活跃文件 | 1 MB | 轮转到 `learnings.1.jsonl`（不删除），继续追加 |
| `context` 过期 | — | — | `expiresAt` 到期 → `stale`（不注入，列表灰显，可「续期」） |

注入预算：单次 Run 启动注入 ≤ 12 KB（context 4 KB + rules 6 KB + member 2 KB），超预算按 `confidence desc, updatedAt desc` 截断并记录 `injectedTruncated`。

---

## 4. 自我完善（agent 级 / 团队级）

### 4.1 两个作用域，两条管线

```
Run 结束（completed/failed/aborted）
   │
   ├─[A] 成员自我完善：输入 = 该成员在本 Run 的 messages/reports/findings/timeline
   │     输出 = ≤5 条 proposals（scope=member_project, kind=lesson/rule, status=proposed）
   │     落点 = projects/<k>/proposals/（带 memberId）
   │
   └─[B] 团队自我完善：输入 = 本 Run 的流程事实（gate 轮次、返工次数、阻塞时长、交付检查）
         输出 = 1–3 条 learnings 行（scope=team, status=proposed）
         落点 = teams/<id>/learnings.jsonl（append）
   │
   └─▶ 人审（UI「提案 / 学习」页）──接受──▶ Host 写 accepted 记忆 / 改 learnings 状态
                                   └─拒绝─▶ status=rejected（保留理由）
```

| | [A] 成员自我完善 | [B] 团队自我完善 |
|---|---|---|
| scope | `member_project` | `team` |
| 真源/路径 | `members/<mid>/<k>/memory.jsonl`（接受后） | `teams/<id>/learnings.jsonl`（追加即真源） |
| 输入（可复现） | `run.json` 的任务结果 + `messages.jsonl` 中该成员的 `report` + `events.jsonl` 中 `failed/blocked` 段 + findings | `run.json` 的 gate 轮次/返工/阻塞/交付检查 + 跨 Run 重复出现的模式（≥2 次/≥2 项目） |
| 输出 | `Memory{kind∈{lesson,rule}, confidence≤0.7}` | `Learning{ts, projectKey, runId, by:'captain', kind, text, status:'proposed'}` |
| 谁审核 | **人**（必须） | **人**（T4：learnings 不自动改变行为） |
| 生效方式 | 接受后在**该成员×该项目**的下一次 Run 注入 | 接受后仅展示；要影响行为需人手动提升为「团队共享规则」或改角色/策略 |
| 不做的 | 不写角色 prompt、不扩工具、不改策略 | 不自动改 `reviewPolicy/maxMembers`、不自动注入成员提示词 |

**提炼不需要 LLM**（T1 模板）：规则化抽取 = ①`findings` 里 `severity∈{high,blocker}` 且 `resolved` 的；②同一任务 `attempt≥2` 的返工原因；③`messages` 中长度≤500 且含「坑/注意/必须/不要」的 report 行；④`events` 中 `blocked>30min` 的前置缺失。LLM 只用于把选中片段改写成 1 句 lesson（可选，默认关闭）。

### 4.2 防「自己改自己规则」的护栏

| # | 护栏 | 机制 |
|---|---|---|
| G1 | 模型只能写 `proposed` | schema：`status` 只能由 Host 在人审接口中改；提案文件里写 `accepted` → 校验失败 `tc/escalation` |
| G2 | 不接受「只引用提案」的证据 | 证据必须有 `run/message/task/file`；纯提案引用 → 拒绝 |
| G3 | 单 Run 限量 | ≤5 条成员提案 + ≤3 条 team learnings；超限丢弃并记 `rate-limited` |
| G4 | 注入只读、带来源标签 | 注入块以 `【来源：项目规则/提案 #id/接受于 <ts>】` 开头；模型不可改注入内容 |
| G5 | 人审强制 | `review.by` 必须是 `user`；无审核的 accepted 校验失败 |
| G6 | 审计 | 接受/拒绝都写 `Team.audit`（`intent=memory.accept/reject`，存 hash 与摘要） |
| G7 | 策略隔离 | 记忆 schema **没有**工具/模型/策略字段；想改只能走 13 的 `set_tools/set_model/set_role_prompt`（危险操作 + 二次确认） |
| G8 | 不写全局 memory MCP | 明文禁止（t16 N3）：`graph.jsonl` 是跨项目单文件；Host 代码不得调用 memory MCP 写项目事实（AC20 测试） |

**必须人工批准的变更清单**（一律不允许 agent 自助完成）：

1. 角色 `prompt` / `tools` / `skills` / `model`（13 的危险操作）；
2. 团队 `reviewPolicy` / `maxMembers` / `requireApproval`；
3. 记忆 `accept/reject/supersede`；
4. learnings 提升为 `shared-rules.md`；
5. 项目注册/归档/迁移、导出/导入；
6. 团队归档/删除、Run 结束/归档。

---

## 5. 迁移与兼容（02 扁平布局 → 本方案）

### 5.1 映射表

| 旧（02 / 07） | 新（本文件） | 转换 |
|---|---|---|
| `teams/<teamId>.json` | `teams/<teamId>/team.json` | 字节不变，补 `layoutVersion:2`、`auditSummary` |
| `teams/index.json` | `teams/index.json` | 重建（扫描目录），`revision` 保留 |
| `roles/<roleId>.json`（02 迁移产物） | 不变 | 不动 |
| `workspaces.json`（02） | `projects/index.json` + `projects/<k>/project.json` | 条目映射：`path/displayName/state/previousPath/lastSeenAt`；旧文件保留一版只读 |
| `runs/<k>/<runId>.json` | `runs/<k>/<runId>/run.json` | 字节不变，补 `taskSeq`（若无 → 从任务数推导并标 `taskSeqDerived:true`） |
| `runs/<k>/<runId>.messages.jsonl`（07） | `runs/<k>/<runId>/messages.jsonl` | 移动；频道键改 `run:<runId>` |
| `runs/index.json`（全局） | `runs/<k>/index.json`（权威）+ 顶层派生 | 按 `workspaceKey` 分桶；顶层重建 |
| 07 团队频道 `team:<id>` | `run:<runId>` | **无磁盘数据**（07 仅为设计），只需改文档/代码常量 |
| `roles.json`（delthin，`$DSH_HOME/agent-roles/`） | 不迁（02 §7.4 已负责→`roles/*.json`） | 本文件不改动它；只读保留 |

### 5.2 迁移步骤（可回滚、幂等）

```powershell
$TC = "C:\Users\Administrator\.dsh\data\team-console"
$TS = Get-Date -Format "yyyyMMddTHHmmssZ"
# 0) 前置：停写（控制台关闭/只读模式）；确认磁盘 ≥ 2× 现有体积
Get-ChildItem $TC -Recurse -File | Measure-Object Length -Sum   # 记录基线

# 1) 全量备份（只读复制，不改源）
Copy-Item $TC "$env:TEMP\tc-backup-$TS" -Recurse -Force

# 2) 迁移标记（幂等：已 layoutVersion=2 直接退出）
#    Host 内执行：read manifest -> if layoutVersion==2: return

# 3) teams/*.json -> teams/<id>/team.json（先复制后删除，逐团队原子）
# 4) runs/<k>/<runId>.json -> runs/<k>/<runId>/run.json（同上）
# 5) messages 移动进 run 目录
# 6) workspaces.json -> projects/index.json + projects/<k>/project.json
# 7) 重建索引：runs/*/index.json、teams/index.json、projects/index.json、runs/index.json、$TC/index.json
# 8) 写 manifest.layoutVersion=2 + migrations/<ts>.report.json（每条转换 + sha256）
```

**校验（必须全绿才删旧文件）**：

```powershell
# V1 数量守恒
(Get-ChildItem "$TC\teams" -Directory).Count            # = 迁移前 teams/*.json 数
(Get-ChildItem "$TC\runs" -Directory -Recurse -Depth 1).Count  # = 迁移前 run 文件数
# V2 内容守恒（团队/运行文件逐字节；示例用 t_8f3a2c19 与 r_01JQ8Z3K9V）
Get-FileHash "$TC\teams\t_8f3a2c19\team.json" -Algorithm SHA256
# 与备份中 teams\t_8f3a2c19.json 的 Get-FileHash 输出逐字比对
Get-FileHash "$TC\runs\ws1_4f7d2c1a90ab\r_01JQ8Z3K9V\run.json" -Algorithm SHA256
# 与备份中 runs\ws1_4f7d2c1a90ab\r_01JQ8Z3K9V.json 比对
# V3 JSON 全量可解析
Get-ChildItem $TC -Recurse -Filter *.json | ForEach-Object { Get-Content $_.FullName -Raw | ConvertFrom-Json | Out-Null }
# V4 不变量
#   teams/*/team.json 无 projectKey/taskSeq/runId/sessionId
Select-String -Path "$TC\teams\*\team.json" -Pattern '"(projectKey|taskSeq|runId|sessionId)"' -List
#   runs/*/*/run.json 必须有 projectKey 与 taskSeq
# V5 索引重建一致：重建前后 derivedAt 变化但 counts 相同
```

**回滚**：`manifest.layoutVersion` 写回 1 → 删除新建目录（`teams/<id>/`、`runs/<k>/<runId>/`）→ 从备份恢复 `teams/*.json`、`runs/<k>/*.json`、`workspaces.json`；**源文件在迁移中只被「复制+改名」，从不原地改写**，因此回滚是「恢复备份 + 删新目录」两步，不需要反向转换。

**部分失败**：`migrations/<ts>.state.json` 记录 `phase`（backup/copy/index/verify/done）；重跑从 `phase` 续做；未到 `done` 一律视为未迁移（读旧布局，写只读）。

**兼容窗口**：加载器按「目录存在则读 v2，否则读 v1 扁平」；写永远 v2。一个版本后移除 v1 读路径（TBD 见 §9）。

---

## 6. 回写清单与 WIP 原型差异

### 6.1 回写 06 / 07（本文件新增或改写的条目）

| # | 目标 | 条目 | 改法 |
|---|---|---|---|
| W1 | `06 §1.1` | Run 字段 | 加 `projectKey`（= 原 `workspaceKey`，二选一改名，不并存）、`taskSeq`、`context:{files[],digest,truncated?}` |
| W2 | `06 §2.2` | 聚合规则 | 明确「团队级只给计数（项目数/运行数）；token/耗时/进度**不得**跨 Run 相加」；跨项目视图需黄条且只读 |
| W3 | `06 §5.1/5.2` | 筛选轴 | 「当前工作区」→「当前项目（`projectKey`）」；DSH 工作区降为父级分组；三条隔离断言按 projectKey 重述 |
| W4 | `06 §6.2` | 回写清单 | 追加 W1–W3 + 记忆/learnings/审计相关三条 |
| W5 | `07 §5.1` | 频道 | `team:<teamId>` → **`run:<runId>`**；团队聚合 = 显式只读视图（黄条 + 禁输入） |
| W6 | `07 §6.1 C2/C3` | 消息分区 | 改为「按 `runId` 分区，聚合只在派生视图，不合并写、不落盘」 |
| W7 | `07 §2.4/§5.5` | 用量 | 「团队用量」→「Run 用量」；频道用量卡只显示当前 Run；团队/项目级只给计数 |
| W8 | `07 §8` | 落地清单 | 加 `data-action="chat.scope"`（run/project 切换）、跨项目黄条、禁输入态；消息文件路径 `runs/<k>/<runId>/messages.jsonl` |
| W9 | `07 §3` | 成员卡 | 增加「记忆」入口（该成员×本项目 accepted 条数，0 时 `—`） |
| W10 | `02 §3.1` | Team | 加 `auditSummary{count,lastId,lastAt,window:200}`；`audit` 落盘 `audit.jsonl`（§2.5） |
| W11 | `02 §4` | 布局 | 按本文件 §1 树改写（teams/<id>/ 目录、runs/<k>/<runId>/ 目录、projects/、members/） |
| W12 | `02 §6` | 键语义 | `workspaceKey` → `projectKey`（算法不变）；`workspaceHint` → `projectHint` |

### 6.2 WIP 原型差异（`prototype/`，只读核对）

| # | 现状（03 实测） | 本方案要求 | 差距处理 |
|---|---|---|---|
| P1 | 单一 `snapshot.workspace`（`host.js:204-205`、`setWorkspace(path)`）；无项目注册表 | `projects/index.json` + 切项目 `console.setProject`（t16 AC18） | 原型需加项目下拉 + fixture 两项目；P0 之后补 |
| P2 | 无 `projects/`、`members/`、`runs/<runId>/` 目录概念（localStorage 单文档） | §1 树 | 原型不落盘，声明为已知限制（03 §5 已列） |
| P3 | 无 Memory / learnings / 团队变更审计（`member.audit` 是请求详情，不是变更审计） | §3/§4/§2.5 | 需新增视图与 fixture；不得复用 `member.audit` 字段 |
| P4 | 消息已在 `run.messages`（03 §3.2），聊天页按 Run 读 | 频道 `run:<runId>` | ✅ 已一致；只改文案「团队频道」→「本次运行」 |
| P5 | `team.defaults.workspaceHint`（`actions.js:53/265/758`） | `projectHint` | 保留兼容读，UI 文案改「项目目录提示」 |
| P6 | `02 §8.1` 示例含项目专有 `promptAppend`（`02:468`） | 删除专有句，改项目上下文注入 | 回写 02（R4） |
| P7 | 看板 `views-board.js` 有「其他工作区」徽章 | 「其他项目」 | 改名 + `data-action` 不变 |

> 原型不需要在本任务内改；以上是 `t17` 完成后给 `t5`/`t18` 的输入。

---

## 7. 风险与缓解

| # | 风险 | 具体表现 | 缓解（落点） |
|---|---|---|---|
| K1 | **数据膨胀** | 每 Run 一个目录（run/messages/events/metrics）；100 次运行 ≈ 数十 MB；审计/learnings 持续增长 | 分项上限（§1.1/§3.4）；messages/events 环形 5000 行；learnings/audit 轮转不删除；项目归档不移动（T6）；P1 提供「清理已归档项目的 >180 天 Run」需人确认 |
| K2 | **隐私/密钥** | 项目上下文、消息、提案可能含 `.env` 值、token、连接串 | 三处扫描：①注入前（context/memory 文本）②提案写入前 ③导出前。命中 `AKIA/sk-/ghp_/PRIVATE KEY/password=/Bearer` → 拒绝并提示「请改成引用变量名」。`writeScopes`/files 禁 `.env*`、`*.credentials*`、`**/secrets*`；`context.json` 只存 sha256 不存 env 值；导出默认脱敏 |
| K3 | **跨项目串味** | A 项目的 rule 出现在 B 的注入块；成员在 A 的经验影响 B | 注入器只允许 `projectKey===当前` + `memberId===当前` + `scope=team` 的 shared-rules（唯一例外，带来源标签）；**无隐式继承**（不做「新项目继承上一项目」）；AC7/AC12 回归 |
| K4 | **记忆污染** | 重复/矛盾/低质提案堆积；模型自我强化 | 同 key 单 accepted + supersede 链；证据必须含 run/message/task；单 Run 限量；90 天 context 过期标 stale；人审强制；提案不能只引用提案（G2） |
| K5 | **索引不一致** | 顶层派生索引与分片漂移 | 顶层只重建；`derivedError` 可见；启动自检（计数对账） |
| K6 | **并发写** | 两项目同时启动/归档 | 无可写共享文件（§2.2）；`projects/index.json` 合并重试；团队归档串行 + 任一 drain 失败整体 409（06 §4.5） |
| K7 | **换机/迁移丢失** | 项目上下文在仓内可带走；store 需备份 | 导出 bundle（bundle 自带的清单 `manifest.json` 含 `scopes[]`/`sourceProjectKey`——注意与存储布局的 `layout.json` 不是同一文件）；迁移报告 + 备份（§5.2） |
| K8 | **性能** | 团队列表要扫所有项目分片 | 分片 `revision` 缓存；团队列表只读 `runs/<k>/index.json` 摘要（不解析 run.json）；>500 团队分页（02 §5.4） |

---

## 8. 验收（可直接执行的子集，对应 t16 AC1–AC20）

| # | 断言 | 命令/方法 | 期望 |
|---|---|---|---|
| M1 | 定义无项目字段 | `Select-String -Path "$TC\teams\*\team.json" -Pattern '"(projectKey|taskSeq|runId|sessionId|projectHint)"'` | `projectHint` 允许；其余 0 命中 |
| M2 | 项目目录隔离 | 两项目各建 1 Run → `Get-ChildItem "$TC\runs"` | 两个 `ws1_*` 目录；各自 `index.json` revision 独立 |
| M3 | Run 级 taskSeq | `Get-Content "$TC\runs\<k>\<runId>\run.json"` | 有 `taskSeq`；`teams/*/team.json` 无 |
| M4 | 索引分片 | 并发两次启动（不同项目） | 两个分片各 +1；顶层由重建产生；`corrupt` 告警 0 |
| M5 | 审计追加 | 改团队名 → 看 `audit.jsonl` | 新行 `intent=teams.update`；旧行不变；>200 条时最旧进 `audit.1.jsonl` |
| M6 | 记忆 supersede | 接受同 key 新提案 | 旧条 `status=superseded`、`supersededBy` 指向新条；同 key 只有 1 条 accepted |
| M7 | 提案限流 | 单 Run 让成员提 10 条 | 只落 ≤5 条；其余 `rate-limited` |
| M8 | 项目事实不入全局 memory | 跑两项目后检查 `graph.jsonl` | 无 `ws1_*`、无项目路径 |

---

## 9. 未验证 / 待定

| # | 事项 | 默认 | 影响 |
|---|---|---|---|
| U1 | 跨进程并发（两 DSH 实例同 profile） | **不支持写**：锁文件 + 只读降级（02 §5.2 沿用） | 若用户要多实例写，需 sqlite/服务化（P2，明确不做） |
| U2 | `projects/index.json` 是否最终升为 `projects/<k>.json` 一项目一文件 | P0 用单文件 + 每项目 `project.json` 镜像；>200 项目再拆 | 迁移成本 |
| U3 | 成员记忆「仓内镜像」开关 | **默认关闭**（只在导出时生成）。⚠ 打开前必须先接受代价：仓内 md 被人工手改、store 里又有 supersede 链时，两者会形成**双向同步冲突**，谁赢无法自动判定（仓内改 → 覆盖模型记忆；store 新 accepted → 覆盖人工修改）。因此开关只在「该团队愿意把成员记忆当普通文档维护、不再依赖 supersede/置信度」时打开，并在 UI 上二次确认 | 团队可读性 vs 一致性 |
| U4 | learnings 自动提炼是否用 LLM | 默认 T1 规则抽取；LLM 仅改写措辞（关闭） | token 成本 |
| U5 | 项目归档后 Run 清理策略 | P1，人工确认；180 天 | 磁盘 |
| U6 | `audit` 是否需要独立文件（vs team.json 内数组） | 已定为 `audit.jsonl`（追加 + 轮转）；team.json 只留 `auditSummary` | 回写 02 |
| U7 | 真实原型回归（AC18：项目下拉 + `console.setProject`） | P0 之后补 | 原型工作量 |

---

*本文档只读产出：未修改 `01`–`10`、`prototype/`、`.agent-teams/`、任何插件或 profile 配置。*
