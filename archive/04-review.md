# 04 · 团队控制台 phase-1 原型验收报告

> 任务：`t4`（qa）· 只读验收；**未修改 prototype/ 下任何文件**（仅新增本报告）
> 验收对象：`D:\Projects\_planning\team-console\prototype\`（t3 交付）＋ `01-research.md` / `02-data-model.md` / `03-prototype-notes.md`
> 环境：DSH 0.3.0-rc.1；Node v24.14.0；headless Chrome 158.0.8127.37（CDP）；`node serve.mjs 8791`；视口 1440×1000
> 时间：2026-12-14 20:32–20:41（Asia/Shanghai）
> 只读证据：`C:\Users\Administrator\.dsh\agent-roles\roles.json` sha256 仍为 `F5D3482A0478FBAB8C801D55E639081096B61E658D2CFEB93F0CA7822CF7062B`、mtime 17:29:26（与 t2 记录一致）；prototype 文件最新 mtime 20:28:55，早于本次验收开始时间。

---

## 0. 结论

**需修改**（不重做原型；修完只需回归本文 §2 两条 + §1 冒烟）。

- §1 的 **8 项验收检查全部 ✓**（83 条 CDP 产品断言全通过，另有 12 条补充检查）。
- 但任务标题要求的「交互完整」与示例数据安全存在 **2 个必须修项**：
  - **M1（high）**：一句话拉起的示例命令「新建团队 …，成员：…」**丢失成员列表**，创建出 0 成员的团队；且预览承诺的「并拉起」不会发生。
  - **M2（high）**：**复制「示例」团队后副本仍带 `ext.sample=true`**，一次「清空示例」会把用户自己复制的团队一起删掉。
- 与 t2 数据模型的差异见 §4：多数是 03 已声明的「原型/第二阶段」差异（localStorage、文件布局、真实启动、任务板、提示词节选），**不阻断**；少数未声明项（requiredReviewers 校验、role legacy 形状、role description 保真、runId 非 ULID、props 契约）需在第二阶段数据层落地前处置。

---

## 1. 逐项验收（任务 8 条）

### 1) 新建 → 刷新仍在；重命名生效；删除有二次确认 — ✓

证据（CDP 断言 ID）：

| 断言 | 结果 | 证据 |
|---|---|---|
| 1.1 新建团队生成 `t_[0-9a-f]{8}` | ✓ | `t_5c70f13e`（本次验收） |
| 1.2 模板按真实 roleId 预置成员 | ✓ | `[["architect","architect"],["frontend","frontend-engineer"],["code","code-reviewer"]]` |
| 1.3 新建立即写 localStorage | ✓ | `{"id":"t_5c70f13e","rev":1}` |
| 1.4/1.5 刷新后团队仍在、路由保留 | ✓ | `#/teams/t_5c70f13e/members` |
| 1.6 重命名只改 displayName，id/成员 id 不变 | ✓ | 改名后 id 仍 `t_5c70f13e`，成员 id 列表不变 |
| 1.7/1.8 重命名落盘、刷新仍生效 | ✓ | localStorage 新名字；刷新后仍为「验收团队A-改名」 |
| 1.9 归档（软删除）落盘 | ✓ | `state=archived` |
| 1.10 删除二次确认：未勾选「不可恢复」拒绝 | ✓ | 对话框保持打开并提示「请先勾选确认项」，数据未变（4 teams） |
| 1.11 拒绝后数据未变 | ✓ | 4 → 4 teams |
| 1.12/1.13 勾选后永久删除、刷新保持 | ✓ | 团队从 store 与页面消失（3 teams） |

说明：删除入口按 02 §5.3 设计为「先归档 → 清理归档」，不是直接物理删除未归档团队；这是设计选择，不是缺陷。

### 2) 成员增 / 改 / 重命名 / 停用 / 删除全可操作且落盘；角色绑定生效 — ✓

| 断言 | 结果 | 证据 |
|---|---|---|
| 2.1 新建团队 B（4 个模板成员） | ✓ | roleIds = requirements / quant-researcher / data-engineer / qa-engineer |
| 2.2 新增成员并绑定角色 | ✓ | `m_8944c441`：`roleId=architect`、`roleName=architect`、enabled=true |
| 2.3 重命名成员只改 displayName | ✓ | 改名后 memberId 不变 |
| 2.4/2.5 停用落盘、刷新保持 | ✓ | localStorage 中 enabled=false |
| 2.6 重新启用 | ✓ | enabled=true |
| 2.7 编辑保存：追加提示词 + 工具收窄 + 模型覆盖 | ✓ | `{promptAppend:"只读评审，不改代码", model:glm-5.3, tools.deny:["write"]}` |
| 2.8 编辑使团队 revision +1 | ✓ | 5 → 6 |
| 2.9 编辑不改角色绑定 | ✓ | roleId 仍 architect |
| 2.10 刷新后编辑保持 | ✓ | deny / promptAppend 保留 |
| 2.11 扩权被 Host 拒绝 | ✓ | `tc/validation｜不能扩权：角色白名单外：cua_run_code` |
| 2.12 移除成员（确认后）落盘 | ✓ | 成员 6 → 5 |

角色绑定生效的额外证据：启动后每个成员的 `roleSnapshot.prompt` 来自角色、`roleSnapshot.tools` = 角色白名单 − deny + 团队协作 4 件套，见 4.9。

### 3) 角色库增删改可用，成员引用同步 — ✓

| 断言 | 结果 | 证据 |
|---|---|---|
| 3.1 角色编辑 revision +1 | ✓ | code-reviewer 1 → 2 |
| 3.2 角色编辑落盘 | ✓ | localStorage displayName = 代码评审员-验收 |
| 3.3 成员引用同步 | ✓ | 示例团队「前端原型评审」成员行 reviewer 显示新 displayName |
| 3.4 新建角色默认停用、工具默认 read/glob/grep | ✓ | qa-accept：enabled=false，3 工具 |
| 3.5/3.6 新建落盘、启用保存 | ✓ | enabled=true |
| 3.7 另存为副本 | ✓ | qa-accept-copy：新 roleName、名称含「副本」、默认停用 |
| 3.8 「用该角色添加成员」完成绑定 | ✓ | 成员 accept-member：roleId/roleName = qa-accept |
| 3.9 删除被引用角色需额外勾选 | ✓ | 对话框列出「验收团队B：accept-member」，需要勾选 |
| 3.10/3.11 删除后成员变「角色缺失」 | ✓ | roleId 仍为 qa-accept；成员行显示「角色缺失」 |
| 3.12 删除未被引用角色无需勾选 | ✓ | 无 checkbox（t3 记录的缺陷已修复并回归） |
| 3.13 角色缺失成员可移除 | ✓ | 成员 6 → 5，团队恢复健康 |

### 4) 「拉起团队」可点，idle→running（模拟），能看到每个成员进度 — ✓

| 断言 | 结果 | 证据 |
|---|---|---|
| 4.1 新建团队初始未运行 | ✓ | 该团队 runs = 0 |
| 4.2 启动向导实时预览 workspaceKey | ✓ | `D:\Projects\_planning\team-console` → `ws1_e17deffbab5f`（与 Node crypto 对拍一致） |
| 4.3 创建 staged Run（先审后跑） | ✓ | `r_0MXN9CZG30283`，state=staged，workspaceKey 一致 |
| 4.4 staged 落盘 | ✓ | localStorage 中存在该 runId |
| 4.5 批准后逐步进度可见 | ✓ | 18 次进度采样均含「启动进度」+ 校验/队长/成员/快照步骤 + 百分比/日志 |
| 4.6 每个成员都有启动步骤 | ✓ | 进度文本含全部 5 个成员名：requirements、quant、data、qa、arch-renamed |
| 4.7 Run → running（模拟） | ✓ | state=running |
| 4.8 每个成员 running + 占位 sessionId | ✓ | 5/5 `session-sim-*` |
| 4.9 启动时冻结角色快照 | ✓ | 5/5 `promptSha256` 64 位；tools 含 `agent_teams_update_task`；prompt 非空 |
| 4.10 tasks=[]，无伪造任务数字 | ✓ | Run.tasks.length=0；界面写「原型未接入」 |
| 4.11/4.12 暂停 / 恢复落盘 | ✓ | paused → running |
| 4.13 结束运行 | ✓ | aborted（确认后） |
| 4.14 刷新后状态与快照保持 | ✓ | aborted |
| 4.15 团队改名不影响运行归属 | ✓ | run.teamId 仍为原 teamId |

补充 ✓：同一 workspaceKey 已有未结束运行时，向导禁用「创建运行」并提示（E2）；归档团队运行页无拉起入口（E3）。

### 5) 导出 → 清空 → 导入 往返一致 — ✓

| 断言 | 结果 | 证据 |
|---|---|---|
| 5.1 导出生成真实文件 | ✓ | `team-console-snapshot-202612141238.json`，59,023 B |
| 5.2 完整 ConsoleSnapshot | ✓ | teams 4 / roles 8 / runs 4 |
| 5.3 清空示例 | ✓ | 团队 1 / 角色 8 / 运行 1（非示例团队保留） |
| 5.4 非示例团队不受影响 | ✓ | 验收团队B 仍在 |
| 5.5 非法 JSON 导入被拒且数据不变 | ✓ | 提示「JSON 解析失败」，teams 仍 1 |
| 5.6 导入前预览校验通过 | ✓ | 对话框显示「校验通过」 |
| 5.7 覆盖导入往返一致 | ✓ | `teams / roles / runs` 与导出文件 **JSON 深比较完全一致** |
| 5.8 导入后立即落盘 | ✓ | localStorage 同步 |
| 5.9 合并导入新增未冲突实体 | ✓ | 新增 `t_abcdef00…`，团队 4 → 8 |

### 6) 无假数据：示例有标记且可清空；空态不显示编造数字 — ✓

| 断言 | 结果 | 证据 |
|---|---|---|
| 0.3 / 6.6 示例标记 | ✓ | 3 个团队带「示例」badge；`ext.sample=true`；导入恢复后仍 3 个 |
| 5.3 一键清空示例 | ✓ | 只删示例团队与示例运行，8 个真实角色保留 |
| 6.1 重置后真实为空 | ✓ | teams/roles/runs = 0/0/0 |
| 6.2 空态无编造数字 | ✓ | 仅「还没有团队」空态 + 新建/载入示例 CTA；无示例卡片、无假成员数/运行数 |
| 6.3 数据页计数真实 | ✓ | 0/0/0，示例 0，JSON 体积 164 B |
| 6.4 角色库空态 | ✓ | 「角色库为空」+ 新建角色 / 载入 8 个真实角色 |
| 4.10 任务数 | ✓ | tasks=[]，界面明确「由官方 ctx.agentTeams 提供（原型未接入）」 |
| 9.2 启动日志 | ✓ | 日志均标「（模拟）」；sessionId 为 `session-sim-*` / `session-sample-*` |

注：示例运行包含一个已停用成员（E9，见 §3-S7），属示例数据一致性问题，不是伪造数字。

### 7) 深浅色、中文文案、无控制台报错 — ✓

| 断言 | 结果 | 证据 |
|---|---|---|
| 7.1 主题切换生效 | ✓ | 初始 dark（headless 偏好深色）→ 点击后 light；背景 `rgb(18,21,25) → rgb(245,246,248)` |
| 7.2 主题写 localStorage | ✓ | `team-console:theme=light` |
| 7.3 刷新保持 | ✓ | reload 后仍 light |
| 7.4 切回初始主题 | ✓ | dark，并持久化 |
| 7.5 中文文案无泄漏 | ✓ | 全量正文无 `undefined` / `NaN` / `null`；`lang=zh-CN` |
| 7.6 无控制台报错 | ✓ | 全流程 `Runtime.consoleAPICalled(error)=0`、`Runtime.exceptionThrown=0`、`Log.error=0` |

补充 ✓：`?` 打开快捷键说明、`Esc` 关闭、`Ctrl+K` 聚焦「一句话拉起」（E4）；窄屏截图由 t3 提供，本次未复测 375px（见 §5 未验证）。

### 8) 与 t2 数据模型的差异清单 — ✓（清单见 §4）

---

## 2. 必须修项（2 条）

### M1 · 一句话拉起「新建团队 …，成员：…」丢失成员（high）

- **复现**（可复跑，read-only）：
  1. `#/teams` 在「一句话拉起」输入 `新建团队 一句话验收，成员：frontend-engineer、code-reviewer`，点「解析」。
  2. 解析回显：`✓ 意图：新建团队并拉起 / → 成员：前端工程师、代码评审员-验收`。
  3. 点「新建团队…」→ 新建对话框（字段只有团队名/模板/描述/目标/标签/工作目录/上限/模型，没有成员）；模板默认「空白团队」。
  4. 点「创建团队」→ 新团队 `t_e58d1454`，`members=[]`。
- **影响**：界面里的 4 条示例命令之一直接命中此路径；用户按提示操作会得到一个无法拉起（预检「没有成员」）的空团队。预览还写着「新建团队并拉起」，但实际只创建、不拉起。
- **根因**：`actions.js:708-713` 的 `create-launch` 分支只调用 `createTeamDialog(app,{displayName,workspaceHint})`；`createTeamDialog` 的 presets 不支持成员（`actions.js:46-60`），解析出的 `parsed.members` 被丢弃；创建成功后也没有进入启动向导。
- **修法（任一，建议 A）**：
  - A. 给 `createTeamDialog` 增加 `memberRoleIds` preset：对话框内显示「将预置：前端工程师、代码评审员」并随创建写入成员；创建成功后自动打开启动向导（或 toast 明确「已创建，请点拉起」）。
  - B. 若暂不做成员预置，则解析结果与 CTA 不得承诺成员/拉起，改为「新建团队（需手动添加成员）」。
- **回归**：解析 → 新建 → 团队成员数=2 且 roleId 匹配；该团队可直接通过预检并拉起。

### M2 · 复制「示例」团队后副本仍被标记为示例（high，数据安全）

- **复现**：对「示例 · 量化系统重构」执行「复制团队」→ 副本 `ext.sample=true`（本次 `t_3012064c`，`{"sample":true,"templateId":null}`）。随后「清空示例」会把该副本与用户后续在副本里做的成员/设置一起删除。
- **影响**：复制是正常用户操作，副本应立即成为用户资产；当前会被示例清理误伤（对话框只显示示例团队数量，用户难以分辨）。
- **根因**：`host.js:436` `copy.ext = Object.assign({}, source.ext, { templateId: … })` 原样保留 `sample`。
- **修法**：复制时删除 `ext.sample`（保留 `templateId` 等非示例元数据）；或在 `clearSample` 中只删除 `ext.sample===true && ext.origin==='fixture'` 的团队，并在 UI 区分「示例副本」。
- **回归**：复制示例团队 → 副本无「示例」badge、`ext.sample` 不存在 → 清空示例后副本仍在。

> 修完这两条后，原 8 项验收只需跑一遍冒烟（新建/成员/角色/拉起/导入导出/空态/主题）即可，无需重做原型。

---

## 3. 建议修项（非阻断，按优先级）

| # | 级别 | 问题 | 证据/位置 | 建议 |
|---|---|---|---|---|
| S1 | medium | `requiredReviewers` 未校验必须属于团队成员（02 §9.3） | 通过 Host 把示例团队 reviewers 改成 `ghost-role` 被接受（E5） | `validateTeamDraft` 增加校验；导入同样校验 |
| S2 | medium | 角色 `legacy` 形状与 02 §3.3 / §8.2 不一致：`originalTools`、`promptTruncated`，缺 `tools` / `migratedAt` | 运行时快照（8.3）；`fixtures.js:91-96` | 第二阶段统一为 02 形状，或书面修订 02 |
| S3 | medium | 8/8 角色 `description` 是缩写且未标记（03 只声明 prompt 为节选） | `fixtures.js` vs roles.json 逐字对比 8/8 不同（E10） | 用 roles.json 原文或标 `descriptionTruncated` |
| S4 | medium | `runId` 生成不是 02 §6.2 要求的 ULID | `model.js:92-95`：`r_` + base36 时间 + 4 hex；示例 ID 像 ULID，生成值不是 | 第二阶段改用真 ULID；导入校验可选 |
| S5 | medium | 02 §10.2 的 props（`snapshot/actions/t`）未落地；组件直接依赖全局 `TC.app` / `TC.app.host` | `app.js`、各 views；03 §8 只说明「换数据源」 | 第二阶段加 `ConsoleShell` 适配层，或修订 02 契约 |
| S6 | low | 团队 `displayName` 重复被静默允许（02 §3.4 建议唯一、重复只警告） | 直接 create 同名团队成功（E6） | 保存时给 warning/提示即可 |
| S7 | low | 示例归档运行包含已停用成员（qa） | `fixtures.js` RUNS[2] / E9 | 示例数据按「停用不参与」生成 |
| S8 | low | 成员行「编辑」按钮关闭编辑器时不确认未保存修改（只有折叠箭头有确认） | `views-team.js:431` vs `:406-418`；E7 | 复用 dirty check |
| S9 | low | 角色编辑器「启用」开关文案不随勾选更新（保存刷新后才变） | `views-roles.js:195`；E8 | change 时更新文案 |
| S10 | low | 团队列表页的「拉起团队 / 暂停 / 恢复 / 批准并启动」按钮未带「（模拟）」；详情页/对话框/toast 有 | `views-teams.js:81-97`；E12 | 统一样式或在列表页加常驻提示 |
| S12 | low | 提供的 9 张截图 mtime 20:21:25–44，早于 assets 最后修改 20:28:55；截图不是最终代码状态 | `prototype/screenshots/` | 下一轮重新生成截图（本次验收用实时页面，截图内容目视一致） |
| S13 | low | `teams.create` 若传入不完整 `defaults`（缺 `reviewPolicy`）会被判「需为 1–20 的整数」，而不是落默认值 | 直接调用 create 时复现（E6 第一次） | API 层 merge `defaultReviewPolicy()` |
| S14 | low | 02 §10.3 的 `runs.selectModel` / `runs.steer` / `ui.openConsole` 未实现或未映射 | 03 §4 表缺这三行；UI 只在成员编辑改模型、openMember 只弹快照 | 第二阶段补齐或明确降级 |

---

## 4. 与 t2 数据模型的差异清单

> 表内「已声明」= 03-prototype-notes.md §5 已写；「未声明」= 本次验收新发现，需在 02/03/第二阶段处置。
> 结论先行：**身份规则、workspaceKey、Run 状态机、revision CAS、团队定义零 workspace 字段、成员工具只能收窄、团队协作工具不可禁、Role 默认停用** 均与 02 一致（本次实测）。

| # | 差异点 | 02 要求 | 原型实现 | 类型/处置 |
|---|---|---|---|---|
| D1 | 持久化介质与路径 | `$DSH_HOME/data/team-console/`，per-team/per-role/per-run 文件 + index + 原子写 + 锁 | 浏览器 localStorage 单文档 `team-console:data:v1` | 已声明；第二阶段 Host 替换 |
| D2 | 原子写/并发 | 同目录 tmp+fsync+rename、索引 revision CAS、进程锁、只读模式 | 单文档写入 + 实体级 revision CAS + `storage` 事件提示；无锁/无原子写/无 quarantine/backups | 已声明（03 §5#1/#11）；第二阶段必做 |
| D3 | 文件上限/裁剪 | team 512K、role 256K、500 teams、100 roles、runs/index 500 | 只有导入 4 MiB、500/100/500 的数组上限；无文件级限制 | 未声明；第二阶段 |
| D4 | 运行记录存储 | `runs/<workspaceKey>/<runId>.json` 物理隔离 | 同一文档内 `runs[]`，逻辑按 workspaceKey 过滤 | 已声明；隔离语义已验证 |
| D5 | runId | `r_` + ULID（时间有序） | `r_` + base36 时间 + 4 hex，非 ULID | **未声明（S4）** |
| D6 | props/actions 契约 | `TeamConsoleProps{snapshot, actions, t}`，动作走注入 | 全局 `TC.app.host`，方法名与 02 §10.3 同名；无 `t()` | **未声明（S5）**，第二阶段适配 |
| D7 | Role id / roleName | 允许分离（id 文件名、roleName 分发名） | 强制相同；导入遇到不同即报错（`model.js:668`） | 已声明（03 §5#6）；02 需确认是否允许分离 |
| D8 | `legacy` 形状 | `{source, tools, revision, migratedAt?}` | `{source, revision, originalTools, promptTruncated}` | **未声明（S2）** |
| D9 | 角色提示词/描述保真 | prompt 逐字节迁移，8 角色；description 原样 | prompt 为节选（8/8，`promptTruncated=true`）；description 为缩写（8/8） | prompt 已声明；**description 未声明（S3）** |
| D10 | `audit` 形状 | §4.4：systemHash / rolePromptPresent / skills[{name,present}] / provider/model/effort/fast / tools / roleRevision / systemLength / requestSeq | `{roleRevision, tools, skills, promptPresent, mode:'simulated'/'sample'}` | 已声明（模拟）；第二阶段换真值 |
| D11 | 任务板 | 只读官方 `ctx.agentTeams`，`tasks[]` 引用缓存 | `tasks` 恒 `[]`，界面明确未接入 | 已声明 |
| D12 | `requiredReviewers` 校验 | 每项必须是团队成员 roleName/roleId（§9.3） | 未校验；UI 只限制下拉，Host/导入可写入幽灵角色 | **未声明（S1）** |
| D13 | Team displayName 唯一性 | 建议唯一，重复只警告（§3.4） | 完全不检查、不警告 | **未声明（S6）** |
| D14 | schemaVersion | 每个文件 `schemaVersion=1`，未知拒绝 | 只校验顶层 `raw.schemaVersion`；team/role/member 文件的 `schemaVersion` 不校验 | **未声明**；第二阶段 schema.ts 必做 |
| D15 | 未知字段保留 | 未知顶层字段保留不删，`ext` 扩展位 | `createTeam`/`createRole`/`createMember` 只取已知字段；成员 `overrides` 未知子字段丢弃 | **未声明**；导入会丢第三方字段 |
| D16 | 时间戳不变量 | createdAt 不可变、updatedAt 不减、UTC ISO | 导入时非法时间改 now；不强制单调/不可变 | 未声明；第二阶段校验 |
| D17 | tools/skills 真源 | 成员作用域 `ctx.tools.getAll(scope)`；skills 正则+宿主目录 | fixture 静态目录；skills 只查 fixture、无正则校验 | 已声明（fixture 快照）；第二阶段替换 |
| D18 | 成员 deny 语义 | allow ⊆ role.tools；deny 任意（只收窄） | deny 也必须 ⊆ role.tools（更严格）；团队协作工具禁止 deny | 可接受（更严格），建议写明 |
| D19 | 示例标记 | 02 无 `ext.sample` 概念 | `ext.sample=true` + 可清空；复制会继承 | 原型扩展；M2 必须修 |
| D20 | 持久化共享范围 | `$DSH_HOME/data` 多 profile 共享，`dataDir` 可隔离 | localStorage 按 origin 共享，不随项目/工作区；换端口即丢 | 已声明（设计取舍） |
| D21 | 未实现方法 | §10.3 含 `runs.selectModel` / `runs.steer` / `ui.openConsole` | 无这些交互；成员模型覆盖代替 selectModel；openMember 只弹快照 | 未声明（S14） |
| D22 | 原型动作实现方式 | §10.3 注：原型动作只 `console.info('[future] …')` | 实现了可用的 LocalHost（localStorage 落盘、模拟启动） | 改进型差异；03 §8 已说明替换点 |

**一致项（实测通过，不计入差异）**：Team/Member/Role 不可变 id + 可变 displayName；Member roleId/roleName 创建后不可变；团队定义零 workspace/session/run 字段（导入显式拒绝）；`workspaceKey=ws1_+sha256(normalize(path)).slice(0,12)`（`D:\Projects`→`ws1_8d999df9876a`、`quant`→`ws1_a5cfd8662175`、`_planning\team-console`→`ws1_e17deffbab5f`，均与 Node crypto 对拍）；Run 7 状态；revision 乐观并发（旧 revision 被 `tc/conflict` 拒绝）；成员工具只能收窄、团队协作 4 件套不可禁；成员启动时冻结 roleSnapshot；新角色默认停用；reviewPolicy 默认 1/4/3/2。

---

## 5. 未验证 / 限制

1. **375px 窄屏**：本次只在 1440×1000 下跑行为断言；t3 提供 `09-mobile-cards.png` 但未纳入本次实时复测。若需要，按 03 §7.3 的方式加跑一次 390×900。
2. **localStorage 写满 / 隐私模式**：代码有 `QuotaExceededError` 处理与顶部提示，本次未人为制造配额失败。
3. **跨标签页冲突**：只验证了实现路径（`storage` 事件 + 提示），未开双窗口实测。
4. **损坏数据恢复页**：未人为写坏 localStorage 验证（03 §7.2 有 t3 记录）；本次顺带验证了导入失败路径（5.5）。
5. **真实启动/暂停/结束**：按设计全部为模拟，未接 `subagents.startActivation`；`sessionId` 为占位，日志刷新即失。
6. **数据模型差异的 Host 落地**：本文只列差异，不验证 Host 实现（尚未存在）。
7. **提供的 9 张截图**：早于最终 assets 7 分钟，内容目视一致但非最终状态（S12）。

---

## 6. 证据附录

### 6.1 测试方法

- 只读：`node serve.mjs 8791` 提供原型静态文件；headless Chrome + CDP 驱动真实 DOM 点击/输入/刷新（不 eval 内部函数替代 UI 动作；仅用 `TC.app.snapshot()` / `localStorage` 做断言取值）。
- 83 条产品断言分 0–9 组；结果 **83 passed / 0 failed**，控制台错误 0、未捕获异常 0。
- 12 条补充检查（E1–E12）用于边界与缺陷确认；其中 E10 为保真对比，其余为缺陷复现。
- 关键复跑命令（评审可复现）：
  ```powershell
  cd D:\Projects\_planning\team-console\prototype
  node serve.mjs 8791
  # 另开：headless Chrome --remote-debugging-port=9333，按 02-acceptance.mjs / 03-edge.mjs 的断言脚本执行
  ```
  （断言脚本与原始 JSON 报告在本次验收的临时目录，未写入交付目录；关键结果已完整摘录于本文。）

### 6.2 断言统计

| 组 | 覆盖 | 通过/总数 |
|---|---|---|
| 0 | 首屏、示例标记、workspaceKey、中文 | 5/5 |
| 1 | 团队新建/刷新/重命名/归档/删除确认 | 13/13 |
| 2 | 成员增改重命名停用删除、角色绑定、扩权拒绝 | 12/12 |
| 3 | 角色增删改副本、引用同步、角色缺失 | 13/13 |
| 4 | 拉起向导 staged→running、逐成员进度、暂停恢复结束 | 15/15 |
| 5 | 导出/清空/非法导入/覆盖/合并 | 9/9 |
| 6 | 空态/真实计数/空库恢复 | 6/6 |
| 7 | 主题/中文/控制台 | 6/6 |
| 8–9 | 模型字段、workspaceKey、legacy、CAS 冲突 | 4/4 |
| **合计** | | **83/83** |

### 6.3 本次实时截图（临时目录，仅作证据）

- 10-teams-boot（headless 初始为深色主题）、11-team-created、12-roles、13-launch-wizard、14-run-running、15-empty-teams、16-teams-theme-toggled、17-team-members、18-run-detail
- 观察：运行页可见「启动进度（模拟）100%」、逐成员步骤、`session-sim-*`、`5 个成员快照 · 0 个任务引用`；空态页仅「角色库为空 / 还没有团队」，无编造数字。

### 6.4 源码/数据核对

- 11 个 `assets/*.js` 全部 `node --check` 通过。
- 旧工具名只出现在 `fixtures.js:6-7` 注释；实际工具目录为真实名：`read/write/edit/apply_patch/glob/grep/pwsh/web_search/web_fetch/skill/job_output/job_kill/list_agents/cua_run_code/terminal_open` + `agent_teams_{claim_task,update_task,send_message,status}`（与 `cordis_inspect host Tool.listTools` 及 roles.json 一致）。
- 8 个角色 id/displayName/tools/skills 与 `roles.json` 完全一致（E11）；仅 description/prompt 有节选差异（S3/D9）。
- 源文件 `roles.json` sha256 未变（`F5D3482A…7062B`）；prototype 无写入（mtime 均 ≤20:28:55）。

---

## 7. 建议下一步

1. **t3 修 M1 + M2**（都是小改）：一句话新建带入成员并在创建后进入启动向导；复制团队清掉 `ext.sample`（或收窄 clearSample 的删除条件）。
2. **修完回归**：M1 的解析→新建→成员数；M2 的复制→清空示例→副本仍在；加跑 §1 的冒烟集（83 条脚本可直接复用）。
3. **第二阶段启动前**（可与 UI 修复并行）：在 02/03 之间对齐 S1、S2、S4、S5、D5、D6、D14–D16、D21；Host store/schema 落地时以 02 为准，不沿用 fixture 的 prompt/description 节选。
4. **验收记录**：本报告为 t4 交付；8 项验收结论全部 ✓，但整体结论为**需修改**，待 M1/M2 回归后可由 captain 复核放行。
