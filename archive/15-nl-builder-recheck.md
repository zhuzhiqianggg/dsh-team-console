# 15 · M1 复核报告：保留名拒绝 + 合法名可建 + 回归

> 任务：`t24`（qa）· 只读复核；**未修改 prototype/ 或 01–14 任何文件**（仅新增本报告）
> 对象：t23 对 M1（成员显示名可用 `user/system/captain` 伪造人类身份）的修复
> 环境：DSH 0.3.0-rc.1；Node v24.14.0；headless Chrome 158.0.8127.37（CDP）；`node serve.mjs 8791`；1440×1200
> 时间：2026-12-14 23:05–23:12（Asia/Shanghai）
> 快照：`builder.js`（22:59）、`views-builder.js`（22:59）、`host.js`（23:00）、`model.js`（22:58）；18 个 assets JS + `serve.mjs` 全部 `node --check` 通过。

---

## 0. 结论

**通过。M1 已关闭；对话式建团队可进 M2。**

- 6 种保留名（`user` / `User` / ` system ` / `captain` / `我` / `本人`）在草案里全部被 UI **内联拒绝**：成员行 `.has-error` + 「该名称是系统/人类保留名，请换一个」；点「确认创建」不新建团队，localStorage `team-console:data:v1` **逐字节不变**（6/6 前后快照相同）。
- 空白 / 纯空格名提示「成员名不能为空」，同样不写数据。
- **绕过 UI**：`host.teams.create({memberNames:{architect:'system'}})` 抛 `tc/validation`；`host.members.upsert(..., displayName:'USER')` 抛 `tc/validation`；团队数、成员名、localStorage 全部不变。
- **合法名** `qa` / `arch2` / `前端-甲` 正常创建（团队 `t_b641283b`，4 成员、roleId/roleName 正确、runs=0）；空白/纯空格不创建。
- **回归**：t21 原 48 条脚本未随交付目录提供（t23 记录 48/48）；本轮独立运行 14+20+11=45 条同路径断言，另 24 的暗色/600/console 3 条复测，合计 **48 次运行全绿**；E8 已绿；console error 0、未捕获异常 0、Log.error 0。

---

## 1. 保留名 UI 拒绝（6/6 + 空白）

| 名称 | 成员行 `.has-error` | 内联文案 | 点创建后团队数 | localStorage 与创建前 |
|---|---|---|---|---|
| `user` | ✓ | 该名称是系统/人类保留名，请换一个 | 3（不变） | 完全一致 |
| `User` | ✓ | 同上（大小写不敏感） | 3 | 一致 |
| ` system ` | ✓ | 同上（trim） | 3 | 一致 |
| `captain` | ✓ | 同上 | 3 | 一致 |
| `我` | ✓ | 同上 | 3 | 一致 |
| `本人` | ✓ | 同上 | 3 | 一致 |
| 空串 | ✓ | 成员名不能为空 | 3 | 一致 |
| 纯空格 | ✓ | 成员名不能为空 | 3 | 一致 |

证据：R1.1–R1.4；`reserved-report.json` 11/11；每次 `clickCreate` 后读取 `TC.app.snapshot().teams.length` 与 `localStorage.getItem('team-console:data:v1')`，6 个保留名 + 空白/空格均无写入。

代码核对：`builder.validateDraft` 对成员 `displayName` 调 `M.isReservedMemberName`；`views-builder.js:244-249` 实时 `syncNameError()` 加 `.has-error`；Host `teams.create` 在 `addRoleMember` 前后双重检查，`members.upsert` 走 `validateMemberDraft` / `validateMemberName`。

---

## 2. 绕过 UI 的 Host 兜底

| 调用 | 结果 | 数据 |
|---|---|---|
| `host.teams.create({displayName:'Host保留名测试', memberRoleIds:['architect'], memberNames:{architect:'system'}, defaults:…})` | ✓ 抛 `tc/validation`「成员名「system」是系统/人类保留名，请换一个」 | 团队数不变、localStorage 不变 |
| `host.members.upsert(t_5a1c0d21, {id:m_1a2b3c4d, displayName:'USER', …})` | ✓ 抛 `tc/validation`「该名称是系统/人类保留名，请换一个」 | 成员仍为 `arch`、localStorage 不变 |

证据：R3.1/R3.2；`host.js:358-361` 与 `:397-398` 在写团队/成员之前拒绝，未进入 `snapshot.teams.push`。

---

## 3. 合法名与空名

| 名称 | 结果 | 证据 |
|---|---|---|
| `qa` | ✓ 创建 | 团队 `t_b641283b`「合法名复核」成员 names 含 qa |
| `arch2` | ✓ 创建 | 同上 |
| `前端-甲` | ✓ 创建 | 同上（UTF-8 中文/连字符） |
| `roleId/roleName` | ✓ | 4 成员均 `roleId === roleName`（requirements / quant-researcher / data-engineer / code-reviewer） |
| runs | ✓ | 0（创建 ≠ 拉起） |
| localStorage | ✓ | 合法创建后 data 键变化（与保留名拒绝时的逐字节不变形成对照） |

证据：R2.1–R2.3；空/纯空格见 §1。

---

## 4. 回归（t21 48 + E8 + console）

- t21 原 48 条脚本未随交付目录提供；t23 记录 t21 **48/48**、重载 3/3。
- 本轮独立运行：
  - `22-builder.mjs` 生成/访谈/编辑/创建/刷新 **14/14**；
  - `23-modify.mjs` 修改/边界/**E8**/暗色/600/console **20/20**（E8 已从 t22 的 created=true 变为 **created=false**，团队数不变）；
  - `25-reserved.mjs` 保留名/合法名/兜底 **11/11**；
  - 另 `24-builder-final.mjs` 暗色/600/console **3/3**（与 23 的 V1–V3 同口径复测）。
  - 合计 **48 次运行全绿**（14+20+11+3；其中 3 条为重复复测）。
- 整页 console：22/23/25 的 `consoleAPICalled(error)=0`、`exceptionThrown=0`、`Log.error=0`；18 JS + serve `node --check` 全过。
- 未发现数据损坏：所有拒绝路径前后 data 快照一致；恢复/关闭草案不写团队。

---

## 5. 证据与卫生

- 断言报告：`reserved-report.json` 11/11（console 0/exception 0）；`builder-report.json` 14/14；`modify-report.json` 20/20；`builder-final-report.json` 3/3。
- 截图：`prototype/screenshots/28-builder-reserved-name.png`（t23 新增）；本轮无新增截图需求。
- 只读验收；未修改 prototype、roles.json 或 01–14；S2（成员名长度按 02 的 32 字上限）仍是后续非阻断项。
- 真实身份层（账号/权限）仍需在 M2 禁止成员显示名与人类身份混淆；原型当前只做名称层 + Host 兜底。

---

**最终结论：通过。M1 已关闭；对话式建团队可进 M2。**
