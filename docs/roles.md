# 角色模板与技能

## 1. 角色是什么

**角色只是模板**：给成员一键填充提示词/模型/工具/技能/人格。团队里的成员保存后即固化自己的 `profile`，不再依赖角色；角色后续变化不影响已有成员。

43 个内置角色分 6 类（`plugin/builtin/roles/`）：

| 分类 | 数量 | 示例 |
|---|---|---|
| 软件研发 software | 13 | 系统架构师、后端/前端工程师、代码评审员、QA、需求、DevOps |
| 一人公司 solo-company | 7 | CEO 运营、销售、财务、法务、HR、客服 |
| 自媒体 media | 7 | 选题、脚本、文案、剪辑、视觉、合规、分析师 |
| 量化 quant | 6 | 策略开发、回测、数据、风控、执行、研究员 |
| 运维 ops | 6 | SRE、云、网络、DBA、安全、事故 |
| 通用 general | 4 | 翻译、校对、研究、会议纪要 |

## 2. 镜像角色 vs 用户角色

- 启动时从 `$DSH_HOME/agent-roles/roles.json` 只读镜像到 `$TC/roles/<id>.json`（`source:'agent-roles'`）；
- 镜像 `readOnly:true`：保存修改会**生成副本**（如 `qa-engineer-copy`），并提示「把使用原角色的成员切到副本」；
- 内置目录角色安装后为 `source:'builtin'`，可编辑；
- 删除被成员引用的角色 → `tc/role-in-use` 并列出成员。

## 3. 技能来源

`roles.skills.catalog()` 汇总三处（同 id 优先级 custom > plugin > dsh）：

| 来源 | 路径 | 可写 |
|---|---|---|
| dsh | `$DSH_HOME/skills/<id>/SKILL.md` | 只读 |
| plugin | `$DSH_HOME/profiles/*/node_modules/*/skills/**` | 只读 |
| custom | `$TC/skills/<id>/SKILL.md`（导入产生） | 可删 |

本机实测 24 项（dsh 15 + plugin 9）。导入 `roles.skills.import({path})` 接受 SKILL.md 或其所在目录；删 dsh 内置 → `tc/forbidden`。

## 4. 人格（persona）

7 字段：`identity / tone / risk / autonomy / verification / collaboration / outputFormat`。

- 枚举校验：tone 严谨\|直接\|温和\|简洁；risk 保守\|平衡\|激进；autonomy 低\|中\|高；verification 强\|中\|弱；collaboration 独立\|协作\|主导；
- 缺省按分类补默认，旧角色读取自动补（不迁移文件）；
- `runs.launch` 把 persona 摘要并入成员 systemPrompt，并写 `run.members[].persona` 快照。

## 5. 自动补齐

`node scripts/enrich-builtin-roles.mjs [--dry-run]`：

- 43/43 补 persona；
- 23 个空技能角色补 50 条真实技能（前端→frontend-design/modern-web-guidance/dashboard-ux/enhance-prompt；后端→db-ops/server-triage/container-k8s-ops；架构→archify/change-plan/design-md；QA→change-plan/ops-report；运维→container-k8s-ops/server-triage/ops-report）；
- 幂等：二次 dry-run `changed: []`。

## 6. 下发与审计

启动成员时：

1. `run.members[].skills` = 成员 skills 优先，否则角色 skills；
2. `run.members[].persona` 快照；
3. systemPrompt 追加「可用技能：id — description」与「沟通风格/风险偏好/验证…」。

因此"某次运行里谁带了什么技能/人格"可在 run.json 中追溯。

## 7. 编辑器

角色库左树按分类折叠；点已安装角色 → 六页签：基本 / 提示词 / 工具 / 技能 / 成员 / 高级。

- 技能页：搜索、勾选、导入 SKILL.md、删除自定义；顶部显示「已配 N 个技能」；
- 施工注意：勾选会写隐藏 input 供保存收集；取消勾选必须同步取消，否则会被带上；
- 保存走 `roles.update(roleId, draft, revision)`，Host 校验 skills ⊆ catalog。
