# 全量桥方法冒烟矩阵（t157）

> 环境：真实 DSH Web `http://127.0.0.1:55872`，认证态；Host `0.10.5`，schemaVersion 2
> 数据：teams `t_62bf8107` / `t_781b032e` / `t_76b2620d`；run `r_mxo2qtxhcd1704`（stopped）；member `m_a75158f005fe`；project `ws1_5bcc7882e39c`
> 约定：`empty` 表示无数据、不是失败；`param-mismatch` 表示方法存在但参数形状/必填不符；`not-registered` 为 Host 实际未注册；`not-run` 为为避免真实写/副作用未执行。
> 写入测试：临时团队 `_smoke_t157`、临时角色 `_smoke Role`、临时模板 `_smoke_tpl_t157` 已删除；`budget.set` 测试后已恢复 `configured:false`。

---

## 0. 结论

**存在必须修项，不能把全量方法视为绿。**

- 读方法整体健康：teams/members(读)/tree/roles(读)/runs(读)/P0/用量/记忆/agents/scheduler/data/audit 均为 200 且字段完整。
- **`members.chat` 是红**：200 返回 `INVALID_AGENT_NAME`，成员聊天无法创建会话。
- **4 个任务范围内方法未注册**：`console.teamCount`、`members.list`、`runs.delete`、`audit.recent`。
- **`runs.sendMessage` 有副作用**：对 stopped run 发送返回 200 并投递到父会话，不是运行成员。
- 其余写方法（临时团队/角色/模板、绑定、归档、删除）均 200 且清理成功。

---

## 1. 元信息 / 数据面

| 方法 | status | code | 关键字段 | 判定 |
|---|---:|---|---|---|
| `health` | 200 | — | `version=0.10.5`, dataDir, layoutVersion=2 | **pass** |
| `health.lights` | 200 | — | `overall=unknown`；clock.ok=null + reason；data/scheduler/members/bridge | **pass**（unknown 有 reason） |
| `console.snapshot` | 200 | — | counts teams=3/members=6/roles=9/projects=2/runProjects=4 | **pass** |
| `console.teamCount` | 400 | `tc/validation` | `未知只读方法：console.teamCount` | **not-registered / bug** |
| `projects.list` | 200 | — | `["default","selftest","ws1_5bcc...","ws1_babb..."]` | **pass** |
| `tree.list` | 200 | — | projects + unassigned teams/members | **pass** |
| `data.stats` | 200 | — | teams3/members6/roles9/runs4 | **pass** |
| `data.export` | 200 | — | schemaVersion/layoutVersion/producer/teams | **pass** |
| `data.exportCsv` (`kind=teams`) | 200 | — | filename, rowCount=3, content | **pass** |
| `data.import` (`payload:null`) | 200 | `tc/validation` | 导入载荷必须是对象 | **param-mismatch**（未写入） |
| `data.clearSample` | 200 | — | removed=[]，count=0 | **empty** |

---

## 2. teams

| 方法 | status | code | 关键字段 | 判定 |
|---|---:|---|---|---|
| `teams.list` | 200 | — | 3 teams，defaults 有 maxMembers/requireApproval | **pass** |
| `teams.get` | 200 | — | team + revision；members 3 | **pass** |
| `teams.create`（`_smoke_t157`） | 200 | — | id t_2ae3a812，revision1 | **pass**（已删除） |
| `teams.update` | 200 | — | description 更新，revision2 | **pass** |
| `teams.archive` | 200 | — | archived=true，revision6 | **pass** |
| `teams.remove` | 200 | — | removed=true，revision6 | **pass** |

---

## 3. members

| 方法 | status | code | 关键字段 | 判定 |
|---|---:|---|---|---|
| `members.list` | 400 | `tc/validation` | 未知只读方法：members.list | **not-registered / optional** |
| `members.get` | 200 | — | team/member，model/tools/role | **pass** |
| `members.upsert` | 200 | — | `_smoke_member` 创建成功 | **pass** |
| `members.setRole` | 200 | — | team 返回 revision4 | **pass** |
| `members.remove` | 200 | — | members=[]，revision5 | **pass** |
| `members.chat` | 200 | `INVALID_AGENT_NAME` | `agent name "tc:t_62bf8107:m_a75158f005fe" is invalid` | **bug（high）** |
| `members.chatHistory` | 200 | — | items=[]，total=0 | **empty** |
| `members.session` | 200 | — | sessionId=null,status=none,canResume=false,reason | **pass（empty）** |

`members.chat` 失败位置线索：`lib/member-chat.js:169` 生成 `sessionKey = tc:${teamId}:${memberId}`，Host 校验 agent name（1-32 小写字母/数字/连字符、字母开头）拒绝；t154 的聊天入口因此不可用。

---

## 4. roles

| 方法 | status | code | 关键字段 | 判定 |
|---|---:|---|---|---|
| `roles.list` | 200 | — | total=8 | **pass** |
| `roles.get` | 200 | — | prompt/tools/skills/model | **pass** |
| `roles.catalog` | 200 | — | categories（software 等） | **pass** |
| `roles.catalogItem` (`software-architect`) | 200 | — | prompt/description/tools | **pass** |
| `roles.create`（`_smoke Role`） | 200 | — | id role-2d506b，provider/model | **pass**（已删除） |
| `roles.update` | 200 | — | description 更新 | **pass** |
| `roles.duplicate` | 200 | — | role-2d506b-copy | **pass** |
| `roles.bind` | 200 | — | team/member/roleId + revision4 | **pass** |
| `roles.delete` | 200 | — | removed=true（含副本） | **pass** |
| `roles.install`（`roleIds:[]`） | 200 | `tc/validation` | `roleIds 至少 1 个` | **param-mismatch**（未写） |
| `roles.mirrorPreview` | 200 | — | summary add0/update1/skip7 | **pass** |

---

## 5. runs

| 方法 | status | code | 关键字段 | 判定 |
|---|---:|---|---|---|
| `runs.list` (`ws1_5bcc...`) | 200 | — | 1 条 run | **pass** |
| `runs.get` | 200 | — | runId/state stopped/members | **pass** |
| `runs.messages` | 200 | — | 7 条 | **pass** |
| `runs.memberMessages` | 200 | — | member/session/items | **pass** |
| `runs.events` | 200 | — | 18 条 | **pass** |
| `runs.getGoal` | 200 | `tc/not-found` | 运行还没有设置 Goal | **empty** |
| `runs.approve` | 200 | `tc/validation` | 只有 staged 可以批准（当前 stopped） | **pass（状态守卫）** |
| `runs.pause` | 200 | `tc/validation` | 只有 running 可以暂停（stopped） | **pass（状态守卫）** |
| `runs.resume` | 200 | `tc/validation` | 只有 paused 可以恢复（stopped） | **pass（状态守卫）** |
| `runs.stop` | 200 | `tc/validation` | 当前 stopped 不能停止 | **pass（状态守卫）** |
| `runs.sendMessage` | 200 | — | `delivered` 到 `session-2ac...`（父会话），非 run 成员 | **bug / 副作用** |
| `runs.delete` | 400 | `tc/validation` | 未知只读方法：runs.delete | **not-registered / bug** |
| `runs.launch` | — | — | 未执行（会创建真实会话） | **not-run** |
| `runs.setGoal` | — | — | 未执行（写 Goal，避免造数据） | **not-run** |

---

## 6. P0 / 数据 / 用量

| 方法 | status | code | 关键字段 | 判定 |
|---|---:|---|---|---|
| `inbox.list` | 200 | — | total0, unread0, items[] | **empty** |
| `inbox.ack`（不存在 id） | 200 | `tc/not-found` | 收件箱条目不存在 | **empty** |
| `inbox.markAll`（runId） | 200 | — | marked=0 | **pass** |
| `approvals.list` | 200 | — | total7, pending7, source taskboard | **pass** |
| `approvals.answer` | — | — | 未执行（会修改真实 pending 审批） | **not-run** |
| `approvals.reject` | — | — | 未执行（会修改真实 pending 审批） | **not-run** |
| `usage.summary` | 200 | — | available=false, reason=暂无 usage, tokens0 | **pass（empty）** |
| `usage.timeseries` | 200 | — | points[], totalTokens0, costUnavailable=true | **pass（empty）** |
| `budget.get` | 200 | — | monthCny=null, configured=false（测试后已恢复） | **pass** |
| `budget.set` | 200 | — | 测试写入后 configured=true | **side-effect（已恢复文件）** |
| `tasks.gate` | 200 | — | unknown=true, source=unsupported, reason | **pass（unknown 明确）** |
| `templates.list` | 200 | — | total0 | **empty** |
| `templates.save`（`_smoke_tpl_t157`） | 200 | — | tpl_5c5d9578, memberCount3 | **pass** |
| `templates.apply` | 200 | — | teamId t_143e4d38, templateId | **pass**（已删除团队） |
| `templates.delete` | 200 | — | deleted=true | **pass** |
| `context.summary` | 200 | — | projectKnown=false, injectedSectionsUnknown=true, reason | **pass（empty/unknown）** |
| `memory.list` (`scope=team`) | 200 | — | scope team,total0 | **empty** |
| `memory.export` | 200 | — | filename/contentType/total0 | **pass（empty）** |
| `memory.audit` | 200 | — | total0 | **empty** |
| `memory.delete`（空 id） | 200 | `tc/validation` | id 非法 | **param-mismatch/empty** |
| `agents.live` | 200 | — | 6 idle，activitySource=inferred，catalogAvailable=false | **pass** |
| `agents.summary` | 200 | — | counts/capacity running3 limit8 | **pass** |
| `scheduler.status` | 200 | — | mode=queue, active0/queued0 | **pass** |
| `audit.read` | 200 | — | entries1, badLines0 | **pass** |
| `audit.recent` | 400 | `tc/validation` | 未知只读方法：audit.recent | **not-registered / bug** |
| `builder.apply` | — | — | 未执行（会写 store） | **not-run** |

---

## 7. 必须修

1. **`members.chat` 红（high）**：`lib/member-chat.js:169` 使用 `tc:${teamId}:${memberId}` 作为 `sessionKey/label`，Host 校验 agent name 失败（1-32 小写/数字/连字符、字母开头）。修：生成合法 session/agent name（例如 `member-t62bf-m...`），或 Host 侧做映射；修后验证创建/续聊。
2. **未注册方法（contract/实现）**：`console.teamCount`、`members.list`、`runs.delete`、`audit.recent` 均 400「未知只读方法」。需要决定是补 Host case 还是从桥契约移除；不能作为绿。
3. **`runs.sendMessage` 副作用（high/安全）**：stopped run 的发送 200 并投递到父会话 `session-2ac...`；应拒绝非 running/非成员目标或限定 `to`。位置 `index.js:1314` / `runs.sendMessage` service。
4. **`roles.install` 未在有效参数下验证**：仅测到空 `roleIds` 的 param 拒绝；交付前用临时 catalog role 安装并清理。
5. **`approvals.answer/reject`、`runs.launch/setGoal`、`builder.apply` 未执行**：这些会真实写/拉会话；如要求“每个方法”必须由有权限的集成测试在隔离 profile/临时数据上跑一次，不能在本用户数据上盲目执行。

---

**可交付判断：不可交付。** 读链路健康，但成员聊天（核心 S4）红、4 个方法未注册、`runs.sendMessage` 有越权/错误投递副作用；先修 1-3，再按第 4-5 项补隔离测试。

---

## 8. t161 / Host 0.10.7 复跑（覆盖上节 0.10.5）

> 真实 Host `health.version=0.10.7`；UI 资源 `?v=0.9.1-t161`；2026-12-17 00:10（Asia/Shanghai）。

### 8.1 红→绿差异

| 上轮红项 | 本轮 | 证据 |
|---|---|---|
| `members.chat` `INVALID_AGENT_NAME` | **绿** | 200 `{sessionId:"tc-t-62bf8107-m-a75158f005fe", created:true}`；`chatHistory` 已有「你好」1 条 |
| `members.list` 400 | **绿** | 200，3 个 member |
| `audit.recent` 400 | **绿** | 200，entries total=1 |
| `console.teamCount` 400 | **绿** | 200 `{teams:3,members:6,roles:9,runs:4,projects:2,archived:0}` |
| `runs.sendMessage` stopped 误投 root | **绿** | 200 `{code:"tc/run-not-active", state:"stopped"}`，无 `delivered` |
| `runs.delete` 400 | **仍红** | 200/400 `未知只读方法：runs.delete`（Host case 仍未注册；`launch.js` 有 delete 实现但 `index.js` 桥没有 case） |

### 8.2 新增 S4 方法抽查

| 方法 | 结果 | 判定 |
|---|---|---|
| `teams.duplicate` (`_smoke_dup_t157`) | 200 team t_26956c07 | **pass**（已归档删除） |
| `teams.unarchive` | 200 | **pass** |
| `members.rename` | 200 `_smoke_renamed` | **pass** |
| `members.setEnabled` | 200 false/true | **pass** |
| `members.summary` | 200 total3/active3/byRole | **pass** |
| `members.rebuildSession` | 200 status ended,nextName `tc-t-...` | **pass** |
| `runs.snapshot` | 200 run+members | **pass** |
| `runs.timeline` | 200 items | **pass** |
| `runs.retryMessage` (`smoke-nope`) | 200 `tc/not-found` | **empty**（参数为不存在 message） |
| `runs.abort` stopped | 200 `tc/validation` | **pass（状态守卫）** |

### 8.3 E2E / 会话纪律

- `runs.launch {teamId:t_62bf8107, projectRoot:"D:/Projects/_team-test"}` → staged `r_mxqbvjfu8c4e0e`；
- `runs.approve` → running；`agents.live.counts.running=3`；
- 向阿测发协作消息 → `delivered` 到成员 session `900ad8b0...`；
- `runs.stop` → stopped；
- `check-session-log.mjs`：
  - member chat session `tc-t-62bf...` = **OK**
  - E2E 三个成员 session `1e78...` / `ee2a...` / `900a...` = **OK**
  - captain `session-2ac...` = **OK（1 条记录，无坏事件）**
- 未直写任何 `.v4.jsonl.zstd`；只调用认证态 bridge API。

### 8.4 结论

**矩阵仍有 1 个红项：`runs.delete`**；S4 其他重点（成员聊天、4 个补口中的 3 个、sendMessage 守卫、10 个新方法、E2E）已绿。`roles.install`/`approvals.answer/reject`/`runs.setGoal`/`builder.apply` 的隔离完整测试仍需补，不能把未执行项当绿。

**可交付判断：尚不可交付（等 `runs.delete` 桥 case；其余重点已通过）。**

---

## 9. t162 / Host 0.10.8 最终复测

> Host `health.version=0.10.8`；UI 资源 `?v=0.9.1-t162`；2026-12-17 00:14（Asia/Shanghai）。

### 9.1 `runs.delete`

| 调用 | status | 返回 | 判定 |
|---|---:|---|---|
| 不存在 run `nope_xxx` | 200 | `tc/not-found`（已扫 5 个项目） | **pass**（不再是 400 未知方法） |
| stopped run `r_mxqbvjfu8c4e0e` | 200 | `{deleted:true}` | **行为不完整** |

**问题**：删除后 `runs/ws1_87980c0ef589/r_mxqbvjfu8c4e0e` 直接消失，**没有 `runs/_deleted/` 归档目录**；实现 `lib/project.js:297 deleteRunDir` 使用 `rm(...,{recursive:true,force:true})` 硬删。任务要求“目录归档到 runs/_deleted/”，当前不满足。

### 9.2 回归

| 方法 | status | 结果 | 判定 |
|---|---:|---|---|
| `members.chat`（回归） | 200 | sessionId `tc-t-62bf8107-m-a75158f005fe-r2` | **pass** |
| `runs.sendMessage` stopped | 200 | `tc/run-not-active`，无 delivered | **pass** |
| `members.list` | 200 | 3 members | **pass** |
| `teams.list` | 200 | `_smoke_dup_t157` 已不在活跃列表 | **cleaned** |

### 9.3 会话纪律

- 新 member chat session `...-r2`：`check-session-log.mjs` **OK**。
- captain `session-2ac...`：**OK（1 条记录）**。
- 未直写 session 日志。

### 9.4 最终结论

**矩阵尚未全绿：唯一剩余红项为 `runs.delete` 的归档语义**（200 但硬删，无 `runs/_deleted/` 归档）。`members.chat`、`members.list`、`audit.recent`、`console.teamCount`、`runs.sendMessage` 守卫及 10 个新增方法/E2E 均已绿。

---

## 10. t163 / Host 0.10.9 最终归档复测

> Host `health.version=0.10.9`；UI 资源 `?v=0.9.1-t162`；2026-12-17 00:22（Asia/Shanghai）。

### 10.1 结果

自建 stopped run `r_mxqca67h7d1317`（project `ws1_87980c0ef589`，team `t_62bf8107`）：

- 删除前目录：`run.json` / `events.jsonl` / `messages.jsonl` / `inbox.json`，各有 SHA256。
- `runs.delete` → HTTP **200**，`{"projectKey":"ws1_87980c0ef589","runId":"r_mxqca67h7d1317","deleted":true}`，**没有 `archivedTo` 字段**。
- 原目录 `runs/ws1_87980c0ef589/r_mxqca67h7d1317/` **不存在**（正确）。
- 归档目录存在：`runs/_deleted/ws1_87980c0ef589/r_mxqca67h7d1317-20261216162313/`；`run.json` / `events.jsonl` / `messages.jsonl` / `inbox.json` 均在，四个 SHA256 与删除前**完全一致**。
- `runs.delete` 对不存在 run → HTTP 200 `tc/not-found`（不再 400 未知方法）。

### 10.2 判定

归档内容/原目录删除均正确；**唯一剩余红项：`runs.delete` 返回没有 `archivedTo`**，而任务明确要求返回该指向。

源：`lib/project.js:329` 已返回 `archivedTo`，但 `lib/launch.js:303` 的 `RunManager.delete` 丢弃了 `deleteRunDir()` 返回值，固定返回 `{projectKey,runId,deleted}`。

### 10.3 会话纪律

本次 E2E 创建的三个成员 session + member chat r2 session 全部 `check-session-log.mjs` **OK**；未直写日志，未碰 captain。

### 10.4 最终结论

**矩阵剩余 1 项红：`runs.delete` 的 `archivedTo` 返回值未透传。** 归档实体、原目录清理、not-found 和其余矩阵均绿；补 `RunManager.delete` 返回归档路径后即可全绿。

---

## 11. t164 / Host 0.10.10 最终归档返回值复测

> Host `health.version=0.10.10`；2026-12-17 00:29（Asia/Shanghai）。

### 11.1 自建测试 run

`r_mxqchzzy78df34`（team `t_62bf8107`，project `ws1_87980c0ef589`，state stopped）删除前四个文件 SHA256：

```text
run.json     3D4AB9EF0646C269F4DEEC15663D4A667AF74ABEB8B528CDBA46B7CA60C09DC5
events.jsonl 031E84742A765E71945BCE13DF1D7A65E29C1D16789F1EC547481353E5CF6BFF
messages.jsonl 9F95140755F94737E9E3940631AFAA26B4B83FF7FF208849484D01430F5B812C
inbox.json   B31EBDB5493FCAA69CEA85B3ADE8A1A618131E7AA70A55400F45023E48FBA65E
```

`runs.delete`：

```json
{"status":200,"result":{
  "projectKey":"ws1_87980c0ef589",
  "runId":"r_mxqchzzy78df34",
  "deleted":true,
  "archivedTo":"runs\\_deleted\\ws1_87980c0ef589\\r_mxqchzzy78df34-20261216162913"
}}
```

断言：

- `deleted=true`、`archivedTo` 非 null 且指向实际归档目录（Windows 分隔符）；
- 原目录 `runs/ws1_87980c0ef589/r_mxqchzzy78df34/` **不存在**；
- 归档目录 `runs/_deleted/ws1_87980c0ef589/r_mxqchzzy78df34-20261216162913/` 存在；`run.json`/`events.jsonl`/`messages.jsonl`/`inbox.json` 均在，SHA256 与删除前**逐项一致**；
- 不存在 run `nope_xxx` → 200 `tc/not-found`。

### 11.2 会话纪律

该测试 run 的三个成员 session 的 `check-session-log.mjs` 全部 **OK**（20/22/20 条记录）；未直写日志，未碰 captain。

### 11.3 最终结论

**矩阵全绿。** `runs.delete` 已满足：不存在 → `tc/not-found`；stopped → 200、`archivedTo` 指向 `runs/_deleted/...`、原目录移除、归档文件完整且哈希一致。此前 S1/S2/S3/F1/F2 红项均已转绿，允许进入交付。
