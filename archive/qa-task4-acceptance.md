# task-4 验收证据表：协作链路（只读 + claim 实测）

- 验收人：阿测（qa-engineer-copy，memberId `m_650fc2413e05`）
- 对象：研发小队 · 协作测试（team `t_62bf8107`）/ 运行 `r_mxs7c7r6eeb925` / 项目键 `ws1_d9cced88b3f2`
- 验收时间：2026-12-18 22:55–23:00（Asia/Shanghai）
- 范围：只读文件核查 + 一次真实的 claim 写入（本卡自己）。**未**跑全量测试、**未**真实下单、**未**改业务代码。
- 证据根目录：`C:\Users\Administrator\.dsh\data\team-console\runs\ws1_d9cced88b3f2\r_mxs7c7r6eeb925\`

## 1. 验收证据表

| # | 检查项 | 命令/文件证据 | 预期 | 实际 | 判定 | 剩余风险 |
|---|---|---|---|---|---|---|
| A1 | 成员数量与状态 | `run.json` → `members[]` | 3 条，`status=idle` | 3 条（阿构/阿后/阿测），`status` 全为 `idle`，非 idle 计数=0 | 通过 | 无 |
| A2 | 成员标识字段齐全 | 同上 | `sessionId` / `startedAt` 均非空 | 缺 `sessionId`=0，缺 `startedAt`=0；`error` 全 `null` | 通过 | 无 |
| A3 | 启动事件条数 | `events.jsonl` 过滤 `type=member.started` | 3 条 | 3 条（`m_a75158f005fe` / `m_9b272c28352d` / `m_650fc2413e05`） | 通过 | 无 |
| A4 | 事件与 run.json 一致 | 逐成员比对 `sessionId` | 完全一致 | 3/3 `sessionMatchesEvent=True`；`startedAt` 与事件时间差 26 / 32 / 27 ms | 通过 | 毫秒级偏差来自「先写消息记录、后追加事件」，非数据错误 |
| A5 | 状态机顺序 | `events.jsonl` 时间轴 | staged → 成员 started → running，且 approvedAt 早于 running | `run.staged` 2026-12-17T23:40:07.374Z → 3× `member.started` 14:54:53.697–54.100Z → `approvedAt` 14:54:54.137Z → `run.running` 14:54:54.147Z；顺序正确 | 通过 | 无 |
| B1 | 任务板可写性（正面） | `team_task_list` 全量读取 | 能看到队长建的卡 | 返回 4 条：`task-1`(rev3) / `task-2`(rev2) / `task-3`(rev2) / `task-4`(rev2)，owner 分别为 —（队长自留）/`agent-1`/`agent-2`/`agent-3` | 通过 | 板上无 `T1`；`T1` 只存在于 run.json |
| B2 | `boardError` 原文取证 | `run.json` → `tasks[0].boardError` | 照抄原文 | `"enable Agent Teams for this Session before using the task board"`（`tasks[0].id="T1"`, `title="验收任务"`, `state=null`） | 通过（取证） | 字段名为 `boardError` 且挂在「任务」上，对外易被读成「任务板不可用」，实为 staged 阶段快照 |
| B3 | 矛盾解释与判定 | B1+B2+`run.json` 时序 + `members[].teamMode` | 能给出单一自洽解释 | `run.staged` 发生于 2026-12-17T23:40:07Z，比 `approvedAt`(14:54:54Z) 早约 15 小时；插件在 staged 阶段写卡时全会话尚未启用 Agent Teams → 记录 `boardError` 并降级（不阻断）。批准后成员会话 `teamMode` 为 `on`（阿构，本局开启）/`already-on`（阿后、阿测，继承），此时 `team_task_create` / `team_task_update` 均可用 | **通过**：`boardError` 是「staged 时刻的降级快照」，**不是**当前板不可用；「板不可用」结论**不成立** | 若面板把该字段直接渲染为「任务板不可用」，会误导操作者；建议按「阶段+原因」展示（本次只提建议，未改代码） |
| B4 | 与产品自述一致性 | `docs/delivery.md` §4 第 46 行 | 自述应能解释该限制 | 原文：`任务板真实投影 | 受限 | 会话启用 Agent Teams 才可读；否则 boardError 如实暴露` —— 与实测原因吻合 | 通过 | 「可读」表述偏窄，实测为「未启用时**写**也会失败」 |
| B5 | 占位 T1 是否漏到板上 | `run.json` `tasks` + `wt/T1` 目录 | 占位任务不应变成真卡 | `tasks.count=1`（仅 T1）、`state=null`；`wt/T1` 目录存在但为空，`worktreeMode="none"`；官方板上 4 条卡中没有 T1 | 通过（无脏数据） | 空目录 `wt/T1` 残留，无清理动作，长期可能堆积 |
| C1 | claim 闭环（实测写入） | `team_task_update(task-4, expected_revision=1, action=claim)` | 认领成功 | 成功：`revision 1→2`、`owner="agent-3"`、`status=in_progress` | 通过 | 无（本卡即证据） |
| C2 | `expected_revision` 是否强制 | 工具入参 schema + 过期重试 | 强制且过期即拒 | schema 中 `expected_revision` 为必填；再次提交 `expected_revision=1`（已过期）返回 `Error: stale team task "task-4" revision 1; current revision is 2`；随后 `team_task_get` 显示 `revision=2`、`owner=agent-3`、`status=in_progress` **未被部分写入** | 通过 | 无 |
| C3 | 抢卡撞车是否安全 | C2 结果推演 | 后到者被拒，不双写 | 过期 revision 被拒且无副作用 → 两名成员先后 claim 同一卡时，后到者得到 stale 错误而非双 owner | 通过（先后场景） | **同一 revision 的真正并发**（两请求同时通过 CAS）未实测，标未验证 |
| D1 | 三份 result 是否带 stopReason | `messages.jsonl` 过滤 `kind=result` | 3 条，均有 stopReason | 3 条，`stopReason="completed"`，`diagnostic=null`，缺 stopReason 计数=0 | 通过 | 只有 `completed` 一种取值被覆盖，`failed`/`timeout` 分支未验证 |
| D2 | 字数三方对账 | `messages.jsonl.content.Length` vs `events.jsonl.chars` vs `inbox.json.title`「N 字」 | 三方一致 | `m_a75158f005fe` 480/480/480；`m_9b272c28352d` 536/536/536；`m_650fc2413e05` 409/409/409 —— 逐条 `allEqual=True` | 通过 | 计数按 UTF-16 码元；含 emoji 的正文可能与人眼「字数」不符（本批无 emoji，未触发） |
| D3 | inbox 条目可核对性 | `inbox.json.items[]` | 3 条，含来源/正文/未读位 | 3 条 `kind=member.result`，`from` 对应三个 memberId，`body="stopReason=completed"`，`readAt` 全为 `null`（均未读） | 通过 | `readAt` 常驻 `null`，说明回执从未被消费/标记已读，面板「已读」态可能永久未读 |
| E1 | 事件计数一致性 | `run.json.events` vs `events.jsonl` 行数 | 应一致 | `run.json.events=5`，`events.jsonl=8` 行；差值恰为 3 条 `member.result`（5 = 1 staged + 1 running + 3 started） | **未验证** | 若面板用 `events` 字段展示事件数会少算 3 条；字段语义（是否只计 run 级事件、是否等于 `revision`）未有文档，未能证实 |
| F1 | 全量 228 测试 | —（按卡内约束不跑） | 不跑全量 | 未执行 | **未验证** | 本次结论仅覆盖协作链路证据链，不代表 228 条用例通过率 |
| F2 | staged 阶段 `createTaskOnly` 失败的真实原因 | 未做（需要写板/改代码才能复现） | 定位根因 | 仅有 `boardError` 原文与 `teamMode` 时序旁证 | **未验证** | 根因判定属 task-3（阿后）范围；我这侧只是旁证 |
| F3 | 同 revision 并发 claim | 未做（不允许对他人卡做写入测试） | 只允许一个成功 | 无法实测 | **未验证** | 理论上 CAS 原子，但缺少并发实测证据 |

## 2. 结论

- **成员启动：通过。** 3 名成员 `status=idle`，`sessionId`/`startedAt` 齐全，`events.jsonl` 有且仅有 3 条 `member.started`，与 run.json 一一对应。
- **任务板可写性：通过。** `boardError` 原文为 staged 阶段快照（`enable Agent Teams for this Session before using the task board`），批准后 `teamMode` 已为 `on`/`already-on`，`team_task_create` 建成 task-1..task-4，`team_task_update` 可写。**「任务板不可用」的结论不成立**；`boardError` 属误导性命名/展示，不属功能缺失。
- **认领-完成闭环：通过。** 本人实测 `claim`（rev1→rev2）+ 过期 revision 被拒且无部分写入。同 revision 并发场景未验证。
- **成员回报：通过。** 3 份 result 均带 `stopReason=completed`，字数 480/536/409 在 messages/events/inbox 三方完全一致。
- **未验证项：** 事件计数字段语义（E1）、228 全量测试（F1）、staged 写卡根因（F2，属 task-3）、并发 claim 竞态（F3）。

## 3. 可复跑命令

在 `D:\Projects` 下用 PowerShell（只读，不写生产数据）：

```powershell
$dir='C:\Users\Administrator\.dsh\data\team-console\runs\ws1_d9cced88b3f2\r_mxs7c7r6eeb925'
$run = Get-Content -LiteralPath "$dir\run.json" -Raw -Encoding UTF8 | ConvertFrom-Json
$ev  = @(Get-Content -LiteralPath "$dir\events.jsonl" -Encoding UTF8 | ForEach-Object { $_ | ConvertFrom-Json })
$ms  = @(Get-Content -LiteralPath "$dir\messages.jsonl" -Encoding UTF8 | ForEach-Object { $_ | ConvertFrom-Json })
$ib  = Get-Content -LiteralPath "$dir\inbox.json" -Raw -Encoding UTF8 | ConvertFrom-Json

# A. 成员与事件
$run.members | Select-Object displayName,status,sessionId,startedAt,teamMode
($ev | Where-Object type -eq 'member.started').Count          # 期望 3
($ev | Where-Object type -eq 'member.result').Count           # 期望 3

# B. boardError 原文与占位任务
$run.tasks.Count; $run.tasks[0].id; $run.tasks[0].boardError

# D. 字数三方对账
foreach($r in ($ms | Where-Object kind -eq 'result')){
  $e = $ev | Where-Object { $_.type -eq 'member.result' -and $_.memberId -eq $r.from }
  $i = $ib.items | Where-Object { $_.from -eq $r.from -and $_.kind -eq 'member.result' }
  $n = $null; if($i.title -match '（(\d+) 字）'){ $n = [int]$Matches[1] }
  "$($r.from)  msg=$($r.content.Length)  event=$($e.chars)  inbox=$n"
}

# E. 事件计数差异
"run.events=$($run.events)  lines=$((Get-Content -LiteralPath "$dir\events.jsonl").Count)"
```

任务板侧（需 Agent Teams 可用）：

```
team_task_list            # 期望看到 task-1..task-4
team_task_get task-4
team_task_update task-4 expected_revision=<当前-1> action=claim   # 期望 stale 错误，且 revision/owner 不变
```
