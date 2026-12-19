# 24 · Host 审计修复复核（t62）

> 任务：`t62`（qa）· **只读复核，不改代码**；仅新增本报告
> 对象：t60/t61 对 `23-host-audit.md` 的修复（`plugin@0.8.3`）
> 环境：DSH 0.3.0-rc.1；Node v24.14.0（Windows）；headless 无需
> 时间：2026-12-15 09:15–09:25（Asia/Shanghai）

---

## 0. 结论

**仍需修改。** M1（语法）、M2（prompt 转义）已修复且验证通过；M4 语义说明已补齐。但 **M3 仍有 3 处硬缺口**，且原审计要求的 `check 15/15` 当前是 **14/15**：

- **F1（high，门禁）**：`scripts/check.mjs` **14 passed / 1 failed**——`index.js:931` 直接 `appendFileSync` 写 `selftest/boot.log`，违反 `host entry does no direct file IO`。t61 声称 check 15/15，实际不成立。
- **F2（medium）**：`npm test` 57 例、`node --test` **58 例**（多出的 1 例来自 `test/helpers.mjs` 被 Node 测试发现器当成测试文件）；README/03 写 57，任务要求两者一致。`t61` 的守卫只检查 package 脚本是否列出 10 个文件，没有锁住实际计数。
- **F3（medium）**：DETAIL 方法表仍缺 6 个 Host 方法（`health`、`roles.mirrorPreview`、`runs.resume`、`runs.stop`、`runs.messages`、`runs.events`）；错误码表缺 `tc/lock-busy`；README/03 仍写 check 15/15与测试 57/57，与实际不一致。
- **F4（low/数据证据）**：任务指定的 `teams/t_2898d486`、`runs/selftest/r_mxnzek7id113d6` 当前不存在；t61 说“已恢复”，实际已被 09:16 的新 selftest 归档/替换为 `t_781b032e` / `r_mxo0g6di62c58e`。当前 active run 的 prompt 是正确的；旧损坏 prompt 只剩 archive 历史。

因此**暂不能写“可进入用户点击验收 + t48 全量端到端”**；先修 F1–F3，F4 同步证据。

---

## 1. M1：全 JS 语法 + collab 可构建 — ✓

| 检查 | 结果 |
|---|---|
| 全量递归 `node --check` | **42/42 pass，fail 0**（26 .js + 16 .mjs） |
| `ui/collab.js` 单文件 | pass（t60 已重写 `taskLayers`，line124 多括号消除） |
| fake-React 渲染 | **4/4**：`MemberCards` / `MessageList` / `Timeline` / `Chat` 都返回 `div` 节点，无异常 |

fake-React 使用 `vm` + 假 `React.createElement`/hooks 与 format/dag stub 直接执行 `ui/collab.js`，不依赖浏览器；输出节点分别为 `tc-member-cards`、`tc-stack`（消息）、`tc-stack`（时间线）、`tc-chat`。

---

## 2. M2：首轮 prompt 转义 — ✓（active run）

- 源码 `lib/launch.js:549` 已是完整 `team_task_list` / `team_task_update`；`\t` 为 0。
- `test/t61.test.mjs` 3/3 通过：包含完整工具名、无 TAB、无 `\t`、无 `\team_`、无被吃 t 的 `eam_task_`。
- 当前 active run `runs/selftest/r_mxo0g6di62c58e` 的 `messages.jsonl` 共 4 条；2 条 prompt：
  - `prompt.includes('\t')=false`、无 `\team_`、无被吃 t；
  - 均含完整 `team_task_list` 与 `team_task_update`；
  - 2 条 result 正常。
- 历史 `selftest/archive/2026-12-15T010557310Z/.../r_mxnzek7id113d6/messages.jsonl` 仍有旧损坏 prompt（归档保留，符合 t61 说明）；不属于 active run。

---

## 3. M3：版本/测试/文档 — ✗（部分）

### 3.1 版本 — ✓

| 位置 | 值 |
|---|---|
| `package.json` | `0.8.3` |
| `index.js` | `PACKAGE_VERSION = '0.8.3'` |
| `client.js` | `const VERSION = '0.8.3'` |
| `README.md` | 当前版本 **0.8.3** |

### 3.2 测试计数 — ✗

- `npm test`：**57/57 pass**（10 个显式 test 文件）。
- `node --test`：**58/58 pass**（多发现 `test/helpers.mjs`；Node 把 helper 当文件级 test）。
- README/03 写 57；任务要求 npm 与 node --test 用例数一致，**未满足**。
- `package.json` 的 10 文件清单已覆盖 t51/t53/t55/t61，但仍未锁住“默认发现器多 1 文件”的差异。

### 3.3 DETAIL 覆盖 — ✗

Host `/team-console/api` 实际 34 个 method；DETAIL 方法表缺：

`health`、`roles.mirrorPreview`、`runs.resume`、`runs.stop`、`runs.messages`、`runs.events`（6 个）。

错误码：代码 23 个 `tc/*`，DETAIL 缺 `tc/lock-busy`（1 个）。

### 3.4 03 计数 — ✗

`03-prototype-notes.md` 仍写 57/57、check 15/15；实际 `node --test` 58/58、`check` 14/15。

---

## 4. M4：producer 语义 — ✓

- `layout.json producer = team-console/0.2.0`：这是**创建者版本**，布局首次落盘时固定，升级/迁移有意不重写；DETAIL 112–113 与 03 §25.3 已说明，**不是陈旧错误**。
- `owner.json producer`：当前写者版本，每次抢锁刷新；文档记录为 0.8.3。当前锁已释放（无 `owner.json`），属正常。
- 结论：不需要改写 layout producer；已写说明，M4 通过。

---

## 5. 数据完整性（active 数据）

当前 data：`C:\Users\Administrator\.dsh\data\team-console`。

| 项 | 事实 |
|---|---|
| `layout.json` | layoutVersion 2；producer 0.2.0（创建者版本，见 §4） |
| `index.json` | revision 22；teams[] 1 条；teams 目录 1 个（计数一致；revision 是写序列，不是目录数） |
| active team | `t_781b032e`；2 成员；audit.jsonl 1 行；auditSummary count 1 |
| active run | `r_mxo0g6di62c58e`；state `stopped`；runs index revision 5；run.json revision 5 |
| events | 9 条，`run.staged → member.started×2 → run.running → member.result×2 → run.paused → run.resumed → run.stopped` |
| messages | 4 条；2 个 sessionId 与 run.members 全部匹配；prompt 正确 |
| 任务指定旧路径 | `teams/t_2898d486`、`runs/selftest/r_mxnzek7id113d6` **不存在**；旧数据在 `selftest/archive/...`，新 selftest 已替换（F4） |

---

## 6. 回归

| 项 | 结果 |
|---|---|
| `node --test` | **58/58 pass** |
| `npm test` | **57/57 pass**（与 node 不一致，F2） |
| `node scripts/check.mjs` | **14/15**（F1：`index.js:931 appendFileSync`） |
| 全部 JS `node --check` | **42/42** |
| 桥差集 | Host 34 / UI 30 / **UI→Host 缺失 0**；Host 未用 `health, roles.mirrorPreview, runs.get, teams.list`（正常） |
| fake-React collab | 4/4 |
| console/CUA | 未跑真实 DSH 点击（任务说明无 CUA；t60 证据为静态 HTML） |

---

## 7. 必须修项

### F1 · check 14/15：index.js 直接写 boot.log（high/门禁）

- 位置：`plugin/index.js:931` `appendFileSync(join(selftestDir,'boot.log'),...)`；`scripts/check.mjs` 明确禁止 host entry 直接 IO。
- 修：把 boot.log 写入移到 `lib/fsx.js`/`lib/launch.js` 的受控 logger，`index.js` 只编排；或把 boot.log 改走 `ctx.logger` 且不落盘。
- 回归：`node scripts/check.mjs` **15/15**。

### F2 · npm test 57 vs node --test 58（medium）

- 原因：`test/helpers.mjs` 被 `node --test` 当成一个测试文件。
- 修：把 helpers 移出默认发现路径（如 `test/support/helpers.mjs` 若仍被发现则放 `lib/test-helpers.js`），或让 `npm test` 与 `node --test` 使用同一 glob；补计数守卫。
- 回归：两条命令均 57 或均 58，且全绿；README/03 同步。

### F3 · DETAIL 方法/错误码 + 03 数字（medium）

- 补 6 个方法行：`health`、`roles.mirrorPreview`、`runs.resume`、`runs.stop`、`runs.messages`、`runs.events`。
- 补 `tc/lock-busy` 错误码。
- 03 测试/检查计数改为实际值，并说明 npm/node 计数口径。

### F4 · 演示数据证据漂移（low/medium）

- t61 声称恢复 `t_2898d486` + `r_mxnzek7id113d6`，当前 active 是 `t_781b032e` + `r_mxo0g6di62c58e`，旧 run 在 `selftest/archive/2026-12-15T010557310Z` 与 `...011601290Z`。
- 若验收清单按固定 ID 复核，需重新生成/恢复并保留；否则把审计文档改为“当前 active run”并说明归档路径。旧损坏 prompt 仅保留 archive，不要当 active 证据。

---

## 8. 结论

**仍需修改，不建议进入用户点击验收/t48。** M1/M2/M4 已关闭；先修 F1（check 15/15）、F2（测试计数一致）、F3（文档方法/错误码/03 数字），F4 同步演示数据证据；再复跑 `node --test`、`npm test`、`check.mjs`、42 JS、桥差集与 collab smoke，才可写「可进入用户点击验收 + t48 全量端到端」。
