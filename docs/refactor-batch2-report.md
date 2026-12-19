# Batch2 重构收口报告

> 范围：`D:\Projects\_planning\team-console`（Host + prototype）
> 原则：行为不变、API/数据格式/路由/文案不变；每步 verify + 基线回归，失败回滚。
> 提交区间：`e8ed7a0` … `06e0efc`

## 1. 行数与结构变化

| 文件/模块 | 之前 | 之后 |
|---|---|---|
| `prototype/assets/app.js` | 1719 | **1041** |
| `prototype/assets/views-team.js` | 1409 | **983**（其中旧团队详情不可达，已标 deprecated） |
| `plugin/index.js` | 1998 | 约 1500（dispatch 表 + registerTools 抽离） |
| `views-board.js` | 1156 | 未拆（Batch2 未做） |
| `views-collab.js` | 1107 | 未拆（Batch2 未做） |

新增模块：

```
prototype/assets/core/{poll,status,dialogs,router,topbar}.js
prototype/assets/format.js
prototype/assets/views-projects.js
prototype/assets/views/chat.js
prototype/assets/views/team/{tabs,members,overview}.js
plugin/lib/dispatch.js
plugin/lib/tools/register.js
plugin/lib/run-states.js
plugin/scripts/build-public.mjs
```

## 2. 已完成批次

| 批次 | 内容 | 提交 |
|---|---|---|
| Batch1 | 删死代码、isEnglish/fmtClock 去重、CSS token、run-states 统一、public 守卫、helpers 测试 | `e8ed7a0` |
| Batch2-1 | dispatch 查表、build-public 单一前端源、TC.poll、format 单一源 | `b1b913e` |
| Batch2-2 | core/status + core/dialogs、registerTools 抽离（并修复 team_console_ask 未注册的真 bug） | `fbe186c` |
| Batch2-3 | views-projects + router parse/title | `8985da0` |
| Batch2-4 | 尝试 render 迁移失败 → 回滚（`4b8fbac`）；topbar nav/language 抽出 | `93e7c14` |
| Batch2-5 | views/team tabs/members/overview | `fd51f85`/`932663d` |
| Batch2-6 | views/chat（聊天+回放），旧详情标 deprecated | `06e0efc` |

## 3. 质量指标

- `npm test`：249 → **257**（新增 t210-helpers / t216 / t220）；
- `verify`：4 项 → **5 项**（新增 `check-public-assets`）；
- `build-public --check`：避免 prototype/public 双副本漂移（实测 STALE exit1 / 重建 exit0）；
- 页面回归：10 页 console 0，深链 12 条通过，聊天/发送/历史/回放通过。

## 4. 明确未做（不是遗漏）

1. **render 保持组合根**：强迁会打断 `errorView/bootErrorView/renderStaleBanner` 等闭包依赖（t224 已实证并回滚）；继续强拆是负收益。
2. **旧团队详情（六页签）不拆**：`#/teams/:id` 已重定向，路由不可达；等独立清理批次删除，需先确认无引用。
3. **views-board / views-collab 未拆**：仍 1156/1107 行；拆分收益存在，但改动面大，建议单独一批做。
4. **topbar 剩余绑定**（收件箱/attention/主题/⌘K）留在 app：事件绑定与组合根耦合，迁移收益低。
5. **`team_console_ask` 运行时证据**：静态/单测已覆盖，真实成员回合调用待补。
6. **npm test 偶发 flaky**：qa 首次 256/1 fail，立即重跑 257/0；建议 CI 连跑 3 次定位（历史偶发 t70 满负载）。

## 5. 建议下一步

- 清理批次：删除不可达团队详情 + 对应 CSS，qa 确认路由无引用；
- Batch2-7：拆 views-collab（消息流/时间线/成员卡）与 views-board（DAG/指标/抽屉）；
- 或转回功能开发（原生 slot 迁移评估、剩余需求）。

## 6. 回滚点

每个提交独立可回滚；`verify` 5 项 + 页面锚点 + 数据 sha256 是每步闸门。
