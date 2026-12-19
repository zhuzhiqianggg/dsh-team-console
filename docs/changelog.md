# 变更记录（概要）

只记录对使用者/契约有影响的变更；逐次修复细节见 `archive/`。

## 0.10.x（2026-12-17 ~ 12-19）

| 版本 | 变更 |
|---|---|
| 0.10.41 | 项目计划文档化（Markdown 双栏预览、version 注入上下文）、架构页、团队地图/任务闭环、时间线回放修复 |`n| 0.10.40 | 成员会话标题、对话改名 |`n| 0.10.39 | 主题浅色调色板 + 事件委托切换；EN 只翻 UI 框架、用户内容原样；⌘K 6 项；视觉/布局重做（右栏删除、去重、U.tabs、四档响应式、对比度、搜索不失焦）；内置团队 badge/中文分类；添加成员空提示词校验 + 失败不关闭对话框；代理参数映射修复（members.remove/rename/setEnabled、teams.update|archive|remove|unarchive|duplicate|appendAudit、roles.delete、runs.retryMessage） |
| 0.10.38 | 内置 6 个分类团队（seedBuiltin，幂等）；团队页视觉第一版 |
| 0.10.37 | 内置角色技能校验放宽（插件技能不再误杀）、模板 43、中文分类、页脚文案 |
| 0.10.36 | 模板去重（镜像 / copy 排除），分类中文 |
| 0.10.35 | `teams.create({fromRole})` + `teams.templates()`（角色 → 团队模板） |
| 0.10.34 | `run.members` 暴露 profile/systemPromptPreview；`projects.get` 补 teamSharedPrompt；团队树项目计数 |
| 0.10.33 | 成员 profile（角色降级模板）+ Team leader/sharedPrompt/sharedNotes + 模板复制 |
| 0.10.32 | 任务绑定修复：聚合保留 boardTaskId/boardError；新增 test/t195；npm test 228 |
| 0.10.31 | `runs.launch` 为 tasks 建官方板任务并写 boardTaskId；projects.get 优先按绑定合并 |
| 0.10.30 | projects.get 读取官方任务板投影（tasksSource / tasksProjectionReason） |
| 0.10.29 | runs.listAll（一次 scanRuns）替代逐项目 runs.list；桥白名单补齐；回退不再静默 |
| 0.10.28 | projects.get 顶层补 tasks/tasksCount/blocked；团队不可读 members:null + reasons |
| 0.10.27 | projects.get/list 聚合：members、任务、blocked、nextAction、sessionsCount |
| 0.10.26 | console.attention（blocked/审批/提问/失败）+ 顶栏徽章/面板 |
| 0.10.25 | make-symphony-sample 样本脚本；角色 skills 桥与校验 |
| 0.10.24 | Symphony P0：WORKFLOW、worktree、proof、gc、blocked |
| 0.10.23 | 43 内置角色 persona + 技能自动补齐；members[].persona 下发 |
| 0.10.22 | 技能勾选双通道收集；roles.update patch 兜底 |
| 0.10.21 | 技能目录补 plugin 来源（24 项） |
| 0.10.20 | DSH Skills 打通：catalog/import/delete、角色 skills 持久化、启动注入 |
| 0.10.19 | 项目为主：projects.create 自动拉起、list/get/setTeam、冲突 |
| 0.10.16~18 | 项目主对象不变量、幂等、run 状态纠正 |
| 0.10.14~15 | 单价配置、空 run 样本、审批问答闭环 |
| 0.10.13 | 定价 API、用量样本、approvals.ask |
| 0.10.10~12 | 桥方法补齐、runs.delete 归档语义、CSV 四类 |
| 0.10.4~9 | 用量账本、成员提问、健康灯、记忆治理、目标验收 |

## 0.9.x（2026-12-15 ~ 12-17）

- iframe + postMessage 桥（token 不进 iframe）、静态路由；
- 活动/用量/需求三个一级页；成员常驻会话与聊天；角色库目录（43 角色）；
- CSV/单价/模板/回放；i18n 与键盘导航起步。

## 0.1 ~ 0.8

- 插件骨架、持久化（原子写/CAS/quarantine）、角色镜像；
- 真拉起（官方任务板 + subagents + systemPrompt/tools 注入）；
- 多项目分区、运行状态机、团队/成员/角色写操作、E2E 验收。

## 契约变化提示

| 版本 | 变化 |
|---|---|
| 0.10.35+ | 模板：`teams.templates()` / `teams.create({fromRole})`；`#/roles` 重定向 `#/teams` |
| 0.10.33+ | Team 增加 `leaderId/sharedPrompt/sharedNotes`；`members[].isLeader`、`run.teamSharedPrompt` |
| 0.10.28+ | `projects.get` 新增 `tasks/tasksCount/blocked/tasksSource`；团队不可读 `members=null` |
| 0.10.31+ | `run.tasks[]` 可能带 `boardTaskId/boardError` |
| 0.10.20+ | `roles.update(roleId, patch, revision)`；patch 支持 `skills/memory/maxTurns/fallbackModels/persona` |
| 0.10.19+ | `projects.create({displayName, rootPath, teamId, autoLaunch})` |
| 0.9.0+ | 旧 `workspace` 字段更名 `project`/`projectKey` |



