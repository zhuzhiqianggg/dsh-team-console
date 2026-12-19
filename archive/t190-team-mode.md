# t190 · 成员看不到任务板：不是白名单漏了名字，是 Team 模式没打开

> 触发：2026-12-17 11:14 拉起 `r_mxqzbgp22c7293`（研发小队 · 协作测试，3 席），
> 阿构/阿后/阿测 首轮各自回报「工具白名单里没有 `team_task_*`」。
> 本轮只改 `plugin/lib/agent-host.js`、`plugin/lib/launch.js`、`plugin/package.json`，
> 新增 `plugin/test/t190.test.mjs`；未改 profile、未重启 DSH、未下单。

## 一、真根因（与 48/117 的结论不同，以此为准）

`run.json` 里三名成员的记录同时存在这三件事：

| 字段 | 内容 | 说明 |
|---|---|---|
| `allow` | 含 `team_task_create/list/get/update` | 插件已经把 4 个名字算进白名单 |
| `childTools` | 含这 4 个名字 | 工具**已注册**在子会话作用域 |
| `toolsMissing` | `[]` | 插件据此判定「一个都不缺」 |
| 成员自报 | 0 个 `team_task_*` | 模型面**看不到** |

即：名字在、注册表在、allow 在，唯独模型面被隐藏。

原因在宿主 `@deepseek-ai/dsh-tool-agent-team`：

- `Config.defaultEnabled` 默认 `false`，「Team 模式」默认关闭；
- 关闭时工具从**模型面隐藏**（注册表仍在，所以 `getAll()` 照样列得出来）；
- 其 `defaultEnabled` 实现**显式跳过** `origin === 'subagent'`：子代理不会自己继承开着的模式。

`team-console` 一直用 `ctx.agentTeams.createTask/listTasks/updateTask(parent, …)` 读建任务，
但**从未对任何人调用 `setEnabled(agent, true)`**（117 号文只作为「选项 A 第 1 条」提过，未落地）。
于是控制台自己建种子任务、成员读板，两条路都撞在同一个闸上。

## 二、修复（已改，未生效到运行态）

1. `lib/agent-host.js` 新增导出 `enableTeamMode(teams, parent, logger)`：
   `isEnabled` 为真 → `already-on`；否则 `await teams.setEnabled(parent, true)`；
   抛错只记日志返回 `failed`，**不阻断拉起**；服务缺失返回 `unsupported`。
2. `spawnMember()` 在 `startActivation` **之前**调用它，返回值随 `spawned.teamMode` 回传。
   只开不关：关闭会把队长自己的板也收走，且不属于插件职责。
3. `lib/launch.js` 把 `teamMode` 写进成员记录与 `member.started` 事件，
   便于下次直接判定「是没开模式，还是开了仍看不到」。
4. `test/t190.test.mjs` 四个断言；`package.json` 的 `test` 脚本已纳入。
   与 `launch/t169/t171` 一起跑：**17 tests / 17 pass**。

## 三、生效与复验

- 安装态是**符号链接**：`~/.dsh/profiles/desktop/node_modules/@local/dsh-team-console → D:\Projects\_planning\team-console\plugin`，
  所以**不需要重新安装/构建**，但当前进程是 11:12 加载的旧代码，**必须重启 DSH** 才生效。
- 重启后复验（新建或重新批准一个 run）：
  1. `run.json` 成员记录里 `teamMode: "on"`；
  2. 成员首轮不再报「没有任务板工具」；`team_task_list` 返回 0 条也要如实报 0 条；
  3. 队长建一条种子任务 → 成员能 `list` 到并 `claim`/`complete`。
- 兜底：重启前仍可用 `send_message` 直接把任务正文派给成员（48 §5 的旁路）。

## 四、边界与风险

- 开 Team 模式会让**队长会话**也多出 4 个 `team_task_*` 工具；这是该设计的前提，不是副作用。
- `allow` 只对「继承来的」工具生效，对 inclusion 无效（48 §3.4）；本次 4 个工具是继承来的，故 `allow` 足够。
- 若重启后 `teamMode` 仍为 `failed`：看 `[team-console] 打开官方 Team 模式失败` 日志，
  多为父会话未 live（归档/已退出），不是工具名问题。
- 本轮期间另有会话在改 `public/assets/*`、`client.js`、`ui/assembly.js`（22:37 前后），本文件不涉及、未触碰。
