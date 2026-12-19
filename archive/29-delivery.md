# 29 · 交付说明（最终）

> 交付时间：2026-12-15 10:30　版本：`@local/dsh-team-console@0.8.8`
> 验收：`28-e2e-final2.md` 结论 **可以交付**；`node --test` **70/70**、`check.mjs` **15/15**、真实 DSH E2E 通过。

## 一、交付物

| 交付物 | 路径 | 说明 |
|---|---|---|
| DSH 插件（Host + Client） | `D:\Projects\_planning\team-console\plugin` | `link:` 方式已装入 profile，左栏「团队控制台」可用 |
| 前端原型（设计参照） | `D:\Projects\_planning\team-console\prototype` | `node serve.mjs 8787` 可独立打开，用于对比与演示 |
| 设计与验收文档 | `D:\Projects\_planning\team-console\00–28*.md` | 需求、模型、规格、评审、逐轮验收报告 |
| 插件内证据 | `plugin\ui\evidence\*`、`selftest\evidence\*` | 静态渲染对照图、状态快照 |

## 二、功能清单（已实现并验证）

**团队管理**
- 新建 / 重命名 / 复制 / 归档 / 删除（删除=先归档再物理删，审计先归档到 `$TC/archive/teams/<id>/`）
- 项目筛选（projectKey）、搜索、状态过滤、排序、卡片/表格视图
- 一句话建团队：T0 规则 + T1 角色模板解析 → 草案（成员/角色/模型/工具/写范围/提示词四段式）→ 引导访谈（≤6 问）→ 原子创建
- 一句话修改：改名 / 加成员 / 改提示词 / 删成员，diff 预览 + 二次确认 + 审计

**成员与角色**
- 成员增删改、停用、改名、模型（跟随角色/覆盖）、工具白名单（分组折叠）、写范围、追加提示词
- 角色库：列表/详情/新建/编辑（四段式模板 + provenance）/删除（被引用拒绝并列出引用者）/副本/绑定
- 8 个现有角色**只读镜像**，编辑镜像会自动复制成用户角色，不改 `roles.json`

**运行与看板**
- 拉起（staged）→ 批准 → 暂停 → 恢复 → 停止 → 归档，状态严格按 `run.state`，按钮随状态切换
- 4 指标卡（进度/活跃成员/Token 四桶/缓存命中 derived）、任务条带、SVG 依赖图（拖拽平移、缩放、适应、节点抽屉、≤900px 分组列表）
- 2s 轮询（仅 running）、Run 详情（parentSessionId、成员 sessionId、时间、错误原文）
- 任务级 Token/耗时无来源时显示 `N/A` 并注明原因

**协作**
- 沟通流：5 类筛选、搜索、未读计数、任务 chip → 抽屉、all 视图按 Run 分组
- 成员卡片：交付/失败/取消/进行中计数、进度、任务 chips
- 任务时间线：按阶段/依赖层分组、derived 耗时（缺失 `—`）、事件流
- 群聊：成员栏、@ 插入、# 任务引用、`/team` 命令面板、真实投递（`runs.sendMessage`）、失败原文 + 重试

**数据**
- 导出（含 schemaVersion/layoutVersion/sha256/counts）、导入（merge/overwrite，校验版本与校验和，失败整体回滚）、清空示例

**平台能力**
- 官方任务板为唯一板：成员可 `team_task_list/get/create/update`，claim→complete 闭环已验证（含并发 CAS 抢占）
- 多项目分区：`runs/<projectKey>/`、`members/<memberId>/<projectKey>/`、团队级只计数不求和
- 持久化：原子写（tmp+fsync+rename）、CAS 冲突 `tc/conflict`、坏文件 quarantine、layoutVersion 2

## 三、真实 E2E 证据摘要

- 桥：`POST /api/team-console/api` → 200 `{ok:true, version:'0.8.8', layoutVersion:2}`
- 状态链（同一 run.json）：`staged→running→paused→resumed→stopped`，revision 1→6，`pausedAt/resumedAt/stoppedAt` 齐全
- 群聊投递：`@architect` 成功 1 / 失败 0；失败场景能显示 `tc/no-session` 原文
- 卸载/重装：`remove_bundle` → 入口消失；`install_bundle` → 入口与数据恢复（layoutVersion=2）
- 响应式：1280/900/600 无横向溢出；JS error 0；`Log.error` 无 405

## 四、已知限制（诚实清单）

1. `team_console_*` 三个 Host 工具**只对插件加载后新建的会话可见**；老会话（含当前队长会话）工具表固定，收不到。拉起请在**新会话**里用，或直接在面板点按钮。
2. 成员任务板依赖 profile 的 `tool-agent-team: disabled: false`（已设置）；该行若被改回 `true`，成员会退化为看不到任务板。
3. `team_task_list(unowned=true)` 官方过滤不可靠，插件内部已改为全量+本地过滤；`complete` 不持久化备注，需 `edit` 补（插件已封装 `completeTaskWithNote`）。
4. 任务级 Token 与耗时官方无来源，显示 `N/A`/`derived`，不是 bug。
5. `project-leak` 为启发式正则：绝对路径/已注册项目根/密钥会拦，泛指目录片段（`src/`）不拦。
6. 真实「拉起」会创建子代理会话；**发起方会话必须保持存活**，文件夹/归档会触发 `archived-session-gate` 中止成员（宿主行为）。
7. 演示数据 `t_781b032e` / `r_mxo0g6di62c58e` 与 `selftest/evidence/*` 属验收证据，可整目录删除。

## 五、运维命令

```powershell
# 卸载（可回滚）
plugin_manager action=remove_bundle target=@local/dsh-team-console
[System.IO.Directory]::Delete("$env:DSH_PROFILE_DIR\node_modules\@local\dsh-team-console", $false)

# 重装（link）
plugin_manager action=install_bundle target=link:D:\Projects\_planning\team-console\plugin

# 测试 / 静态检查 / 生成物守卫
cd D:\Projects\_planning\team-console\plugin
npm test
node scripts/check.mjs
npm run check:client

# 原型（设计参照）
cd D:\Projects\_planning\team-console\prototype
node serve.mjs 8787    # http://127.0.0.1:8787/
```

## 六、遗留与建议

- **文档计数差**：t71 的 03 记录写 67 例，实际 70（t70/t71 并行加入），属文档滞后，功能无影响；建议下次合并 03 时统一。
- **替换第三方团队插件**：现在 `@nanmicoder/dsh-agent-teams` 与官方 agent-team 同时启用（任务板分裂告警仍在）。本插件以官方板为唯一源，稳定后可停用第三方，消掉告警。
- **下一步（M3 候选）**：把 `spawn_role` 的角色分发并入本插件（当前仍由 `@delthin/dsh-agent-roles` 提供），完成后可停用该插件，实现"一个插件管完团队 + 角色 + 运行"。
