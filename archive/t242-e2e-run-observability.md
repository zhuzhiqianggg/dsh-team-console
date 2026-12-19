# t242 E2E 观测：无任务运行 → 成员空转

> 会话：lead（run `r_mxt6erqj0ba662` 的 parentSession）。只读排查，未改 `plugin/`、未改 `roles.json`、未下单。
> 时间：2026-12-19 00:0x。宿主工具名为 `team_task_*` 板 + `agent_teams_*`（本体），插件版本 0.10.36。

---

## 一、现象

「角色 → 团队模板 → 建项目 → 批准」链路在 0.10.35 已跑通（见 `t239-unified.md` 0.10.35/t241 节），
本轮把这条链路走到「成员实际产出」时断了：

- run `r_mxt6erqj0ba662`（团队 `t_17fcfc6b`「模板前端团队-qa」，项目 `ws1_7a315cc47ad0`）**tasks = []**；
- 成员「前端工程师」（`m_8239d181`，session `e89959c2-06b4-4565-a9e2-8ac456ab1f8f`）拉起后按角色 prompt 查任务板，
  查到 **0 条**可认领任务，于是只回了一条「已就位、无任务、请队长派单」（322 字），随即 `idle`；
- 控制台侧 run 仍是 `running`，`inbox` 里只有一条 `member.result`，没有产出物、没有可验收证据。

## 二、证据

| # | 证据 | 来源 |
|---|---|---|
| E1 | `run.tasks` 为空数组；`state=running`；`approvedAt=16:01:53.373Z` | `~/.dsh/data/team-console/runs/ws1_7a315cc47ad0/r_mxt6erqj0ba662/run.json` |
| E2 | 成员 `status=idle`、`isLeader=true`、`systemPromptPreview` 含【团队公共上下文】 | 同上 `members[0]` |
| E3 | `inbox` 仅 1 条：`kind=member.result`、`body=stopReason=completed` | 同目录 `inbox.json` |
| E4 | 成员会话 `e89959c2…` 就是子代理 agent-1；其结论「任务板 0 条，无可认领任务」 | `list_agents` + 成员回报 |
| E5 | `lib/project-lifecycle.js:79` 注释明示「状态以 runs 实况为准（项目记录里的 runState 可能过期）」；`project.json` 的 `runState=staged` 属**已知的缓存语义**，不是新缺陷 | 源码 + `project.json` |

## 三、判定

**不是成员偷懒，也不是工具白名单缺失**：0.10.36 已把 rc.2 的 `agent_teams_*` 对齐问题绕开，
成员确实拿到了 `team_task_*` 四个工具，也确实查了板——板是空的。

缺口在产品语义：

1. **无任务运行缺少显式语义**。UI 允许「建项目 → 直接批准」，但没有任务时 run 仍正常 `running`，
   成员只能空转一次就 idle。验收时要区分「成员失败」与「本来就没活干」，现在两者在看板上长得一样。
2. **run 没有任何任务时没有阻断/提示**。可接受的做法（择一）：
   - 批准前若 `tasks=[]`，UI 明确提示「本次运行没有任务，成员将只按团队约定待命」；
   - 或 run 快照补 `taskless:true` / `nextAction:"给团队派单"`，让看板能解释空产出。
3. **派单旁路可用**：在 `tasks=[]` 的运行里，由 lead 在**共享任务板**建任务并把 task id 直接发给成员，
   成员 `claim → 干 → complete` 这条路本轮实测可行（见下文）。

## 四、本轮采取的处置

- 在共享任务板建 `task-1`「量化系统本地控制台静态原型（时间轴流水线，不接后端）」，`write_scopes=_team-e2e-tmpl/console-desktop/`；
- 用 `send_message` 把 task id、技能要求、目录边界、自测命令一次性派给 agent-1（前端工程师）；
- 产出落 `D:\Projects\_team-e2e-tmpl\console-desktop\`（run 绑定的项目根 `_team-e2e-tmpl`），不碰 `quant-system`/`_planning`。

## 五、未验证 / 边界

- 控制台 UI 上「项目看板是否消费了这条 `task-1`」未验（本会话没有走 Host `projects.get` 桥）。
- 成员没有浏览器工具，页面验收只能到 HTTP 200 + `node --check` + 结构自检，截图需另用宿主浏览器补。
- 0.10.36 的模板数量收口（37 ≠ 43）由另一条会话在改 `lib/builtin-roles.js`/`lib/team-ops.js`，
  本会话不并发改同一批文件，避免互相覆盖。

---

## 六、派单闭环实测（lead 独立复跑）

任务板 `task-1`：`revision 1 pending` → 成员 `claim` → `revision 2 in_progress`（owner agent-1）→ `revision 4 completed`。
成员产出 7 个文件，全部落在 `D:\Projects\_team-e2e-tmpl\console-desktop\`：

```text
index.html 3059 · styles.css 22377 · data.js 18846 · app.js 21874 · README.md 11373
tools/selfcheck.cjs 13325 · tools/dom-smoke.cjs 7007
```

lead 侧复跑（不采信成员自述，全部自己执行）：

| 检查 | 命令 | 结果 |
|---|---|---|
| 语法 | `node --check` × 4 | 4/4 OK |
| 结构断言 | `node tools/selfcheck.cjs` | **19 passed, 0 failed** |
| 事件冒烟 | `node tools/dom-smoke.cjs` | **6 passed, 0 failed**（真实 `init()` + click/keydown） |
| HTTP | `python -m http.server 8793 --bind 127.0.0.1` | `/` 200/3059、`styles.css` 200/22377、`app.js` 200/21874、`data.js` 200/18846 |
| 内容抽检 | `GET /` 文本 | 含「静态设计稿」；无内联事件、无 CDN、无下单/撤单入口（selfcheck 已覆盖） |

端口用 8793（成员的 8791 已释放，避免撞端口），验证后已停服并确认释放。

## 七、结论与建议

**可行的**：`角色模板 → 团队 → 项目 → run → 成员 → 共享任务板 claim → 产出 → complete` 这条链，
在成员拿到明确 task id 后是通的，产出可被 lead 独立复核。

**不可交付的缺口**（都属于「run 与任务板没有绑定」）：

1. `run.tasks=[]` 的运行里，成员首轮只能问「有活吗」，控制台看板看不到任何任务——因为这次 `task-1`
   是在**共享任务板**上建的，没有回写进 run 快照（`boardTaskId` 语义只覆盖 `runs.launch` 自带 tasks 的场景）。
2. 因此「项目看板 → 任务 → 成员产出」三段在看板上是断开的：产出在 `_team-e2e-tmpl` 里，看板状态却是空 run。
3. 建议择一收口：
   - 无任务运行在批准时提示「本次运行没有任务」，并在 UI 提供「给团队派单」一等操作，派单后把
     `boardTaskId` 关联回 run；
   - 或 `runs.launch({tasks:[]})` 直接拒绝，要求至少 1 个任务（更硬，但会挡住「先建项目再派活」的用法）。

**证据边界**：无像素级截图（本会话无浏览器自动化）；页面数值全为占位，非真实账户/行情数据；
`quant-system` 与 `_planning` 未被成员改动（写入范围仅 `_team-e2e-tmpl/console-desktop/`）。

## 八、并发会话修复后的复核（00:14 快照）

`lib/builtin-roles.js`、`lib/team-ops.js` 在 00:05 被另一条会话改写后，本会话用**未落盘**的临时脚本
（`%TEMP%\tpl-check.mjs`，只读）复核 `listTeamTemplates`：

```text
total = 43
source: builtin 43 / user 0
category: 软件研发 13 · 自媒体 7 · 一人公司 7 · 运维 6 · 量化炒股 6 · 通用 4
```

即 t241 的「模板 37 ≠ 43、category 英文/null」两处**在当前代码上已消除**（43 = 验收要求，分类为中文展示名）。
这条结论不归本会话的改动，只因复核到此快照；若并发会话继续改这两份文件，数字需再测。
UI 侧「新建团队→从模板」实际点击与截图仍未验（与 t241 同一处遗留）。
