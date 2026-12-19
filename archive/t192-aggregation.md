# t192 项目聚合契约验收

> Host 0.10.27 / UI `?v=0.9.1-t231`

## 结论

**必须修，不能交付。** `projects.get` 缺少验收要求的 `tasks / tasksCount / blocked` 顶层字段；`members` 只返回团队成员数组，未覆盖“缺失给 null + reasons”的语义。

## API 实测

`projects.get('ws1_87980c0ef589')` 顶层键：

```text
projectKey, project, team, runs,
members, sessionsCount, nextAction, currentRunId, reasons
```

缺失：

```text
tasks      -> undefined
tasksCount -> undefined
blocked    -> undefined
```

现有：
- `members`: 3 个（数组）
- `sessionsCount`: 0
- `nextAction`: none
- `reasons`: []

无团队项目 `ws1_babb739ad628`：
- `members: []`
- `reasons: ['团队不可读：teamId 必填']`
- 同样 `tasks/tasksCount/blocked` 为 undefined。

`projects.list` 已带 `tasksCount`/`blocked`（数组项每项有这两个字段），这一点通过。

## 未完成/阻断

- UI Network「概览/成员/会话/看板只应有 projects.get、无逐 run runs.get」未验（API 契约已不满足，不应继续 UI 验收）。
- 主操作与状态、项目卡 tasksCount/blocked 徽章、members null reasons 的 UI 展示未验。
- attention/活动/blocked/cleanup/WORKFLOW 回归未做。

## 必须修

在 `projects.get` 返回顶层补：

```js
tasks: <array|null>,
tasksCount: <number|null>,
blocked: <object|null>
```

缺失时按契约给 `null` 并把原因追加到 `reasons`；`members` 也应在不可读时返回 `null`（不是空数组）并带 reasons。否则 t192 的聚合契约和后续 UI 均不成立。

---

## 0.10.28 复测

### 通过

- `projects.get(ws1_87980c0ef589)` 顶层已有 `tasks`（0 条）、`tasksCount=0`、`blocked={reason:'等待人工确认接口契约',taskId:'T1'}`、`members` 3 条、`sessionsCount=0`、`nextAction=none`、`reasons=[]`。
- 无团队项目 `ws1_babb739ad628`：`members=null`，`reasons=['团队不可读：teamId 必填']`。
- `projects.list` 每项有 `tasksCount`/`blocked`。

### 仍红：UI 不是“只 projects.get”

实际 Network（打开 overview/members/sessions/board）：

- 有 `projects.get`；
- **每个项目启动时仍调用 `runs.list`**（7 个项目各一次）；
- board 还调用 `runs.snapshot`、`runs.getGoal`、`tasks.gate`；
- 没有发现 `runs.get`。

验收要求是项目页 Network **只有 projects.get**（无逐 run 拉取）；当前仍有 `runs.list`/`runs.snapshot` 等，不能算通过。主操作/徽章/成员会话及 attention/blocked/cleanup/WORKFLOW 回归被此阻断。

### 结论

**仍必须修，不能交付。** API 聚合字段已补齐；UI 仍走 runs.list/runs.snapshot，未完成“聚合单请求”。

截图：`final56/board.png`。

---

## 0.9.1-t232 / Host 0.10.29 复测

### API 仍通过

`projects.get` 顶层 tasks/tasksCount/blocked；无团队 members=null + reasons。

### UI Network 仍红

打开 overview/members/sessions/board 的四次 page load，每次都出现：

```text
teams.get ×3
roles.list
projects.list
runs.list ×7  ← 每个项目一次，不是单次 runs.listAll
projects.get
approvals.list / inbox.list / agents.summary / health.lights
```

没有 `runs.get`，也没有 `runs.snapshot/getGoal/tasks.gate`；但**仍没有调用 `runs.listAll`**，且每次加载都会逐项目 `runs.list` 7 次。验收要求是“启动阶段一次 runs.listAll”，当前实现未生效。

看板正文已显示聚合模式（目标「未配置：聚合模式…」、质量闸「未配置 · 聚合模式」），主操作/任务计数可见。

### 结论

**仍必须修，不能交付。** 看板额外请求已消除，但启动仍逐项目 runs.list，`runs.listAll` 未落到 UI。

截图：`final57/board.png`。

---

## t233 / Host 0.10.29 最终复测

### 通过

- 每次 iframe load 的 API 序列：

```text
console.attention, console.snapshot, teams.get×3, roles.list,
projects.list, runs.listAll, projects.get,
approvals.list, inbox.list, agents.summary, health.lights,
budget.get×2
```

- 有且只有一次 `runs.listAll`；没有逐项目 `runs.list`。
- 项目页 `projects.get` 正常。
- 无 `runs.snapshot` / `runs.getGoal` / `tasks.gate`。
- console 桥日志：`runs.listAll sent` → `father runs.listAll ok` → `iframe runs.listAll ok`，无回退警告。

### 结论

**通过（Network 聚合）。** 启动单次 runs.listAll，项目页只 projects.get，看板无 snapshot/getGoal/tasks.gate。

截图：`final58/board.png`。

---

## Host 0.10.30 任务板投影验收

### 通过

- `projects.get(ws1_87980c0ef589)` 顶层新增：

```text
tasksSource: 'snapshot'
tasksProjectionReason: '任务板投影不可读：enable Agent Teams for this Session before using the task board'
reasons: []
```

- `projects.get(ws1_116e3d1a231d)` 同样有 `tasksSource='snapshot'` 与合理的 projection reason。
- `reasons` 未被 projection 失败污染。

### 未验证

- 官方板当前任务 id 为 `task-1..task-12`，没有与 run 的 `T1` 同 id 的任务；无法构造 `source:'board'` 合并样本（`team_task_create` 不能指定 id）。
- 因此 `tasksSource:'mixed'` / board 合并未验；UI 看板「未配置」与 Network 回归本轮未重跑。

### 结论

**字段与 reason 契约通过；board 合并路径仍需可用样本（或允许 task id 映射）才能验收。**

---

## Host 0.10.31 任务绑定复测

### 结果

用 API 新建带任务的 run：

```text
runs.launch({teamId:'t_62bf8107',
  projectRoot:'D:/Projects/_team-test-board',
  tasks:[{id:'T1',title:'验收任务'}]})
→ r_mxs7c7r6eeb925 staged
```

run.tasks：

```json
{"id":"T1","title":"验收任务","state":null,
 "boardError":"enable Agent Teams for this Session before using the task board"}
```

`projects.get` 的 run.tasks 同：

```text
state:null, tasksSource:'snapshot',
tasksProjectionReason:'任务板投影不可读：enable Agent Teams for this Session before using the task board'
```

没有 `boardTaskId`。这与验收说明中的环境限制一致：当前 Host 会话没有可用的官方任务板 parent/handle，创建板任务失败，并非绑定代码未执行（`runs.launch` 已进入 `createTaskOnly` 分支并记录 boardError）。

### 未验证

- 无法构造真实 `boardTaskId` 与 `source:'board'`/`mixed`；当前环境没有可用 board parent。
- Network/看板回归沿用 t233/t232 的通过结果；本轮未重跑。

### 结论

**绑定代码路径已触发；受官方任务板环境限制，board 合并仍无法实测。无代码缺陷证据。**

---

## Host 0.10.32 / t195 单测复测

### 通过

- `node --test test/t195.test.mjs test/t190.test.mjs`：pass 5 / fail 0，包含
  `t195 任务绑定 boardTaskId 并合并为 source=board` 及 t190 四项契约。
- `npm test`：**227 pass / 0 fail**（含 t190 契约）。
- t195 用 stub official board 证明：runs.launch 写入 boardTaskId → projects.get 合并后 task source=board、state=in_progress、tasksSource=board。
- 真实环境仍如实返回 `boardError:'enable Agent Teams for this Session before using the task board'` 与 tasksProjectionReason，没有编造 board。
- t233 Network 回归（单次 runs.listAll、projects.get、无 snapshot/getGoal/tasks.gate）此前通过；本版只改 Host 内部投影。

### 低优先级问题

`package.json` 的 test 脚本清单**没有 test/t195.test.mjs**；`npm test` 227 全绿但没有直接执行 t195（我另行单跑通过）。建议把 t195 加入 npm test 清单，保证 CI/verify 覆盖。

### 结论

**通过（代码路径由 t195 单测证明；真实环境限制如实暴露）。**
