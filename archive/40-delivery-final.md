# 40 · 交付说明（最终版）

> 交付时间：2026-12-16　插件版本：`@local/dsh-team-console@0.9.5`　界面资源：`?v=0.9.1-t117`
> 测试：`node --test` **119/119** · `check.mjs` **15/15** · `build-client --check` 通过

## 一、交付物

| 内容 | 路径 |
|---|---|
| DSH 插件（Host + Client，已 link 装入 profile） | `D:\Projects\_planning\team-console\plugin` |
| 前端界面（插件内嵌，唯一 UI 源） | `D:\Projects\_planning\team-console\prototype` |
| 插件静态副本 | `plugin\public`（与 prototype 同哈希，改原型后需重拷） |
| 设计/验收文档 | `00`–`39` 共 20+ 份 |
| 真实验收截图 | `screenshots-e2e/`、`prototype/screenshots/` |

## 二、功能清单（已实现）

**团队**
- 新建 / 重命名 / 复制 / 归档 / 删除（删除=先归档，审计先归档到 `$TC/archive/teams/<id>/`）
- 一句话建团队（T0 规则 + T1 角色模板 → 草案 → 引导访谈 ≤6 问 → 原子创建）
- 一句话修改（改名/加成员/改提示词/删成员，diff 预览 + 审计）
- **模板库**：保存团队为模板、用模板新建、删除

**成员与角色**
- 成员增删改、改名、停用、模型（跟随/覆盖）、工具白名单（分组）、写范围、追加提示词
- **换角色**（`members.setRole`）：只影响后续启动，历史 `roleSnapshot` 不变
- 角色库：列表/详情/CRUD/副本/绑定；镜像角色只读 + 自动复制

**运行与看板**
- 拉起(staged) → 批准 → 暂停 → 恢复 → 停止 → 归档，严格按 `run.state`
- 指标卡（进度/活跃/Token 四桶/缓存命中 derived）、任务条带、SVG DAG（拖拽/缩放/窄屏分组列表）
- 质量闸（`tasks.gate`）：verdict/findings/轮次；`unknown` 显示"未配置闸"，**不显示 pass**
- 运行详情：parentSessionId、成员 sessionId、时间、错误原文

**协作**
- 沟通流（5 类筛选/搜索/未读/任务 chip）、成员卡（交付/失败/取消/进行中）、时间线（derived 耗时）
- 群聊：@ 成员、# 任务引用、`/team` 命令、真实投递（`runs.sendMessage`）、失败原文与重试
- **收件箱**：成员结果/失败/暂停/停止 → 列表/已读/全部已读，500 条轮转
- **审批卡**：`approvals.list/answer/reject`；`unsupported` 显示原因

**数据**
- 导出/导入 JSON（merge/overwrite，校验和，失败回滚）、清空示例
- **CSV 导出**：团队/成员/运行/审计（RFC4180 + BOM）
- 用量与预算：token 四桶、缓存命中 derived、成本 N/A 除非配置单价、预算告警不阻断

**平台能力**
- 官方任务板唯一（成员可 list/get/create/update，claim→complete 已验证）
- 多项目分区（`runs/<projectKey>/`、团队级只计数不求和）
- 持久化：原子写、CAS 冲突 `tc/conflict`、坏文件 quarantine、layoutVersion 2
- 上下文可视化：项目根/提示、注入段（读不到标 unknown）、记忆条数、leak 检查

## 三、能力边界（诚实清单，界面已如实显示）

1. 审批「成员回问」通道未接 → `approvals` 可能 `unsupported:true`，界面显示原因；
2. token 依赖 `result.usage`，多数为 `available:false` → 显示 `—` + 原因；
3. 成本需 `settings/pricing.json`，否则 N/A；
4. `tasks.gate` 依赖任务板字段，多为 `unknown`；
5. 注入段内容运行中读不到（在子代理 ctx 内）→ `injectedSectionsUnknown`；
6. `team_console_*` 工具只对插件加载后新建的会话可见；
7. 启动成员需活跃根会话，归档会话会触发宿主 gate 中止成员。

## 四、部署与重启

```powershell
# 重装/更新
plugin_manager action=install_bundle target=link:D:\Projects\_planning\team-console\plugin
# 改完 Host 代码后必须彻底重启（启动器会杀掉所有 DeepSeek Harness.exe）
& 'C:\Users\Administrator\Desktop\DeepSeek Harness 启动器.vbs'

# 卸载（可回滚）
plugin_manager action=remove_bundle target=@local/dsh-team-console
[System.IO.Directory]::Delete("$env:DSH_PROFILE_DIR\node_modules\@local\dsh-team-console", $false)

# 改完原型后同步到插件并校验
# prototype -> plugin/public，SHA256 20/20 比对；?v 会自动升
```

重启后自检清单：`health.version=0.9.5`、页脚 `?v=0.9.1-t117`、`inbox.list/approvals.list/budget.get/tasks.gate` 均 200。

## 五、后续可选（S4，未做）

Goal/验收目标、写范围串行调度、状态灯、运行回放、多语言、团队记忆治理——按 38-plugin-gap.md 的 P1/P2，不影响当前使用。

---

## 六、2026-12-17 凌晨更新（0.10.7）

- **修复**：成员常驻会话 agent name 非法（`tc:` → `tc-`）；`sendMessage` 非活跃 run 拒绝（`tc/run-not-active`）；指定成员不在 run 不再回退 root。
- **补齐 12 个方法**：`teams.duplicate/unarchive/appendAudit`、`members.list/rename/setEnabled/summary/rebuildSession`、`audit.recent`、`console.teamCount`、`runs.snapshot/timeline/retryMessage/abort`。
- **前端**：remote 模式不再调用原型专用方法；导出/导入走 `data.export/import`；示例/重置在 remote 明确提示不支持。
- **新增工具**：`scripts/audit-bridge.mjs`（桥一致性，MISSING 0）、`scripts/check-session-log.mjs`（会话日志守卫）、`lib/inbox-message.js`（消息契约）。
- **验证**：`node --test` **178/178**、`check.mjs` **15/15**、`build:client` 一致、桥审计 **PASS**。
- **界面资源**：`?v=0.9.1-t161`。
- **待办**：冷启动后做真实端到端（团队 `t_62bf8107` + 项目 `_team-test`）与冒烟矩阵复测。

## 七、0.10.9 补丁（同上）

- `runs.delete` 归档语义：删除前移到 `runs/_deleted/<projectKey>/<runId>-<戳>/`（失败不动索引）。
- 修四个复核漏洞：消息 `id`、`duplicateTeam` 的 `member.ext`、`rebuildSession` 的 `previousSessionId`、`timeline` 的 `projectKey`。
- 验证：`node scripts/verify.mjs` 四项全绿；Host 已热加载 0.10.9。
- 界面资源：`?v=0.9.1-t162`。

## 八、P0/P1 收口（0.10.12 / t177）

qa 最终结论：**通过，可以交付**。截图 `screenshots-e2e/final11/`；报告 `t167-p0p1.md`。

- 角色：8 个镜像角色「镜像已有」+ 查看/编辑（`#/roles/architect`）；43 内置可安装。
- 数据页：Host 持久化文案；成本/token 数字正常；CSV 四类真实下载。
- 回放：runId/事件/chips 正常；活动 3s；时间线路由；用量页正常。
- 自检：`node scripts/verify.mjs`（test 189/189、check 15/15、audit PASS、client 同步）。

## 九、角色库完整配置（0.10.23 / t211）

- 六页签：基本/提示词/工具/技能/成员/高级；技能目录 24（dsh 15 + plugin 9）。
- 技能可勾选保存、导入 SKILL.md、删除自定义；DSH 内置只读。
- 镜像角色只读 → 保存生成副本并可一键把成员切到副本（members.setRole）。
- 拉起 run 后 run.members[].skills 有快照、systemPrompt 注入「可用技能」。
- 关键修复：roles.update patch 映射、技能双通道收集、MEMBER_ID_RE 8→8..16、roles.skills 只读白名单。
- 证据：t204-skills.md、screenshots-e2e/final37/。

## 十、角色人格 + Symphony P0（0.10.26 / t224）

- 43 个内置角色自动补齐 persona 与技能；运行时写入 members[].persona 并注入 systemPrompt。
- 项目 WORKFLOW.md：tracker/workspace/agent/hooks/body，get/set/重置，非法值拒绝。
- per-task worktree：git 项目隔离，非 git 如实标 none；proof 由 Host 采集（命令/exit/diffStat/sha256）。
- 终态清理：先存 dirty patch 再移除，绝不删 projectRoot；blocked 持久化与恢复。
- 证据：t214-persona-symphony.md、final49/。
