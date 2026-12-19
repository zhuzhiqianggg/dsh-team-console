# 团队控制台 · Phase-1 原型总览与 M2 决策清单

> 生成时间：2026-12-14 23:10　适用范围：`D:\Projects\_planning\team-console\`
> 原型服务：`http://127.0.0.1:8787/`（`node serve.mjs 8787`，prototype 目录）

## 一、现在能点什么

| 页面 | 地址 | 能力 |
|---|---|---|
| 团队列表 | `#/teams` | 卡片/表格、搜索筛选排序、新建、**一句话建团队**、重命名、复制、归档、删除（二次确认） |
| 团队概览 | `#/teams/:id` | 团队信息、成员数/运行数、入口到各页签 |
| 成员 | `#/teams/:id/members` | 成员卡片（交付/失败/取消/进行中计数、进度条、任务 chips、详情抽屉）、卡片/表格切换、增删改、改名、停用 |
| 沟通 | `#/teams/:id/messages` | 消息流、5 类筛选（全部/指派/汇报/成员直连/系统）、搜索、未读、任务 chip → 抽屉 |
| 群聊 | `#/teams/:id/chat` | 成员栏、@ 插入、`#` 任务引用、`/team` 命令面板、模拟发送、失败重试、用量卡 |
| 运行 | `#/teams/:id/runs` | 运行详情 / **任务时间线**（阶段分组、derived 耗时、阻塞、事件流）/ DAG 视图切换 |
| 看板 | `#/teams/:id/board` | 4 指标卡（进度环/活跃成员/Token 四桶/缓存命中）、6 态任务条带、SVG 依赖图（缩放/平移/抽屉/窄屏降级）、暂停/恢复/归档、自动刷新 |
| 角色库 | `#/roles` | 8 个真实角色增删改、副本、绑定成员、提示词编辑 |
| 数据 | `#/data` | 导入/导出 JSON、清空示例、数据位置说明 |

## 二、验收状态（全部绿）

| 套件 | 结果 |
|---|---|
| 管理台（t4→t5/t6） | 83/83 冒烟 + 30/30 专项，M1/M2 已关闭 |
| 看板（t9→t14/t15） | 55/55 断言，M1/M2/M3 已关闭（拖拽 550 保持、窄屏抽屉 826/538、对比度 4.62–5.10:1） |
| 协作（t13/t19） | 47/47 超集 + S1 已关闭（chip 显示标题、长标题截断） |
| 对话式建团队（t22→t23/t24） | 48 次运行全绿，M1 已关闭（保留名双层拦截） |
| 整页质量 | console error 0、未捕获异常 0、18 个 JS `node --check` 全过 |

## 三、诚实的限制（原型阶段）

1. **全部是模拟**：数据在 localStorage；「拉起/暂停/恢复/归档/投递」都标「模拟」，不会真的创建会话或发消息。
2. **指标诚实降级**：Token 四桶为构造数据；成本、任务级耗时、质量闸一律 `N/A` 并标原因；官方任务板无时间戳，时间线时间标 `derived`。
3. **T2（LLM 生成）默认关闭**：一句话建团队走 T0 规则 + T1 角色模板，结果可复现、不烧 token。
4. **builder.\* 六个 Host 方法未接**：当前复用 `teams.*/members.*` + 审计追加。
5. **单用户单机**：没有多用户/权限模型；@全员不群发（只投队长并提示）。
6. **非阻断待办**：系统消息来源 badge、成员名 32 字上限、Gantt 视图、分页。

## 四、文档索引

| 文件 | 内容 |
|---|---|
| `01-research.md` | 三套团队插件（官方 / AgentTeams / agent-roles）实现级调研与取舍 |
| `02-data-model.md` | Team/Member/Role 模型、持久化、原子写、workspaceKey |
| `06-monitor-spec.md` | 看板：指标口径（真值/derived/N-A）、DAG、暂停/归档语义 |
| `07-collab-spec.md` | 消息模型、沟通流/群聊、时间线 derived 规则、@ 与身份规则 |
| `10-multi-project-requirements.md` | 多项目隔离需求（5 作用域、P0/P1/P2、AC1–20） |
| `11-multi-project-model.md` | 多项目存储分区、Memory 模型、自我完善护栏、迁移回滚、12 条回写 |
| `13-nl-team-builder.md` | 对话式建团队：9 Intent、≤6 问访谈、三档生成、两道闸、危险矩阵 |
| `04/05/07/08/09/12/14/15-*.md` | 各轮验收与复核报告（问题编号可追溯） |

## 五、M2 插件化方案（待批准）

**目标**：把原型变成真插件 —— Host + Client 两半，装进 profile 后左栏出现「团队控制台」，数据落磁盘。

| 步骤 | 内容 | 验收 |
|---|---|---|
| M2-a 骨架 | cordis bundle（package.json + cordis.patch.yml），Client 挂官方 `main` 槽位（不抢 sidebar），`link:` 本地试装 | 左栏出现入口，卸载后无残留 |
| M2-b 持久化 | `$DSH_HOME/data/team-console/`，tmp+fsync+rename、index revision CAS、quarantine、layoutVersion | 杀进程重启数据不丢；并发写不坏 |
| M2-c 角色迁移 | 只读 `roles.json` → 8 个 `roles/*.json`，prompt 逐字节 + sha256，备份 + 幂等 + 回滚 | 迁移后角色行为不变；可一键回滚 |
| M2-d 真拉起 | 官方 `agentTeams` 为唯一任务板；成员走 `subagents` + `systemPrompt.section` + `tools.restrict/guard`（0.3.0-rc.1 已无 `persona/toolFilter`） | 2 人团队跑通一次完整 Run |
| M2-e 多项目分区 | `runs/<projectKey>/`、`members/<mid>/<k>/`、`projects/<k>/`，团队级只计数 | 两项目同时跑互不覆盖 |
| M2-f 回写文档 | 按 11 的 12 条清单一次改 02/06/07 | grep 校验一致，无三方漂移 |

**风险**：M2-d 动子代理启动链路，最容易出问题 → 先用 2 人最小团队验证再放大；插件用 `link:` 试装，不满意一条命令卸载。

## 六、需要你拍板的 5 件事

1. **是否开始 M2**（会真的装插件、改 profile 的 bundles；角色迁移会读你的 `roles.json`，不覆盖）。
2. **多项目分区**是否按 11 的方案落（团队定义共享、项目额度/记忆按项目隔离、Token 按 Run 分账）。
3. **`roles.json` 迁移**：拆分后是否停用 `@delthin/dsh-agent-roles`（不迁移则双源，会漂）。
4. **T2（LLM 生成）**是否在 M2 打开（默认关闭；打开后生成更灵活但不可复现，需要置信度阈值）。
5. **两个团队框架**（官方 agent-team 与第三方 AgentTeams）最终保留哪个 —— 现在两个都开着，任务板分裂告警还在。

---

*本文件由 captain(lead) 汇总；所有数字可在对应验收报告中复核。*
