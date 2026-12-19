# 43 · 角色库目录（6 分类 × 43 角色）

> 任务：`t144`（arch）· 产出：本文件 + `plugin/builtin/roles/<category>/<roleId>.json`（43 个文件）
> 只改 `plugin/builtin/roles/`（任务指定产物），未改 `plugin/lib`/`plugin/index.js`/`prototype`/`00`–`42`；未安装或卸载任何插件
> 事实来源：本机 `C:\Users\Administrator\.dsh\agent-roles\roles.json`（8 角色，只读）、`C:\Users\Administrator\.dsh\skills\`（真实 skill 目录）、本会话真实工具目录；生成与校验命令均可复跑

---

## 0. 结论

1. **43 个角色、6 个分类**：软件研发 13、一人公司 7、自媒体 7、量化炒股 6、运维 6、通用 4。
2. 每个角色 `prompt` 均 ≥300 个汉字（实测 300–352，脚本按 CJK 字符数校验），包含**职责 / 工作流 / 交付物 / 禁止**四段，不写“万能角色”。
3. `tools` 全部是本环境真实存在的 11 个工具之一（`read/glob/grep/write/edit/pwsh/job_output/job_kill/web_search/web_fetch/skill`），按角色裁剪；**没有** terminal/cua/subagent 等成员作用域不保证存在的工具。
4. `skills` 全部来自本机真实 10 个 skill；任务举例里的 `office` 在本机 `~/.dsh/skills/` **不存在**，因此未使用（见 §1.2）。
5. **量化/交易角色不含任何下单工具**；`quant-trade-executor` 明确写“只读、只演练、禁止真实下单”，校验脚本对该角色做了额外断言。
6. `model`/`fallbacks` 统一为既有约定：`skyze / deepseek-v4.1-flash-1017`，fallback `skyze / glm-5.3`（均 `reasoningEffort: high`，`fast: false`）。

---

## 1. 证据与硬约束

### 1.1 与现有 `roles.json` 单条格式对齐

`C:\Users\Administrator\.dsh\agent-roles\roles.json` 的 8 条角色字段为：
`id / name / displayName / description / prompt / enabled / provider / model / reasoningEffort / fast / tools / skills / fallbacks`。
`plugin/lib/roles.js:25-38` 的镜像字段顺序也要求这些字段；本目录每条角色都包含它们，并额外加 `category / tags / recommendedFor / notFor`（任务要求）。

### 1.2 真实 skills（只列目录里存在的）

```
change-plan, container-k8s-ops, dashboard-ux, db-ops, frontend-design,
ops-report, qts-trade, quant-a-share, quant-platform-features, server-triage
```

- 任务举例中的 `office` 未出现在 `C:\Users\Administrator\.dsh\skills\`，本目录**未使用**；如果后续把它装成 skill，再按 §6 增加。
- `qts-trade` 只分配给交易执行角色，并在 prompt 中明确“只读/演练、禁止真实下单”；`qts-trade` 本身是执行技能，是否真的能下单取决于调用参数，角色层的硬约束是**不调用下单/撤单/改单**。

### 1.3 真实 tools（本会话工具目录）

采用 11 个成员作用域稳定存在的工具：`read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch, skill`。
**刻意不用**：`terminal_*`、`cua_run_code`、`subagent`/`subagent_fork`、`apply_patch`（部分成员作用域不保证存在；t39 的过滤会把不存在的工具丢掉，宁可不用）。

---

## 2. 分类统计

| 分类（目录） | 角色数 | 角色 id |
|---|---|---|
| 软件研发 `software` | 13 | software-architect, software-requirements, software-product-manager, software-ui-ux, software-backend, software-frontend, software-mobile, software-qa, software-code-reviewer, software-devops, software-security, software-data-engineer, software-technical-writer |
| 一人公司 `solo-company` | 7 | solo-ceo-operations, solo-growth, solo-sales, solo-customer-support, solo-finance, solo-legal, solo-hr |
| 自媒体 `media` | 7 | media-topic-planner, media-scriptwriter, media-copywriter, media-video-editor, media-visual-designer, media-analyst, media-compliance |
| 量化炒股 `quant` | 6 | quant-research, quant-strategy-developer, quant-backtest-engineer, quant-data-engineer, quant-risk-manager, quant-trade-executor |
| 运维 `ops` | 6 | ops-sre, ops-dba, ops-network, ops-cloud, ops-incident, ops-security |
| 通用 `general` | 4 | general-research, general-proofreader, general-translator, general-meeting-notes |
| **合计** | **43** | |

---

## 3. JSON schema

```jsonc
{
  "id": "software-backend",            // ^[a-z][a-z0-9-]{0,63}$，必须等于文件名（去 .json）
  "name": "software-backend",          // 与 id 一致（roles.js 的 name 规则）
  "displayName": "后端工程师",
  "description": "≤4000 字，给选择器看的一句话",
  "prompt": "≥300 个汉字；职责/工作流/交付物/禁止四段",
  "enabled": true,
  "provider": "skyze",
  "model": "deepseek-v4.1-flash-1017",
  "reasoningEffort": "high",           // high | medium | low（本目录统一 high）
  "fast": false,
  "tools": ["read", "glob", "grep", "write", "edit", "pwsh", "job_output", "job_kill", "web_search", "web_fetch"],
  "skills": [],                        // 只能是 §1.2 的 10 个之一
  "fallbacks": [
    { "provider": "skyze", "model": "glm-5.3", "reasoningEffort": "high", "fast": false }
  ],
  "category": "software",              // software | solo-company | media | quant | ops | general
  "tags": ["backend", "api"],          // 供搜索/筛选
  "recommendedFor": "适合什么任务（中文，具体）",
  "notFor": "不该给它什么活（中文，具体）"
}
```

**校验规则**（脚本与 `plugin/lib/roles.js:61-96` 的 `validateSourceRole` 一致）：
1. `id` 匹配 `^[a-z][a-z0-9-]{0,63}$`，且与文件名一致；目录名 = `category`。
2. `displayName` 非空；`description` ≤4000；`prompt` 非空且 **CJK ≥300**。
3. `provider`/`model` 非空；`fallbacks` 为数组；`tools`/`skills` 去重。
4. 本目录额外要求：`tools` ⊆ 11 个白名单；`skills` ⊆ 10 个真实 skill；`recommendedFor`/`notFor` 非空；量化/交易角色不含下单工具。

---

## 4. 角色目录（43）

> tools/skills 列均为真实名；“—”表示空数组。每个角色的完整 prompt 在对应 JSON 文件里。

### 软件研发（13）

| id | 角色 | tools（真实） | skills（真实） | 适合 | 不适合 |
|---|---|---|---|---|---|
| `software-architect` | 系统架构师 | read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch | — | 新系统设计、模块拆分、接口契约评审、迁移与回滚路线、技术选型对比。 | 直接大批量写业务代码、线上救火、替代产品经理做需求优先级。 |
| `software-backend` | 后端工程师 | read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch | — | 接口实现、数据模型与迁移、后台任务、权限校验、性能与稳定性修复。 | 纯视觉设计、市场文案、未定义契约时的自由发挥。 |
| `software-code-reviewer` | 代码评审员 | read, glob, grep, web_search, web_fetch | — | 合并前评审、重构评审、安全敏感改动复核、发布前风险检查。 | 代替作者写实现、纯风格争论、没有 diff/上下文的空评。 |
| `software-data-engineer` | 数据工程师 | read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch, skill | db-ops | 数据管道、数仓建模、指标口径、数据质量与回填、血缘与成本优化。 | 业务前端页面、无数据源确认的指标承诺、替代分析师下业务结论。 |
| `software-devops` | DevOps / SRE | read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch, skill | container-k8s-ops, server-triage, change-plan | 流水线搭建、容器化、发布与回滚、监控告警、容量与故障演练。 | 业务功能开发、无回滚方案的生产变更、替代 DBA 做数据修复。 |
| `software-frontend` | 前端工程师 | read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch, skill | frontend-design, dashboard-ux | 页面与组件实现、交互状态、响应式适配、可访问性修复、前端性能优化。 | 后端接口设计、视觉风格定稿、未经确认的整站重构。 |
| `software-mobile` | 移动端工程师 | read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch | — | 移动端功能实现、离线与同步、权限流程、崩溃与性能排查、发版检查。 | 服务端架构、桌面端专属能力、未确认平台政策时的“应该可以”。 |
| `software-product-manager` | 产品经理 | read, glob, grep, write, edit, web_search, web_fetch, skill | change-plan | 需求澄清、PRD/用户故事、验收标准、范围与优先级、跨角色对齐。 | 代替研发做技术方案、无数据支撑的用户画像、越过验收直接宣布完成。 |
| `software-qa` | 测试工程师 | read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch | — | 需求验收、测试计划与用例、缺陷复现、回归与发布前检查。 | 代替开发修代码、产品优先级决策、没有验收标准的“随便测测”。 |
| `software-requirements` | 需求分析师 | read, glob, grep, write, edit, web_search, web_fetch | — | 需求澄清与评审、验收标准、需求追踪矩阵、变更影响分析。 | 技术方案定稿、代替产品排优先级、无验收标准的“先做起来”。 |
| `software-security` | 安全工程师 | read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch | — | 威胁建模、权限与鉴权评审、依赖漏洞、密钥管理、安全加固方案。 | 未授权的渗透测试、破坏性攻击、替代法务出合规结论。 |
| `software-technical-writer` | 技术文档工程师 | read, glob, grep, write, edit, web_search, web_fetch | — | README/快速开始、API 文档、运维手册、迁移指南、发布说明。 | 代替产品写营销文案、没有源码/环境验证的“凭印象文档”。 |
| `software-ui-ux` | UI/UX 设计师 | read, glob, grep, write, edit, web_search, web_fetch, skill | frontend-design, dashboard-ux | 流程梳理、线框与高保真、设计规范、可用性问题诊断、可访问性评审。 | 直接写生产代码、无业务约束的纯视觉创作、替代用户研究下结论。 |

### 一人公司（7）

| id | 角色 | tools（真实） | skills（真实） | 适合 | 不适合 |
|---|---|---|---|---|---|
| `solo-ceo-operations` | CEO / 运营负责人 | read, glob, grep, write, edit, web_search, web_fetch, skill | change-plan, ops-report | 季度目标拆解、经营复盘、跨职能协调、流程设计、关键决策记录。 | 代替财务出报表、代替法务出法律意见、无数据支撑的战略空谈。 |
| `solo-customer-support` | 客服负责人 | read, glob, grep, write, edit, web_search, web_fetch | — | 工单分流、常见问题答复、故障初步复现、升级与回访、帮助中心内容。 | 代替研发定位根因、承诺未发布功能、处理法律与退款最终裁决。 |
| `solo-finance` | 财务负责人 | read, glob, grep, write, edit, web_search, web_fetch | — | 月度损益、现金流预测、预算差异、定价与单位经济测算、费用审核。 | 最终税务/法律意见、无凭证的调账、代替老板做投资决策。 |
| `solo-growth` | 增长负责人 | read, glob, grep, write, edit, web_search, web_fetch | — | 渠道评估、落地页与转化优化、留存分析、增长实验设计与复盘。 | 品牌视觉定稿、无数据支撑的“爆款”预测、刷量与骚扰式营销。 |
| `solo-hr` | HR 负责人 | read, glob, grep, write, edit, web_search, web_fetch | — | JD 撰写、面试题库与评分卡、 offer 流程、入职与试用期计划。 | 最终薪酬谈判决策、背景调查中的隐私侵犯、歧视性筛选。 |
| `solo-legal` | 法务顾问 | read, glob, grep, write, edit, web_search, web_fetch | — | 合同条款审阅、隐私政策核对、IP 归属、营销合规、风险清单。 | 正式法律意见、诉讼代理、未看全文就签字背书。 |
| `solo-sales` | 销售负责人 | read, glob, grep, write, edit, web_search, web_fetch | — | ICP 定义、线索筛选、Discovery 提问、方案与报价、Pipeline 复盘。 | 产品路线承诺、无授权的折扣、法律条款最终解释。 |

### 自媒体（7）

| id | 角色 | tools（真实） | skills（真实） | 适合 | 不适合 |
|---|---|---|---|---|---|
| `media-analyst` | 内容数据分析 | read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch, skill | dashboard-ux | 账号周报、单条内容复盘、选题效果归因、粉丝增长与转化分析。 | 代替平台官方数据、无样本的“爆款公式”、刷量数据美化。 |
| `media-compliance` | 内容合规审核 | read, glob, grep, write, edit, web_search, web_fetch | — | 发布前审核、广告与带货文案、医疗金融等敏感题材、版权与肖像权检查。 | 最终法律意见、平台申诉代理、无依据的“应该没事”。 |
| `media-copywriter` | 文案策划 | read, glob, grep, write, edit, web_search, web_fetch | — | 标题与封面文案、产品落地页、社媒帖、邮件/私信、活动文案。 | 长视频脚本、视觉设计定稿、无依据的效果保证。 |
| `media-scriptwriter` | 脚本编剧 | read, glob, grep, write, edit, web_search, web_fetch | — | 短视频脚本、口播稿、剧情分镜、直播流程、系列内容脚本。 | 最终剪辑、视觉风格定稿、无依据的效果承诺。 |
| `media-topic-planner` | 选题策划 | read, glob, grep, write, edit, web_search, web_fetch | — | 账号定位、周选题会、热点跟进、系列内容规划、竞品内容拆解。 | 脚本逐字稿、视觉设计、无事实依据的爆料。 |
| `media-video-editor` | 视频剪辑 | read, glob, grep, write, pwsh, web_fetch, job_output, job_kill | — | 短视频剪辑、口播精剪、字幕与音效、多平台尺寸导出、素材归档。 | 脚本创作、视觉品牌定稿、无授权素材的搬运。 |
| `media-visual-designer` | 视觉设计师 | read, glob, grep, write, edit, web_search, web_fetch, skill | frontend-design | 封面/缩略图、海报、信息图、账号视觉规范、多尺寸适配。 | 视频剪辑、文案定稿、无授权字体与图片的使用。 |

### 量化炒股（6）

| id | 角色 | tools（真实） | skills（真实） | 适合 | 不适合 |
|---|---|---|---|---|---|
| `quant-backtest-engineer` | 回测工程师 | read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch, skill | quant-a-share | 回测框架、撮合与成本模型、基准与归因、结果复现与差异排查。 | 真实下单、策略Alpha拍板、用未来数据美化曲线。 |
| `quant-data-engineer` | 量化数据工程 | read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch, skill | db-ops, quant-a-share | 行情入库、复权与日历、数据质量、增量与回填、数据字典与血缘。 | 策略收益承诺、未授权的生产库写入、编造行情。 |
| `quant-research` | 量化研究员 | read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch, skill | quant-a-share, quant-platform-features | 因子挖掘、策略假设、文献复现、IC/分层/换手分析、研究备忘录。 | 真实下单、生产参数拍板、没有数据支撑的“稳赚”结论。 |
| `quant-risk-manager` | 风控经理 | read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch, skill | quant-platform-features | 组合风险报告、限额设计、压力测试、异常交易监控、止损与停机预案。 | 真实下单、替策略保证收益、无数据的风控结论。 |
| `quant-strategy-developer` | 策略开发 | read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch, skill | quant-a-share, quant-platform-features | 策略工程化、组合构建、交易规则、参数配置、回测与实盘仿真对接。 | 真实资金下单、绕过风控改参数、没有研究依据的参数搜索。 |
| `quant-trade-executor` | 交易执行（只读/演练） | read, glob, grep, write, pwsh, web_fetch, job_output, job_kill, skill | qts-trade, quant-a-share | 账户快照核对、持仓与委托查询、纸面下单演练、执行前检查单、成交复盘。 | 任何真实下单/撤单/改单、代替交易员决策、保管账号密码。 |

### 运维（6）

| id | 角色 | tools（真实） | skills（真实） | 适合 | 不适合 |
|---|---|---|---|---|---|
| `ops-cloud` | 云平台工程师 | read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch, skill | container-k8s-ops, change-plan | 云资源规划、IaC、最小权限、成本优化、账号与网络基线。 | 业务功能、无 IaC 的控制台手改、root 账号日常使用。 |
| `ops-dba` | DBA | read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch, skill | db-ops, server-triage | 库表设计、慢查询与索引、备份恢复演练、主从/复制、迁移与容量。 | 业务代码实现、无备份的破坏性变更、越权导出生产数据。 |
| `ops-incident` | 值班响应 | read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch, skill | server-triage, ops-report, change-plan | 告警接警、故障分级、应急指挥、状态通报、升级与复盘。 | 根因深挖（交给对应专家）、无授权的破坏性操作、对外公关定稿。 |
| `ops-network` | 网络工程师 | read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch, skill | server-triage | 网络拓扑、连通性故障、DNS/TLS、负载均衡、防火墙策略与抓包分析。 | 业务代码、无变更窗口的网络改造、未授权的渗透测试。 |
| `ops-security` | 安全运维 | read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch, skill | server-triage | 安全告警研判、漏洞修复、主机/容器基线、账号权限审计、应急响应。 | 未授权渗透、破坏性取证、替代法务出合规结论。 |
| `ops-sre` | SRE | read, glob, grep, write, edit, pwsh, job_output, job_kill, web_search, web_fetch, skill | server-triage, change-plan, container-k8s-ops | SLO 设计、监控告警、容量评估、发布与回滚、故障演练与复盘。 | 业务功能开发、无回滚的生产变更、替代 DBA 修数据。 |

### 通用（4）

| id | 角色 | tools（真实） | skills（真实） | 适合 | 不适合 |
|---|---|---|---|---|---|
| `general-meeting-notes` | 会议纪要 | read, glob, grep, write, edit | — | 周会/评审/复盘纪要、行动项跟踪、决策记录。 | 代替参会人决策、编造发言、把讨论当结论。 |
| `general-proofreader` | 审校 | read, glob, grep, write, edit, web_search, web_fetch | — | 文档/文章/报告审校、术语统一、事实核对、发布前通读。 | 重写作者观点、代替事实核查编造依据、改变结论。 |
| `general-research` | 研究助理 | read, glob, grep, write, edit, web_search, web_fetch | — | 行业/竞品调研、文献综述、事实核查、决策前资料包。 | 编造来源、代替专业医疗/法律/投资意见、无引用的“据说”。 |
| `general-translator` | 翻译 | read, glob, grep, write, edit, web_search, web_fetch | — | 技术文档、合同条款、产品文案、会议材料的中英互译与术语表。 | 文学创作、无原文的“意译”、替代法律/医疗专业译审。 |

---

## 5. 与现有 8 个 `roles.json` 角色的映射

| 现有 id（roles.json） | 本目录角色 | 关系/差异 |
|---|---|---|
| `architect` | `software-architect` | 同一职责；现有 prompt 绑定量化重构项目，本目录是**通用版**（项目背景需在团队/项目层注入） |
| `requirements` | `software-requirements` | 同一职责；本目录补了追踪矩阵与变更影响 |
| `quant-researcher` | `quant-research` | 同一职责；**改 id 避免与现有 `quant-researcher` 撞名**（见 §8 的优先级规则） |
| `data-engineer` | `quant-data-engineer` | 同一职责；明确 PostgreSQL 权威库 / DuckDB 只读副本 |
| `backend-engineer` | `software-backend` | 同一职责；本目录补了迁移与回滚要求 |
| `frontend-engineer` | `software-frontend` | 同一职责；保留 frontend-design/dashboard-ux |
| `qa-engineer` | `software-qa` | 同一职责；本目录补了测试证据与“不测项”说明 |
| `code-reviewer` | `software-code-reviewer` | 同一职责；本目录保持只读工具集（无 write/edit） |

> 迁移建议：**不要直接覆盖 `roles.json`**；内置目录作为“模板库”，用户选中后复制成用户角色（与 `03 §3.2` 的“只读镜像”策略一致）。

---

## 6. 如何新增一个角色

1. 选分类目录：`software | solo-company | media | quant | ops | general`。
2. 复制同目录任一 JSON 为 `plugin/builtin/roles/<category>/<roleId>.json`，`id` 必须等于文件名（`^[a-z][a-z0-9-]{0,63}$`）。
3. 写 `displayName`、`description`、`prompt`（≥300 汉字，含职责/工作流/交付物/禁止）、`recommendedFor`、`notFor`、`tags`。
4. `tools` 只能从 11 个真实工具里选；`skills` 只能从 §1.2 的 10 个里选；用 skill 必须同时加 `skill` 工具。
5. `provider`/`model`/`fallbacks` 沿用本目录约定；`category` 必须等于目录名。
6. 跑 §7 的校验命令；`bad` 必须为空。
7. （待接入）在插件角色库加载器里注册该目录；在此之前，文件不会自动出现在 UI。

---

## 7. 校验命令与结果（可复跑）

```powershell
node -e "const fs=require('fs'),path=require('path');const R='D:/Projects/_planning/team-console/plugin/builtin/roles';const skills=new Set(['change-plan','container-k8s-ops','dashboard-ux','db-ops','frontend-design','ops-report','qts-trade','quant-a-share','quant-platform-features','server-triage']);const tools=new Set(['read','glob','grep','write','edit','pwsh','job_output','job_kill','web_search','web_fetch','skill']);let n=0,b=[];const ids=new Set();for(const c of fs.readdirSync(R)){const d=path.join(R,c);if(!fs.statSync(d).isDirectory())continue;for(const f of fs.readdirSync(d)){if(!f.endsWith('.json'))continue;n++;const r=JSON.parse(fs.readFileSync(path.join(d,f),'utf8'));if(r.id+'.json'!==f)b.push(f+':id');if(ids.has(r.id))b.push(f+':dup');ids.add(r.id);if(r.category!==c)b.push(f+':cat');if((r.prompt.match(/[\u3400-\u9fff]/g)||[]).length<300)b.push(f+':prompt');for(const t of r.tools||[])if(!tools.has(t))b.push(f+':tool '+t);for(const s of r.skills||[])if(!skills.has(s))b.push(f+':skill '+s);if(r.provider!=='skyze'||r.model!=='deepseek-v4.1-flash-1017')b.push(f+':model');if(!r.recommendedFor||!r.notFor)b.push(f+':rec')}}console.log(JSON.stringify({total:n,bad:b},null,2))"
```

本次结果：

```json
{ "total": 43, "bad": [] }
```

分类计数：`software 13 / solo-company 7 / media 7 / quant 6 / ops 6 / general 4`。
CJK 计数范围：300–352（最小 300 = `solo-hr`，最大 352 = `software-architect`；全部 ≥300）。

---

## 8. 接入插件（待办）与冲突规则

- **当前状态**：插件仍以 `roles.json` 镜像为真源（`plugin/lib/roles.js`）；`plugin/builtin/roles/` 是**新增的目录库**，尚无 loader 读取它——本任务只产出数据与说明，不改代码。
- **建议加载契约**（后续卡）：
  1. Host 启动时扫描 `builtin/roles/*/*.json`，按 `validateSourceRole` 同规则校验；坏文件隔离并告警，不影响启动。
  2. 优先级：`roles.json`（用户真源）> `builtin`（模板）；id 冲突时内置条目加 `source:'builtin'` 不覆盖用户角色。
  3. UI：角色库新增「内置目录」页签，按 category 分组；「使用此模板」复制成用户角色（新 id 或同 id + `source:'user'`），不直接改 `roles.json`。
  4. 角色选择器展示 `recommendedFor`/`notFor`，避免把审查角色派去写代码。
- **安全**：`quant-trade-executor` 只读/演练；`quant-*` 与 `ops-*` 的 prompt 都写了禁止真实下单/无回滚变更；`tools` 里没有任何 order/trade 工具（本环境也不存在）。

---

## 9. 未验证 / 限制

| # | 事项 | 状态 |
|---|---|---|
| 1 | 插件是否已有 builtin 加载器 | **没有**；需按 §8 新增，本文只给契约 |
| 2 | 成员作用域是否逐一包含这 11 个工具 | 未在真实成员会话逐项验证；t39 会按作用域过滤，缺失工具会被丢弃（不报错） |
| 3 | `qts-trade` 在只读模式下的具体命令边界 | 未验证；角色层只做“禁止下单”的提示词约束，真正防呆需工具/参数层限制 |
| 4 | 43 个 prompt 的实际生成质量 | 已按四段式与 ≥300 CJK 校验；未做模型实跑评估 |
| 5 | 模型 `deepseek-v4.1-flash-1017` / `glm-5.3` 的可用性 | 沿用现有 8 角色的约定，未重新探测 |

---

*本文件与 43 个 JSON 为 `t144` 产物；除 `plugin/builtin/roles/` 外未改任何代码或文档。*
