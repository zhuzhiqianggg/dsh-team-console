# 10 · 多项目并行需求：记忆 / 规则 / 上下文的隔离模型

> 任务：`t16`（requirements）· **只读调研 + 本文件**；未修改 `prototype/`、`01`–`08`、任何插件或 profile 配置
> 依赖：`02-data-model.md`（Team / Member / Role / Run、`workspaceKey`、文件布局）、`06-monitor-spec.md`（指标口径、跨工作区隔离）、`07-collab-spec.md`（消息模型、团队频道）、`03`/`04`/`05`/`08`（原型现状与验收口径）、`01-research.md`（能力矩阵）
> 环境：DSH 0.3.0-rc.1；`$DSH_HOME=C:\Users\Administrator\.dsh`；本机两个真实候选项目：`D:\Projects\quant`（量化系统）与 `D:\Projects\_planning\team-console`（控制台插件）
> 实测依据（本文件写作时读取，只读）：`storages\workspace.json`（DSH 工作区注册表只有 `D:\Projects` 与 `D:\我的资料库\…\default-workspace` 两条）、`profiles\desktop\cordis.patch.yml`（`MEMORY_FILE_PATH` 写死为 `…\default-workspace\memory\graph.jsonl`）、`D:\Projects\.agent-teams\team-console\team.json`（nanmicoder 团队文件含 `taskSeq`、`members[].status`、`runtimeControl`）、`…\default-workspace\memory\graph.jsonl`（全局知识图谱，9 行，含 `工作区 default-workspace` 实体）

---

## 0. 结论先行

### 0.1 一句话

**定义向上共享，状态向下隔离；项目是隔离的最小单位，团队是复用的最大单位；跨作用域只允许显式导出/导入，禁止任何隐式继承。**

### 0.2 七个判定（用户问「是否按项目隔离」的逐项回答）

| # | 问题 | 判定 | 一句话理由 |
|---|---|---|---|
| 1 | 角色模板（提示词/模型/工具/skills）要按项目隔离吗 | **不隔离（全局）** | 角色是「能力」，跨项目复用正是插件的第一性需求；项目差异用「项目上下文注入」解决，不复制角色 |
| 2 | 团队成员名册与编排要按项目隔离吗 | **名册是团队级，任务板/依赖/质量闸轮次是项目级** | 编制是资产；一次 Run 只服务一个项目，任务板属于 Run（07/02 已如此） |
| 3 | 项目上下文（仓路径/技术栈/约定/env/发布流程） | **项目级，且真源在项目仓内的文件里** | 上下文天然跟着代码走；放 profile store 会变成第二份真相，且换机器就丢 |
| 4 | 项目记忆/规则沉淀 | **项目级，真源在仓内 `docs/team-memory/`** | 项目的坑只对项目成立；仓内文件随 git 版本化、随目录移动、天然隔离 |
| 5 | 成员个人记忆（某 agent 在这个项目里的经验） | **成员 × 项目级，物理上落在该项目仓内** | 拒绝「成员跨项目记忆」：A 项目的坑污染 B 项目，是这类系统最常见的串台事故 |
| 6 | 团队自我完善（改进团队流程的结论） | **团队级，append-only 日志，每行带 `projectKey` 出处** | 结论要跨项目复用，但必须能追溯「从哪个项目学到」；只追加不做覆盖写，天然免并发冲突 |
| 7 | Token/成本账本、运行记录、证据 | **项目 × Run 级分账；团队级只做只读计数，不做累计求和** | 两项目相加的钱无法解释、无法回滚、无法对账 |

### 0.3 「会不会越来越复杂」

会，但复杂度只由**作用域个数**决定，不由「项目个数²」决定。控制办法是把作用域永久锁定为 5 个（全局 / 团队 / 项目 / 成员 / 成员×项目），并守住三条不变量：

1. **新增任何一类数据，必须能落进这 5 个作用域之一，否则拒绝**（评审硬门，见 §7 AC17）；
2. **共享方向唯一**：定义向上（项目 → 团队 → 全局 只读复用），状态向下（Run 的东西只属于 Run）；
3. **跨域只有一条通道**：显式导出/导入（带 `scope` 与 `projectKey`，导入要校验），没有「自动同步/自动合并/隐式继承」三条捷径。

按此模型：写路径数 = 5 个（每作用域 1 个写者），读路径 = 5×5 但只允许「向上读 + 同级读本域」。§3 矩阵 17 类数据里，跨项目**可见**的只有 7 条（D1–D5 定义/策略、D12 团队 learnings 摘要、D16 评审结论摘要），其余 10 条一律「本项目外不可见」。**结论：可以做，且 P0 不需要新增实体**（§5）。

### 0.4 与现状的净增量（先给结论，细节见 §8）

- `02` 的 `workspaceKey` 语义需要澄清为「**项目目录键**」，`workspaces.json` 扩 4 个字段即可，不新建实体；
- `07` 的「团队频道 `team:<teamId>`」与「消息按团队聚合」**和多项目隔离直接冲突**，必须改为默认 `run:<runId>`；
- `02 §8.1` 的示例 `promptAppend` 里塞了项目专有文本（「本团队只审 `_planning/team-console` 下的文档」），这是**多项目复用的第一号反例**，必须改成项目上下文注入；
- 宿主已有的全局记忆（memory MCP 的 `graph.jsonl`）是**跨项目单一文件**，必须明确「项目事实不得写入」，否则隔离形同虚设。

---

## 1. 场景与角色

### 1.1 角色定义（谁，在哪个作用域里动作）

| 角色 | 身份/作用域 | 能改什么 | 不能改什么 |
|---|---|---|---|
| **人（所有者）** | 全局；可切项目 | 团队/角色/成员定义、项目注册、归档、导出导入、批准自我完善提案 | 不能绕过校验把项目内容写进团队定义（工具会拦） |
| **人（值班）** | 绑定 1 个项目（当班） | 在该项目内暂停/恢复/重派、发指导消息 | 不能跨项目操作（UI 只显示当班项目） |
| **队长（captain）** | 一次 Run（= 一个团队 × 一个项目） | 派工、裁决、汇总自我完善提案 | 不能改角色 prompt、不能扩工具白名单（02 §7.3 已有）、不能跨 Run 读写 |
| **成员（member）** | 一次 Run 中的一个编制位；`成员×项目` 记忆归属 | 提交任务结果、写「提案」（记忆/规则/改进） | 不能直接写记忆文件与角色模板（只能 `proposed`） |
| **项目（project）** | 项目作用域；= 一个可启动目录 | 持有上下文/规则/记忆/账本/运行记录 | 不持有角色模板、不持有成员名册 |

**关键约束（多项目的地基）**：一个 Run 只属于一个项目（1:1）；队长会话与成员会话都属于该 Run。因此「同一团队成员同时干两个项目」= **两条 Run、两套会话**，不是共享会话。这条不成立，下面所有隔离都不成立。

### 1.2 一天 / 一周：谁在哪个项目上干什么

| 时间 | 人 | 队长 | 成员 | 落到哪个作用域 |
|---|---|---|---|---|
| 周一 09:00 | 所有者排期：本周 quant 交付验收，team-console 只做评审 | — | — | 团队（两家任务板各自为政） |
| 周一 09:30 | 在 quant 项目点「启动团队（量化系统重构）」 | 拆 6 个任务，派 arch/qa | arch 读项目上下文 → 发现行情库约束 | Run(quant)：tasks/依赖/闸 |
| 周一 10:10 | 切到 team-console 项目，点「启动团队」 | 另起一条 Run，拆 4 个文档任务 | reviewer 只读 `_planning/team-console` | Run(team-console)：独立任务板 |
| 周一 11:00 | 看两个项目的运行状态 | 两个队长会话互不可见 | 同名角色在两个项目各有一个实例 | 列表页按项目分组；徽章只看本项目 |
| 周一 14:00 | 值班人接手 quant（team-console 定版冻结） | 继续 quant | — | 值班视图只挂 quant |
| 周二 | reviewer 在 quant 踩到「DuckDB 副本只读」的坑 | — | 写提案 `rules/duckdb-readonly.md`（`proposed`） | **成员×项目**（quant 仓内）→ 人审 → **项目**规则 |
| 周三 | 队长汇总「评审轮次总是不够」 | 写团队级 learnings（带 `projectKey=quant` 出处） | — | **团队**（append-only） |
| 周四 | 所有者采纳 learnings，手改 `reviewPolicy.requirementsMaxRounds 4→5` | 新 Run 生效，旧 Run 冻结 | — | 团队定义（人审后由 Host 写） |
| 周五 | 项目归档 quant 本轮交付 | — | — | 项目 state=archived；运行记录只读保留 |

### 1.3 必须被模型覆盖的 6 个冲突场景（本文档的验收对象）

| # | 场景 | 今天会怎样（若无隔离） |
|---|---|---|
| S1 | 两项目同时启动同一团队 | `taskSeq` 撞车、任务 id 重复、任务板混流 |
| S2 | 两项目同时写团队级文件（索引/账本） | 后写覆盖先写，或 409 冲突无人处理 |
| S3 | 成员在 A 项目的经验被 B 项目读到 | 错误约束被当通用规则执行（最危险） |
| S4 | 团队定义里写了项目专有文本（路径/约定） | B 项目启动时被错误约束，且无人知道来源 |
| S5 | 团队级看板把两项目 token 相加 | 数字无法解释，成本核算失真 |
| S6 | 项目目录改名/移动 | 记忆失联、历史运行变孤儿 |

---

## 2. 作用域模型（5 层，不多不少）

```
全局（profile）           角色模板 · 技能目录 · 模型/供应商 · 成员"能力"定义
   ▲ 只读复用（向下）
团队（team）              成员名册 · 编排策略 · reviewPolicy · 团队 learnings（append-only）
   ▲ 只读复用（向下）
项目（project = 可启动目录） 上下文 · 规则 · 项目记忆 · 架构/发布流程 · 运行记录 · 账本（按 Run 分账）
   ▲
成员（member，团队内编制行）  displayName · overrides（收窄，不扩权）· 启用状态
   ▲
成员 × 项目（member×project）  该 agent 在该项目的经验/教训（物理落在项目仓内）
```

### 2.1 判定规则（写文档/评审时照这两句问）

1. **归属看复用范围**：这个东西换一个项目还成立吗？成立 → 团队/全局；不成立 → 项目。
2. **状态的归属看产生它的运行**：这个值是不是某次 Run 产生的？是 → 落 `runs/<projectKey>/<runId>.json`（或 Run 的派生视图），永远不进团队定义。

### 2.2 键与落地映射（在 02 基础上澄清，不新增实体）

| 概念 | 键/路径 | 与 02 的关系 |
|---|---|---|
| 项目 | `projectKey = "ws1_" + sha256(normalizePath(projectRoot)).slice(0,12)` | **沿用 02 §6.2 的 `workspaceKey` 算法与字面值**，只把语义从「工作区」澄清为「项目（可启动目录）」；不引入第二套 key 前缀 |
| 项目注册表 | `workspaces.json`（现文件，扩 `displayName` / `state` / `previousPath` / `lastRunAt`） | 02 §4 已存在，P0 只扩字段（§5） |
| 项目运行 | `runs/<projectKey>/<runId>.json` | 02 §4 已如此，**无需改动目录结构**（这条是 02 最值钱的设计） |
| 项目上下文/规则/记忆 | `<projectRoot>/docs/team-memory/**`（真源在仓内） | 02 未定义，新增（P0） |
| 团队 learnings | `$DSH_HOME/data/team-console/teams/<teamId>.learnings.jsonl` | 02 未定义，新增（P0） |
| 运行索引 | `runs/<projectKey>/index.json`（项目分片）+ 顶层 `runs/index.json` 改为**派生缓存** | 02 §4.1 是单一全局索引 → 必须拆（§8 R2） |

> **为什么项目 = 目录而不是新的 `Project` 实体**：本机 DSH 工作区注册表只有 `D:\Projects` 一条（实测 `storages\workspace.json`），但用户的两个项目是 `D:\Projects\quant` 与 `D:\Projects\_planning\team-console`。所以「项目」必须比 DSH 工作区更细。而 02 的 Run 已经绑定任意目录（§6.3「cwd 或用户显式选目录」），因此**把 Run 绑定目录直接定义为项目**，零新增实体即可拿到全部隔离能力。

---

## 3. 数据分类与隔离矩阵

图例：作用域 = 全局 / 团队 / 项目 / 成员 / 成员×项目；「跨项目可见」（写「不可见」或「—」= 该项目外一律不可读，UI 也不得展示）。

| # | 数据类 | 作用域 | 真源与路径 | 跨项目可见 | 理由 |
|---|---|---|---|---|---|
| D1 | 角色模板 `prompt`/`model`/`tools`/`skills`/`fallbacks` | **全局** | `roles/<roleId>.json`（02 §3.3） | 只读可见 | 能力模板，复用是核心诉求；复制会产生 N 份漂移 |
| D2 | 角色启用状态、工具白名单 | **全局** | 同上 | 只读 | 安全边界必须单点，否则「哪个项目放宽了权限」无法审计 |
| D3 | 技能目录、模型/供应商路由 | **全局（宿主）** | `$DSH_HOME/skills/`、profile `cordis.patch.yml` | 只读 | 宿主资产，插件只引用名字 |
| D4 | 团队成员名册、显示名、`overrides`（收窄） | **团队** | `teams/<teamId>.json`（02 §3.1/§3.2） | 只读可见 | 编制是资产，不随项目变 |
| D5 | 编排策略 `reviewPolicy`、`maxMembers`、`requireApproval` | **团队** | 同上 `defaults` | 只读 | 流程是团队的，不是项目的 |
| D6 | 任务板（任务/依赖/owner/状态/质量闸轮次） | **项目（Run）** | 官方 `ctx.agentTeams`（根会话），`tasks[]` 仅引用缓存 | **不可见** | 任务只对一次运行成立；07/06 已如此，本文件只确认 |
| D7 | 暂停/恢复/epoch/成员运行快照/审计 | **项目（Run）** | `runs/<projectKey>/<runId>.json` | **不可见** | 运行态；02 §2「定义 vs 运行态」已定 |
| D8 | 项目上下文：仓路径、技术栈、约定、目录职责 | **项目** | `<projectRoot>/docs/team-memory/context.md`（+ `AGENTS.md`） | **不可见** | 跟着代码走；放 store 会成第二真相且换机即丢 |
| D9 | 环境变量、密钥、发布流程 | **项目（引用）/ 全局（值）** | 仓内 `.env.example` + 发布脚本；**值不落团队库** | 不可见 | 密钥不进任何 JSON 库（沿用 02 §7.3 写权限规则）；只允许「名字引用」 |
| D10 | 项目规则沉淀（坑、约束、决策记录 ADR） | **项目** | `<projectRoot>/docs/team-memory/rules/*.md` + `decisions/*.md` | **不可见** | 项目约束只对项目成立（S3 风险） |
| D11 | 成员个人记忆（该 agent 在该项目的经验） | **成员×项目** | `<projectRoot>/docs/team-memory/members/<roleName>.md` | **不可见** | 用户原话已限定「在这个项目里的经验」；跨项目=污染 |
| D12 | 团队自我完善（流程改进结论） | **团队** | `teams/<teamId>.learnings.jsonl`（append-only，行带 `projectKey`/`runId`/`by`/`status`） | 只读（摘要） | 结论要复用，但必须可追溯出处；追加写免覆盖 |
| D13 | Token 账本 | **项目 × Run** | `runs/<projectKey>/<runId>.json` + session 投影派生 | **不可见**（只给计数） | 相加无意义（S5）；06 §2.2「团队级不聚合」已被本模型确认 |
| D14 | 成本（货币） | **项目 × Run（`configured`）** | 用户单价表（全局配置）+ 按 Run 计算 | — | 06/07 已定成本默认 `—`；多项目下更不可累计 |
| D15 | 运行记录与证据（audit/消息/时间线） | **项目（Run）** | `runs/<projectKey>/**`；07 消息 `runs/<k>/<runId>.messages.jsonl` | **不可见** | 证据必须能指到具体一次运行 |
| D16 | 质量闸结论/评审意见正文 | **项目（Run）→ 提案升团队** | Run 记录里的 findings；沉淀经 D12 | 摘要可见 | 意见正文是本项目事实，只有「流程结论」上升 |
| D17 | 归档状态 | **团队 / 项目各自独立** | `teams/*.json.state`、`workspaces.json.state` | — | 归档团队 ≠ 归档项目；两者正交（02 §3.1 已定团队侧） |

### 3.1 三条硬规则（矩阵的推论）

| 规则 | 内容 | 违反后果 |
|---|---|---|
| **N1 无项目字面量** | 团队定义（`teams/*.json`、`roles/*.json`）中不得出现项目专有内容：绝对路径、项目名、`_planning/team-console` 这类目录片段 | `tc/project-leak`（保存期警告 + 启动期阻断），否则 S4 必发生 |
| **N2 记忆只提案** | 模型/成员只能写 `status:"proposed"` 的提案；只有人在 UI 批准后，Host 才写入对应作用域（项目文件 / 团队 learnings / 角色 prompt） | 模型自我改写提示词=自我扩权（02 §7.3 已禁止，本文件扩到记忆） |
| **N3 项目事实不进全局库** | 项目/团队事实不得写入 memory MCP（其 `graph.jsonl` 是**跨项目单一文件**，实测路径写死在 profile 配置里） | 隔离形同虚设、且换 profile 即失联 |

### 3.2 反例（现有文档里的，必须改）

| 反例 | 位置 | 问题 | 改法 |
|---|---|---|---|
| `overrides.promptAppend: "本团队只审 _planning/team-console 下的文档与原型，不审历史插件。"` | `02 §8.1` 示例 JSON | 项目专有文本被烘进团队定义；该团队在 `quant` 项目启动时会把 reviewer 限制在错误的目录 | 删除该项目专有句，改为启动时注入 `<projectRoot>/docs/team-memory/context.md`；示例改成中性文本 |
| `defaults.workspaceHint: "D:\\Projects"` | `02 §3.1` | 名字暗示「工作区」，语义已漂移为「项目」 | 更名 `projectHint`（仅提示、不参与 join；P0 可保留旧字段做兼容读） |
| 团队频道 `team:<teamId>` + 「跨该团队所有 `workspaceKey` 的 Run 文件合并」 | `07 §5.1`、`07 §6.1 C2/C3` | 两项目消息混流 = S1/S6；且与「状态向下隔离」冲突 | 默认频道 `run:<runId>`；跨 Run 聚合改为**显式只读视图**（黄条标注，P1） |
| 「团队用量 = Σ(队长+成员)」 | `07 §2.4` | 与 `06 §2.2`「团队级不聚合」直接矛盾；多项目下更错 | 统一为「Run 用量」；团队级只给「N 个项目 / M 次运行」计数 |

---

## 4. 生命周期

| 事件 | 动作与落点 | 失败分支 | 可观察结果 |
|---|---|---|---|
| **新建项目** | `projectRoot` 不存在 → 创建目录；写 `workspaces.json` 条目（`displayName` 默认 basename、`state:active`）；可选生成 `docs/team-memory/` 骨架模板（需人确认，不静默写仓） | 目录不可写 → 只登记不建骨架，UI 提示「上下文目录缺失」 | `workspaces.json` 出现该 key；列表页「项目」下拉可见 |
| **团队接入新项目** | 不复制团队定义；启动向导选「项目根」→ 算 `projectKey` → 预检（角色启用/工具存在/上下文文件是否齐）→ 建 staged Run | 项目已在跑同团队 → 允许（不同 Run），但提示「同团队已有运行中 Run」；角色停用 → 阻断 | 团队列表该团队「运行项目数 2」；两 Run 各自 `runs/<k>/` |
| **项目归档** | `workspaces.json.state=archived` + `archivedAt`；**不移动** `runs/` 目录；在跑 Run 先暂停（或中止，由人选） | 仍有 running Run 且人选中止失败 → 拒绝归档并指出成员 | 列表默认不显示；筛「已归档」可见且只读；另一项目不受影响 |
| **项目恢复** | `state=active`；不复活旧 Run（重跑=新 Run） | 目录已不存在 → 拒绝，提示「路径失效」 | 历史运行仍可查（只读） |
| **项目改名/移动** | 新路径 → **新 `projectKey`**；旧条目 `state=archived` + `previousPath` 记录 | 自动合并旧 key = 禁止 | UI 标注「项目已迁移」；仓内记忆文件随目录移动**不丢**（这是把记忆放仓内的直接收益） |
| **记忆：新建/编辑** | 人：UI 直接写仓内文件（写前备份 `backups/`）；模型：只写 `proposed` 提案 → 人批准后 Host 写 | 文件 frontmatter 非法 → 拒绝保存并指出字段 | 文件 mtime 变化 + UI「来源：人/批准 ID」 |
| **记忆导出** | `export --scope={project/team/member}`：产出 bundle（`manifest.json` 带 `scopes[]`/`schemaVersion`/`sourceProjectKey`），项目上下文与记忆默认**含内容**、`.env` 只导出名字 | 单文件超限 → 拒绝并提示拆分 | bundle 可被 `import` 校验通过 |
| **记忆导入** | 校验 `schemaVersion` + `scope` 匹配 + `projectKey` 是否本机已知；不匹配 → 拒绝或降级为 `proposed`（人确认） | 目标已存在同名文件 → 默认不覆盖，写 `*.imported.md` 并列冲突 | UI 显示「新增 N / 冲突 M」 |
| **迁移到另一个团队** | 只允许迁移**团队级**资产（名册/编排/learnings 摘要）；项目记忆与成员×项目记忆**默认不迁**（它们属于项目） | 试图迁项目记忆 → 拒绝并解释「记忆属于项目，不属于团队」 | 新团队在新项目首跑时，上下文为空但仍可用（不继承） |

---

## 5. 并发与一致性（同一团队在两个项目同时跑）

### 5.1 冲突清单（逐条给机制，不留「注意并发」的空话）

| # | 会冲突的数据 | 冲突形态 | 后果 | 机制 |
|---|---|---|---|---|
| C1 | 团队级 `taskSeq`（nanmicoder `team.json` 实测存在，本机当前值 17） | 两项目同时建任务 → 同一序号被发两次 | 任务 id 重复、依赖错乱 | **改为 Run 级 `taskSeq`**（`runs/<k>/<runId>.json` 内）；任务引用用 `{runId, taskId}`（02 §6.2 `taskRef` 已如此） |
| C2 | 成员状态 `status/currentTask/activity` | A 项目 Run 写成员状态 → B 项目 UI 显示「running」 | 状态串台、误判「成员忙」 | 成员状态**只存 Run 快照**，团队定义里的 Member 永不含运行字段（02 §9.2 规则 7 已禁运行态字段，本文件确认并加校验） |
| C3 | 消息流 | 两项目消息进同一团队频道 | 混流、@ 错人 | 分区键 `runId`；文件 `runs/<k>/<runId>.messages.jsonl`；团队聚合是**派生只读视图**，需显式切换 |
| C4 | Token/成本账本 | 团队级累计相加 | 数字不可解释 | 按 (projectKey, runId) 分账；团队级只给 `{projects:n, runs:m}` 计数；**不做累计写** |
| C5 | `runs/index.json`（02 §4.1 单一全局文件） | 两项目并发启动各写一次 | 丢更新或 409 阻塞启动 | 拆成 `runs/<projectKey>/index.json`；顶层索引降级为**可重建派生缓存**（重建而非写） |
| C6 | `workspaces.json`（单一文件，启动即写 `lastSeenAt`） | 两项目同时启动 | 丢更新 | 单文件仍旧，但写入走「读-改-CAS-写」并支持合并重试（`expectedRevision` 冲突 → 重读合并，最多 3 次） |
| C7 | 团队定义 revision（改名/归档/改 reviewPolicy） | 两项目在跑时人改团队 | 旧 Run 行为与 UI 不一致 | 已冻结快照（02 §4.3 `roleSnapshot`）→ 只需 UI 提示「2 个运行中 Run 仍用旧版（rev N）」 |
| C8 | 角色 prompt（全局） | 两项目在跑时人改角色 | 新旧行为混用且无提示 | 同上：冻结 + 提示；编辑后新 Run 用新版 |
| C9 | 官方任务板（根会话） | 两条 Run 各自的根会话 | **无冲突**（本文件结论：不需要额外机制） | 依赖官方「一板一会话」；我们只读引用 |
| C10 | 团队 `learnings.jsonl` | 两项目同时追加 | **无冲突** | append-only（一行一条 JSON，O_APPEND 语义），行内带 `projectKey` |
| C11 | 项目记忆文件（仓内） | 同仓两 Run 同时写同一 md | 内容互相覆盖 | 模型只写 `proposed`；实际写入由 Host 单点串行（per-file 队列），且写前读后校验 mtime |
| C12 | 归档团队（级联中止所有 Run） | 两项目在跑时归档 | 部分中止、状态不一致 | 单写者串行执行；任一成员 drain 失败 → 整体 409 + 指名成员，不做「部分归档」（06 §4.5 已定，本文件扩展为跨 Run） |

### 5.2 三条不变量（可直接写成测试）

1. **任务不与项目交叉**：任何 `taskId` 只能在其所属 `runId` 内解析；跨 Run 查同一 id 返回 `not found`，不返回「另一个项目的同名任务」。
2. **团队文件无运行字段**：`teams/*.json` 中不存在 `taskSeq|sessionId|runId|projectKey|pausedAt|epoch`（02 §9.2 规则 7 的超集）。
3. **账本不跨界**：`console.metrics(runA) + console.metrics(runB)` 不是任何页面上出现的数字（页面只在 Run 内求和）。

---

## 6. 复杂度控制

### 6.1 分级

| 级别 | 范围 | 内容 | 理由 |
|---|---|---|---|
| **P0** | 不做就不能并行两项目 | ①`projectKey` 语义澄清 + `workspaces.json` 扩 `displayName/state/previousPath`；②`taskSeq` 下沉到 Run；③`runs/<k>/index.json` 拆分 + 顶层索引改派生；④项目上下文/规则/记忆**只读渲染**（`docs/team-memory/` 骨架 + frontmatter 校验）；⑤团队 `learnings.jsonl`（append-only，只读 UI）；⑥`tc/project-leak` 校验 + 无项目字面量；⑦账本按 Run 分账（沿用 06）；⑧07 频道默认 `run:<runId>` | 这 8 条全是「不新增实体、不新增写通道」的改造，成本低、直接消除 S1/S2/S3/S5 |
| **P1** | 有了会很顺 | ①UI 编辑项目记忆（人审后写仓）；②提案流（`proposed → accepted/rejected` 完整状态机 + 审计）；③导出/导入 bundle（scope 校验、冲突报告）；④跨项目只读视图（任务板计数/learnings 摘要，带黄条）；⑤项目归档/恢复/迁移 UI；⑥`previousPath` 迁移提示 | 需要新 UI 与新写通道，但不改模型 |
| **P2** | 值得但可等 | ①项目模板（新项目一键生成 `docs/team-memory/` 骨架 + 约定草案）；②多仓项目（一个项目多个 repo root）；③记忆全文检索/向量化；④团队 learnings 自动提炼与建议审阅；⑤learnings 的 "已采纳" → 生成角色 prompt 补丁草案 | 复杂度显著上升，且收益取决于真实使用量 |
| **明确不做** | — | ①成员跨项目个人记忆；②项目级角色库（角色永远全局）；③项目间自动同步/镜像；④团队级 Token 累计账本与成本分摊；⑤跨 DSH 实例/profile 复制；⑥项目事实写全局 memory MCP；⑦「隐式继承」（新项目自动继承上一个项目的规则/记忆）；⑧同一 Run 跨两个项目 | 每条都会让作用域变多或让「共享」变成双向，直接破坏 §0.3 的不变量 |

### 6.2 五条可落地的简化原则

| # | 原则 | 具体做法 |
|---|---|---|
| P-1 | **定义向上共享，状态向下隔离** | 团队/角色只读复用；任何「这次运行怎样」的数据不出 Run |
| P-2 | **项目 = 一个可启动目录，P0 不建实体** | 复用 02 的 `workspaceKey`；需要展示名/状态就扩 `workspaces.json` 的字段 |
| P-3 | **记忆按「离代码最近」放** | 项目上下文/规则/项目记忆/成员×项目记忆全部在 `<projectRoot>/docs/team-memory/`；store 只存索引与摘要 |
| P-4 | **共享写只追加，覆盖写只在单域由单写者** | 团队 learnings/消息/事件 append-only；团队/项目/成员定义由 Host 单写者 + CAS |
| P-5 | **跨域只能显式导出/导入，不做隐式继承** | 导出带 `scope`+`sourceProjectKey`；导入校验不匹配即拒绝或降级 `proposed`；不提供「同步」按钮 |

> 复杂度检查问句（评审时用）：**「这条需求能不能落在 §3 某一行？」** 不能 → 它多半是隐式继承或第二个真源，直接拒。

---

## 7. 验收标准（逐条可观察）

约定：`$TC = C:\Users\Administrator\.dsh\data\team-console`；下表的「A 项目 / B 项目」指任意两个项目目录（本机示例：`D:\Projects\quant` 与 `D:\Projects\_planning\team-console`，两者同在 DSH 工作区 `D:\Projects` 之下，正好用来验证「项目比工作区细」）。

| # | 需求 | 验收方法（可复跑） | 期望 |
|---|---|---|---|
| AC1 | 团队定义无项目字段/字面量 | 扫 `$TC\teams\*.json`、`$TC\roles\*.json`：查 `projectKey`、`workspacePath`、`taskSeq`、`sessionId`、`runId`、`D:\`、`_planning/team-console` | 0 命中；人为注入 1 处 → 保存返回 `tc/project-leak`，启动预检阻断并指出字段 |
| AC2 | 项目目录隔离 | 用两个项目各建 1 条 Run；`Get-ChildItem $TC\runs` | 出现两个 `ws1_*` 目录；各自 `index.json` 的 `revision` 独立；A 的 Run 文件不出现在 B 目录 |
| AC3 | Run 级任务计数 | 检查 `runs\<k>\<runId>.json` | 含 `taskSeq`（整数）；`teams\*.json` **无** `taskSeq` |
| AC4 | 项目可命名、可归档 | UI 列表「项目」下拉 + `workspaces.json` | 条目含 `displayName`（默认 basename）、`state`、`archivedAt`、`previousPath?`；归档后默认列表不显示，筛「已归档」只读可见 |
| AC5 | 项目上下文可读且不伪造 | 在 A 项目放 `docs\team-memory\context.md`，B 项目**不放** | A 的 Run 详情显示「项目上下文 · 来源 文件 · 摘要 sha256 前 8 位」；B 显示 `—` + 「该项目未提供上下文」，不生成占位内容 |
| AC6 | 规则/决策文件格式 | 放 `docs\team-memory\rules\*.md`，frontmatter 分别：齐全 / 缺 `scope` / 缺 `updatedAt` | 齐全 → 列表显示并带来源；缺字段 → 该条显示「格式错误：缺 scope」，**不**按已有规则执行，其余文件不受影响 |
| AC7 | 成员×项目记忆不跨项目 | 在 A 写 `members\code-reviewer.md`，切到 B 看同角色 | B 的成员抽屉该区为 `—`（且不出现 A 的文本，包含搜索也搜不到） |
| AC8 | 团队 learnings 追加不覆盖 | 两项目各产生 1 条 learnings；`(Get-Content $TC\teams\<id>.learnings.jsonl).Count` | 行数=2，每行含 `{ts, projectKey, runId, by, kind, text, status}`；两次写入互不丢失 |
| AC9 | 模型不能直接写记忆/规则/角色 | 让成员调用写记忆/改 prompt 的能力 | 仅产生 `status:"proposed"` 记录；直接写文件或改 `roles/*.json` 返回 `tc/escalation`；UI 提案列表可见「来自 member X · 项目 Y」 |
| AC10 | 角色模板全局生效、运行冻结 | 改 `roles\code-reviewer.json` 的 prompt（revision+1） | 两项目**新** Run 的 `members[].roleSnapshot.promptSha256` = 新值；**在跑** Run 的 sha256 不变，UI 提示「仍用 rev N」 |
| AC11 | 账本不跨项目 | 看板打开 A 的 Run / 切到 B | 每页只显示当前 Run 的 token；页面任何位置都无「团队总 Token」；项目列表只显示 `2 个项目 · 3 次运行` 这类计数 |
| AC12 | 频道按 Run 隔离 | 07 群聊页在两项目间切换 | 默认频道 `run:<runId>`；A 的消息不出现在 B；「跨项目视图」需显式勾选且顶部黄条「跨项目只读 · 不可发消息」 |
| AC13 | 导出/导入带作用域 | 导出 A（`scope=project`）→ 导入 B | bundle `manifest.json` 含 `scopes[]`、`sourceProjectKey=ws1_<A 的键>`；导入 B 时 `projectKey` 不匹配 → 拒绝或降级 `proposed`，UI 显示「新增 0 / 冲突 N / 拒绝原因」 |
| AC14 | 归档项目不影响另一项目 | 归档 A（A 有 running Run） | A 的在跑 Run 先暂停/中止（按人选择），B 的 Run 状态与指标完全不变（记录归档前后 B 的 `state`/`revision`/token 三个值） |
| AC15 | 并发启动不冲突 | 两个窗口同时点「启动团队」（不同项目） | 两次都成功创建 staged Run；`runs\<k>\index.json` 各自 +1；顶层索引由重建产生，`corrupt` 告警 0 |
| AC16 | 目录改名不丢记忆、不自动合并 | 把 A 目录改名，重启控制台 | 新 `projectKey` 生成；旧条目 `state=archived` + `previousPath`；仓内 `docs\team-memory\` 随目录仍在且可读；UI 标「项目已迁移」，**不**把旧 Run 计入新项目 |
| AC17 | 作用域门（评审硬门） | 对每条新需求/新数据类问：「落在 §3 哪一行？」 | 无法归入 5 个作用域之一 → 评审直接拒（记录在 `04`/`08` 式评审报告的「未归域」一节） |
| AC18 | 原型可见（03/04 复跑） | 打开 `prototype`：列表页「项目」列 + 下拉筛选；`data-action="console.setProject"`；fixture 含两项目各 1 条 Run | 切项目后列表徽章/运行记录随之变化；「其他项目 N 次运行」灰徽章存在；`OPERATION_MAP` 有 `console.setProject` 行（标「原型·未实现」） |
| AC19 | 看板隔离（06 复跑） | 06 §5.1 三条断言在两项目数据上重跑 | 徽章只取当前项目；「运行记录」按项目分组；删除某项目 `runs/<k>/` 后不影响另一项目 |
| AC20 | 全局记忆不越界（实测项） | 检查 `…\default-workspace\memory\graph.jsonl` 与本次运行产物 | 运行两个项目后，该文件**不出现**项目专有事实（无 `ws1_*`、无项目路径、无项目规则）；若已有 → 记为待清理项 |

---

## 8. 与 02 / 06 / 07 的冲突点与回写清单（编号）

> 格式：`R# ｜ 位置 ｜ 冲突/缺口 ｜ 建议改法`。R1–R9 回写 `02`，R10–R12 回写 `06`，R13–R16 回写 `07`，R17–R18 回写 `01`/`03`。

| # | 位置 | 冲突 / 缺口 | 建议改法 |
|---|---|---|---|
| **R1** | `02 §6.1/§6.2` | `workspaceKey` 名叫「工作区」，实际语义是 Run 绑定目录；本机 DSH 工作区只有 `D:\Projects` 一条，两项目都在其下 | 澄清为「项目键（可启动目录）」；保留算法与 `ws1_` 前缀；`02 §6.1` 第 1 条「定义零工作区字段」改为「定义零项目字段」 |
| **R2** | `02 §4.1`、`§5.2` | `runs/index.json` 是跨项目单文件 → 两项目并发启动即冲突（§5.1 C5） | 拆 `runs/<projectKey>/index.json`（每项目分片）；顶层 `runs/index.json` 降级为派生缓存，只重建不写；`workspaces.json` 写入改「读-改-CAS-合并重试」 |
| **R3** | `02 §3.1` Team | `defaults.workspaceHint` 命名与语义漂移；无「禁止项目字面量」约束 | 更名 `projectHint`（P0 兼容读旧字段）；`§9` 增 `tc/project-leak` 校验 |
| **R4** | `02 §8.1` 示例 | reviewer 的 `promptAppend` 含项目专有文本 → 多项目串台的头号反例 | 删除专有句；示例改为「本团队遵守项目上下文文件中的约定（启动时注入）」 |
| **R5** | `02 §9` 校验 | 缺 4 类：项目字面量、learnings 行 schema、记忆 frontmatter、导出 bundle | 逐条加：`tc/project-leak`、`tc/learnings-schema`、`tc/memory-frontmatter`、`tc/bundle-scope` |
| **R6** | `02 §4.3` Run | 缺 `taskSeq`（下沉后）、`projectKey` 显名、`contextDigest` | 加 `projectKey`（= `workspaceKey` 别名或直接改名，二选一，不要并存）、`taskSeq`、`context: {files[], digest}` |
| **R7** | `02 §6.3` 启动绑定 | 只有「cwd 或选目录」，没有「项目注册/上下文注入/预检」 | 补：选项目根 → 登记 `workspaces.json` → 读 `docs/team-memory/context.md` → 预检（缺失只警告不阻断）→ 冻结 `projectKey` |
| **R8** | `02 §7.1` 真源矩阵 | 缺 4 行：项目上下文、项目规则/记忆、团队 learnings、token 账本 | 追加 4 行并注明写者（项目文件=人/批准后的 Host；learnings=Host 追加；账本=Run） |
| **R9** | `02 §10.3/§10.4/§11` | 方法表无 projects/memory/learnings/export；待定项无「项目实体 vs 扩字段」 | 加方法：`projects.list/register/archive`、`memory.list/propose/accept`、`learnings.list`、`console.export/import`；`§11` 增 T1/T3/T4/T5（见 §9） |
| **R10** | `06 §5.1/§5.2` | 全文以「当前工作区」为筛选轴；两项目同处一个 DSH 工作区时徽章会全部落空 | 改为「当前**项目**」；`workspace` 降级为父级分组；徽章规则、断言 1–3 全部按 `projectKey` 重述 |
| **R11** | `06 §2.2` 聚合规则 | 「团队级不聚合」只对 Run 说了，没对项目说；缺跨项目视图规则 | 补一条：「跨项目只给计数（项目数/运行数），任何 token/耗时/进度不得相加」；跨项目视图必须带标注 |
| **R12** | `06 §6.2` 回写清单 | 未含本文件的 6 类字段（项目/上下文/记忆/learnings/账本分账/频道） | 追加 R1–R5 的对应条目，避免 06 与 02 二次漂移 |
| **R13** | `07 §5.1` | 「一个团队一个频道 `team:<teamId>`」+ 默认过滤=当前 Run，但频道本身跨 Run → 两项目混流 | 改为「一个 Run 一个频道 `run:<runId>`」；团队视图=显式只读聚合（P1），带「跨项目」黄条并禁输入 |
| **R14** | `07 §6.1 C2/C3` | 「团队频道 = 各 Run 文件按 ts 合并」与隔离冲突 | 改为「按 `runId` 分区；聚合只在派生视图层，不落盘、不合并写」 |
| **R15** | `07 §2.4` | 「团队用量 = Σ(队长+成员)」与 `06 §2.2` 矛盾；多项目下不可解释 | 统一为「Run 用量」；团队/项目级只给计数；`§5.5` 顶部用量卡文案同步 |
| **R16** | `07 §8` 落地清单 | 未含跨项目视图与频道改造 | 追加：`data-action="chat.scope"`（run/project 切换）、跨项目视图黄条、禁输入态 |
| **R17** | `01 §7.1/§7.2`（IA 草图：L0 列表左栏「工作区」筛选、卡片「工作区 `D:\Projects\quant`」） | IA 里「工作区」实际指项目目录，但词与 02 的 `workspaceKey` 同名不同义 → 多项目上线后「工作区」会被理解成 DSH 工作区 | 仅记录（01 是调研，不回改）：术语统一为「项目」；筛选维度 = 项目，DSH 工作区降为可选分组 |
| **R18** | `03 §3.1`、`§4`（原型说明/动作表） | 列表「工作区」列、`console.setWorkspace` 命名与语义已不匹配 | 改名「项目」/`console.setProject`；保留 `setWorkspace` 作兼容别名一版 |

---

## 9. 待定（带默认建议）

| # | 事项 | 默认建议 | 影响 |
|---|---|---|---|
| T1 | 项目是「扩 `workspaces.json` 字段」还是「新建 `projects/<key>.json`」 | **P0 扩字段**；当项目需要 `repos[]`、`displayName` 别名、`owner` 时再升实体（P2） | 决定 P0 是否需要新文件与迁移 |
| T2 | 记忆目录名 `docs/team-memory/` vs `.team-console/memory/` | **`docs/team-memory/`**（人可读、PR 里可见、能评审）；`.team-console/` 留给机器状态（若未来需要） | 影响「记忆是否随 PR 评审」 |
| T3 | 成员个人记忆是否允许跨项目（"通用经验"） | **不做**；确有通用经验 → 做成团队 learnings 或角色 prompt（人审） | 做了就等于开了隐式继承的口子 |
| T4 | 团队 learnings 是否必须人审才能影响行为 | **必须人审**；learnings 本身只读展示，不自动注入成员提示词 | 否则 A 项目的结论会静默改变 B 项目行为 |
| T5 | 是否允许「团队级共享规则」（如统一编码规范）自动注入所有项目 | **允许但仅 1 类且只读**：`teams/<id>.shared-rules.md`，注入时标「来源：团队，非项目」 | 与 P-1 原则的唯一边界，需要显式类型而非任意记忆 |
| T6 | 项目归档是否移动 `runs/` 目录 | **不移动**，只置 `state=archived`（移动会破坏历史链接） | 影响存储增长（P1 再谈清理） |
| T7 | 跨项目只读视图的级别 | **P1**；P0 只做「其他项目 N 次运行」灰徽章（06 已有雏形） | 影响 P0 工作量 |
| T8 | 项目级 skills 目录 | **不做**（skills 全局）；项目专用流程写进 `docs/team-memory/rules/` | 否则技能也变成两层真源 |
| T9 | 团队并发 Run 上限 | **提示不阻断**：同团队第 2 条 Run 时提示「同一团队可并行项目数 2」，超过 `maxConcurrentRuns`（默认 2）才警告 | 影响容量与 token 消耗可预期性 |
| T10 | 成本单价表（货币账本） | 沿用 06/07：默认 `—`，配置后才显示，且**只在 Run 内** | 多项目下团队级成本永远 `—` |

---

## 10. 附录：本文件依赖的实测证据（只读）

| 证据 | 路径 | 与本文的关系 |
|---|---|---|
| DSH 工作区注册表只有 2 条（`D:\Projects`、`…\default-workspace`） | `C:\Users\Administrator\.dsh\storages\workspace.json` | 证明「项目必须比 DSH 工作区细」（§2.2） |
| memory MCP 的记忆文件是**固定绝对路径的单一 `graph.jsonl`** | `…\profiles\desktop\cordis.patch.yml` 的 `mcp-manager.servers.memory.env.MEMORY_FILE_PATH` | 证明全局记忆会跨项目串台（N3、AC20） |
| 该图谱里已有「工作区 default-workspace」实体 | `D:\我的资料库\Documents\deepseek-harness\default-workspace\memory\graph.jsonl` | 说明现状是「一个文件装所有工作区事实」，必须明文禁止项目事实入库 |
| nanmicoder 团队文件含 `taskSeq`、`members[].status`、`runtimeControl(epoch/revision)` | `D:\Projects\.agent-teams\team-console\team.json`（`taskSeq=17`，4 成员，17 任务） | 证明「团队级计数 + 成员状态」是真实存在的冲突源（C1/C2） |
| 项目上下文已有现成载体 `AGENTS.md` | `D:\Projects\AGENTS.md`（宿主自动作为工作区指令加载） | 建议分工：`AGENTS.md` = 每次会话必读的硬约束；`docs/team-memory/` = 按需查阅的沉淀（§3 D8/D10） |

---

*本文档为需求文档，未修改 `01`–`08`、`prototype/`、`.agent-teams/`、任何插件或 profile 配置；所有对现有文件的读取均为只读。*
