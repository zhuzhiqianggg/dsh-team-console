# 07 · 协作能力规格：沟通流 / 成员卡片 / 任务时间线 / 多 agent 群聊

> 任务：`t10`（arch）· **只读**：未修改 `prototype/`、`01`–`06` 或任何插件；仅新增本文件
> 依赖：`01-research.md`、`02-data-model.md`、`06-monitor-spec.md`、`03-prototype-notes.md`（t8 已实现看板）
> 环境：DSH 0.3.0-rc.1；`@nanmicoder/dsh-agent-teams@0.1.33`；官方 `dsh-agent-team` / `dsh-subagent` / `dsh-session` / `dsh-token-meter`
> 截图核对：实读 `[nm]assets/ui.png`（活动面板：队长卡/成员列表/沟通区入口）与 `attachment a7939b…`（真实控制台：成员卡 + 指标 + DAG，输入 5.0M / 缓存读 183.2M / 命中 97.3%）；**任务时间线、DSH-bots 群聊两张原图未在可读位置确认**（见 §9），按任务描述逐项对照并标注。

---

## 0. 结论与定位

1. **只有一套消息模型**：`Message` 同时服务「沟通流（只读）」与「群聊（可输入）」，两者是同一数组的两个视图（§1、§5）。绝不建两套。
2. **消息能真取，但来源分三档**：
   - 官方模式：接收方会话的 `user/message` 事件，`source.kind='agent-message'`（发送者 `senderSessionId`）与 `'subagent-settled'`（完成通知）——**真取**，带 `event.time`/`seq`。
   - nanmicoder 模式：`inbox/<key>.jsonl` 每行一条 `{id,from,to,content,ts,…}`——**真取**（磁盘即真源）。
   - 它自己的 `agent-teams/*` 会话事件**不可依赖**：`appendTeamEvent` 只在事件类型属于 `KNOWN_SESSION_EVENT_TYPES` 时写入，而 `agent-teams/*` 不在该表（实测表内只有 `team/task|team/member|team/mode|team/message/*`），所以在这版宿主上被静默丢弃（`[nm]lib\events.js:26-47`）。
3. **任务时间线的时间可以是真的，但必须标 derived**：官方任务记录没有时间字段，但每次状态变更都会追加一条 `team/task` 事件，`SessionEvent.time` 是 Unix ms（`dsh-session/src/types.ts:498-505`）→ 用事件时间做状态转移时间，标 `derived`；拿不到就 `—`（§4）。
4. **Token 映射清晰，成本基本是 N/A**：四桶按会话聚合，**Run 用量 = 本次 Run 的队长 + 成员之和**（未知不补 0）；团队/项目级只给计数（项目数/运行数），**不做 token 求和**（`06 §2.2`、`11 §2.4`）。**DSH 没有任何货币价格**（token-meter 的 "pricing" 是图像/文件 token 计价，`route-pricing.ts:1-6`；README 明确「occupancy 不是账单」）→ 成本默认 `—`，只有用户配置单价表才显示并标 `configured`（§2.4）。
5. **成员卡片计数与 t7 六态严格同源**：交付/失败/取消/进行中/等待都从同一个 `state` 派生；官方来源没有 failed/cancelled → 显示 `—`，不显示 0（§3）。
6. **群聊的"发送"是第二阶段的真实能力**：`runs.sendMessage` 默认写给队长会话（人类发言），@成员则走 `subagents.prompt/sendMessage` 且**不伪造 captain 身份**；原型标「模拟」，输入框旁常显说明（§5.6）。

---

## 1. 消息模型（唯一模型）

### 1.1 字段

| 字段 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `schemaVersion` | int | ✓ | 恒 `1` | |
| `id` | string | ✓ | 自有：`^msg_[0-9A-HJKMNP-TV-Z]{10,26}$`；导入：`nm:<uuid>` / `dsh:<sessionId>:<seq>` | 全局唯一；导入保留来源前缀，便于回溯 |
| `teamId` | string | ✓ | 引用存在 | |
| `runId` | string \| null | ✓ | 引用存在或 `null` | 团队级系统消息（归档/恢复）为 `null` |
| `ts` | string | ✓ | ISO-8601 UTC | 来源时间；无时间则**不生成消息** |
| `tsSource` | enum | ✓ | `event｜jsonl｜runlog｜local` | 诚实标记（`local` 仅原型夹具） |
| `from` | string | ✓ | 1–64 | 显示名（`arch` / `reviewer` / `user` / `system`） |
| `fromSessionId` | string? | | | 官方来源必填 |
| `to` | string[] | ✓ | 1–32 项 | 收件人显示名；空数组非法 |
| `toSessionIds` | string[]? | | 长度一致 | |
| `kind` | enum | ✓ | `assign｜report｜direct｜system｜handoff` | 语义见 §1.2 |
| `subtype` | string? | | ≤32 | 仅 `system`：`settled｜paused｜resumed｜archived｜gate_escalated｜delivery_blocked｜error` |
| `taskId` | string? | | 引用存在 | 关联任务；`handoff` 必填 |
| `text` | string | ✓ | 1–8000 字符 | 原生更长时截断并置 `truncated:true` |
| `truncated` | bool? | | | 仅导入超长消息 |
| `deliveryState` | enum | ✓ | `queued｜claimed｜delivered｜read｜discarded｜failed` | 语义见 §1.3 |
| `evidence` | Evidence[] | ✓ | 0–8 项 | 可核查锚点 |
| `sourceKey` | string? | | | 导入去重键（见 §1.4） |

`Evidence = { type: 'session-event'｜'jsonl-line'｜'task'｜'run-event'｜'manual', ref: string, at?: ISO, note?: string }`

### 1.2 kind 语义（决定筛选、颜色、默认收件人）

| kind | 谁产生 | 判定 | 默认收件人 | 例子 |
|---|---|---|---|---|
| `assign` | 队长/系统 | 派工、改派、重新分配 | 成员 | 「t4 转派给 reviewer」 |
| `report` | 成员 | 成员向队长汇报（内容由成员写） | 队长 | 「T4 评审完成，2 条 medium」 |
| `direct` | 成员/人 | 点对点指导（人与成员、成员与成员） | 指定成员 | 「先看 asar 里的 README」 |
| `system` | 运行时 | 完成通知、暂停/恢复/归档、闸升级、错误 | 团队（broadcast） | 「成员 reviewer 结束（completed）」 |
| `handoff` | 成员 | 任务转交（带 attempt/from） | 接手成员 | 「T4 交接给 qa」 |

> nanmicoder 的消息**没有 kind 字段**，其客户端用启发式分类（`to==='captain'→reports`、`from in {captain,user}→assignments`、其它 `direct`、文本前缀→`system`，`[nm] client/team-running.js:199-232`）。我们**显式存 kind**；导入时用同一套启发式并把结果标 `derived`（`evidence.note='kind:heuristic'`）。

### 1.3 deliveryState 语义

| 值 | 含义 | 来源 |
|---|---|---|
| `queued` | 已写入邮箱，未投递 | nanmicoder：无 `deliveryClaimedAt/deliveredAt` |
| `claimed` | 被投递者认领，未确认送达 | nanmicoder `deliveryClaimedAt`（60s 租约，`[nm]lib\state.js:26,598-605`） |
| `delivered` | 已进入接收方会话/输入 | 官方 `agent-message`/`subagent-settled` 事件已落盘；nanmicoder `deliveredAt` |
| `read` | 接收方已确认读 | 仅 nanmicoder `readAt`（官方无法确认「读」，只能到 delivered） |
| `discarded` | 过期/撤回/归档清理 | nanmicoder `discardedAt`；官方无 |
| `failed` | 投递失败 | 我方 Run 记录（`runs.sendMessage` 返回错误时） |

### 1.4 JSON 示例

```jsonc
{
  "schemaVersion": 1,
  "id": "msg_01JQ9A2B3C",
  "teamId": "t_8f3a2c19",
  "runId": "r_01JQ8Z3K9V",
  "ts": "2026-12-14T12:04:31.512Z",
  "tsSource": "event",
  "from": "reviewer",
  "fromSessionId": "cae57132-83a0-492f-a00f-af609974ed77",
  "to": ["arch"],
  "toSessionIds": ["session-6c5d88db-5e75-443b-bcbd-279afeb4c600"],
  "kind": "report",
  "taskId": "task-4",
  "text": "T4 评审完成：2 条 medium、0 blocker；建议合并前修 src/a.ts:88。",
  "deliveryState": "delivered",
  "evidence": [
    { "type": "session-event", "ref": "cae57132…#seq 41", "at": "2026-12-14T12:04:31.512Z" },
    { "type": "task", "ref": "task-4" }
  ]
}
```

### 1.5 校验规则

1. **引用完整性**：`teamId` 必须存在；`runId` 存在或 `null`；`taskId` 存在（导入时若任务已删 → 保留 `taskId` 但 `evidence.note='task-missing'`，不丢消息）。
2. **时间**：必须是合法 ISO-8601 UTC；`ts` 缺失的消息**不生成**（宁可少一条，不伪造时间）。
3. **发送/接收**：`from ∉ to`（除 `system` 广播）；`from` 必须是该 Run 的成员名、队长名、`user` 或 `system`。
4. **kind 约束**：`handoff` 必须带 `taskId` 且 `evidence` 含一条 `task`；`system` 允许 `to` 为全体成员。
5. **长度**：`text` 1–8000；导入超长 → 截断 + `truncated:true`（原长写入 `evidence.note='len:<n>'`）。
6. **不可变**：消息只追加；「撤回」= 置 `deliveryState='discarded'`（保留行）；不提供编辑。
7. **去重**（导入）：`sourceKey` 唯一；官方 = `dsh:<sessionId>:<seq>`，nanmicoder = `nm:<teamId>:<file>:<line>`，自有 = `id` 本身。
8. **排序**：`ts` 升序；同毫秒按 `(sessionId, seq)` 或 `id` 字典序；聊天视图按倒序渲染，不得改变数组顺序（分页/增量一致）。
9. **敏感内容**：消息可能含路径/密钥；UI 不做自动脱敏，但导出与日志默认**不落消息正文**（只落 id/来源），由设置「导出含对话」显式开启。

---

## 2. 真实来源核实（能取 / 只能 N/A）

### 2.1 nanmicoder `inbox/*.jsonl`

| 项 | 事实 | 证据 |
|---|---|---|
| 路径 | `<workspace>/.agent-teams/<teamId>/inbox/<sanitizeKey(agentKey)>.jsonl`，`captain` 或成员名 | `[nm]lib\state.js:4-8, 537-539` |
| 行格式 | **一行一条 JSON**，`JSON.stringify(message)+"\n"`，追加写 | `state.js:549-551` |
| 基础字段 | `{id: uuid, from, to, content: string, ts: epoch-ms}` | `state.js:527-529` |
| 递送字段 | `deliveryClaimedAt / deliveredAt / readAt / discardedAt`（epoch-ms） | `state.js:637-674` |
| 关联字段 | `taskId / attemptId / sourceTaskId / sourceAttemptId / sourceTaskStatus` | `tools.js:2191-2219`；`state.js:1312-1316` |
| 形状校验 | `isTeamMessage`（id/from/to/content 字符串，ts 有限数，其余可选） | `state.js:1300-1317` |
| 读法 | 逐行 JSON.parse；坏行跳过并回调诊断（不拖垮整个邮箱） | `state.js:561-592` |
| 限制 | `to` 是**单个字符串**（不是数组）；**无 kind**；无时间线事件；写入靠进程内 per-team 锁（跨进程不安全）；内存里 `readMailbox` 全量读文件 | `state.js:157-190`、`[nm]README_ZH.md:93` |
| 交付语义 | send_message 输出 `live｜wake｜mailbox｜duplicate`；`duplicate` 表示同内容同来源已存在 | `tools.js:2156-2165, 2193-2198` |

**结论：可真取**（只读文件即可，字段足够映射本模型：`from`/`to[0]`/`ts`/`text=content`/`deliveryState` 按四时间戳推导/`taskId=sourceTaskId ?? taskId`/`kind` 用启发式 + `derived` 标记）。

### 2.2 官方 agent-team 有没有可读 mailbox

| 候选 | 结论 | 证据 |
|---|---|---|
| 独立 mailbox 服务 | **没有**。`ctx.agentTeams` 只有 `isEnabled/setEnabled/createTask/getTask/listTasks/updateTask` | `[off-team]src\index.ts:94-161`；实机 `cordis_inspect` 一致 |
| 历史 `team/message/queued` / `team/message/delivered` | **存在但已退役**：仍可解码，但绝不投递或确认；投影忽略 | `[off-team]src\types.ts:174-191`、`README.zh.md:128-131` |
| 现行消息落点 | 接收方会话的 `user/message` 事件：`source = {kind:'agent-message', form:'relay', senderSessionId}`，正文以 `Agent <senderName> sent a message: ` 开头 | `dsh-subagent/src/continuation-messages.ts:13-20, 64-76`；`README.zh.md:189-197` |
| 完成通知 | `user/message` 的 `source = {kind:'subagent-settled', form:'notice', summary, stopReason, senderSessionId}` | `continuation-messages.ts:29-39` |
| UI 是否展示 | 官方面板明确「无邮箱时间线」 | `[off-ui]README.zh.md:89` |
| 读取成本 | 需要读**接收方**会话日志（队长 + 每个成员各一份）；冷会话需 `sessionQuery`/投影缓存 | 见 §2.3；冷读未验证（§9#3） |

**结论：官方没有「邮箱 API」，但有「消息即事件」**——从会话日志聚合即是真消息；sender 名需要 `subagents.namesOf/resolveName` 或目录 `path` 反查（日志只有 senderSessionId，冷成员可能查不到 → 名称缺失时显示 sessionId 前 8 位，不猜）。

### 2.3 会话事件能否给时间线提供真实时间

| 事实 | 证据 | 用法 |
|---|---|---|
| `SessionEvent` 每条都有 `seq`（会话内单调）与 `time`（Unix epoch ms） | `dsh-session/src/types.ts:498-505` | 所有 derived 时间的唯一锚点 |
| `team/task` 事件每次状态变更追加**整条快照**（`version:2, teamId, task`），快照自带 `revision/status/ownerId/blockedBy` | `[off-team]src\types.ts:174-191`、`61-75` | 按 taskId 取快照序列 → diff 出 `pending→in_progress→completed` 转移及时间 |
| `team/task` 属于宿主已知事件类型（可持久、可回放） | `dsh-session/src/known-event-types.ts:71` | 可以安全 fold（不违反「不新增事件类型」） |
| 成员忙碌区间 | 成员会话的 `turn/start` / `turn/end` / `step/start` 事件（均为已知类型） | 计算成员 active 时间、执行中条 |
| nanmicoder 自定义事件 | **不可依赖**：`agent-teams/*` 不在已知类型表，`appendTeamEvent` 直接 return | `[nm]lib\events.js:26-47` + `known-event-types.ts:22-88` |

**结论**：时间线时间**可以真取**（队长会话 `team/task` + 成员会话 turn 事件），但必须标 `derived`（来自事件时间，不是任务字段）；nanmicoder 模式只能退化为「最后 `updatedAt`」+ 消息 `ts`，更细的转移时间 `—`。

### 2.4 Token / 成本：四桶 → Run 与成员用量

| 指标 | 公式 | 来源 |
|---|---|---|
| 成员用量 | 该成员会话 `tokenUsage.totals` 四桶 | `dsh-token-meter/src/usage-projection.ts:14-26, 143`（wire 视图 = totals） |
| **Run 用量** | 本 Run 内 Σ(队长会话 + 各成员会话) 四桶；未知成员不补 0，标 `partial` | 同源，逐个会话读取（`sessionProjections.snapshot` / 冷兜底） |
| 团队 / 项目级 | **只给计数**：`{项目数, 运行数, 活跃 Run}`；**不显示 token/成本/耗时合计** | `11 §2.4` 的 `teamStats`（只读分片，不做求和） |
| 输入 / 输出 / 合计 | `input = uncachedInput + cacheRead + cacheWrite`；`output`；`total = input+output` | 与 `pressureFrom` 同口径（`usage-projection.ts:77-79`） |
| 缓存命中率 | `cacheRead/(cacheRead+uncachedInput)` | 派生（t7 §2.1 M4，已由截图 97.3%＝183.2/(183.2+5.0) 反向验证） |
| **成本（货币）** | **N/A** | 宿主无价格表：token-meter 的 "pricing" 是图像/文件 **token** 计价（`route-pricing.ts:1-6`），README 明确占用率「不是账单」（`dsh-token-meter/README.md:68`） |
| 可选成本 | 用户配置 `pricing: {provider/model → {inputPerMTok, outputPerMTok, cacheReadPerMTok, currency}}`；缺任一模型单价 → 整体 `—`（不部分估算） | 我们自建，标 `configured` |

---

## 3. 成员卡片

### 3.1 内容与数据

```
┌─────────────────────────────────────────────┐
│ ● reviewer        代码评审员        [运行中] │   ← activity 点 + displayName + roleName + 状态
│ 交付 3 · 失败 0 · 取消 0 · 进行中 1          │   ← 计数（派生，见 3.2）
│ [task-2 ✓] [task-4 ▸] [task-7 ⏸] +2         │   ← 任务 chips（最多 4 + 溢出）
│ ███████░░░ 3/4                             │   ← 进度 = done/assigned
│ 模型 skyze/ds-v4.1 · 上下文 21%  · 详情 ↗    │   ← 次要信息 + 入口
└─────────────────────────────────────────────┘
```

| 元素 | 字段 | 交互 |
|---|---|---|
| 头像 | `displayName` 首字（暗色用色相 hash，不用随机） | 点击 → 成员抽屉 |
| 在线点 | `activity: running｜inactive｜unknown`（t7 §1.2） | hover 显示「3 分钟前活跃」 |
| 状态徽章 | 任务结果态 `idle｜running｜failed｜done` | — |
| 计数 | 见 §3.2 | 点击 → 过滤任务列表 |
| 任务 chips | 该成员名下任务（按 running→blocked→pending→done 排序），最多 4 | 点击 → `ui.openTask(taskId)` 打开 06 §3.5 的抽屉 |
| 进度条 | `done/total`，`total=0` → `—`（不画 0%） | — |
| 用量 | `tokens.total` + 上下文百分比（M3/M6） | 点击 → 成员抽屉用量区 |
| 记忆 | 该成员×本项目已接受记忆条数（0 或不可用 → `—`） | 点击 → 成员抽屉「记忆」区（只读；提案/接受在记忆页） |
| 详情 | `ui.openMember(runId, memberId)` | 打开成员抽屉（会话/模型/工具/审计/消息） |

### 3.2 计数口径（与 t7 六态严格一致）

| 计数 | 公式 | 官方来源 | nanmicoder 来源 |
|---|---|---|---|
| 交付 | `Σ state==='done'` | `completed` | `completed` |
| 失败 | `Σ state==='failed'` | **`—`（无此态）** | `failed` |
| 取消 | `Σ state==='cancelled'` | **`—`**（`deleted` 是墓碑，不算） | `cancelled` |
| 进行中 | `Σ state==='running'` | `in_progress` | `claimed|in_progress` |
| 等待 | `Σ state∈{blocked,pending}` 且已分配 | 派生 | 派生 |
| 已分配总数 | 非墓碑且 `assignee===member` | `ownerId/ownerName` 匹配 | `assignee===member.name` |
| 进度 | `done/已分配总数`（=0 → `—`） | 派生 | 派生 |

规则：**未知显示 `—`，不显示 0**；成员卡与看板（06）必须同一派生函数（`deriveMemberCards`），避免两处口径漂移。

---

## 4. 任务时间线

### 4.1 数据模型

```jsonc
// 阶段（分组）
TimelineSegment = {
  "key": "layer-2", "title": "并行层 2", "kind": "stage|layer",
  "taskIds": ["task-3","task-5"], "done": 1, "total": 2,
  "startedAt": "…|null", "endedAt": "…|null",
  "durationMs": 543000, "partial": false   // partial=true → 至少一个任务缺时间
}
// 任务行（甘特）
TimelineRow = {
  "taskId": "task-4", "title": "…", "assignee": "reviewer", "state": "running",
  "bars": [
    { "phase": "blocked", "start": "…", "end": "…", "durationMs": 120000, "derived": true },
    { "phase": "running", "start": "…", "end": null,    "durationMs": null,  "derived": true }
  ],
  "blockedMs": null,      // 当前阻塞时长未结束 → null
  "activeMs": 120000,     // 执行中累计（来自 running 区间）
  "elapsedMs": 240000,    // 首见到现在
  "source": "derived|none"
}
// 事件流
TimelineEvent = { "id": "…", "ts": "…", "type": "created|claimed|started|completed|failed|cancelled|reassigned|paused|resumed|archived|message", "taskId": null, "memberId": null, "label": "…" }
```

### 4.2 时间从哪来（derived，逐条写清）

1. **主来源**：队长会话的 `team/task` 事件流 → 以 `task.id` 分组，按 `revision` 升序得到快照序列；相邻快照的 `status` 变化 → 转移事件，时间用 `event.time`；`revision` 连续性是快照完整性的判据。
2. **当前状态**：直接读 `agentTeam` 投影（最新任务视图），不依赖事件尾部。
3. **成员区间**：成员会话 `turn/start`/`turn/end`（`event.time`）→ 成员忙碌区间；与任务 running 区间取交集 → 「执行中」段。
4. **暂停区间**：我们 Run 记录中的 `pausedAt` 与恢复事件（`runlog`）→ 从 Run 级耗时中扣除。
5. **导入/nanmicoder**：只有任务 `createdAt/updatedAt`；`updatedAt` 作为「最后变更」参考，**不冒充满开始/完成时间** → 对应段 `—`。

### 4.3 「已阻塞」「已用时」判定

| 指标 | 定义 | 取不到时 |
|---|---|---|
| 已阻塞（当前） | `state==='blocked'` 时：`now − blockedSince`；`blockedSince` = 该任务最近一次进入 `blocked` 的转移时间（由 §4.2.1 的 diff 得到） | `—`（tooltip「无状态变更事件」） |
| 阻塞累计 | 所有 `blocked` 区间之和（已结束区间） | `—` |
| 已用时（任务） | `activeMs` = running 区间之和；未结束取 `now` | `—` |
| 已用时（团队/Run） | `endedAt` 或 `now − startedAt`；有暂停事件时减去暂停区间 → `activeMs`；无暂停记录时标 `wall`（含暂停）并注明 | `elapsedMs` 可算则显示、`activeMs` `—` |
| 段耗时 | `max(任务 end) − min(任务 start)`；任一缺失 → `partial:true` 并显示 `≥` | `—` |

铁律：**时间条只画有事件支撑的区间**；无事件的区间不画、不补、不猜；`partial` 段用斜纹 + `≥`。

### 4.4 视图规格

- 布局：左列任务（`t3` + 标题 + 负责人），右侧时间轴；顶部阶段条（每段 `done/total` + 耗时/`—`）。
- 时间轴范围：`min(事件) → max(now, max(事件))`；刻度自适应（≤10min 用 1min、≤2h 用 15min、≤24h 用 1h、更长用 6h/1d）。
- 颜色：blocked 琥珀斜纹、running 蓝、done 绿、failed 红、cancelled 灰虚线；与 06 §3.4 同一套状态色。
- 交互：hover 行 → 显示精确起止与来源；点击行/段 → `ui.openTask`；点击事件 → 定位任务；缩放（1×/2×/4×/全部）；拖拽平移。
- 事件流：右侧或底部可折叠列表（倒序，最多 100 条 + 加载更多），`type` 图标 + 时间 + 关联任务/成员；本条与消息共用 `TimelineEvent`（`type:'message'` 由 §5 消息注入，不重复建模型）。
- 窄屏 <900px：不画甘特 → 「阶段卡 + 每个任务一行（状态、开始/结束/已阻塞/已用时）」+ 事件流；缺失一律 `—`。
- 空态：无 `team/task` 事件（导入/旧数据）→ 顶部提示「没有可核实的时间事件，仅显示当前状态」，只渲染状态与阶段计数，不画条。

---

## 5. 群聊模式（DSH-bots 风格）

### 5.1 频道与身份

- **一个 Run 一个频道** `run:<runId>`（队长裁决）：消息带 `runId`，默认频道 = 当前 Run；**不存在按团队聚合的可写频道**（旧写法已废止）。
- 团队视图 = 显式只读聚合（P1）：跨 Run 合并只在派生视图层，顶部黄条「跨项目只读 · 不可发消息」，输入框禁用；不落盘、不合并写。
- 成员列表在右侧/顶部：头像、显示名、`activity` 在线点、角色、**协调者**（队长）固定第一位并带 `coordinator` 徽章。
- 系统身份 `system`（居中浅色小字，不带头像气泡）；人类 `user`（右侧/强调色，显示「你」）。

### 5.2 消息流（与沟通流同一组件族）

- 气泡：`from` 头像 + 名称 + `kind` 徽章（派工/汇报/指导/系统/交接）+ 时间 + `deliveryState` 图标（queued ⏳ / delivered ✓ / read ✓✓ / discarded ⊘ / failed !）。
- `@提及`：解析 `text` 中的 `@name`（成员名精确匹配），高亮并可点击跳到该成员卡；未知 `@` 不高亮。
- 引用任务：`taskId` 渲染为 chip（`#task-4 · 评审`），点击打开任务抽屉；hover 联动 DAG 高亮（复用 06 的 hover 高亮机制，替代 nanmicoder 的 feed→DAG 联动）。
- 系统消息合并：连续同 `from/to` 的 `system` 合并为一行 `×N`（对齐 `[nm]` 的 `collapseFeedMessages`，`client/team-running.js:216-232`）；`report/assign/direct` **不合并**。
- 筛选：全部 / 派工（assign+handoff）/ 指导（direct）/ 汇报（report）/ 系统（system）——与 `[nm]` 的 5 个过滤器一一对应（`client/CommunicationFeed.js:13-19`）。
- 分页：首屏 40 条，向上「加载更多」；新消息到达时若用户不在底部，显示「N 条新消息 ↓」而不是强制滚动。
- 已读：官方来源无法得知「读」→ 不显示已读回执，只显示 `delivered`；nanmicoder 来源可显示 `read`。
- 作用域：默认只渲染 `run:<runId>` 的消息；切到团队聚合视图时，消息按 Run 分组、只读，且不提供跨 Run 输入框。

### 5.3 输入框（原型模拟，第二阶段真发）

| 元素 | 行为 | 未来方法 |
|---|---|---|
| 文本框 | Enter 发送 / Shift+Enter 换行；≤8000 字；空文本禁用 | `runs.sendMessage` |
| `@` 选择器 | 输入 `@` 弹出成员列表（键盘可选），插入 `@name` 并记录 `to` | 同上（`to` 由 @ 决定） |
| 引用任务 | 选择当前 Run 的任务 → 插入 chip 并设 `taskId` | 同上 |
| 发送 | 原型：本地追加 `kind:'direct'`、`tsSource:'local'`、`deliveryState:'delivered'` 并 toast「模拟发送」 | `runs.sendMessage({teamId, runId, to?, text, taskId?, kind:'direct'})` |
| 不可用 | 团队归档 / 无活动 Run / 只读视图 → 输入框禁用并给原因 | — |

### 5.4 发送的真实落点（不伪造身份）

| 场景 | 真实实现 | 权限/限制 |
|---|---|---|
| 不带 @（默认） | 以**人类消息**发进队长会话（`sessions` 的 prompt/queue 通道） | 需要目标会话的写权限；队长可能正忙 → 排队 |
| @某成员 | `subagents.prompt`（浏览器→子会话）或经队长 `subagents.sendMessage` 转发 | `subagents.prompt` 按目标 Session 鉴权；**不能以 captain 名义发**（`send_message` 的 from 必须是调用者本人，`[nm]lib\tools.js:2176-2180`） |
| @全员 | **不群发**：只发给队长 + 一条系统提示「请分派」 | 避免骚扰与并发写 |
| 附件 | 不做（M2 后评估） | — |

### 5.5 顶部用量卡

- 三块：`Token（输入/输出/合计）`、`缓存命中`、`成本`。
- 口径完全复用 §2.4；成员级在成员抽屉里，频道卡只显示**当前 Run 汇总**（未知成员 → `≥` + `partial`）。团队/项目级用量卡**不显示合计**，只显示「N 个项目 · M 次运行」。
- 成本：默认 `—` + tooltip「宿主无单价表」；配置单价后显示 `¥/＄` 并标 `configured`；任一模型缺价 → `—`。
- 刷新：与聊天的 2s 轮询同频；页面隐藏停止（同 06 §2.3）。

### 5.6 沟通流 vs 群聊：同一模型，两个视图

| 维度 | 沟通流（feed） | 群聊（chat） |
|---|---|---|
| 数据 | `Message[]`（同一数组） | 同左 |
| 方向 | 旧→新（自下而上滚动） | 新→旧（气泡，底部输入） |
| 输入 | 无 | 有（`runs.sendMessage`，原型模拟） |
| 用途 | 审计「发生了什么」 | 参与「现在做什么」 |
| 分页 | 40/页 + 更多 | 40/页 + 新消息提示 |
| 权限 | 只读 | 写（需 Run 活动 + 权限） |

禁止：为群聊单建 `ChatMessage` 类型、单建存储、单建接口。任何差异只能体现在视图层。

---

## 6. 与 02 / 06 的差异与回写清单

### 6.1 差异（新增项）

| # | 位置 | 现状 | 需要 | 处理 |
|---|---|---|---|---|
| C1 | `02 §3` | 无 Message 实体 | 第 4 个实体：字段/校验/去重/不可变（§1） | 回写 02（新增 3.5） |
| C2 | `02 §4` | 无消息存储 | `runs/<projectKey>/<runId>/messages.jsonl`（追加写、行=一条、上限 5000 行环形）；**频道键 `run:<runId>`，不合并写** | 回写 02（4.5） |
| C3 | `02 §6` | 运行态键只到 run | 消息键 `runKey + seq`；团队聚合 = 派生只读视图（按 `runId` 分组，不落盘、不越权读其它项目） | 回写 02（6.5） |
| C4 | `02 §9` | 无消息校验 | §1.5 的 9 条 | 回写 02 |
| C5 | `02 §10.3` | 无消息方法 | `runs.messages(runId, {after?})`、`runs.sendMessage(...)`、`console.timeline(runId)` | 回写 02 |
| C6 | `02 §10.5` | fixture 无消息 | 每 Run 12–18 条覆盖 5 种 kind + 4 种 deliveryState + 1 条导入坏行示例 | 回写 02 |
| C7 | `06 §1.2` | RunMember 无计数 | `counts {done,failed,cancelled,running,waiting,total,pct}` + `memberCards` 派生 | 回写 06 |
| C8 | `06 §1.1` | Run 无 stages | `stages?: [{id,title,taskIds[]}]`（团队设置可配；缺省按依赖层） | 回写 06 |
| C9 | `06 §2.1` | 有 M12「未读消息」（仅 nanmicoder） | 精确化：`unread` 只有 nanmicoder 可给；官方 = `—`；新增 M13「消息总数/本轮新增」 | 回写 06 |
| C10 | `06 §3.5` | 任务抽屉无消息/时间 | 抽屉加「相关消息（最近 3 条）」「起止/阻塞/用时（derived）」两块 | 回写 06 |
| C11 | `06 §4.2` | 暂停/恢复只写 Run 状态 | 同时产生 `kind:'system', subtype:'paused'|'resumed'` 消息（事件 → 消息单向派生，不双写） | 回写 06 |
| C12 | `06 §7` | 6 能力对照 | 追加本文件 §7 的 4 图对照（协作面） | 回写 06 |

### 6.2 一句话原则

**状态归任务板，时间归事件，消息归我们**：任务状态永远以官方（或 nanmicoder）为真源；时间只能来自 `SessionEvent.time`（标 derived）；消息由我们的 Run 存储持有，且**从事件单向派生**（事件 → 消息），不反向写入官方事件（`practices.md:21` 不允许新增事件类型）。

### 6.3 成员可用的任务板/协调工具（t40 口径）

本文件的任务板事实统一按**官方**工具命名，第三方框架不得充当任务板通道：

| 用途 | 工具（平台注入，成员作用域必须可见） | 说明 |
|---|---|---|
| 任务板（唯一通道） | `team_task_create` / `team_task_list` / `team_task_get` / `team_task_update` | 成员读任务、认领、更新状态/证据/结论都走这 4 个；缺失即「通道未开放」 |
| 协调与等待 | `list_agents` / `send_message` / `wait_agent`（中断按需 `interrupt_agent`） | 成员发现、直连、等待；与任务板职责分开 |
| 第三方补充 | `agent_teams_*`（`[nm]` 插件提供） | **不参与任务板**；仅在启用 AgentTeams 时作为补充；**不得列为成员必需工具**，也不得替代 `team_task_*` |

> **M2-d 实测（`r_mxnh2sctddde5d`）**：qa-engineer 只拿到 `agent_teams_status / list_agents / send_message / wait_agent`，**没有 `team_task_*`**，因此无法读取/认领任务（自述「通道未开放」）。文档口径改为官方 4 件套；代码侧由 be 在成员作用域开放这 4 个工具（本文件不改代码）。

---

## 7. 对 4 张参考截图的能力逐项对照

> 已实读 2 张：`[nm]assets/ui.png`（活动面板）、`attachment a7939b…`（真实控制台）。另 2 张（任务时间线、DSH-bots 群聊）**原图未确认**，按任务描述对照并标 `未验证原图`。

| # | 截图能力 | 我们的实现 | 依据 / 决策 |
|---|---|---|---|
| 1 | **团队控制台总览 + 成员卡片**（a7939b：队长卡、成员数、2 人执行中；指标卡 18/23、2/7、188.7M、97.3%） | **做**（06 已实现看板，本文件补卡片计数/chips/入口 §3） | 真实控制台截图；数字口径与 t7 §2 一致；`188.7M ≈ 5.0M + 183.2M + 442.6k` 反向验证「合计含缓存读」 |
| 2 | **团队沟通流**（ui.png 活动面板 + `CommunicationFeed` 源码：筛选 5 类、系统消息折叠 ×N、hover 关联任务、40/页） | **做** feed tab：5 过滤器、系统折叠、hover→DAG 高亮、点击任务 chip | `[nm]client/CommunicationFeed.js:13-38`、`client/team-running.js:199-232`；消息真源见 §2.1/§2.2 |
| 3 | **任务时间线**（`未验证原图`：阶段/阻塞/已用时） | **做**：阶段条 + 甘特 + 事件流（§4）；时间仅来自事件，缺则 `—`/`≥` | 官方无任务时间戳（06 已确认）→ 只能 derived；`team/task` 快照带 revision（`[off-team]src\types.ts:61-75`） |
| 4 | **DSH-bots 多 agent 群聊**（`未验证原图`：单频道、头像/在线、@、引用任务、用量卡） | **做** chat tab（§5）：同消息模型、@ 成员、引用任务、用量卡、输入框标模拟 | DSH-bots 未安装（实测 asar 与 profile 均无该包）→ 无法读源码，按描述实现；发送落点见 §5.4 |
| 5 | 实时推送 / 流式消息 | **不做**：2s 轮询（页面隐藏停） | 与 06 一致的刷新策略；官方无消息推送 API |
| 6 | 消息搜索 / 附件 / 富文本 / 跨团队频道 | **不做**（M2 后评估） | 先保证「能看、能核对、能发一条」；附件涉及附件服务与权限 |

---

## 8. 原型落地清单（给 `t3`/`t5` 的增量）

> 现状：看板已有（`#/teams/:id/board`，`03 §2.8`）；**无消息、无时间线、无群聊**；`Run.tasks` 有 10 节点模拟 DAG，成员有 token 示例值。

1. **fixtures**（`assets/fixtures.js`）：每个 Run 加 `messages[]`（12–18 条：assign 3 / report 4 / direct 3 / system 4（含 paused、archived、settled）/ handoff 1；deliveryState 覆盖 queued/delivered/read/discarded/failed；含 1 条 `sourceKey` + 坏行示例仅注释），`stages[]`（示例团队 2 段），`timelineEvents[]`（固定时间，便于断言）。
2. **新派生模块** `assets/collab.js`（纯函数，原型与 M2 共用）：
   `classifyMessage(msg)`、`filterFeed(messages, filter)`、`collapseSystem(messages)`、`deriveMemberCards(run, tasks)`、`deriveTimeline(run, events)`、`blockedMsOf(row, now)`、`usageCard(run)`。
3. **视图**（`views-team.js`）：运行页签下加「协作」分组三子页签：`沟通`（feed）/`时间线`（阶段条+甘特+事件流）/`群聊`（气泡+输入框）；宽度 900px 以下：时间线降级列表、群聊保持单列。
4. **data-action**：`runs.messages`、`console.timeline`、`runs.sendMessage`、`chat.send`（模拟入口，内部映射 runs.sendMessage）、`chat.scope`（run/project 切换）、`ui.openTask`、`ui.openMember`、`ui.mention`、`ui.quoteTask`；`OPERATION_MAP` 增 5 行（`runs.messages`/`console.timeline`/`runs.sendMessage` 标「模拟·未实现」，`chat.scope` 标「P1」）。
   - `chat.scope` 切换到团队/项目视图时必须同时渲染：顶部黄条「跨项目只读 · 数值不合并 · 不可发消息」、输入框 `disabled`、消息按 `runId` 分组。
5. **CSS**：复用 06 的状态色；气泡/系统行/甘特条新增 `--tc-*` 变量（暗色优先）；`@container` 断点 900/600。
6. **验收点（10 条）**：
   - [ ] 5 个过滤器计数与总条数一致；
   - [ ] 连续 system 合并为 `×N`，report 不合并；
   - [ ] 消息点击 task chip → 打开任务抽屉并定位节点；
   - [ ] 成员卡计数 = 任务状态统计（同函数），官方来源下 failed/cancelled 显示 `—`；
   - [ ] 时间线在无事件 Run 上只显示「没有可核实的时间事件」，不画假条；
   - [ ] blocked 任务显示「已阻塞 Xm」或 `—`（运行时更新）；
   - [ ] Run 级 `activeMs` 扣除暂停区间；无暂停记录时标 `wall`；
   - [ ] 群聊发送后消息出现在 feed（同一数组）；
   - [ ] 用量卡成本 `—`，tokens 与看板一致（同一函数）；
   - [ ] 900px 以下时间线降级、群聊单列、无横向溢出截断；
   - [ ] **频道隔离**：切到另一个 Run 时消息完全变化；团队聚合视图有黄条且输入框禁用；
   - [ ] **不做求和**：任意页面都不出现「团队总 Token / 项目总耗时」，只出现「N 个项目 · M 次运行」。

---

## 9. 未验证 / 待定

| # | 事项 | 状态 | 处理 |
|---|---|---|---|
| 1 | 4 张参考截图只实读 2 张（控制台、活动面板）；时间线与 DSH-bots 群聊原图未在可读附件中确认 | **未验证原图** | 若与实现不符，以截图为准改本文件 §4/§5 |
| 2 | DSH-bots 未安装（asar/profile 均无），无法读源码核对「群聊」细节 | **未验证** | 按任务描述实现；若后续获得插件再对齐 |
| 3 | 冷会话读取消息/事件的成本与权限（`sessionQuery` / `sessionController.projections` 对历史成员） | 未验证 | M2 先做热会话；冷读失败 → 消息标 `unavailable` 并提示 |
| 4 | 官方 `agent-message` 的 sender 名解析：日志只有 `senderSessionId`，冷成员可能查不到名字 | 未验证 | 名称缺失显示 sessionId 前 8 位；绝不编造名字 |
| 5 | `team/task` 事件是否**每次**状态变更都追加（含 owner 变更、attempt 变更） | 高置信（快照+revision 语义），未实测事件条数 | M2 首跑打印转移序列与最终状态对账 |
| 6 | 成本单价表是否值得做（用户是否愿意配置） | 待定 | 默认 `—`；M2 做「配置才显示」 |
| 7 | 群聊 @全员是否要支持公告 | 待定 | 默认不做（防骚扰）；如要，仅队长可发 |
| 8 | 消息是否纳入 02 的导出/导入 | 待定 | 默认导出含消息（体积可接受），可开关 |

---

*本文档只读产出：未修改 `01`–`06`、`prototype/` 或任何插件；仅通过 `read`/`read_image` 读取插件源码、宿主 asar 与附件截图。*
---

## t182 补充：协作与人工介入（0.10.24）

- `runs.block({runId, reason, taskId?})`：需要人工输入时把 run 标为 blocked 并降为 paused（不假装 running）；`runs.resolveBlock` 恢复；
- proof 由 Host 在任务完成/终态采集，**不信任 agent 自报**；`changedFiles/diffStat` 在非 git 项目标 N/A（incidents）。