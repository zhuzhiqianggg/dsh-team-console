# t185 项目主流程首验（Host 0.10.17 / UI t185）

结论：**必须修，不能交付。**

## 阻断

`#/projects` 直接打开：

- `#main` 为空（只有壳），顶部导航仍在；
- console 原文：
  `Uncaught ReferenceError: en is not defined`
  `at assets/app.js?v=0.9.1-t185:156`
- 随后 `TypeError: Failed to execute 'appendChild' on 'Node': parameter 1 is not of type 'Node'`（app.js:315 render）；
- 截图：`screenshots-e2e/final15/projects.png`。

根因：`public/assets/app.js:156` 的页面语言映射直接引用未定义的 `en`（应为当前语言状态/参数判断），导致项目页 render 在 appendChild 前抛错。

## 未能验证

由于 projects 列表/新建页无法渲染，以下全部未通过：

1. 导航切换（项目页空白）
2. 新建项目 + staged run
3. 项目工作区/批准/running
4. sessions.list
5. 团队页仅 5 tabs
6. 幂等/冲突
7. 旧 runs 路由重定向

## 必须修

- `public/assets/app.js:156`：定义/读取 `en`（例如 `const en = lang === 'en'`），并确保 `applyLanguage` 不抛错；修后重跑 1–7。
- 检查 `applyLanguage` 是否在 projects render 后执行、`en` 是否被错误放进异步闭包。

---

## t186 复测（`?v=0.9.1-t186`）

`en` 错误已消失，但项目页仍空白，换成新的阻断：

```text
TypeError: Failed to execute 'appendChild' on 'Node':
  parameter 1 is not of type 'Node'
  at render (assets/app.js?v=0.9.1-t186:317:10)
  at HTMLDocument.boot (app.js:1052)
```

根因：`app.js` 中 `projectsPage()` / `newProjectPage()` / `projectWorkspace()` / `sessionsPage()` 是 `async` 函数，但 `safeView(() => projectsPage(app))` 返回的是 Promise，`main.appendChild(view)` 收到 Promise 非 Node（`app.js:306-317`）。因此 `#/projects` 仍整页空白。

截图：`screenshots-e2e/final16/projects.png`。

### 新的必须修

- `public/assets/app.js:306-317`：在 render 中对 projects/project-new/project/sessions 的异步页面 `await`，或让这些页面返回同步节点后再 `appendChild`；`safeView` 需要支持 Promise。
- 修后重跑 t185 的 1–7（项目列表/新建项目 staged/工作区批准/sessions/团队 5 tabs/幂等冲突/旧路由）。

---

## t187 复测（`?v=0.9.1-t187`）

### 通过

- `#/projects` 不再空白，有列表/空态和「新建项目」；异步 render 修复生效。
- 团队页 tabs 已变为 **概览 / 成员 / 角色 / 模板 / 设置**（5 个，无运行/看板/沟通/群聊）。
- 新建项目 API（`ws1_116e3d1a231d`，`D:/Projects/_team-test-qa`）返回 `runId`/`runState=staged`。

### 仍失败

1. **项目工作区/新建流程数据断层（high）**  
   UI 创建 `ws1_87980c0ef589`（_team-test）后进入 `#/projects/ws1_87980c0ef589`：显示 `no-run / 未选团队`；`projects.get` 返回 `project` 无 `team/run` 字段。  
   新建 API `ws1_116e3d1a231d` 明明返回 `teamId:t_62bf8107 / runId:r_mxqzbgp22c7293 / staged`，UI 仍显示 `no-run / 未选团队`。  
   截图：`final17/project-workspace.png`、`project-running.png`。
2. **sessions 页为空**：`#/sessions` 显示「当前没有进行中的项目接管」，但项目已创建/staged；项目×团队×run 行未出现（`sessions.png`）。
3. **批准不可用**：工作区没有 `批准` 按钮（因为 UI 认为无 run）；running/活跃成员未验证。
4. **旧路由不重定向**：`#/teams/t_62bf8107/runs` 仍停在团队页，未重定向项目工作区（`old-runs.png`）。
5. **幂等/换团队冲突**：未验证（核心工作区已断层）。

### 结论

**必须修，不能交付。** 项目列表/5 tabs/async render 已修，但 UI 项目 model 未读取 team/run（API 与 UI 投影不一致），导致 staged 工作区、批准、sessions、旧路由全部不通。

---

## t188 复测（`?v=0.9.1-t188`）

### 通过

- `#/projects/ws1_116e3d1a231d` 显示团队名、`staged` 和「批准并启动」按钮；
- `#/sessions` 出现项目行：`staged / 研发测试项目-qa · 研发小队 · 协作测试`；
- 团队页 5 tabs（概览/成员/角色/模板/设置）；
- 旧路由 `#/teams/t_62bf8107/runs` 已离开团队页，跳到 `#/projects`。

### 仍红

1. **批准按钮无效（high）**  
   点击「批准并启动」2.2s 后仍为 `staged`，按钮仍在；run 未变 running。  
   根因：项目页 `app.js:246` 调用 `state.host.runs.approve(key, runId)`，但 `host.js:mapPayload` 对 `runs.approve` 把第一个字符串当 `runId`（`{runId:key}`），丢失 `projectKey`；需按两参 `projectKey, runId` 映射。
2. **旧路由目标错误**：跳到了 `#/projects` 而不是有 projectKey 的项目工作区（该团队有项目 ws1_116e…）。
3. **UI 新建现有目录 `_team-test`** 仍得到 `no-run/未选团队`；fresh API 项目可显示，但 UI create 对已有项目没有接管团队/run。
4. 幂等/换团队冲突未验证。

### 结论

**必须修，不能交付。** 工作区/sessions/5 tabs 已通，但批准因 proxy 参数映射错误无法启动；旧路由跳错、UI 创建已有项目仍断层。

---

## t189 复测（`?v=0.9.1-t189`）

### 通过

- `_team-test` 已有项目再次创建：`existing:true, adopted:true`，返回 staged `r_mxqzj2k99bfbc4`；同目录同团队再次创建 `reused:true`（不重复建 run）。
- 项目工作区 `#/projects/ws1_87980c0ef589` 显示团队名、`running`、暂停按钮；sessions 页出现项目行。
- 旧路由 `#/teams/t_62bf8107/runs` 跳到 `#/projects/ws1_87980c0ef589/runs`（有 projectKey）。
- 团队页 5 tabs 保持。

### 仍红

1. **UI 批准仍不生效（high）**  
   在 `#/projects/ws1_116e3d1a231d`（staged）点击「批准并启动」2 秒后仍为 `staged`、按钮仍在；API 对另一 run 的 `runs.approve` 可成功。  
   `host.js:mapPayload` 已支持两字符串，但项目页按钮路径仍未把 staged 变 running；需查 `projectWorkspace` 的 run 对象/id 与 `state.host.runs.approve(key, run.id || run.runId)` 实际请求。
2. **换团队冲突仍失败（high）**  
   `ws1_87980c0ef589` 已有 running run，`projects.create` 换到 `t_781b032e` 仍返回 `{existing:true,reused:true}`，没有 `tc/conflict`。
3. 项目记录 `project.runState` 仍可能是旧 `staged`（`projects.get`/list 与 `runs[].state=running` 不一致），导致冲突检查使用旧状态。

### 结论

**必须修，不能交付。** 工作区/旧路由/sessions/adoption/idempotency 已通；UI 批准与换团队冲突仍红。

---

## t190 复测（`?v=0.9.1-t190`）

### 通过

- **UI 批准成功**：`#/projects/ws1_36038473790b` staged 点「批准并启动」，网络请求体为
  `runs.approve {projectKey, runId}`，2 秒内工作区变为 `running / 暂停`，按钮变为暂停。
- **换团队冲突**：`projects.create` 在 `ws1_36038473790b` 有 staged run 时换 `t_781b032e` 返回 200 `tc/conflict`，details 含 projectKey/activeTeamId/runId/state。
- **幂等**：同目录同团队再次创建 `existing:true, reused:true`。
- **会话页**：出现项目行（staged/running）；**5 tabs** 保持；**旧路由** `#/teams/t_62bf8107/runs` 跳到 `#/projects/ws1_36038473790b/runs`。
- 项目工作区显示团队名、run 状态、暂停/批准按钮。

### 结论

**通过（可以交付项目主流程）。** 批准、冲突、幂等、sessions、5 tabs、旧路由重定向均通过；`_team-test` 已有项目 adopted/staged 由 API 验证，UI 沿用同一路径。

截图：`final20/approve.png`、`sessions.png`、`team.png`、`old-runs.png`。

---

## t191 新 IA 整体验收（`?v=0.9.1-t191`）

### 通过

- 主导航 5 项**真实点击**都能切换：项目/团队/会话/角色库/数据与设置。
- 项目工作区 `#/projects/ws1_36038473790b` 有 6 个页签：概览/看板/成员/沟通/时间线/设置，点击都能切换 hash 和页面。
- 成员页含 3 名成员；设置页显示接管团队及「有活跃 run：换团队需先停止（tc/conflict）」。
- `#/chat/t_62bf8107/m_a75158f005fe` 落到会话页，能显示成员线程入口。

### 仍红

1. **项目看板/沟通无数据（high）**  
   `#/projects/ws1_36038473790b/board` 显示「当前项目暂无运行记录」，`/messages` 也显示「还没有运行记录」，但同一工作区概览显示 `running / 暂停`。看板/沟通没有使用项目 runs 数据，直接判空。
2. **团队卡片项目数错误（high）**  
   团队页 t_62bf8107 卡片显示「接管 0 个项目」，但该团队接管了 ws1_360… / ws1_87980… 等项目。
3. **旧路由落点错误（high）**  
   - `#/teams/t_62bf8107/projects` → hash 变成 `#/projects?team=t_62bf8107`，但页面主体仍是团队列表；
   - `#/demand` → 页面主体变成「项目」空态，不是需求页。
4. **设置页换团队**：只看到冲突提示，未执行「停止→换团队成功」验证。
5. `…` 内 3 项及 <1100 导航未在新 IA 下重新点击验证。

### 结论

**必须修，不能交付。** 工作区六页签可切换，但看板/沟通无项目 run 数据，团队项目数错误，两个旧路由落错页。

---

## t192 新 IA 复测（`?v=0.9.1-t192`）

### 通过

- 主导航 5 项真实点击可切换。
- 团队 t_62bf8107 卡片显示 **接管 3 个项目**（与实际 3 个 running 项目一致）。
- `#/projects?team=t_62bf8107` 主体为项目列表，显示 approve-test/_team-test/研发测试项目-qa 三行及 running/接管团队。
- `#/demand` 是需求页（不再是项目空态）。
- sessions、批准→running、幂等/冲突此前已通过。

### 仍红

1. **项目工作区看板/沟通仍判空（high）**  
   `projects.get` 返回 `runs[0].state=running`，但：
   - `#/projects/ws1_36038473790b/board` 显示「当前项目暂无运行记录」；
   - `/messages` 显示「还没有运行记录」。
   项目工作区概览能看到 `running / 暂停`，但 board/collab 没拿到传入 runs，数据仍断。
2. **设置页换团队**只显示冲突提示，未执行停止后换团队成功。

### 结论

**必须修，不能交付。** 项目过滤/团队计数/需求页/导航已通；项目看板与沟通仍不读取 running run，核心项目工作区不可用。

---

## t192/0.10.20 补充复测

`projects.get(ws1_36038473790b)` 已返回：

```json
{"project":{"runId":"r_mxqzp5bp872bf1","runState":"running"},
 "runs":[{"runId":"r_mxqzp5bp872bf1","projectKey":"ws1_36038473790b","teamId":"t_62bf8107","state":"running","members":3}]}
```

但 `#/projects/ws1_36038473790b/board` 仍显示：

```text
该团队暂无可用运行记录。
该团队暂无运行
```

`/messages` 同样显示无运行记录；项目概览显示 running/暂停。截图 `final23/board.png`、`messages.png`。

### 结论

**仍红：项目 board/collab 未消费 `projects.get.runs`（即使已补 projectKey/teamId）**；设置页停止后换团队未验证。团队计数 3/projects?team 过滤/demand/导航回归通过。

---

## t193 复测（`?v=0.9.1-t193`）

看板从「暂无可用运行记录」变成**数据加载失败**：

```text
本地数据加载失败（tc/validation）
tc/validation runId 必填
诊断：attempts 1 · last step ready · last code tc/validation · iframe ...#/projects/ws1_36038473790b/board
```

`/messages` 页面只剩项目标题和 6 个 tabs，主体为空（无消息/无“该运行没有消息”）。

根因线索：`app.js:270` 在 board 预取 `state.host.runs.snapshot({ runId: run.runId })`，remote proxy 实际发送的 runId 为空；需确认 `run` 对象在 projectWorkspace 中是否来自 `runs[0]` 且带 `runId`，以及 `runs.snapshot` 的 mapPayload/桥参数。

截图：`final24/board.png`、`messages.png`。

### 结论

**仍红（high）：项目看板 `runs.snapshot` 参数丢失导致 tc/validation；沟通页主体空白。**

---

## t194 复测（`?v=0.9.1-t194`）

错误页原文（与 t193 相同）：

```text
本地数据加载失败（tc/validation）
tc/validation runId 必填
诊断：attempts 1 · last step ready · last code tc/validation · iframe ...#/projects/ws1_36038473790b/board
```

`last step=ready` 说明 boot 已完成，不是 boot.load 的 projects/runs 阶段；错误发生在项目工作区 board 页的 `runs.snapshot` 调用前/参数组装，仍没有把 runId 传入。

`/messages` 仍只剩标题和 6 tabs，主体空白。

截图：`final25/board.png`、`messages.png`。

### 结论

**仍必须修，不能交付。** runId 统一的修复未覆盖 projectWorkspace 的 board 预取路径；设置页停止/换团队未验证。

---

## t195 复测（`?v=0.9.1-t195`）

board 不再整页 `tc/validation`，但**卡在读取态**：

```text
#/projects/ws1_36038473790b/board
读取 projects.get…
```

等待 >5s 仍无内容；console exception 0、error 0；不是整页错误，但 `projectWorkspace` 的 `projects.get` 没 resolve/没渲染。

截图：`final26/board.png`。

### 结论

**仍红：项目工作区停在“读取 projects.get…”，board 无法使用；`/messages`/设置停止换团队未继续验证。**

---

## t196 复测（`?v=0.9.1-t196`）

### 通过

- `#/projects/ws1_36038473790b/board` 不再整页失败/卡读取，能渲染看板（运行中、指标、任务空态、成员快照）。
- 设置页停止后换团队：API `runs.stop` 后设置页显示「无活跃 run，可立即切换」，选择 T90 保存后 `projects.get` 的 `teamId` 变为 `t_781b032e`。

### 仍红

1. **看板数据不完整（high）**：页面标题内仍出现 `run undefined`、`项目 ws1_... · undefined`；`runs.getGoal` 报 `tc/validation runId 必填`，质量闸报 `tc/validation taskId 必填`。说明 board 的 run 对象/参数仍未完整传入。
2. **沟通消息内容为空（high）**：`/messages` 显示 6 条记录，但均为 `prompt/result · undefined`，没有正文/时间；不是“无消息”，而是消息字段映射失败。
3. 看板任务仍 `0`/「未拆解任务」，可接受为空态；但 run undefined/目标/质量闸错误需修。

截图：`final27/board.png`、`messages.png`、`settings.png`。

### 结论

**必须修，不能交付。** 看板能渲染但 run 参数缺失（run undefined/getGoal runId 必填/quality taskId 必填）；沟通消息正文 undefined。

---

## t197 复测（`?v=0.9.1-t197`）

### 改善

- 看板不再 `run undefined`：标题显示 `run r_mxqzp5bp872bf1`，`runs.getGoal` 返回 `tc/not-found 运行还没有设置 Goal`（业务空态，不是 runId 必填）。
- `/messages` 已显示 6 条真实正文与时间（2026-12-17 11:47 等），不再整条正文 undefined。

### 仍红

1. **看板 `项目 ws1_... · undefined`（medium）**：项目名/显示名仍 undefined；任务进度/质量闸仍显示 `tc/validation taskId 必填`，未变成“未配置/未拆解”的空态。
2. **沟通消息尾部仍 `· undefined`（medium）**：每条记录正文和时间正常，但行尾仍有 `prompt/result · undefined` 的发送者/标签 undefined；需补 from/type 或去掉空字段。

截图：`final28/board.png`、`messages.png`。

### 结论

**仍必须修，不能交付。** messages 正文/时间已修；board 的 projectName undefined 与 quality taskId validation、messages 行尾 undefined 仍在。

---

## t198 复测（`?v=0.9.1-t198`）

### 通过

- `/messages` 已显示 6 条真实正文和时间；行尾不再显示 `· undefined`，发送者显示「—」、状态「未知」，符合“未知不伪装”的口径。

### 新红（high）

看板整块错误：

```text
项目不可用 · opts is not defined
```

位置：`public/assets/views-board.js:473` 使用 `opts.projectName`，但该函数作用域没有 `opts`；项目名修复引入了新的 ReferenceError，board 再次不可用。

截图：`final29/board.png`、`messages.png`。

### 结论

**必须修，不能交付。** messages 收尾已过；board 因 `views-board.js:473 opts is not defined` 重新整块失败。修 opts 作用域后重跑 board；settings/regression 本轮未重复。

---

## t199 复测（`?v=0.9.1-t199`）

### 通过

- **看板**：`#/projects/ws1_36038473790b/board` 正常渲染，项目显示 `ws1_36038473790b · approve-test`，无 `opts is not defined`/`· undefined`；质量闸显示「未配置 · 任务板未接入：本次运行没有可评估的任务」，不再是 `tc/validation`。
- **沟通**：6 条正文/时间正常，行尾 `· 未知`，无 undefined。
- **设置**：当前无活跃 run，显示「可立即切换接管团队」；此前停止→切换已使 `projects.get.teamId` 从 t_62bf 变为 t_781。
- 看板 run 状态/成员快照/任务空态均正常。

### 结论

**通过（项目工作区可交付）。** board 项目名/质量闸空态、messages 正文/标签、设置停止切换均已通过。

截图：`final30/board.png`、`messages.png`、`settings.png`。
