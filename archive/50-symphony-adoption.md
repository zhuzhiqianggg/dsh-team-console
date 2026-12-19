# 50 · Symphony 借鉴：工作项 → 隔离工作区 → 证据 → 合并

> 任务 `t180`（arch）· 只写文档，不改代码
> 取证：openai/symphony `README.md`（GitHub API 解码，Apache-2.0）+ `SPEC.md`（2313 行，GitHub API 取回，§号见下）；我们的接口以 `plugin/lib/project-lifecycle.js`、`launch.js`、`index.js` 实读为准
> 证据级别：**源码/规范级**（README + SPEC 原文）；未运行 Symphony，未读 elixir 实现细节（仅 README 转述）

## 1. 它是什么

Symphony 是**无人监督的工作项执行器**：轮询 tracker（Linear/GitHub Issues/Jira/Asana/GitLab）→ 为每个 issue 建**隔离 workspace** → 在 workspace 内启动 `codex app-server` → 把 `WORKFLOW.md` 正文作为 prompt 发过去 → 跑到完成；issue 进入**终态**则停止该 issue 的 agent 并清理 workspace；需要人工输入/审批时按策略标 `blocked` 或失败（SPEC §1、§8.6、§10.5）。
卖点是“团队管理工作项，而不是监督 agent”：agent 交付**证据包**（CI 状态、PR review、复杂度分析、walkthrough 视频），人工验收后才 land PR（README）。

## 2. 关键机制（SPEC 证据）

| 机制 | 规范/实现 |
|---|---|
| `WORKFLOW.md` | 仓库根文件；YAML front matter + Markdown 正文（正文即 prompt 模板），§5.1-5.4 |
| front matter | `tracker`（kind/provider/required_labels/active_states/terminal_states）、`polling.interval_ms`、`workspace.root`、`hooks.{after_create,before_run,after_run,before_remove}`、`agent.{max_concurrent_agents,max_turns,max_retry_backoff_ms,max_concurrent_agents_by_state}`、`codex.{command,approval_policy,thread_sandbox,turn_sandbox_policy,turn_timeout_ms,stall_timeout_ms}`，§5.3 |
| 每 issue 工作区 | `<workspace.root>/<workspace_key>`；同 issue 跨 run **复用**；只有 `created_now` 才跑 `after_create`，§9.1-9.4 |
| 安全不变量 | agent 的 `cwd` 必须等于 workspace；workspace 必须在 workspace root 内；key 只允许 `[A-Za-z0-9._-]`，清洗后加哈希防碰撞，§9.5 |
| 终态清理 | 启动时查 tracker 终态 issue → 删对应 workspace；失败仅告警；成功 run 不自动删，§8.6、§9.1 |
| 并发/重试 | 全局 `max_concurrent_agents`（默认 10）、按 state 并发、退避重试、活跃 run 对账，§8.3-8.5 |
| 审批/人工输入 | 策略可实现为自动批准、转人工、自动解决或直接失败；**不得无限期卡住**；用户输入请求必须有策略，§10.5 |
| tracker 适配器 | `list/claim/update` 等操作抽象；凭证不得传进 agent 子进程；agent 工具宿主侧执行，§11.1-11.5 |
| 证据包 | README：CI 状态、PR review、复杂度分析、walkthrough 视频；“accepted → land PR” |
| skills | `elixir/README` 所述仓库内 `commit/push/pull/land/linear` 技能（转述，未读源码） |

## 3. 与我们的映射

| Symphony | 我们 | 现状（证据） |
|---|---|---|
| tracker（工作项源） | 官方任务板 `team_task_*`（本地真源） | 已用；成员 claim/update/complete，`plugin/lib/launch.js` 注入任务板说明 |
| issue → workspace | Project（`projectKey`）→ per-issue worktree | **Project 已有**（`project-lifecycle.js:64-148`：rootPath/teamId/autoLaunch/幂等/冲突）；**per-issue worktree 缺**（成员共用 `projectRoot`） |
| 自动 claim + 执行 | `projects.create` 自动拉起 ≈ claim | **已具备**：`projects.create` → `runs.launch` staged → 记 `runId`（`project-lifecycle.js:7,103-131`）；同 root 幂等复用 |
| Run attempt | Run（`runs/<projectKey>/<runId>/run.json`） | 已有 `runs.launch/approve/pause/resume/stop`；状态含 staged/running/paused/partial（`index.js:1478-1529`） |
| Agent 池 | Team / members | 已有团队+成员+角色；`runs.launch` 传 `projectRoot` 给成员会话 |
| WORKFLOW.md 契约 | 项目级 workflow 文件 | **缺**（无导出/导入/校验；团队 defaults 只覆盖部分概念） |
| hooks | 无 | **缺**（无 before/after run、before_remove；worktree 生命周期无钩子） |
| 终态清理 | 无 | **缺**（run 结束不删 worktree/不 GC） |
| 证据包 | 无（仅消息 `evidence[]` 与 selftest 快照） | **缺**（无 run 级 proof 目录/校验/展示） |
| blocked 持久化 | 有 inbox/approvals（插件已有 inbox.js/approvals.js） | **部分**（Run 无阻塞字段；重载后状态需从消息重建） |
| 合并/land | 无 | **缺**（P2） |

## 4. 我们缺的（可执行清单）

1. **per-issue worktree**：每个 task 一个 `git worktree`，成员 `cwd` 指向它；验收：同 task 重试复用同一 worktree。
2. **WORKFLOW 契约**：项目级 `WORKFLOW.md` 的导出/导入/校验；只允许安全字段，secret 用 `$ENV` 引用。
3. **证据包**：`runs/<projectKey>/<runId>/tasks/<taskId>/proof.json` + `artifacts/`（diff stat、测试输出、截图、commit sha），带 sha256。
4. **终态清理**：task/run 终态 → 停止成员会话 → 快照证据 → 删 worktree（dirty 先存 patch）→ GC；**不碰 projectRoot**。
5. **blocked 持久化**：`Run.blocked {reason,since,ref,source}` + task `blockedBy`；回答/重试清空，重启可见。
6. **tracker 适配器**：本地 `team_task_*` 先抽象 `listActive/listTerminal/claim/update`；P1 接 GitHub Issues（labels + 终态映射）。

## 5. 分阶段落地

### P0（本期，≈1–2 周；不改 DSH 核心）

| # | 工作项 | 接口/文件 | 验收 |
|---|---|---|---|
| P0-1 | 项目 `WORKFLOW.md` 导出/导入 | 新 Host `projects.workflow.get/put`；`project-lifecycle.js`；UI 项目设置「工作流」 | 导出文件含 §5.3 子集；导入非法 YAML 返回 `tc/validation` + 行号；round-trip 等值 |
| P0-2 | 每 task 隔离 worktree | 新 `workspaces.create(projectKey, taskRef)`：`git worktree add <root>/.tc/worktrees/<key> -b tc/<key>`；`launch.js`/`agent-host.js` 传成员 `cwd` | 成员 `cwd`=worktree；同 task 重试复用；projectRoot 无未提交改动 |
| P0-3 | Run 证据包 | `runs/<k>/<run>/tasks/<task>/proof.json` + `artifacts/`；Host `runs.proof`；UI run 详情「证据」tab | 包含 `git diff --stat`、测试命令+输出、截图、commit sha、sha256；刷新后可读 |
| P0-4 | 终态清理 + GC | 新 `workspaces.remove(projectKey, taskRef)`；run 终态钩子；`workspaces.gc` | 终态后 worktree 删除、proof 保留；dirty 先存 `dirty.patch` 并标 blocked/警告；不删 projectRoot |
| P0-5 | blocked 持久化 | `run.json` 增 `blocked`；inbox/approvals 联动；UI 项目详情/run 详情显示 | 重启后 blocked 仍在；回答/重试后清空；超时升级提示 |

### P1（tracker 适配，≈1 周）

- 抽象 `Tracker` 接口：`listActive(projectKey)`、`listTerminal()`、`claim(ref, actor)`、`update(ref,{state,comment})`。
- 先实现 `local`（映射官方 `team_task_list/update`），行为与现有一致；再加 `github`（Issues + labels/state、轮询间隔、幂等 claim 评论）。
- 凭证只留在 Host；agent 子进程不继承 token（对齐 SPEC §10.5/§11.5）；失败退避与终态清理同 P0。

### P2（自动验收/合并，≈1–2 周）

- 合并门：proof 校验通过 + CI/测试通过 + review `verdict=pass` + 人工确认（默认不自动合并）。
- 合并前检查 branch protection、冲突、rollback；merge 失败保留 worktree 供人工接管；禁止“证据缺失也 land”。

## 6. 风险

| 风险 | 缓解 |
|---|---|
| worktree 清理误删未提交改动 | 删前 `git status --porcelain`；dirty → `dirty.patch` + 标记 blocked；只 `git worktree remove`，绝不 `rm -rf projectRoot`；路径必须在 root 内（§9.5） |
| 密钥/hook 注入 | WORKFLOW 禁止明文 secret，只允许 `$ENV`；hook 白名单/超时（§5.3.4）；agent sandbox/approval policy 显式配置；token 不进子进程 |
| 并发失控 | 复用 `agent.max_concurrent_agents`（默认 10）与我们容量（subagent 上限 8）取小；按项目锁；超出排队并显示 |
| blocked 卡死/丢失 | `run.blocked` 持久化 + TTL/升级；回答/重试才清；UI 角标；不得无限期静默 |
| 证据造假 | proof 由 Host 采集并 sha256；截图/视频需来源标记；合并前校验 manifest；不信任 agent 自报“测试通过” |
| Windows/git worktree 兼容 | 路径统一 `/`、长路径前缀；`git worktree list` 自检；失败回退“复制目录”并标降级 |

## 7. 验收清单（qa 勾选）

- [ ] 01 项目设置可导出 `WORKFLOW.md`，字段覆盖 tracker/workspace/hooks/agent/codex 子集，无明文密钥。
- [ ] 02 导入非法 WORKFLOW 被拒并给出行号/字段；合法文件 round-trip 等值。
- [ ] 03 每个 task 创建独立 worktree，成员会话 `cwd` 指向 worktree，projectRoot 无副作用。
- [ ] 04 同 task 重试复用同一 worktree；不同 task 互不覆盖。
- [ ] 05 run 详情「证据」能看到 diff stat、测试输出、截图、commit sha，sha256 校验通过。
- [ ] 06 task/run 终态后 worktree 被清理，proof 保留；dirty worktree 先存 patch 并提示。
- [ ] 07 blocked 状态刷新/重启后仍显示；回答或重试后清除；超时升级可见。
- [ ] 08 并发超过上限时新 task 排队并显示原因，不静默丢任务。
- [ ] 09 worktree 路径含 `..`/绝对路径逃逸被拒绝，agent 不能在 root 外执行。
- [ ] 10 未满足 proof+CI+review+人工确认时，P2 合并按钮不可用（默认不自动 merge）。

*本文档为方案；P0 的 Host 方法/字段需回写 `02/06/07` 后再实现；未改任何代码。*