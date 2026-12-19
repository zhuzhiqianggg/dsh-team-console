# 23 · Host 侧证据审计（t58）

> 任务：`t58`（qa）· **只读审计，不改代码**；仅新增本报告
> 对象：`D:\Projects\_planning\team-console\plugin` + `$DSH_HOME/data/team-console`
> 环境：DSH 0.3.0-rc.1；Node v24.14.0（Windows）；插件包 `@local/dsh-team-console@0.8.2`
> 时间：2026-12-15 08:55–09:05（Asia/Shanghai）

---

## 0. 结论

**需修改**（3 个必须修项 + 1 个数据/文档风险；证据不齐，不建议此时让用户点验收）。

- **M1（blocker）**：`plugin/ui/collab.js` **语法错误**（`node --check` 失败，line 124 `})))`），违反「所有 JS node --check 通过」，协作页源码不可构建。
- **M2（high）**：启动成员的首轮 prompt 工具名被 `\t` 转义损坏：`lib/launch.js:549` 实际生成「调用 `<TAB>eam_task_list`」「`<TAB>eam_task_update`」；`$DSH_HOME` 的 `messages.jsonl` 已落盘这两条损坏 prompt。成员结果里自行纠回，但首轮指令是错的。
- **M3（medium）**：文档/测试入口已经漂移：README 写 `v0.6.4`、24 例；实际 package/index/client 均 `0.8.2`，`node --test` 55 例；`package.json` 的 `test` 脚本只列 7 个文件（`npm test` 只有 36 例，漏 t51/t53/t55）；DETAIL 错误码表只列 7 个，代码还有 `tc/role-in-use`、`tc/launch-failed`、`tc/no-live-parent`、`tc/audit-archive-failed` 等。
- 其余：桥白名单 no UI→Host 缺失；data layout/index/team/run/audit 主链自洽；无硬编码假 Token/假耗时；21 页面在插件 UI 均有对应。

---

## 1. 测试与静态检查

| 命令 | 结果 | 输出要点 |
|---|---|---|
| `cd plugin && node --test` | **55/55 pass，0 fail** | `tests 55 / pass 55 / fail 0`（任务写 54；当前多 t55 等，实际 55） |
| `node scripts/check.mjs` | **15/15 pass** | 15 条 PASS + `15 checks passed`，共 17 行输出 |
| 全 JS `node --check` | **39/40 pass，1 fail** | 40 个 `.js/.mjs`；失败：`ui/collab.js:124` `SyntaxError: missing ) after argument list` |
| `npm test` | 36/36 pass | 但 `package.json` 的 `test` 脚本只列 store/audit/recovery/roles/launch/project，漏 t51/t53/t55；与 `node --test` 55 例不一致 |

`ui/collab.js:124` 形状：`}))) : null,`（多一个 `)`），修复后应重跑全 JS `node --check`。

---

## 2. 桥白名单一致性（`index.js` `/team-console/api` vs `plugin/ui/*.js`）

Host `switch` 实际 method 34 个；UI 通过 `callHost(...)` / `call(...)` 共用 30 个。程序化差集：

### 2.1 UI 调用了但 Host 没有（缺陷）— **0 条**

| 方法 | 结论 |
|---|---|
| — | 无缺失 |

### 2.2 Host 有但 UI 未调用（正常）

| 方法 | 说明 |
|---|---|
| `health` | 健康探针，UI 未用 |
| `roles.mirrorPreview` | 镜像预览，面板未用 |
| `runs.get` | UI 走 `runs.list` + `console.snapshot`，未单取 |
| `teams.list` | UI 走 `console.snapshot` / `teams.get` |

### 2.3 共同使用（30）

`console.snapshot, teams.get/create/update/archive/remove, members.upsert/remove, audit.read, roles.list/get/create/update/delete/duplicate/bind, data.export/import/clearSample, projects.list, runs.list/launch/approve/pause/resume/stop/messages/events/sendMessage, builder.apply`。

---

## 3. 数据完整性（`$DSH_HOME/data/team-console`）

根：`C:\Users\Administrator\.dsh\data\team-console`。

| 对象 | 事实 | 判定 |
|---|---|---|
| `layout.json` | `layoutVersion=2`、`schemaVersion=2`；`producer="team-console/0.2.0"` | layoutVersion ✓；producer 是旧版本，见 M4 风险 |
| `index.json` | `revision=18`，`teams[]` 1 条（t_2898d486） | 索引条数=teams 目录 1 ✓；`revision` 是索引写序列（CAS），不是目录数，不能当计数 |
| `teams/t_2898d486/team.json` | schemaVersion 2、revision 1、2 成员、`auditSummary.count=1/lastId=a_mxnzek605a5e55` | ✓ |
| `audit.jsonl` | 1 行，id 与 `auditSummary.lastId` 一致；超窗轮转代码为 append + `audit.1.jsonl` | ✓（单条只能验证一致；只追加由实现保证） |
| `runs/selftest/index.json` | revision 5，1 条 run `r_mxnzek7id113d6`，state `stopped` | ✓ |
| `run.json` | revision 5、state `stopped`、2 成员 status `stopped`、pausedAt/stoppedAt | 与 index 的 state/revision 一致 ✓ |
| `events.jsonl` | 9 条：`run.staged → member.started×2 → run.running → member.result×2 → run.paused → run.resumed → run.stopped` | 状态链合法 ✓ |
| `messages.jsonl` | 4 条；2 条 prompt、2 条 result；`sessionId` 与 run.members 两个 sessionId 全部匹配 | 身份匹配 ✓；**prompt 工具名损坏 ✗**（M2） |
| `roles/` | 8 个 role JSON + index，index counts 8/8 synced | ✓ |
| `members/` | 34 个历史成员目录（未在索引中逐条引用） | 测试/自检遗留，建议确认是否清理；不影响本次读 |

**M2 证据**：`messages.jsonl` 两条 prompt 含原始文本：
```text
... **先调用 \team_task_list** 读取任务列表，再用 \team_task_update 认领属于你的任务 ...
```
源 `lib/launch.js:549` 同样有字面 TAB（`\t` 转义吃掉了 `t`）。结果消息里成员自己纠成 `team_task_list`，但初始 prompt 是错的。

---

## 4. 无造假检查

| 检查 | 结果 |
|---|---|
| `Math.random()` | 只有 `lib/fsx.js:27` 用于临时文件名 nonce；**不是假数据** |
| 硬编码 `232k`/`232000`/假 Token | 插件代码 **0 处**；看板 Token 由 run.json / Host 数据计算，无输入时显示 — |
| 写死时间/耗时 | `lib/launch.js:14` 只有「实测签名 2026-12-14」注释；事件时间来自真实 selftest 运行；无写死展示时间 |
| 示例/演示数据 | `runSelfTest` 会在真实 store 建 `M2-d 演示组 …`（`ext.selfTest/demo`），当前 data 里确有 `t_2898d486`；**属自检数据，不是假消息**，但交付前应清掉或让用户确认 |
| 空态文案 | UI 明确「Host 返回 0 条；不会显示示例消息/事件」，没有伪造占位数据 |

结论：**没有发现硬编码假 Token / 假耗时**；唯一的「演示团队」是 selftest 真实写入，需作为风险项处理。

---

## 5. 文档一致性（抽查）

| # | 位置 | 文档 | 实际 | 判定 |
|---|---|---|---|---|
| 1 | `README.md:3` | `v0.6.4` | `package.json` / `index.js` / `client.js` 均 `0.8.2` | ✗ 版本过期 |
| 2 | `README.md:14` | 「`npm test` 共 24 例」 | `node --test` 55；`npm test` 36（脚本漏 t51/t53/t55） | ✗ 测试口径过期 |
| 3 | `README.md:6-7` Host 方法清单 | 只列 console/teams/members/audit | 实有 roles/data/projects/runs/builder 等 | ✗ 方法表缺项 |
| 4 | `docs/DETAIL.md:70-71` 错误码表 | 只列 7 个核心码 | 代码还有 `tc/role-in-use`、`tc/launch-failed`、`tc/no-live-parent`、`tc/audit-archive-failed`、`tc/role-read-only`、`tc/tool-not-allowed` 等 | ✗ 错误码不全 |
| 5 | `03-prototype-notes.md:2208` 修订记录 | 0.8.2 / 测试 54/54 | 实际 55/55 | ✗ 计数过期（+1 新测试） |
| 6 | `layout.json` / `owner.json` producer | layout `team-console/0.2.0`、owner `0.8.1` | package `0.8.2` | ⚠ 数据层版本陈旧（见 M4） |

### 21-ui-review 页面 → 插件 UI 对照

| 21 页面组 | 插件 UI | 结论 |
|---|---|---|
| 团队列表 | `ui/teams.js TeamList` | ✓ |
| 概览 / 成员 | `Overview` / `Members` | ✓ |
| 运行看板 | `ui/board.js Board` + `ui/dag.js` | ✓ |
| 沟通流 | `ui/collab.js MessageList`（源码当前语法错误 M1） | 页面存在，代码不可 load |
| 任务时间线 | `ui/collab.js Timeline` | 同上 |
| 群聊 | `ui/collab.js Chat` | 同上 |
| 一句话建团队 | `ui/panel.js` builder modal + `builder.apply` | ✓ |
| 全局打磨（空态/键盘/主题） | panel/teams/board 通用件 | 基本有；21 的 P0 未逐条验收，见风险清单 |

---

## 6. 交付前用户确认清单（5–8 条）

| # | 用户要确认什么 | 页面 / 按钮 |
|---|---|---|
| 1 | 安装/链接插件到 profile（`install_bundle` target `link:D:\Projects\_planning\team-console\plugin`） | Plugins 页 → 安装/链接 |
| 2 | 首次启用后侧栏出现「团队控制台」，Host dataDir 创建/读取正常 | 左侧栏图标 / 面板首屏 |
| 3 | 项目筛选与「切换项目」只影响展示/当前项目，不改团队定义 | 团队列表 `#project-filter` / 数据页「当前项目」切换 |
| 4 | 新建团队 / 一句话建团队会写真实 store；草案不落库、确认才写 | 团队列表「新建团队」「用一句话建团队」→ 确认创建 |
| 5 | 成员/角色编辑会写真实 store；角色镜像只读、编辑会复制副本 | 团队详情 → 成员 / 设置；角色库 |
| 6 | 拉起/批准/暂停/停止会创建真实子代理会话（模拟之外的高风险动作） | 运行向导「创建运行」→ 运行页「批准并启动」/「暂停」「结束」 |
| 7 | 数据导出/导入（overwrite）与清空示例会覆盖/删除真实数据 | 数据与设置 → 导出/导入/清空示例 |
| 8 | 归档→清理归档、删除角色等不可恢复动作 | 团队设置「归档」→「清理归档」；角色「删除」 |

---

## 7. 必须修项 / 风险

### M1 · `ui/collab.js` 语法错误（blocker）

- 位置：`plugin/ui/collab.js:124`，`}))) : null,` 多一个右括号；`node --check` 失败。
- 影响：全 JS 静态检查不通过；若 client 由 ui 源装配，协作四页（沟通/时间线/群聊/成员卡）无法构建/加载。
- 修：修正括号，重跑 `node --check` 40/40；补一条 client assembly smoke。

### M2 · 首轮 prompt 工具名被 `\t` 破坏（high）

- 位置：`lib/launch.js:549`（字面 TAB；本应是 `team_task_list` / `team_task_update`）。
- 数据：`$DSH_HOME/data/team-console/runs/selftest/r_mxnzek7id113d6/messages.jsonl` 两条 prompt 已落损坏文本。
- 影响：新成员首轮拿到错误工具名；本次 selftest 成员自己纠回，但不可依赖。
- 修：去掉 `\t`（用普通字符串/模板字面量安全拼接）；修复后重跑 selftest，清掉/重建含损坏 prompt 的 messages（或保留审计但 UI 不应展示为正常指令）。

### M3 · 文档/测试入口漂移（medium）

- README `v0.6.4`/24 例、Host 方法表缺 roles/data/runs；DETAIL 错误码表不全；03 仍写 54 测试；`package.json` test 脚本漏 t51/t53/t55（`npm test` 36 vs `node --test` 55）。
- 修：README/DETAIL/03 同步 0.8.2、55 测试、完整方法/错误码；`package.json` test 改为覆盖全部 9 个 `*.test.mjs`（或 `node --test`），避免 CI 漏测。

### M4 · 数据层 producer 版本陈旧（low/medium，非阻断但需记录）

- `layout.json producer=team-console/0.2.0`、`owner.json producer=team-console/0.8.1`，当前包 0.8.2。
- 影响：排障时误判 writer 版本；布局/锁文件是历史创建的，不会自动改写 producer。
- 修：启动时把 producer 更新到当前版本（或文档说明 producer 是创建版本）；用户验收前确认 dataDir 只含自检/演示数据，是否清理由用户决定。

---

## 8. 证据文件

- 测试输出：`..\test-output.txt`（55/55）、`..\check-output.txt`（15/15）、`..\npm-test-output.txt`（36/36）。
- 桥差集：`plugin/bridge-audit.mjs` 输出（Host 34 / UI 30 / uiMissingHost [] / hostUnused 4）。
- 数据：`$DSH_HOME/data/team-console/{layout,index,owner}.json`、`teams/t_2898d486/{team.json,audit.jsonl}`、`runs/selftest/r_mxnzek7id113d6/{run.json,messages.jsonl,events.jsonl}`。

---

**最终结论：需修改。** 先修 M1（语法）与 M2（prompt 工具名），并同步 M3 文档/测试入口；M4 记录数据版本风险。修复后复跑 `node --test`、all-JS `node --check`、selftest messages 与文档抽查，再让用户点验收。
