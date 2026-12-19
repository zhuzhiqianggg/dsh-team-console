# 25 · Host 审计 F1–F4 最终复核（t64）

> 任务：`t64`（qa）· **只读复核，不改代码**；仅新增本报告
> 对象：t63 对 `24-host-recheck.md` F1–F4 的修复（`@local/dsh-team-console@0.8.5`）
> 环境：DSH 0.3.0-rc.1；Node v24.14.0（Windows）
> 时间：2026-12-15 09:26–09:32（Asia/Shanghai）

---

## 0. 结论

**通过。**

F1（check 门禁）、F2（测试计数）、F3（DETAIL 方法/错误码）、F4（演示数据引用）均已闭合；M1 语法、M2 prompt 转义、M4 producer 语义维持通过。未发现新的必须修项。

**可进入用户点击验收 + t48 全量端到端。**

> 说明：任务基线写「42/42 node --check」；t61/t63 新增 `lib/selftest-log.js` 与 `test-support/helpers.mjs`，当前实际为 **44/44 全过**（数量增加，失败 0），不是失败。

---

## 1. F1：check 15/15 + index 无直接写盘 — ✓

| 检查 | 结果 |
|---|---|
| `node scripts/check.mjs` | **15 checks passed**，exit 0（17 行输出） |
| `index.js` 写盘 grep | `appendFileSync`/`writeFileSync`/`mkdirSync`/`openSync`/`createWriteStream` = **0**；仅 `readFileSync`（读 marker）与动态 `rm`（selftest 清理，走 lib） |
| boot 日志归属 | `lib/selftest-log.js`（`appendBootLog`），index 只调用 |
| check 的 host entry 不变量 | PASS |

t63 的说明准确：旧审计行号 `index.js:931` 对应已移走的 boot 日志实现；当前入口无直接写盘。

---

## 2. F2：node --test / npm test 数量一致 — ✓

| 命令 | tests | pass | fail |
|---|---:|---:|---:|
| `node --test` | **57** | 57 | 0 |
| `npm test`（10 个显式 test 文件） | **57** | 57 | 0 |

- `test-support/helpers.mjs` 已移出 Node 默认发现路径；`test/helpers.mjs` 不存在。
- README：57 例 / check 15 项；DETAIL：57/57；03 §27：57/57、15/15，均与实际一致。
- 10 个测试文件：store/audit/recovery/roles/launch/project/t51/t53/t55/t61。

---

## 3. F3：DETAIL 方法表/错误码覆盖 — ✓

- Host `switch` 实际 **34 个 method**；DETAIL 缺项 **0**（grep 对照：`health`、`roles.mirrorPreview`、`runs.resume`、`runs.stop`、`runs.messages`、`runs.events` 已补）。
- 代码 `tc/*` 错误码 **23 个**；DETAIL 缺项 **0**，含 `tc/lock-busy`。
- 桥与 UI：Host 34 / UI 30；**UI→Host 缺失 0**（Host 未用 `health/roles.mirrorPreview/runs.get/teams.list` 属正常）。

---

## 4. F4：演示数据引用 — ✓

| 检查 | 结果 |
|---|---|
| 当前 active team | `t_781b032e`「M2-d 演示组 01:16:10」存在 |
| 当前 active run | `r_mxo0g6di62c58e` 存在（runs/selftest） |
| 03 当前章节 | §26/§27 指向 `t_781b032e` + `r_mxo0g6di62c58e` |
| 旧 ID | `t_2898d486` / `r_mxnzek7id113d6` 仅出现在 §24，标题「已归档，仅作历史证据」，正文标注被 §26 取代；实际位于 `selftest/archive/2026-12-15T011601290Z/` |
| README/DETAIL | 无旧演示 ID 的当前引用 |

当前 active run 的 `messages.jsonl` 2 条 prompt 均含完整 `team_task_list` / `team_task_update`，无 TAB、`\team_`、被吃 t 的 `eam_task_`；旧损坏 prompt 只在 archive。

---

## 5. 回归

| 检查 | 结果 |
|---|---|
| 全量 JS `node --check` | **44/44 pass，0 fail**（27 .js + 17 .mjs，含 t63 新增 2 个支撑文件） |
| `node --test` | 57/57 pass |
| `npm test` | 57/57 pass |
| `check.mjs` | 15/15 pass |
| 桥差集 | UI→Host 缺失 0 |
| collab fake-React | **4/4**：MemberCards / MessageList / Timeline / Chat 均渲染为 `div`，无异常 |
| 真实 DSH 点击/console | 本轮无 CUA（按任务说明），仍需用户在 t48 端到端点验 |

---

## 6. 证据与卫生

- 命令输出：`..\t64-node-test.txt`（57/57）、`..\t64-npm-test.txt`（57/57）、`..\t64-check.txt`（15/15）。
- 全 JS：44 个 `.js/.mjs` `node --check` 全过。
- 桥：`plugin/bridge-audit.mjs`（Host 34 / UI 30 / uiMissingHost []）。
- collab：fake-React vm smoke（4 视图）。
- 只读复核；未修改 `plugin/` 或 `03`；仅新增本报告。
- 保留的旧损坏 prompt 只在 `selftest/archive/`，不属于 active 演示数据；用户验收应看当前 `t_781b032e` / `r_mxo0g6di62c58e`。

---

**最终结论：通过。可进入用户点击验收 + t48 全量端到端。**
