# 17 · 原型改法 P1 清单（UI 一句话级）

> 来源：`16-writeback-report.md §3.4/§5` 与 `03-prototype-notes.md` 的 `t30` 小节；对应 `02/06/07` 的 M2-f 收敛。
> 用途：给做 UI 的同学照着改；**本轮不改代码**，这些是 M2/P1 动作。每行三列：**文件/组件 → 改什么（一句话）→ 验收点**。
> 原则：只改**展示与命名**，不改数据语义；旧字段一律**读兼容、写新名**；不新增页面路由。

| # | 文件 / 组件 | 改什么（一句话） | 验收点 |
|---|---|---|---|
| 1 | `host.js:342`（`setWorkspace`）、`host.js:204-205`（snapshot 派生）、`model.js`（快照校验）、`fixtures.js`（示例快照） | 把 `snapshot.workspace` 改名为 `project`，`host.setWorkspace(path)` 改名为 `host.setProject(path)`；**读旧 localStorage 时把 `workspace` 映射成 `project`**，写只写 `project`。 | 旧数据刷新后仍能打开；`TC.app.snapshot().project.key` 存在；`OPERATION_MAP` 出现 `console.setProject`（旧 `console.setWorkspace` 可留一版别名）。 |
| 2 | `views-teams.js`、`views-board.js:611`、`actions.js:99/291/314/777`、`fixtures.js` 示例文案 | 用户可见的「工作区」统一改「项目」；组件/变量名 `WorkspaceFilter`→`ProjectFilter`（内联则改名），**data-action 不改名**。 | 页面可见文本搜「工作区」只剩「DSH 工作区」这类解释句；筛选器标题为「项目」；`data-action` 与旧版一致。 |
| 3 | `actions.js:53/141/265/758`、`fixtures.js:198/228/254`、`model.js:6/176/193/602-603` | `team.defaults.workspaceHint` 改名 `projectHint`；读旧字段时映射，导入导出只用新名。 | 导入含 `workspaceHint` 的旧 JSON → 保存后文件里是 `projectHint`；导出结果不含 `workspaceHint`；启动向导目录输入框仍预填。 |
| 4 | `views-board.js:611`、`views-teams.js`（`teamRunInfo` / 卡片徽章） | 运行记录按 `projectKey` 分组；当前项目没有 Run 但有其它项目 Run 时，显示灰徽章「其他项目 N 次运行」，不再写「其他工作区」。 | 切换项目后徽章与运行列表随之变化；文案为「其他项目」；`data-action` 不变。 |
| 5 | `views-collab.js:581/586`（群聊区块标题与空态文案） | 标题/副标题标明「本次运行 · `<runId>`」；把「群聊是团队的一个频道（模拟）」改成「群聊属于本次运行（run）」的表述。 | 页面标题含 `runId`；文案里不再出现「团队的一个频道」；切换 Run 后消息完全变化。 |
| 6 | `views-collab.js`、`app.js`、`fixtures.js:551`（`OPERATION_MAP`） | 加 `data-action="chat.scope"` 的「本次运行 / 团队（只读）」切换；团队视图顶部黄条「跨项目只读 · 数值不合并 · 不可发消息」+ 输入框 `disabled`；`OPERATION_MAP` 加一行标「P1」。 | 点团队视图出现黄条、输入框禁用、消息按 `runId` 分组；`chat.scope` 在代码与 OPERATION_MAP 各 ≥1；不出现任何 token 求和数字。 |
| 7 | `views-collab.js`（成员卡、成员抽屉） | 成员卡加一行「记忆 N 条」（该成员×本项目 accepted 数；无数据/未接入显示 `—`，**不写 0**），点击打开抽屉「记忆」区。 | 有示例数据时显示数字，无数据时显示 `—`；`—` 带 tooltip「暂无该项目记忆」；不新增接口调用（先用快照字段/固定 fixture）。 |
| 8 | `host.js:485`（`appendAudit`）、`views-builder.js:484-525`（审计页） | 审计条目补齐 `actor/sourceText/intent/diffHash/summary/projectKey?` 字段；页面显示「最近 200 条 · 只追加」，旧条目按缺省字段兼容展示。 | 新建/改名/改角色各产生 1 条；旧记录不报错；页面能看到 `intent` 与 `summary`；条数超 200 时提示「更早条目已归档」（不删除）。 |

## 不在本清单（避免误改）

- `console.setWorkspace` / `snapshot.workspace` 的**删除**：不在 P1，先兼容一版。
- 跨项目聚合视图的**数据接口**、成员记忆的**真实数据源**：属 Host/M2，不归 UI。
- 运行看板（DAG/指标）、时间线、群聊气泡样式：t8–t12 已验收，不动。

## 一句话验收脚本（改完可跑）

```powershell
$p='D:\Projects\_planning\team-console\prototype\assets'
# 1) 旧名只应出现在兼容注释/别名里
Select-String -Path "$p\*.js" -Pattern 'workspaceHint' | Measure-Object   # 期望：仅 model/actions 的兼容读处
# 2) 新动作存在
(Select-String -Path "$p\*.js" -Pattern 'chat\.scope').Count               # 期望 ≥1
(Select-String -Path "$p\*.js" -Pattern 'setProject|console\.setProject').Count # 期望 ≥1
# 3) 旧频道文案清零（UI 文本，不含注释）
Select-String -Path "$p\views-collab.js","$p\app.js" -Pattern '团队的一个频道'  # 期望 0
```
