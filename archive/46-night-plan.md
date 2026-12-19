# 46 · 夜间收尾计划（2026-12-16 夜 → 12-17 早晨）

> 目标：一觉醒来看到**功能完整、可点、可验**的 team-console 插件。
> 执行方式：captain 自测 + 成员分工；每轮以"测试结果/成员报告"驱动，不做无证据的"完成"。

## 0. 当前基线（夜间开始）

```
插件 0.10.6 · UI ?v=0.9.1-t155
测试 173/173 · check 15/15
Host 已注册方法 71 · 前端调用 74
缺失（UI 调、Host 无）19 · 注册未用 17
冒烟矩阵红项 3：members.chat 名字非法 / 4 个未注册方法 / sendMessage 误投
```

## 1. 任务队列（按顺序，不并行冲突）

| # | 任务 | 谁 | 验收 |
|---|---|---|---|
| 1 | t158 blocker：`members.chat` 名字改 `tc-<team>-<member>`；补 `members.list/runs.delete/audit.recent/console.teamCount`；`sendMessage` 非活跃 run → `tc/run-not-active` | be | 单测 + 全量 173+ 绿 |
| 2 | t159 补 10 个方法：`teams.duplicate/unarchive`、`members.rename/setEnabled/summary/rebuildSession`、`runs.snapshot/timeline/retryMessage/abort` | be | 10 个方法各 1 单测 + 桥审计 0 缺失 |
| 3 | t160 前端清理：remote 模式不调用原型专用方法（data.*/runs.simulateTick 等） | ui | remote 模式未知调用 0 |
| 4 | 桥审计脚本固化 `scripts/audit-bridge.mjs`，纳入每次改动 | captain | 退出码 0 |
| 5 | 全量测试 + check + 生成 client | captain | 全绿 |
| 6 | 真实 DSH 端到端：聊天持久化、拉起 `_team-test`、看板/协作、测试跑通；矩阵复测 | qa | 矩阵全绿 + 3 张截图 |
| 7 | 交付说明 `40-delivery-final.md` 更新（功能/边界/命令） | captain | 文档完整 |

## 2. 防御规则（夜间不再犯）

- 不直写 session 日志；投递只走 `subagents.sendMessage` / `toMessage()`；
- 冒烟不碰 captain 会话，用一次性 session；结束跑 `check-session-log.mjs`；
- 任何"完成"必须附测试数或矩阵结果，禁止口头完成；
- 改动前先 `node --check`，改完跑全量测试；
- 前端/后端都改时，先 Host 后 UI，避免守卫互相打架。

## 3. 早晨的验收脚本（给用户）

```powershell
cd D:\Projects\_planning\team-console\plugin
node --test; node scripts/check.mjs; node scripts/audit-bridge.mjs
node scripts/check-session-log.mjs <涉及会话>   # 冒烟后
```

界面上按这五步看：
1. 左树「项目→团队→成员」能展开；
2. 点成员发消息 → 刷新仍在；
3. 角色库 6 分类 43 角色，装 3 个能出现在列表；
4. 团队 `t_62bf8107` 拉起 → 项目选 `D:\Projects\_team-test` → 看板有状态、协作有消息；
5. 活动面板看 `运行中 N · 待处理 M`，`inferred` 有标注。