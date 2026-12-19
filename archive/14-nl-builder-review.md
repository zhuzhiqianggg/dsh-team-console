# 14 · 对话式建团队验收报告（生成 / 访谈 / 编辑 / 一句话修改 / 边界）

> 任务：`t22`（qa）· 只读验收；**未修改 prototype/ 或 01–13 任何文件**（仅新增本报告）
> 对象：`D:\Projects\_planning\team-console\prototype\` 的 t21「对话式建团队 / 一句话修改」
> 环境：DSH 0.3.0-rc.1；Node v24.14.0；headless Chrome 158.0.8127.37（CDP）；`node serve.mjs 8791`；1440×1200、600×1000
> 时间：2026-12-14 22:50–23:00（Asia/Shanghai）
> 快照：`builder.js` / `views-builder.js` / `host.js` / `fixtures.js` 为 t21 状态；18 个 assets JS + `serve.mjs` 全部 `node --check` 通过（复核时）。

---

## 0. 结论

**需修改**（1 个必须修项 M1；其余 6 项 ✓）。

- **M1（high）**：创建草案时可以把成员显示名改成 **`user`** 并成功创建团队（实测 `NL身份测试` 的成员为 `user`、`frontend`、`qa`、`architect`），违反任务项 6「从界面无法把成员身份伪造成人类」。平台需要把 `user` / `system` 等保留身份从成员显示名中拒绝（builder 校验 + Host 兜底）。
- 其余通过：一句话生成 4 人（3–5；真实 8 角色；真实工具；四段式提示词「草稿，需确认」）；6 问访谈 / 跳过 assumptions / 问卷影响成员（4 人 vs 默认 3 人）；草案可改并创建、刷新仍在、roleId/roleName 正确；加成员/改名/改提示词/删成员与审计；空输入/无法解析/>2000/密钥/未知角色/未知工具/写范围黑名单；暗色 14.10:1、600px 无溢出、console 0。
- 结论不是「四页/全部通过」：M1 是身份安全项，需修复后回归 E8 + 创建链路。

---

## 1. 逐项验收

### 1) 一句话生成 — ✓

| 断言 | 结果 | 证据 |
|---|---|---|
| 3–5 人 | ✓ | 示例「4 人研发团队…」生成 **4** 人（backend/frontend/qa/architect） |
| 角色来自真实 8 角色 | ✓ | 4 个 roleId 均为真实角色；角色下拉仅启用角色 |
| 工具真实 | ✓ | 工具名：read/glob/grep/write/edit/pwsh/web_search/web_fetch/job_output/job_kill；无 bash/cua/send_message/interrupt_agent（fixture 目录核对） |
| 提示词草稿标记 | ✓ | 每张成员卡「草稿，需确认」badge；四段式：职责 / 交付格式 / 禁止事项 / 验收标准 |
| 生成不落库 | ✓ | 解析前后团队数 3→3，确认前无写入 |

### 2) 引导访谈 — ✓

| 断言 | 结果 | 证据 |
|---|---|---|
| ≤6 问 | ✓ | 输入「帮我建个团队」进入「访谈 1 / 6」；共 6 问（目标/角色/交付/工具/写范围/拉起） |
| 跳过用默认并标注 | ✓ | 逐题跳过，草案顶部显示假设；默认路径最终 3 人（architect/backend/qa） |
| 问卷影响草案 | ✓ | 角色题答 `architect、data-engineer、qa-engineer、code-reviewer` → 草案 **4 人**，与全跳过 3 人可观察不同 |
| 草稿不落库 | ✓ | 访谈结束仍是草案；不写团队 |

### 3) 草案可编辑 + 创建 + 刷新 — ✓

| 断言 | 结果 | 证据 |
|---|---|---|
| 改名/角色/模型/工具/写范围 | ✓ | 原草案 4 人；把一人从 architect 改为 requirements、改名 `nl-req`、模型 `skyze/glm-5.3`、写范围 `src/**, docs/**`、取消 `web_fetch` |
| 创建成功 | ✓ | 团队 `t_12bc2945`「NL验收团队」，4 成员；team.runs=0（不自动拉起） |
| roleId/roleName | ✓ | `nl-req`：roleId=requirements、roleName=requirements |
| overrides 落库 | ✓ | promptAppend=「验收追加要求：只读优先。」；model=glm-5.3；tools.allow 不含 web_fetch；writeScopes `["src/**","docs/**"]` |
| 刷新仍在 | ✓ | reload 后团队/成员/提示词均保留 |

### 4) 一句话修改（加 / 改名 / 改提示词 / 删） — ✓（附 S1 呈现建议）

| 操作 | 结果 | 证据 |
|---|---|---|
| 加成员 | ✓ | `给这个团队加一个 data-engineer` → 预览出现「新增成员：data」，应用后成员 4→5；审计 +1 |
| 团队改名 | ✓ | `团队改名为 NL改名团队` → `.builder-diff-before/after` 可见；应用后 displayName 生效、审计 +1 |
| 改提示词 | ✓ | `把 data 改成只读` → diff 可见；勾选 + 输入 `data` 才解锁（未勾选/错误名 disabled）；应用后 promptAppend 追加只读、审计 +1 |
| 删成员 | ✓ | `删掉 data` → diff/二次确认；勾选 + `data` 解锁；应用后成员移除、审计 +1（op=remove_member，tasksReturned=[]） |
| 审计可见 | ✓ | 设置页 4 条 `.builder-audit-row`，含时间/原文/摘要；host `Team.audit[]` 4 条，字段齐全 |
| before/after | ✓ | 改名/提示词/删成员为 before/after 两列；**加成员用「新增成员」块（无 before 列）**，S1 建议补 `before: —（新增）` 以严格满足字面要求 |

### 5) 边界 — ✓

| 场景 | 结果 | 证据 |
|---|---|---|
| 空输入 | ✓ | 「请先输入一句话描述你的团队」；团队数不变 |
| 无法解析 | ✓ | 「今天天气不错」→「没识别出建团队意图」；不写库 |
| >2000 字 | ✓ | 2002 字 →「描述最多 2000 字符」；不写库 |
| 密钥 | ✓ | `sk-abcdefghijklmnopqrstuvwx` →「疑似密钥 / 凭据」；不写库 |
| 不存在的角色 | ✓ | 修改「加 docker」→「没有找到角色「docker」」；成员数不变 |
| 不存在的工具 | ✓ | UI 工具只列 Tier-A，无 bash/cua；`TC.builder.validateDraft` 对 `bash` 返回「包含未知工具」 |
| 写范围黑名单 | ✓ | 草案 `.env` → 创建被拒「写范围命中黑名单」；团队数不变 |

### 6) 不可伪造 — ✗（M1）

| 断言 | 结果 | 证据 |
|---|---|---|
| 成员/工具不可伪造 | 部分 ✓ | 工具无自由输入、validate 拒绝未知工具；角色只能选真实角色 |
| **成员身份不可伪造成人类** | **✗** | 草案第一张卡成员名改 `user`，团队名「NL身份测试」，点「确认创建」→ **创建成功**：成员 `user`、`frontend`、`qa`、`architect`（team `t_ab036200`）；页面把 `user` 当普通成员显示。之后已通过 host archive+remove 清理该测试团队 |
| 整页模拟 | ✓ | 向导/修改页顶部「模拟」banner；创建≠拉起 |

### 7) 暗色 / 600 / console — ✓

| 断言 | 结果 | 证据 |
|---|---|---|
| 暗色可读 | ✓ | 草案成员卡文字对比度 **14.10:1**；主题 dark |
| 600px | ✓ | doc 600/600；对话框 width 584、left 8/right 592；4 张卡无横向溢出 |
| console | ✓ | 生成/访谈/创建/修改/边界/暗色/窄屏全流程 error 0、exception 0、Log.error 0 |

---

## 2. 必须修项

### M1 · 成员显示名可伪造成 `user`（high）

- **复现**：团队列表 →「用一句话建团队」→ 示例 → 草案第一张卡「成员名」改为 `user` → 团队名「NL身份测试」→ 确认创建。
- **结果**：`host.teams.create` 成功；成员 `user` 被当作普通成员写入团队；页面无任何阻止/提示。实测团队 `t_ab036200`（已清理）。
- **影响**：人类身份（`user`）是聊天/权限语义的一部分；成员名保留 `user` 会造成身份混淆，违反任务项 6「从界面无法把成员身份伪造成人类」。
- **位置**：`views-builder.js` / `builder.js validateDraft()` 未校验保留名；`host.js teams.create` 的 `addRoleMember` 也未兜底。
- **修法**：
  1. `builder.validateDraft` 对成员 `displayName` 拒绝保留身份（至少 `user`、`system`；建议 `captain`、`你`/`本人` 同步评估）；返回「成员名不能使用保留身份 user」。
  2. `host.teams.create` / `members.upsert` 做同样的兜底（防绕过 UI），并补单测。
  3. UI 在成员名输入错误时内联提示，不创建团队；补一条 E8 回归。
- **回归**：草案成员名 `user` → 创建被拒、团队数不变；正常成员名创建不受影响；聊天 `from` 仍只能是 `user`（人类）或成员本人。

---

## 3. 非阻断建议

| # | 建议 | 说明 |
|---|---|---|
| S1 | 加成员预览补 `before: —（新增）` / `after: 成员详情` | 改名/提示词/删除已有 before/after 两列；加成员目前是「新增成员」块，任务字面要求四类均有 before/after |
| S2 | 成员名长度按 02 的 32 字限制 | 草案输入 maxlength=64；`validateDraft` 未检查成员名 32 字上限（host 最终也未校验） |
| S3 | 撤销创建/修改的 UI 测试加强 | 结果页撤销创建的确认流程本轮未作为必测项；建议 E2E 覆盖 |
| S4 | 审计 `tasksReturned` 在 UI 显示 | 当前 host 记录，设置页只显示时间/原文/摘要；删成员有任务时建议显示回池任务数 |

---

## 4. 证据与卫生

- 生成/访谈/创建：`builder-report.json` 14/14（console 0）；创建团队 `t_12bc2945`，4 成员，overrides 与刷新均验证。
- 修改/边界：`modify.log` 15 通过 / 2 失败（M4.1 文案断言 + E8 真实缺陷）；E8 团队 `t_ab036200` 已 host 清理；M4.1 的「新增成员」块实测存在（`builder-add-member`），失败是测试取 roleName 文案导致，非产品缺陷。
- 暗色/600/console：`builder-final-report.json` 3/3；暗色 14.10:1，600px 584/600，console 0。
- 截图：`prototype/screenshots/24-builder-draft.png`、`25-builder-interview.png`、`26-builder-modify-diff.png`、`27-builder-audit.png`（t21 提供）；本轮 `70-builder-draft.png`、`71-builder-dark.png`、`73-builder-dark-1440.png`、`74-builder-600.png`。
- 静态：18 个 assets JS + `serve.mjs` 全部 `node --check` 通过；只读验收，仅新增本报告。

---

**最终结论：需修改。** 仅 M1（成员名保留身份）必须修；修复后回归「草案成员名 user 被拒 + 正常创建 + 聊天身份」即可。其余 6 项通过，S1–S4 为非阻断建议。
