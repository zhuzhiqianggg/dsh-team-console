# 18 · P1 收口验收报告（project 改名 / chat.scope / 记忆 / 审计）

> 任务：`t32`（qa）· 只读验收；**未修改 prototype/ 或 01–17 任何文件**（仅新增本报告）
> 对象：t31 的 8 条 P1 收口（00-overview / 17-ui-p1-checklist / 03 §2.12）
> 环境：DSH 0.3.0-rc.1；Node v24.14.0；headless Chrome 158.0.8127.37（CDP）；`node serve.mjs 8791`；1440×1200
> 时间：2026-12-15 00:12–00:22（Asia/Shanghai）
> 快照：`model.js` 00:42? / `host.js` 00:02 / `views-*` 00:02（实际 t31 快照）；18 JS `node --check` 通过。

---

## 0. 结论

**需修改**（3 个必须修项；6 条验收 ✓、2 条 ✗）。

- **M1（medium）导出仍含旧 run 字段**：迁移后/当前 `data.exportJSON()` 仍出现 `"workspaceKey"` 与 `"workspacePath"`（fixtures 的 Run 同时写新旧字段，导出原样序列化）。任务要求「导出为新结构」未满足；`workspace`/`workspaceHint` 已不出现，但旧 run 字段仍泄漏。
- **M2（medium）UI 仍展示旧字段名**：数据与设置页写「运行记录按 workspaceKey…」，团队详情写「冻结 workspaceKey、workspacePath…」，页面可见文本仍出现两个旧名；与「项目」统一文案冲突。
- **M3（low/medium）`ProjectFilter` 命名缺失**：源码/ DOM 均无 `ProjectFilter` 或 `project-filter`，筛选器仍是通用 `state-filter`；任务要求组件/变量命名 `ProjectFilter` 未落实。
- 其余通过：旧 localStorage 迁移（读旧 `workspace`/`workspaceHint` → 页面正常、`snapshot.project`）；「工作区」=0；`projectHint` 新建/导出；运行按项目分组且数字一致；群聊标题含 runId、旧频道文案 0；chat.scope 团队视图黄条/禁输入/数值 —/按 runId 分组并恢复；记忆 7/2/— 与抽屉；审计 205→UI 200/保留 205/不可改；回归 20-collab 47/47、22-builder 14/14、10-board 55/55、console 0。

---

## 1. 旧数据迁移与导出（item 1）— ✗

| 断言 | 结果 | 证据 |
|---|---|---|
| 旧 `workspace` + `workspaceHint` 数据可读 | ✓ | 构造旧 localStorage（`workspace`、`workspaceHint`、`workspaceKey`/`workspacePath`）→ reload：`snapshot.project`=`ws1_8d999df9876a`，页面显示团队/设置；`workspace` 兼容 getter 存在（17 清单允许） |
| 导出为 project 新结构 | ✗ | `data.exportJSON()`：`project` ✓、无 `"workspace"` ✓、无 `"workspaceHint"` ✓，但 **`"workspaceKey"` 与 `"workspacePath"` 仍存在**（Run） |
| 页面正常显示 | ✓ | 迁移后 body 含「示例 · 量化系统重构」、项目提示、当前项目 key |

根因：`fixtures.js` 的 `run()` 同时写 `workspaceKey/workspacePath` 与 `projectKey/projectRoot`，`exportJSON()` 直接序列化 snapshot；`normalizeSnapshot` 的 Run 虽返回新字段，但当前 fixture/seed 未剥离旧字段。修复：fixture/`createRun` 只写新字段；`exportJSON()` 白名单化（或迁移时删旧字段）；补导出断言。

---

## 2. 文案与 ProjectFilter（item 2）— ✗

| 断言 | 结果 | 证据 |
|---|---|---|
| 可见「工作区」=0 | ✓ | 7 个页面 body 合并 grep：0 |
| project 文案 | ✓ | 团队列表/详情/数据页「项目」；项目提示/当前项目/其他项目 |
| `ProjectFilter` 命名 | ✗ | 源码与 DOM：`ProjectFilter` 0、`project-filter`/`data-project-filter` 0；筛选器仍是 `#state-filter`（通用状态筛选） |
| 旧 run 字段名不可见 | ✗ | body 同时出现 `workspaceKey`、`workspacePath`：`views-data.js:106`「运行记录按 workspaceKey…」；`views-team.js:188-189`「冻结 workspaceKey、workspacePath…」 |

注：`views-teams.js:139/206`、`views-team.js:116` 还直接展示 `run.workspaceKey`/`run.workspacePath` 的值（值本身虽是 projectKey 同值，但字段来源仍是旧名），建议改用 `projectKey/projectRoot` 并在 fallback 注释中保留兼容读。

---

## 3. projectHint（item 3）— ✓

- 新建团队对话框「项目提示」写入 `D:\Projects\p1-project`；创建后 `team.defaults.projectHint` 正确，`workspaceHint` 不存在。
- 导出包含 `"projectHint"`，不包含 `"workspaceHint"`。
- 旧数据兼容读通过（§1）。

---

## 4. 运行按项目分组（item 4）— ✓

- 当前项目 `ws1_8d999df9876a`；示例团队 Run 在 `ws1_a5cfd8662175`（quant），团队卡 badge「其他项目 1 次运行」，与底层 1 条非当前项目 Run 一致。
- 运行页出现 `.project-run-group`：「项目 ws1_a5cfd8662175 · 其他项目 · D:\Projects\quant」，当前项目优先排序；组内 1 条 Run。
- 备注：组头/卡片显示的仍是 `run.workspaceKey`/`run.workspacePath`（见 M2），数值和分组逻辑正确。

---

## 5. 群聊标题 / 旧频道文案（item 5）— ✓

- `#/teams/t_5a1c0d21/chat` 标题：「示例 · 量化系统重构 · 群聊 · **r_01JQ8Z3K9V1**」。
- 全页「团队的一个频道」=0；旧文案已清除。
- 群聊范围切换按钮「本次运行 / 团队（只读）」存在（`data-action="chat.scope"`）。

---

## 6. chat.scope（item 6）— ✓

| 断言 | 结果 | 证据 |
|---|---|---|
| 团队视图黄条 | ✓ | 「团队级视图 · 跨项目只读 · 数值不合并 · 不可发消息 · 消息按 runId 分组」 |
| 输入禁用 | ✓ | textarea disabled、`#chat-command` disabled、发送按钮 disabled |
| 数值不合并 | ✓ | Token/成员/消息均 `—`（没有 232k 求和），成本 `—` |
| 消息按 runId 分组 | ✓ | `.chat-run-group` 1 组（含 runId + 项目根 + 条数） |
| 切回 run 恢复 | ✓ | 黄条消失、textarea enabled、标题恢复含 runId |

---

## 7. 成员记忆（item 7）— ✓

- 成员卡：arch「记忆 7 条」、reviewer「记忆 2 条」、qa「记忆 —」（`is-empty`，title「暂无该项目记忆」）。
- 点击 arch 记忆按钮 → 成员抽屉「记忆」区：「该成员在本项目有 7 条 accepted 记忆」。
- 0/无数据没有写成 0。

---

## 8. 审计 200 窗口 / 只追加（item 8）— ✓

- 注入 205 条 `Team.audit[]`（含 actor/sourceText/intent/diffHash/summary/projectKey）后设置页：
  - `.builder-audit-row` **200** 行（最近 200）；
  - 「更早条目已归档（只追加，不删除；当前显示最近 200 条）」可见；
  - host `team.audit.length` 仍 **205**（原型 localStorage 只追加；没有物理文件轮转/删除）；
  - 行内无 input/textarea/contenteditable，不可编辑；
  - 首行显示时间、`user`、摘要、diffHash、源文（「测试审计 204」）。
- 备注：任务写「旧文件轮转」；原型没有文件层，本轮验证的是「保留 205 + UI 窗口 200 + 只追加提示」；真实 Host 的 `audit` 文件轮转仍属 M2。

---

## 9. 回归与 console

- `20-collab.mjs`（t11+t12 47 条）：**47/47**。
- `22-builder.mjs`（t21 生成/访谈/创建 14 条）：**14/14**。
- `10-board.mjs`（t9 看板 55 条；B6.3 文案已从旧「其他工作区」改为「其他项目」期望）：**55/55**。
- t12 原 28、t21 原 48、t23 10 的原脚本未随交付目录提供；本轮以上述套件 + t31 记录抽检；E8/保留名由 t24/t25 记录。
- 全流程 console error 0、未捕获异常 0、Log.error 0；18 JS + `serve.mjs` `node --check` 通过。

---

## 10. 必须修项与建议

### M1 · 导出仍含 workspaceKey/workspacePath（medium）

- 位置：`fixtures.js` Run 同时写新旧字段；`host.data.exportJSON()` 序列化 snapshot。
- 修法：fixture/`createRun` 只写 `projectKey/projectRoot`；旧字段仅 `normalizeSnapshot` 读兼容；导出前删除旧字段（或白名单导出）；补迁移/导出断言。
- 回归：`exportJSON` 不出现 `"workspace"`/`"workspaceHint"`/`"workspaceKey"`/`"workspacePath"`，含 project/projectHint/projectKey/projectRoot。

### M2 · UI 仍显示旧 run 字段名（medium）

- 位置：`views-data.js:106`、`views-team.js:188-189`；`views-teams.js:139/206`、`views-team.js:116` 取值旧字段。
- 修法：用户可见文案改「projectKey/projectRoot」或「项目」；展示用 `run.projectKey || run.workspaceKey` 的兼容值但不要写旧字段名；补 grep 断言 `workspaceKey`/`workspacePath` 仅出现在兼容注释/迁移代码。
- 回归：7 个页面 body 不出现旧名。

### M3 · ProjectFilter 命名缺失（low/medium）

- 现状：无 `ProjectFilter`/`project-filter`；筛选器是通用 `#state-filter`（当前仅状态筛选）。
- 修法：抽出/命名 `ProjectFilter`（或 `data-project-filter`）并与状态筛选组合；若产品不单独做项目筛选，需把验收项改为「状态筛选 + 当前项目」并文档化，不能声称 `ProjectFilter` 存在。
- 回归：DOM/源码 grep `ProjectFilter` ≥1，切换项目后筛选结果变化。

### 兼容例外（非阻断，17 清单明确允许）

- `snapshot.workspace` getter、`host.setWorkspace` 别名、`workspaceHint` 兼容读按 17-ui-p1-checklist 「不在本清单」保留一版；若任务要求严格零，需在 M2 删除兼容层并更新迁移说明。

---

**最终结论：需修改。** 8 条中 6 条通过（3/4/5/6/7/8；item 1 的迁移读入本身通过，但导出旧字段未过）；M1（导出旧 run 字段）、M2（UI 旧字段名）、M3（ProjectFilter 命名）需修；修完重跑迁移/导出、7 页 grep、ProjectFilter、协作 47 与看板 55 即可。
