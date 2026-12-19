# 信息架构与流程

## 1. 导航（一级 3 项）

```
项目 / 团队 / 数据        （活动 · 用量 · 需求 收在「…」）
```

- **项目**：工作对象。列表 + 新建向导 + 工作区；
- **团队**：能力池。只做 概览 / 成员 / 角色 / 模板 / 设置；不显示运行看板；
- **角色库**：分类树 + 六页签编辑器；
- **数据**：存储、单价、导入导出、已知限制。

跨页入口：顶栏「需要你处理 N」聚合 blocked / 待审批 / 待提问 / 失败。

## 2. 项目工作区

页签：**概览 / 看板 / 成员 / 会话 / 时间线 / 设置**

- 头部：显示名 · 目录 · 接管团队 · 运行状态 + 主按钮（nextAction：批准 / 恢复 / 打开看板 / 去团队）；
- 概览：当前运行、接管团队、入口；
- 看板：run 选择、任务 DAG、指标、任务详情（证据包）、blocked 横幅、终态清理；
- 成员：团队 + 运行状态；
- 会话：每个成员一条，点击进该 agent 会话；
- 时间线/设置：事件视图、换团队、WORKFLOW。

## 3. 用户旅程

**新建项目**
`项目 → 新建`：名称 → 目录 → 选团队 → 创建（自动 staged + 默认 WORKFLOW）→ 进入工作区 →「批准并启动」。

**日常巡检**
打开 → 看顶栏「需要你处理」→ 点 blocked/审批/失败直达；无待办则进项目看看板/会话。

**收尾**
运行 stopped →「清理工作区」（先存 dirty.patch，再移除 worktree；非 git 只标记）。

**换团队**
项目设置：有活跃 run 时提示先停止（`tc/conflict`）；停止后可换。

## 4. 借鉴 Symphony 的 P0（已落地）

来源：openai/symphony（Apache-2.0），核心是「工作项 → 隔离工作区 → 执行 → 证据 → 收口」。

| Symphony | 本系统 |
|---|---|
| 每个 issue 一个 workspace | 每个 task 一个 worktree（git 项目）；非 git 标 `mode:none` |
| WORKFLOW.md 契约 | `projects/WORKFLOW.md`：tracker/workspace/agent/hooks/body |
| 证据包（CI/PR/复杂度/录像） | `proof.json`：命令/退出码/diffStat/证据文件 sha256（Host 采集） |
| 终态清理 | `runs.gc`：dirty patch 优先、绝不删项目根 |
| blocked 语义 | `run.blocked` 持久化 + 顶栏回流 + 一键恢复 |

**未采纳**：GitHub Issues/Jira 适配、自动合并。理由：本地项目为主，外部同步与自动合并增加对账与风险成本，不是当前收益最高项。

## 5. 数据流（每次操作）

```
UI 动作 → 父页白名单 → Host 桥 → service → store/runs
        ← 结果/错误 ← 归一 args ← 审计/事件
```

- 项目页只发 `projects.get`（聚合 members/tasks/blocked/nextAction/sessionsCount）；
- 启动只发一次 `runs.listAll`；
- 看板不再逐 run 拉详情（聚合已带 tasks）；质量闸/目标卡在聚合模式显示「未配置」，不假成功。

## 6. 原则

1. 一个页面只回答一个问题；入口不超过两层；
2. 任何"未接通"都显示原因，不显示假数据；
3. 新增功能前先判断是否减少用户决策，否则不做。
