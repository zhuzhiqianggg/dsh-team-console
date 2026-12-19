# 27 · E2E 修复复核 + 最终交付结论（t69）

> 任务：`t69`（qa）· 只读 + 仅新增本报告
> 环境：真实 DSH `0.3.0-rc.2`；profile `desktop`；`@local/dsh-team-console@0.8.7` 已安装/启用；干净 Chrome profile + 页面认证（CDP）
> 时间：2026-12-15 10:00–10:08（Asia/Shanghai）
> 截图：`e2e69-list-1440.png`、`e2e69-board-1440.png`、`e2e69-board-600.png`（`C:\Users\ADMINI~1\AppData\Local\Temp\tc-review-808df0dc\`）

---

## 0. 结论

**仍需修改。不能写“可以交付”。**

t67/t68 的大部分修复已生效，但仍有 **2 个 high**、**2 个 medium**：

- **F3（high，仍存在）**：拉起 → 暂停，UI banner 显示成功，但 `run.json` 仍 `state=running`、`pausedAt` 为空，界面无「恢复」按钮；`paused → running → stopped` 链路未成立。
- **F8（high）**：面板标题/团队徽标仍是「只读 · Host teamConsole」「可读」，与已可写能力矛盾；t65/t68 的 B3 修复没有进入最终 `client.js`（源码仍是 `只读`）。
- **F4（medium）**：沟通/时间线/群聊按项目筛选已正确，但「全部项目」消息是**扁平列表**，没有按 Run 分组；task 要求的 all 视图 Run 分组未实现。
- **F7（medium）**：`startedAt` 已从成员推导并显示 `startedAt（derived）`、未读 N/N 正常；但成员页仍是表格，没有成员卡任务计数。

已修好：F1（全部项目看板保留所有 Run）、F2（缺 projectRoot 明确 `tc/no-project`）、F5（模型留空＝跟随角色）、F6（一句话修改四类）、B1 新桥、团队/角色 CRUD、数据/卸载/三档/console。

---

## 1. F1/F2 全部项目看板与拉起 — ✓

**F1**：真实 DSH 选择「全部项目」→ 打开 `t_781b032e` 看板，底部显示：

```text
全部项目 Run：ws1_babb739ad628 · staged · r_mxo223na82cae7
             | default · stopped · r_mxo1k1uf209ab7
             | selftest · stopped · r_mxo0g6di62c58e
```

`run.state = stopped`，不再清空自身；切 selftest/default 也能显示对应 Run。截图 `e2e69-board-1440.png`。

**F2**：空 projectRoot 点「拉起（staged）」→ 明确错误：

```text
tc/no-project 缺少项目上下文：runs.launch 需要 projectRoot（或 projectKey）；
请在选定项目后拉起，避免落到 default 项目
```

填 `D:/Projects/e2e69` 后创建 `r_mxo223na82cae7`，落 `ws1_babb739ad628`，在 all 视图可见；**不再静默默认 default**。

---

## 2. F3 运行生命周期 — ✗（high）

在工作区 `D:/Projects/e2e69` 的 `r_mxo223na82cae7` 上：

| 步骤 | UI | run.json/数据 |
|---|---|---|
| 拉起 | staged，批准按钮 | staged |
| 批准 | running，暂停/停止按钮；成员 sessionId 可见 | running |
| 暂停 | banner「运行操作完成：pause」；仍 `running`；无「恢复」；成员 idle | **state=running，pausedAt 空** |
| 恢复 | 无按钮可点 | — |
| 停止 | stopped | stopped |

`run.json` 片段：
```json
{
  "id": "r_mxo223na82cae7",
  "projectKey": "ws1_babb739ad628",
  "state": "running",
  "revision": 2,
  "pausedAt": "",
  "startedAt": "",
  "stoppedAt": ""
}
```
事件里已有 `member.interrupted ×2` + `run.paused`，但定义文件没有 `state=paused`/`pausedAt`。这不是 t67 声称的“pausedAt 非空”；F3 未闭合。

---

## 3. F4 协作过滤 / 群聊 — ⚠ 部分

- **projectFilter 生效**：
  - 选 `selftest`：沟通显示 selftest 4 条（未读 4/4），不混 default；
  - 选 `all`：13 条聚合（含 default/ selftest/ws1），未读 13/13；
  - 群聊 `@architect 在吗` → banner「消息已投递：成功 1 / 失败 0」+「投递结果：成功 1 / 失败 0」。
- **all 视图没有按 Run 分组**：消息区是扁平列表，无 Run 头/分隔；时间线只显示当前选中 Run（不是 all 的分组聚合）。task 的“all 时按 Run 分组”未实现。
- 0.8.7 源里已有 `failed`/`tc/no-session` 建议文案；本轮发送成功，未再触发 no-session（0.8.6 时曾触发 `tc/no-session 成员尚未激活`）。

---

## 4. F5/F6/F7 — ✓/⚠

### F5 模型留空 — ✓
新增成员 `follow-e2e`，模型留空 → 列表显示「跟随角色」，添加成功；无 `overrides.model 必须是对象` 错误。

### F6 一句话修改四类 — ✓
在 `t_a22f2ab6`（后改名 F6 改名组）实测：
- 改名：Diff「团队名 → F6 改名组」→ 生效，审计 `team.update`；
- 加成员：加 `mod-e2e`（backend-engineer）→ 生效，审计 `member.upsert`；
- 改提示词：architect → 「只读优先」→ 生效，审计 `member.upsert`；
- 删成员：mod-e2e → 勾选不可恢复 → 生效，审计 `member.remove`（危险=是）。
四类都有 diff/审计。

### F7 startedAt/计数 — ⚠ 部分
- `startedAt（derived）` 已显示 `2026-12-15 10:01`；`stoppedAt` 正常；Token/缓存/任务 N/A 标注正确。
- 沟通「未读 13/13」「4/4」正常。
- 成员页仍是表格（工具 0 条），**没有成员卡任务计数**；task 的成员卡口径未完成。

---

## 5. B1/B3 — B1 ✓，B3 ✗

- B1：`POST /api/team-console/api` 200 `{ok:true, version 0.8.7, layoutVersion:2}`；面板无 405；旧 `/team-console/api` 不再被请求。
- **B3 仍失败**：真实面板标题显示「只读 · Host teamConsole」，团队徽标「可读」；源码：
  - `client.js:1954` `subtitle: '只读 · Host teamConsole'`
  - `ui/assembly.js:9` 同文案
  尽管 Host `readOnly:false`，文案仍写只读（t65/t68 的 B3 修复没有进入最终 bundle）。

---

## 6. 回归

| 项 | 结果 |
|---|---|
| 团队 CRUD | ✓（建/改名/复制/归档/删除+审计；测试团队已清理） |
| 角色 CRUD | ✓（用户角色建/编辑/删除；8 个镜像只读） |
| 数据页 | ✓ 打开导出/导入/clearSample 面板（本轮未实际导入） |
| 卸载/重装 | ✓ remove→入口 false；install→入口 true、列表/`t_781b032e`/layout2 保留 |
| 1280/900/600 | ✓ scrollWidth=clientWidth；截图 `e2e69-board-600.png` |
| console | ✓ JS error 0、exception 0；Log.error 无 405 |
| 持久化 | layoutVersion=2；data 未因卸载删除；**未杀宿主进程**（按要求页面刷新） |

---

## 7. 必须修项

### F3（high）暂停不落盘 / 无法恢复 (blocker for run lifecycle)
- 现象：UI banner 成功，run.json 仍 running、pausedAt 空、无恢复按钮；事件 run.paused 已写。
- 位置：`lib/launch.js:405-433` pause 的保存与 `ui/panel.js` runAction/loadBoard 刷新。
- 修：pause 后确认 `state=paused`、`pausedAt` 非空、界面显示恢复；补 staged→running→paused→running→stopped 对账。

### F8（high）B3“只读”回归
- 位置：`client.js:1954`、`ui/assembly.js:9`（以及客户端 bundle）。
- 修：改成「可读写 · Host teamConsole」/「可写」；重生成 client bundle 并验证真实 DOM。

### F4（medium）all 视图按 Run 分组
- 位置：`ui/panel.js:381-403` 把 messages/events flatMap 后交给扁平 MessageList。
- 修：保留 `{run, messages}` 分组，TimeLine/MessageList 渲染 Run 头/分组；补 all 视图断言。

### F7（medium）成员卡任务计数
- 位置：成员页 `ui/teams.js` 表格；`collab.MemberCards` 未挂到成员页。
- 修：接成员卡/任务计数，或更新验收口径为表格并明示。

---

**最终结论：仍需修改（F3/F8 high）。** F1/F2/F5/F6/B1/卸载/三档/console 已通过；暂停状态链和“只读”文案是交付前必须修的两个 high，修后重跑 t69/t48 的 2–6、8–9 才写“可以交付”。
