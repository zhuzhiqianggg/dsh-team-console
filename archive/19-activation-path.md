# 19 · 取证：插件发起的 subagent 激活为何在回合前被 block

> 任务：`t36`（arch）· **只读**：未修改任何插件、`prototype/`、`plugin/` 或 `01`–`17`；仅新增本文件
> 环境：DSH **0.3.0-rc.1**（`cordis_inspect Runtime.getVersion`）；源码位于 `resources/app.asar/dsh/node_modules/@deepseek-ai/*/src`（asar 内用 `read` 工具按文件读）
> 现场输入：`03-prototype-notes.md §16`（t34 的 6 变体实验）、`plugin/lib/agent-host.js:93-118`（t34 的 `withInitiator`/`agentPreset` 改动）、`03 §17`（t35 的回合内工具入口）
> **结论先行**：本版本的 `stopReason='refusal'` **只**来自「子代理某个回合的 `turn/end.reason.kind='blocked'`」；而 `blocked` **只**来自 `agent/pre-step` 侦听器返回 `{kind:'reject'}`。**代码里没有任何侦听器因「没有 initiator / 插件上下文 / 审批 / 缺 preset」而 reject**。因此 t34 的「回合外插件调用被宿主 block」这一归因**不成立**；真正能造成 refusal 的只有下面 §2 的五类 reject 源。
> **已闭环（captain 实证，2026-12-15）**：t28 自检使用的父会话 `session-432c77dd-7387-4417-97e6-25d8c28aac88` 确实在 `C:\Users\Administrator\.dsh\storages\workspace.json` 的 `global.archivedSessionIds` 内（该文件 `unit.name='workspace'`、`unit.version=2`；本机 `archivedSessionIds` 共 14 条）。即：**父会话已归档 → archived-session-gate 在子代理首个 pre-step 返回 reject → `turn/end blocked` → `refusal`**。

---

## 1. 失败链：从 `blocked` 到 `refusal`

```
agent/pre-step 侦听器返回 {kind:'reject'}
   → dsh-agent-loop 的 turn() 记录 turnEnds={kind:'blocked'}，不发起模型请求
   → 子会话日志出现 turn/start + turn/end{reason:{kind:'blocked'}}
   → dsh-subagent 结算时 epochStopReason(end.reason.kind==='blocked') = 'refusal'
   → activation.result.stopReason = 'refusal'（output 为空）
```

| 环节 | 代码位置 | 说明 |
|---|---|---|
| 1. pre-step 决策类型 | `dsh-agent/src/runtime-types.ts:139-146` | `PreStepDecision = {kind:'reject'} \| {kind:'enter', messages, startsRequestSeries?}` |
| 2. 事件签名 | `dsh-agent/src/runtime-types.ts:351` | `agent/pre-step` 瀑布：`next()` 默认返回 `enter` + 运行时上下文 |
| 3. 阻断落点 | `dsh-agent-loop/src/agent.ts:335-339` | `decision.kind === 'reject'` → `turnEnds = {kind:'blocked'}` → `return false`（**不产生模型请求**） |
| 4. 默认决策 | `dsh-agent-loop/src/agent.ts:298-311` | 默认 `enter`，把 `renderContextSections` 投影进消息；只有侦听器能改成 `reject` |
| 5. blocked→refusal | `dsh-subagent/src/lifecycle.ts:80-106`（`case 'blocked': return 'refusal'`，编译产物 `lib/index.js:217`） | 只在**子会话自己的 epoch** 出现 `turn/end blocked` 时成立 |
| 6. 结算 | `dsh-subagent/src/activation.ts:209-223` | `epochStopReason(activation.work)`；`work` 来自子会话事件的 fold |
| 7. 空回合不算 refusal | `lifecycle.ts:96-98` | `end===undefined`（没有 turn/end）→ `completed`（若队列有未跑则为 `aborted`），**不会是 refusal** |

> 由此得到第一条硬推论：**「子会话只有 header、没有任何 turn 事件」与「stopReason=refusal」不可能同时为真**（§4 用这一点复核 t34 的现场记录）。

---

## 2. 谁会 reject（本版本穷举）

对 `dsh-*/src` 与编译产物 `lib/index.js` 全量检索 `kind: 'reject'`（含 `"reject"` 变体），本构建只有 5 个来源：

| # | 来源 | 条件 | 对本场景是否可能 |
|---|---|---|---|
| R1 | `dsh-api-session-controller/src/archived-session-gate.ts:29-33` | `underArchivedSession(ctx, agent)`：**自身或 subagent 祖先（header 链）在 `workspaceRegistry.archivedSessionIds` 中** | **可能**——父会话被归档后仍然被当作 parent（见 §4.2） |
| R2 | `dsh-subagent/src/archive-admission.ts:50-55` | `ancestorsOf(agent)`（托管 activation 的创建祖先，或 header 血缘）中任一被归档 | **可能**，与 R1 同源（一个查 header、一个查托管祖先） |
| R3 | `dsh-goal-round-driver/src/index.ts:387-408` | 该步唯一的输入是 **goal-round source** 且 reservation 失效（revision/round/phase 不匹配） | 否——子代理首轮输入不是 goal round |
| R4 | `dsh-experimental-liveshare/lib/index.js:24428-24445` | 分享/ fork 会话的 relay 刷新失败或目标未授权 | 否——本 profile 的 `cordis.yml`/`cordis.patch.yml` 均未出现该行（未挂载） |
| R5 | 第三方插件自注册的 pre-step（本 profile 仅 `@nanmicoder/dsh-agent-teams`） | `[nm]lib/mailbox.js:190-195`：新回合**只**由过期邮件触发时 `return {kind:'reject'}` | 理论上否——子代理首轮不是 mailbox receipt；但其它的第三方 pre-step 在别的 profile 可能命中 |

**关键否定证据（为什么不是别的原因）**：

- **无 initiator 不会 block**：`dsh-agent/README.zh.md:134`「该边界只是进程本地归因——环境中的身份既不是存活证明，也不是授权」；`README.zh.md:209`「发起方作用域只存在于进程内」。`requireInitiator()` 只在调用方**主动读取**时抛错（`dsh-agent/src/index.ts:371-375`），没有任何 pre-step 侦听器调用它。
- **插件上下文本身不是权限**：插件注册的 listener 对所有 agent 生效；是否 reject 只看它自己的条件（如 R5 的 mailbox），与「调用者是插件」无关。
- **审批层不在回合层**：`dsh-user-approval` 本身只是服务（`src/index.ts` 无 tool/agent hook）；审批请求发生在**工具流水线**（`dsh-tools/src/pipeline.ts:585` 的 `approval.request(...)`），全仓无 `agent/pre-step` reject；「审批拒绝」表现为工具错误，不是 `blocked`。
- **缺 preset 不会 block**：`dsh-subagent/src/child-agent.ts:182-198` 明确——**给了** `agentPreset` 就 `presets.mount`，**没给**就用 `composeFrom(childCtx, parent.ctx)` 继承父代；`manager.ts:1022-1038` 两条分支必走其一。缺 preset 最多导致「系统段与父一致/为空」，不会产生 pre-step reject，更不可能 244 ms 内返回。
- **`withInitiator` 不能解锁 block**：它只建立归因边界（`dsh-agent/src/index.ts:390-392`），t34 实测「加了仍 refusal」与源码一致——**它本来就不是解药**。

---

## 3. `startActivation` 如何构造成员（与 initiator / `agent.ctx` 的关系）

| 步骤 | 代码位置 | 行为 |
|---|---|---|
| 入口校验 | `dsh-subagent/src/index.ts:275-299` | 解析 provider；`childId` 必须是 local 后端；校验 maxDepth/能力；**`spec.parent` 必须是 `ctx.agents.get(parent.id)` 的同一个活实例**（`index.ts:283-285`，否则 `UNAUTHORIZED`） |
| 管理器准入 | `manager.ts:330-344` | `assertAdmitting(parent)`：只在 **closing / draining** 时抛 `ACTIVATION_CLOSING`/`DRAINING`（`manager.ts:867-881`）——**与 initiator 无关** |
| 预留身份 | `manager.ts:355-360` | `childId` 可用性检查；名字预留；深度 `resolveChildDepth(parent, spec.maxDepth)` |
| 创建子 Agent | `manager.ts:1011-1060` | `agents.create({sessionId, meta: childSessionMeta(parent, depth, preset)})`；`setup` 里写 descriptor/model/`agent-preset/selected` |
| 组合（preset/persona/toolFilter） | `manager.ts:1019-1045`、`child-agent.ts:182-214` | 显式 preset → `presets.mount`；否则 `composeFrom(parent)`；始终注入 `SUBAGENT_DELEGATION_CONTEXT` 上下文 |
| 首条任务投递 | `manager.ts:409-430` | 以 `delivery:'queue'` 投给**子** agent（不是父），`authorize: () => assertAdmitting(parent)`；`deliver()` 走 `child.followup(...)`（`manager.ts:818-830`） |
| 子代理自己的回合 | `dsh-agent-loop/src/agent.ts:232-253` | 任何 wake（含首条 followup）→ `wakeDriver` → **`withInitiator(this, kick)`**，即子代理首轮开始时 initiator = **子代理自己**，不是父、也不是插件 |
| `agent.ctx` | `manager.ts:1019-1045`（`setup(childCtx, child)`） + `agent/created` | 角色注入/工具限制只能挂在**子代理自己的 ctx**；这就是 t34 用 `agent/created` + `agent.ctx` 注入的原因 |
| initiator 在激活里的角色 | 无 | `startActivation` 全程**不读** `currentInitiator()`；initiator 只影响下游归因（日志、web 搜索 provider 选择等，见 `dsh-web-search-deepseek/src/index.ts:140`） |

> 结论：**激活能否真正开跑，取决于「子代理首轮 pre-step 有没有被 reject」**；initiator 只决定「谁被记成发起者」，不决定准入。

---

## 4. 复核 t34 的现场（两处需要纠正）

### 4.1 「子会话日志只有 header」与 refusal 映射矛盾

t34 记录：子会话只有 `session` 头、无 `turn/start`，却拿到 `stopReason=refusal`。按 §1.7，**没有 turn/end 时 stopReason 只能是 completed/aborted**。两者不能同真，可能的原因是取证读到的是**未解压/未 flush 的会话文件**（`sessions/.../session.v4.jsonl.zstd`）或读错了 sessionId。

**重新取证（1 条命令，解压后看 blocked）**：

```powershell
# 取子会话 id 后（team_console_status / activation.childId）
$sid='<childSessionId>'; $dir=Get-ChildItem "$env:DSH_HOME\sessions" -Recurse -Filter "$sid*" | Select-Object -First 1
node -e "const fs=require('fs'),z=require('zlib');const b=fs.readFileSync(process.argv[1]);const t=(b[0]===0x28&&b[1]===0xb5?z.zstdDecompressSync(b):b).toString('utf8');const ev=t.split(/\r?\n/).filter(Boolean).map(l=>{try{return JSON.parse(l)}catch{return null}}).filter(Boolean);console.log(ev.filter(e=>e.type==='turn/end').map(e=>JSON.stringify(e.data.reason)))" "$dir\session.v4.jsonl.zstd"
# 期望：若 refusal，必有一条 {"kind":"blocked"}；若没有任何 turn/end，则 refusal 的归因需要重查（§4.1 推论）
```

### 4.2 已确认的真因：父会话/祖先已归档（R1/R2）

- 归档门的语义在源码注释里写得非常明确：`archived-session-gate.ts:20-23`「**late waking delivery to an archived Session** — a subagent settlement, a queued follow-up — proposes a step the gate rejects, **which the loop ends as `blocked` without a request**；unarchiving lifts the gate for the whole lineage」。
- 子代理的 header 血缘是 `origin:'subagent'` + `parentSession`（`archive-admission.ts:62-74` 的 `headerAncestors`），所以**父会话一旦被归档，新建的子代理首轮就会被 R1/R2 拒绝**，表现为 refusal/0 字/极快返回——与 t34 的 6 个变体完全一致（它们共用同一个 `pickParent`，因此同因同果）。
- 而 `withInitiator`/`agentPreset`/section/restrict 都不改变归档状态，所以「加了也 refusal」也完全自洽。

**闭环证据（captain 实证 + 本机复核）**：

| 项 | 值 |
|---|---|
| 父会话 id | `session-432c77dd-7387-4417-97e6-25d8c28aac88` |
| 证据文件 | `C:\Users\Administrator\.dsh\storages\workspace.json`（`unit.name='workspace'`, `unit.version=2`） |
| 字段路径 | `global.archivedSessionIds`（数组，本机 14 条） |
| 命中 | 该父会话 id 在数组内（captain 读取确认；本轮复核同样为 `True`） |
| 机制 | `startActivation` 只校验父 Agent **是否 live**（`dsh-subagent/src/index.ts:283-285`），**不校验归档**；子代理首个 `agent/pre-step` 才由 `archived-session-gate.ts:46-59` 沿 header 链查到已归档父 → `reject` → `blocked` → `refusal` |
| 反证 | 同一父会话 + `withInitiator`/`agentPreset`/section/restrict 任一组合都无法改变 `archivedSessionIds`，因此全部 refusal（t34 的 6 变体）与本结论完全一致 |

> 这条证据同时确认：**「归档」与「Agent 存活」是两件事**——已归档的父会话仍可被 `startActivation` 接受为 parent，失败发生在子代理的第一个 pre-step，而不是激活调用本身。

**复核（1 条命令）**：在启动失败的现场打印 `archivedSessionIds` 是否包含父会话链：

```powershell
# 在 Host 诊断入口里打印（不是 shell）：ctx.workspaceRegistry.archivedSessionIds
# 期望：若父会话/任一祖先在其中 → 这就是根因；先恢复（unarchive）再拉起，或换一个未归档的父会话。
```

> 说明：`plugin/lib/agent-host.js:42-62` 的 `pickParent` 在无 caller 时回退到 `ctx.agents.list()` 的第一个根；**列表里的活 Agent 不等于「未归档」**（归档与 Agent 存活是两件事）。这解释了为什么插件「回合外」调用更容易踩到——它拿不到调用者，只能猜一个父会话，猜中已归档会话的概率不为零。

---

## 5. 官方支持的发起路径（按推荐度）

### 路径 A（首选）：在 **Host 工具** 内发起——工具调用天然在某个 agent 的回合内

- **写法**：`ctx.tools.register({... execute(args, exec) { ... ctx.subagents.startActivation({ parent: ctx.subagents.rootOf(exec.agent), ... }) } })`
- **为什么可行**：工具执行发生在该 agent 的 step 内，`wakeDriver` 已用 `withInitiator(agent)` 包住整条链（`agent-loop/src/agent.ts:232-253`），所以 `exec.agent` 就是当前 initiator；同时 `spec.parent` 是**确切的活会话**，满足 `index.ts:283-285`。
- **官方同款**：`dsh-tool-subagent` 就是这么做的——在工具 `execute` 里取 `parent`（调用者 agent），`delivery:'parent'`，可带 `agentPreset`（`tool-subagent/src/index.ts:342-357`）。
- **必须的标记**：`parent`（活 agent）、`delivery:'parent'`、可选 `agentPreset`、`childId`（要注入角色时预留）、`signal`（`exec.signal`）。
- **已知限制**：仍受 R1/R2（父/祖先归档）、`maxActiveSubagents`（`ACTIVATION_LIMIT_REACHED`）、`maxDepth`（`DEPTH_EXCEEDED`）、provider 存在性、父级 closing/draining 约束。**t35 的 `team_console_launch/approve/status` 即此路径**（`03 §17`）。

### 路径 B（次选）：Host 动作里显式 `withInitiator(parent)` 再发起

- **写法**：`await ctx.agents.withInitiator(parent, () => ctx.subagents.startActivation({...}))`（HTTP 路由 / UI 命令 / 定时器回调里）。
- **作用**：只补**归因**（谁发起），不改变准入；`parent` 仍必须自己解析为活会话且未归档。
- **适用**：必须在「没有 agent 回合」的地方发起（例如 Web 面板按钮、计划任务）；同时要自己保证「父会话活着且未归档」。
- **限制**：与 A 相同的 R1/R2/容量/深度；另外**不能**用 `withInitiator` 来"绕过"任何 gate（源码见 §2 否定证据）。

### 路径 C：不新建，唤醒已有子代理

- **写法**：`ctx.subagents.sendMessage(caller, childId, content, { signal })`，或 `child.followup/steer`（`manager.ts:818-860`）。
- **作用**：复用 Activation 与 session，避免重复建会话；同样受归档门（late waking 的定义正是它）与 draining 约束。
- **限制**：目标必须仍是可继续子代理；归档后唤醒同样会被 R1/R2 拒绝。

### 路径 D（不推荐/明确不要）：后台定时器直接点火

- 定时器回调没有回合、没有可靠 parent；若继承到上一个 agent 的 initiator，还会把工作错误归因给别的 agent（`dsh-agent/README.zh.md:134,209`）。
- 需要后台触发时的**正确做法**：定时器只发一条 `send_message`/`followup` 给**活的根会话**，由该会话的回合内**工具**去拉起（即 A 路径），这就是下面 §6 的 UI 结论。

### 路径 E（框架级，不适用于本插件）：自定义 provider/agent-loop

- 自己注册 `SubagentProvider` 或 `Agent` 实现可以控制激活时序，但仍绕不开 pre-step 侦听器；且会失去官方工具（`subagent`/`send_message`）与 UI。**否**，除非要做独立运行时。

---

## 6. nanmicoder 的对照（它为什么能跑起来）

| 事实 | 证据 |
|---|---|
| 成员的创建/派工**全部由工具调用触发**：`agent_teams_create`/`add_member`/`approve`/`reassign`/`status` 的 `execute` 内调 `scheduler.kickTeam`/`kickMember`；`status` 工具甚至会顺带 kick 一次 | `[nm]lib/tools.js:1000-1006`（create 后 kick）、`2283-2284`（status 内 kick）、`1344`（add_member 后 kick） |
| 成员启动走 `startActivation`（或旧 `startContinuable`），`delivery:'parent'`，**保留 caller 的 submit 边界** | `[nm]lib/harness-compat.js:58-73`（`startMember`；剥掉已废弃的 persona/toolFilter 后带 `delivery:'parent'` 调 `startActivation`） |
| 消息带显式来源（`agent-message`/`subagent-settled`），用于在父会话里区分「谁说的」 | `[nm]lib/continuation-messages.ts` 同源思路见官方 `dsh-subagent/src/continuation-messages.ts:13-76` |
| 它**没有**用 initiator 做准入；它同样会遇到归档门 | 其 `kickTeam` 只检查 team phase/成员状态，无 initiator 逻辑（`tools.js:2283-2285`） |

> 结论：nanmicoder 的可行不是因为「有特殊 initiator 标记」，而是因为**所有 spawn 都发生在工具调用（=某个回合）内**，且它不拿归档会话当父。

---

## 7. UI / 交互约束（若只能靠工具入口）

> **先把两件事分开（避免继续误读）**：
> - **本次 refusal 的原因**是「父会话已归档 → 归档门 block」（§4.2 已闭环），**不是**「在回合外发起」。
> - **「拉起必须由会话内动作触发」仍然成立**，但它是**架构选择**（路径 A：工具入口，保证有真实 initiator、可解释的发起会话、可自检归档/容量），而**不是**修复本次 refusal 的必要条件——把父会话换成未归档的，回合外调用同样能跑。
> 两句话都要保留，但不能互相冒充因果。

1. **「拉起」必须由一个会话内的动作触发**：按钮 → 在**当前会话**里发起一次工具调用（如 `team_console_approve`），不能由面板后台直接 `startActivation`，更不能由定时器直接点火。
2. **显示发起会话**：启动确认弹窗写明「将由会话 `<title>` 发起，使用其作为父会话」；父会话已归档/关闭时按钮禁用并说明原因（而不是点了才失败）。
3. **不要用「最近活跃会话」猜父**：`pickParent` 的兜底（`agent-host.js:52-61`）要改成**显式选择**（当前会话优先；无当前会话则让用户选一个未归档会话）。
4. **启动前后的自检**：拉起前查 `archivedSessionIds`、父会话 liveness、`maxActiveSubagents`、`resolveMaxDepth`；不满足就在 UI 上阻断（比事后 `refusal` 可解释）。
5. **失败的可解释文案**：`refusal` 时 UI 不要写「模型拒绝」，应写「子代理首个回合被宿主拒绝（常见原因：父会话已归档 / 容量或深度不足）」，并给出子会话 id 与「查看事件」入口。
6. **定时/自动化**：只允许「定时给活的根会话发消息」，由它回合内调工具；不提供「无人值守直接拉起」的开关（否则一定会踩 D 路径）。

---

## 8. 验证方法（一句话可执行）

```powershell
# 在 lead 会话执行 team_console_approve 后，直接看子会话的 turn/end；期望没有 blocked
$sid='<childSessionId>'; $f=(Get-ChildItem "$env:DSH_HOME\sessions" -Recurse -Filter "$sid*" | Select-Object -First 1).FullName
node -e "const fs=require('fs'),z=require('zlib');const b=fs.readFileSync(process.argv[1]);const t=(b[0]===0x28&&b[1]===0xb5?z.zstdDecompressSync(b):b).toString();console.log((t.match(/\"kind\":\"blocked\"/g)||[]).length+' blocked')" "$f\session.v4.jsonl.zstd"
```

- 期望 0：激活正常开跑（`stopReason` 为 completed/aborted/error，且有 `assistant/message`）。
- 出现 ≥1：读该 `turn/end` 前后的 `user/message` source、`archivedSessionIds`、以及当时注册了 pre-step 的第三方插件（R5），按 §2 的表逐项排除。

---

## 9. 未验证 / 待定

| # | 事项 | 状态 | 处理 |
|---|---|---|---|
| 1 | t34 的 refusal 根因是否为「父会话归档」 | **已确认（captain 实证，2026-12-15）**：t28 父会话 `session-432c77dd-…` 在 `workspace.json` 的 `global.archivedSessionIds` 内（14 条之一）；本轮已复核为 True | 团队 M2 复跑时把 `pickParent` 改成显式父会话，并在拉起前检查 `archivedSessionIds` |
| 2 | t34「子会话只有 header」的取证方式 | **与已确认的根因不冲突但取证记录仍矛盾**（§1.7：无 turn/end 不可能得 refusal） | 按 §4.1 解压 zstd 后重读；若确实无 turn/end，说明读错 session/文件（不影响 §4.2 的根因结论） |
| 3 | 本 profile 是否还挂了其它会 reject 的第三方 pre-step | 未全量（只查了已安装的 nanmicoder 与官方包） | `cordis_inspect Event` 或插件源码 grep `agent/pre-step` 逐个确认 |
| 4 | 归档门在「父已归档但会话仍 live」时的实际行为 | **已确认**：本次 t28/t36 就是该情形——已归档父会话仍被作为 parent 传入且 `startActivation` 成功，子代理首个 pre-step 被拒（`refusal`） | 恢复（unarchive）父会话后重试，期望正常开跑；`pickParent` 应显式避开归档会话 |
| 5 | 是否有官方文档建议「回合外发起必须用工具」 | 未找到明确条文 | 以源码与 `tool-subagent` 实现为准；t35 的工具入口是事实标准 |

---

## 10. 给 `03 §16` 的替换结论（不改 03 正文，供 be/captain 粘贴）

> 用途：03 §16 的现有结论（「回合外插件调用被宿主 block」）已被证伪，但正文由 be 维护；这里只给一段可替换文字，避免并发编辑冲突。建议替换 §16.1 的「结论」小节，并保留 §16.2 的变体表（它仍是有效的排除实验）。

**替换稿（§16.1 结论）**：

> ### 16.1 结论（2026-12-15 修订）
>
> 成员首轮 `stopReason=refusal` 的真因是**父会话已归档**：t28 自检使用的父会话 `session-432c77dd-7387-4417-97e6-25d8c28aac88` 在 `C:\Users\Administrator\.dsh\storages\workspace.json` 的 `global.archivedSessionIds` 内。宿主 `archived-session-gate` 沿子代理 header 链查到已归档祖先，在子代理**第一个 `agent/pre-step`** 返回 `{kind:'reject'}` → 该回合记为 `blocked` 且不请求模型 → `dsh-subagent` 把 `blocked` 映射为 `stopReason='refusal'`（见 `19-activation-path.md §1/§4.2`）。
>
> 因此：
> - 不是我们的 section/restrict/guard/preset/prompt 造成（§16.2 的 6 变体一致，正是因为它们都不改变归档状态）；
> - 不是「插件在回合外发起」造成：`withInitiator`/`agentPreset` 只影响归因与组合，不改变归档门；
> - 架构结论仍保留：**拉起走「会话内 Host 工具」（`exec.agent` 为父）是推荐路径**（可解释发起会话、可在拉起前自检归档/容量/深度），但它是架构选择，**不是本次 refusal 的原因**；
> - M2 修复项：`pickParent` 改为显式父会话并跳过 `archivedSessionIds`；拉起前自检；`refusal` 文案改为「宿主拒绝首个回合（常见：父会话已归档）」。

**若只改一句**：把原结论「宿主在开始回合之前就 block 了这次激活（回合外插件调用）」改为「宿主在子代理首个 pre-step 因**父会话已归档**而 block（`archivedSessionIds` 实证），与是否在回合内发起无关」。

---

*本文档只读产出：未修改 `01`–`17`、`prototype/`、`plugin/` 或任何插件；只读取 asar 源码、已安装插件与本地笔记。*
