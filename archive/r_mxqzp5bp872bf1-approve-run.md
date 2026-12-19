# 批准并启动 · 首轮实跑取证（run `r_mxqzp5bp872bf1`）

> 场景：2026-12-17 11:18（本地）在团队控制台点「批准并启动」，3 个角色成员被真实拉起。
> 结论（一句话）：**拉起链路通过；首轮「成员读任务板」这一跳仍未通过，且本次运行跑的是 t190 修复之前的代码，只能当「修复前基线」。**
> 纪律：本文只读排查 + 记录，未改任何插件/profile，未重启 Host，未下单。

---

## 一、事实时间线（全部来自 run 目录原文）

| 时刻（Z） | 事件 | 证据 |
|---|---|---|
| 03:18:27 | `run.staged`，team `t_62bf8107`，members=3 | `events.jsonl` 第 1 行 |
| 03:18:37.913 | 阿构（architect）会话 `9437dbd9-…` 启动，messageId `8db14ded-…` | `member.started` |
| 03:18:38.145 | 阿后（backend-engineer）会话 `51013f91-…`，`bea1117b-…` | 同上 |
| 03:18:38.502 | 阿测（qa-engineer）会话 `7f97de74-…`，`d27c3c45-…` | 同上 |
| 03:18:38.727 | `run.running`（provider=spawn） | `events.jsonl` |
| 03:18:47.281 | 阿后回传 542 字 `stopReason=completed` | `member.result` |
| 03:18:52.454 | 阿测回传 652 字 | 同上 |
| 03:18:53.522 | 阿构回传 985 字 | 同上 |

三名成员 `status: idle`，`run.state: running`；`inbox.json` 三条 `member.result` 未读。
**拉起、回传、事件落盘、inbox、run.json 五条都正常。**

## 二、失败点：成员首轮看不到官方任务板

三份回传逐字一致的核心句（原文见 `messages.jsonl`）：

> 「本会话下发的工具白名单里没有 `team_task_list` / `team_task_get` / `team_task_update`」
> 「可认领任务数量：0 条（**无法读取**，非『板上确实 0 条』）」

三者都没有编造任务、没有新建第二块板、没有去翻 `.agent-teams` 状态文件——纪律是对的，问题是**宿主没把板交给它们**。

`run.json` 里的自证（矛盾点）：

```
members[].allow        含 team_task_create/list/get/update  ← 控制台以为给了
members[].toolsMissing []                                    ← 控制台判定「一个不缺」
members[].childTools   含 team_task_*（注册表里确实有）      ← getAll() 能看到
成员实际模型面         无 team_task_*                        ← 模型看不到
```

即：**`tools.getAll()` 里有 ≠ 模型面有**。`team_task_*` 由 `@deepseek-ai/dsh-tool-agent-team` 常驻注册，但 Team 模式默认关（`defaultEnabled:false`，且显式跳过 `origin==='subagent'`），工具在注册表、被模式闸挡在模型面之外。`toolsMissing` 用注册表算，所以恒为 `[]`——**假绿**，控制台自检报不出这个故障。

## 三、本次运行跑的是「修复前代码」（不是修复后仍失败）

- Host 启动：`owner.json.startedAt = 03:17:39Z`，producer `team-console/0.10.19`。
- 当前源文件 `lib/launch.js`、`lib/agent-host.js` 的 mtime 是 **11:20:58 / 11:21:14（本地）**，晚于本 run（11:18）与 Host 启动。
- 本 run 的 `member.started` 事件里**没有 `teamMode` 字段**；而当前 `launch.js:974/989` 明确写入 `teamMode: spawned.teamMode ?? null`（`?? null` 不会丢字段）。→ 加载的是没有该字段的旧代码。
- 现行源码已含 t190 修复：`agent-host.js:34 enableTeamMode()` 在 `startActivation` 前对父会话 `setEnabled(true)`，并新增 `test/t190.test.mjs`（4 例）。
- 安装态与源同源：`@local/dsh-team-console@0.10.19` 的 `launch.js`/`agent-host.js` sha256 与 `_planning/team-console/plugin/` 一致（`D3B2C0…` / `6B8FE3…`）。

**所以本 run 的定性是：修复前基线。t190 的修是否真能打开模型面，本 run 无法回答，必须重启 Host 后重跑。**

（本会话 `node --test test/t190.test.mjs` 被沙箱 pipe 策略拒绝，未能自证；`node`/`git status` 同类命令均报 `Access to the path '\\.\pipe\LOCAL\…' is denied`。测试结果以修复方/重启后实跑为准。）

## 四、即使修好，这一轮也不会有任务可认领

`events.jsonl` 全程 5 条事件，无任何 task 事件；`run.json` 无任务列表；`approvals.js` 的看板来源是 `agentTeams.listTasks`。

也就是说：「批准并启动」只拉起成员，**没有创建任何工作项**。成员被告知「任务来源只有官方任务板」，而板上是空的。修复后首轮预期会得到「读得到板、0 条」——**闭环仍然不成立**，还差一个任务种子来源。

三个缺口按阻塞顺序：

| # | 缺口 | 现状 | 归属 |
|---|---|---|---|
| G1 | Team 模式未对父会话打开 → 成员模型面无 `team_task_*` | 修复已进源码，未重载验证 | 控制台（t190） |
| G2 | 运行无任务种子（批准不建任务） | 未实现 | 控制台（t191 待定） |
| G3 | `toolsMissing` 用注册表算 → 假绿 | 未修，建议改为「模式打开后取模型面」或直接看 `teamMode` | 控制台（自检口径） |

## 五、下一步（按序）

1. **冷启动 Host**（owner.json producer 已是 0.10.19，但进程加载的是 11:20 前的文件），再新建一次 3 人运行；
2. 首轮验收只看两句话：成员是否**能列出 `team_task_*`**、是否**如实报 0 条**（此时板上本来就空）；
3. G2 落地：批准时按模板种 1–3 条任务（subject/description/writeScopes），或明确「队长先建任务再批准」并在 UI 上挡住空板批准；
4. G3 落地后再跑自检，否则 `toolsMissing=[]` 会一直骗人。

## 五之二、重启状态核查（22:40 复核，重跑前置）

用户口径「冷启动后重跑」，实际核查**尚未冷启动**：

- Host 进程 `DeepSeek Harness` pid **35036，StartTime 2026-12-16 23:29:49**；监听 `127.0.0.1:64466` 的正是它 → 进程自昨晚起未重启；
- 控制台锁文件 `~/.dsh/data/team-console/owner.json` **已不存在**（该文件是单写者锁 + 30s 心跳，正常退出/卸载会释放），而 `index.json` 最后写入 `03:45:26Z`（11:45）后再无写入 → 当前进程里控制台宿主**不再持锁**；
- 插件安装态已是 **0.10.20**（`node_modules/@local/dsh-team-console/package.json` mtime 11:31:46，`lib/launch.js` sha256 `D3B2C0…` 含 t190 `enableTeamMode`），但安装动作发生在 Host 启动之后；
- `POST /api/team-console/api {method:"health"}` 返回 **401**（Connection 认证栅栏），无法从本会话直接驱动控制台 API。

结论：**必须真正冷启动 Host 进程**（不是刷新页面），新进程才会以 0.10.20 加载控制台宿主。重启后重跑只需看首轮两名成员的回传。

## 六、证据路径

```
C:\Users\Administrator\.dsh\data\team-console\runs\ws1_36038473790b\r_mxqzp5bp872bf1\
  run.json events.jsonl messages.jsonl inbox.json
C:\Users\Administrator\.dsh\data\team-console\projects\ws1_36038473790b\project.json
C:\Users\Administrator\.dsh\data\team-console\owner.json
D:\Projects\_planning\team-console\plugin\lib\agent-host.js:34,162
D:\Projects\_planning\team-console\plugin\lib\launch.js:974,989,1022-1090
```