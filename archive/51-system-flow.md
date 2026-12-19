# 51 · 系统流程图与架构体检（team-console）

> 目标：让"AI 编程"这条链路上的每一步都清晰、可验证；不追求更多页面。

## 1. 对象模型

```
项目 Project（projectKey · rootPath · displayName · teamId）
  └─ 接管团队 Team（可换；同一时间 1 个 active run）
       └─ 运行 Run（staged → running ⇄ paused → stopped）
            ├─ 任务 Task（T1…；可来自任务板/样本）
            │    └─ 证据包 proof.json（命令/exit/diffStat/sha256）
            └─ 成员会话 Session（每个 agent 一条，members.chat）
```

- 项目是工作对象；团队是能力池（可接管多项目）；
- 会话永远是**成员级**，不是项目级、也不是 run 级；
- 一个项目同一时间只有 1 条 active run（Host 用 `tc/conflict` 保证）。

## 2. 主流程

1. **建项目**：名称 + 目录 + 选团队 → `projects.create` → 自动生成默认 WORKFLOW + 一条 staged run。
2. **接管**：项目工作区 →「批准并启动」→ `runs.approve` → 成员被拉起（每个成员一条会话）。
3. **干活**：项目 → 看板（任务/指标）/ 会话（成员对话）/ 时间线。
4. **留证**：任务完成 → `runs.proof` 采集（Host 自采，agent 不能自报）。
5. **卡住**：需要人工 → `runs.block` → 顶栏「需要你处理」→ 解决并恢复。
6. **收尾**：stopped → 清理工作区（先存 dirty patch）→ 归档。

## 3. 数据来源与唯一口径

| 数据 | 唯一来源 | 备注 |
|---|---|---|
| 项目列表 | `projects.list`（数组） | UI 不能读 `res.items` |
| 项目详情 | `projects.get` → `{project, team, runs[]}` | run 摘要含 runId/projectKey/state，**不含 tasks/blocked** |
| 运行详情 | `runs.get` / `runs.snapshot` | 含 tasks/members/blocked |
| 成员会话 | `members.chat/chatHistory` | 每个成员一个 sessionId |
| 证据 | `tasks/<taskId>/proof.json` / `runs.proof` | Host 采集 |
| 待处理 | `console.attention` | 四类聚合，来源缺失标 stale |

## 4. 体检发现并已修的问题（本轮）

1. 项目工作区头部只显示 projectKey → 改为 显示名 + 目录 + 接管团队 + 运行状态 + 主操作；
2. 概览"看板/会话"链接指向旧路由（团队看板 / `#/sessions`）→ 改为项目内页签；
3. 项目会话页成员来源只读 `projects.get.team` → 三级兜底（project → snapshot → run.members）；
4. 成员页「会话」按钮跳到 `#/sessions`（重定向到项目列表）→ 改到项目会话页签；
5. 导航"数据与设置"被 applyLanguage 覆写 → 统一「数据」；
6. 项目「会话」页 `h is not defined` → `U.h`；
7. 看板 run 摘要缺 tasks/blocked → 选中时拉 `runs.get` 并缓存。

## 5. 仍存在的结构性问题（按优先级）

| # | 问题 | 影响 | 建议 |
|---|---|---|---|
| 1 | `projects.get` 的 runs 摘要不含 tasks/blocked | 每次看板都要补拉一次 | ✅ 已修（0.10.28/0.10.29：聚合 + runs.listAll） |
| 2 | run 的 tasks 来源不统一（任务板 / run.tasks / 样本） | 工作区可能 0 任务 | ✅ 已绑定 boardTaskId + 投影合并 + 单测证明（0.10.32）；真实环境需会话启用官方任务板 |
| 3 | 成员来源三处（team.members / run.members / roles） | 会话页/成员页可能空 | 统一 `projects.get` 返回 `members` 聚合 |
| 4 | 前端多处以 Promise 当同步值（历史遗留） | 偶发"读取中" | 已消除主要路径；新代码要求 await |
| 5 | WORKFLOW 的 body 与 prompt 双字段历史 | 保存易错 | 只保留 `body`，兼容期结束删 `prompt` |

## 6. 验收口径

- 打开系统 3 秒内：项目列表有数据、顶栏 attention 计数正确；
- 任一项目：头部能看到"我是谁、谁接管、现在什么状态、下一步点哪"；
- 看板/会话/证据/blocked 均有真实数据或明确空态，不出现 `undefined`/`[object Object]`；
- 所有"需要你处理"的项都能一键到达。



