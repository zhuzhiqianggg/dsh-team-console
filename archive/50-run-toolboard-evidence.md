# 50 · 运行 r_mxqzbgp22c7293 实测：成员为什么拿不到任务板

> 来源：研发小队 · 协作测试（t_62bf8107）· 项目 ws1_116e3d1a231d · run r_mxqzbgp22c7293
> 队长会话：session-1984bb09-6185-4db9-8d7f-5dea34b16881；三名成员（architect/backend-engineer/qa-engineer）
> 性质：只读取证 + 分工结论。**本轮未改任何代码/配置，未重启，未动 `.agent-teams`。**

## 0. 结论

1. 成员「0 条可认领」不是板空，也不是提示词问题，而是**白名单里的 4 个 `team_task_*` 在子会话里根本没被挂载**：`allow` 只能保留「已被 offer 的工具」，无法凭空创建。
2. 本 run 的 `restrict({ allow })` 路径**是生效的**：`agent_teams_*`（14 个，含 10 个 captain 专用）已注册进子作用域，却被 `allow` 全数剪掉——阿后/阿测/阿构的工具自报里一个都没有，越权面为 0。
3. 因此修复点唯一且明确：`plugin/lib/launch.js` 的 `TEAM_TOOLS` 仍是已弃用的 `team_task_*`（L41-49），必须换成 `agent_teams_status / claim_task / update_task`（与 48 号文 M1-M3 一致）；`BASE_DENY` 的 `reassign_task / approve_review` 是不存在的名字（L51-55），兜底一直空转。

## 1. 直接证据（run 记录，非口头）

`C:\Users\Administrator\.dsh\data\team-console\runs\ws1_116e3d1a231d\r_mxqzbgp22c7293\run.json`：

| 字段 | 内容 | 说明 |
|---|---|---|
| `state` | `running`（11:14:45 批准，3 成员 started，11:15:07 全部 result） | 运行本身正常 |
| `members[].allow` | 角色工具 + `team_task_create/list/get/update` + `list_agents/send_message/wait_agent` | 白名单按设计下发 |
| `members[].childScopeTools` | 含 `agent_teams_*` 14 个；**不含任何 `team_task_*`** | 子作用域里没有板工具 |
| `members[].childTools` | 含 `team_task_*` 4 个 | 宿主注册表认识它们，但该作用域没 offer 给成员 |
| `members[].toolsMissing` | `[]` | 插件只把「allow 差集」写进记录，**不会因为 allow 的工具有没有真被 offer 而告警** |

成员首轮自报（`messages.jsonl`，11:15:00-11:15:07）逐字交叉验证：

- 阿后：`cua_run_code / edit / glob / grep / job_kill / job_output / pwsh / read / send_message / wait_agent / write / list_agents` = 角色工具 + 协调工具，**无 `team_task_*`，无 `agent_teams_*`**。
- 阿测：同上，且明确写「不可读 ≠ 0 条」。
- 阿构：多 `skill / web_search / web_fetch`（architect 角色自带），**仍无 `team_task_*`、无 `agent_teams_*`**。

三方独立自报一致 → 不是某个成员的误会。

## 2. 根因链（与 48 号文对照）

1. `launch.js` L41-49 把 `team_task_*` 当成员板；实际宿主任务板由 `@nanmicoder/dsh-agent-teams` 提供，工具名是 `agent_teams_*`（48 §1.5-2）。
2. 宿主基础 `tool-agent-team` 的默认注入**显式跳过 `origin === 'subagent'`**（48 §1.5-5，宿主实现原文）→ team-console 用 `subagents.startActivation` 拉起的成员，永远拿不到 `team_task_*`。
3. `restrict({ allow })` 的契约是「保留 allow 中且已被 offer 的名字」→ 对第 2 步里缺席的 `team_task_*` 无能为力；`toolsMissing` 只比对 `childCtx.tools.getAll()`，而 getAll 里有这 4 个名字（注册表层面），于是**静默通过**。
4. 反向证据：`agent_teams_*` 已 offer（在 childScopeTools 里），不在 allow 中 → 被剪干净。这正是期望的安全边界，**说明 allow 不是坏的，坏的是名单**。

## 3. 修复（未实施，待授权/待并发窗口）

`plugin/lib/launch.js`：

```js
// M1
export const TEAM_TOOLS = [
  'agent_teams_status',
  'agent_teams_claim_task',
  'agent_teams_update_task',
  'list_agents',
  'send_message',
  'wait_agent',
]

// M2
export const BASE_DENY = [
  'agent_teams_create', 'agent_teams_approve', 'agent_teams_edit_plan',
  'agent_teams_add_member', 'agent_teams_remove_member', 'agent_teams_create_task',
  'agent_teams_reassign_task', 'agent_teams_amend_task', 'agent_teams_resume',
  'agent_teams_delete',
  'team_task_create', 'team_task_list', 'team_task_get', 'team_task_update',
]
```

- M3：`L982` / `L1012-1018` 的欢迎语与提示词同步改成 `agent_teams_status / claim_task / update_task`，删掉「先调用 team_task_list」。
- M4（48 号文结论②）：保留 `startActivation` + `install` 内 `restrict({ deny: BASE_DENY })`，**不要再拿 allow 当安全边界**（allow 只保留角色工具，必要时另议）。
- M5：`agent-host.js` L213/L268 的 `team_task_*` 文案同步。

验收（新建一次 run 测，不重跑本 run）：

1. 成员首轮自报里出现 `agent_teams_status / claim_task / update_task`，`team_task_*` = 0，`agent_teams_approve/create/...` = 0；
2. 成员能 `agent_teams_status` 读到本 run 任务（或明确告知「该 team 无任务」而不是「工具不存在」）；
3. captain 会话自身工具面不变（14 个 `agent_teams_*`）。

## 4. 已知边界

- 本 run 为「只读就位」探针，没有任务载荷，成员没有真实工作对象；要验证认领闭环，必须在下一次 run 的 launch 里带任务（`agent_teams_create_task`）或改用消息派活。
- team-console 的 `messages.jsonl` 已完整记录成员结果；本 run 仍为 `running`，3 成员 idle（未 stop，未删）。
- 该证据只覆盖 **spawn 路径**（team-console `startActivation`）。48 §1.6 里「30+ 工具、agent_teams_* 14/14」是另一条路径（会话 fork），两者结论不同，勿混用。
