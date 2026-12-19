# 07 · 运行看板验收报告（DAG / 指标 / 暂停归档 / 暗色 / 响应式）

> 任务：`t9`（qa）· 只读验收；**未修改 prototype/ 或 01–06 任何文件**（仅新增本报告）
> 验收对象：`D:\Projects\_planning\team-console\prototype\` 的「运行看板」（t8 交付；`#/teams/:id/board`）
> 环境：DSH 0.3.0-rc.1；Node v24.14.0；headless Chrome 158.0.8127.37（CDP）；`node serve.mjs 8791`；视口 1280/900/600×1000
> 时间：2026-12-14 21:28–21:40（Asia/Shanghai）
> 测试快照：`views-board.js` sha256 前 12 位 `B9E8B1E4AF00`、`dag.js` `E7C98A8A24AC`、`metrics.js` `553B0123F0A3`（验收期间三文件未变；首尾哈希一致）。

---

## 0. 结论

**需修改**（3 个必须修项；8 项验收中 6 项 ✓、2 项 ✗）。

- **M1（high）DAG 拖拽平移不可持续**：拖拽过程中滚动位置会变（实测 scrollLeft 120 → 260），但鼠标松开触发 viewport 的 click → `app.render()`，滚动位置被重置为 0，用户看到「拖完弹回」。
- **M2（high）<900px 列表行点击无详情**：点击并行层列表行只设置了 `boardSelectedTaskId`，但抽屉只在图模式分支渲染，列表模式没有任何详情面板；规格 §3.7 要求列表节点可点。
- **M3（medium）DAG 依赖连线对比度不足**：暗色 2.30:1、浅色 2.01:1，低于非文本图形 3:1；且暗色 `--dag-edge:#4a586e` 比规格 §3.6 下限 `#6E7681`（对 `#0D1117` 为 4.12:1）更暗。
- 其余 6 项验收通过：4 指标卡数值与内部数据一致、条带 10 格/6 态、DAG 10 节点/12 边/5 层、暂停/恢复/归档、2s 自动刷新、1280/900/600 无横向溢出、示例清空不影响 8 个角色。
- 55 条 CDP 断言：**51 通过 / 4 失败**（失败即 B3.13、B7.2、B7.4、B8.4）。对照 06 的 6 项能力：全部有实现（跨工作区 / 任务进度 / 活跃成员 / Token / 条带 / DAG）；另有 8 条非阻断规格缺口见 §5。
- **协调提示**：验收期间 `ui` 正在实现 t11（协作流），`views-collab.js` 当时有语法错误（`Unexpected token ')'`，非看板文件）。看板快照自身 console 0；该错误导致当前整页出现 1 个未捕获异常，t11 完成后需复跑整页 console 断言（见 §7）。

---

## 1. 方法与环境

### 1.1 方法

- 只读：`node serve.mjs 8791` 起静态服务；headless Chrome + CDP 真实 DOM 点击、输入、滚轮、拖拽、Esc、键盘 Enter、`Emulation.setDeviceMetricsOverride` 切 1280/900/600。
- 指标不调用被验收的 `metrics.js` 做「自证」：先在页面内从 `run.tasks[] / run.members[]` 按 06 §2 公式独立计算期望值，再与 DOM 文本逐项比对。
- 任务状态/DAG 也从原始 `run.tasks[].status + dependencies` 独立推导 6 态与层深，再与 DOM 的 `data-node-state`、x 坐标、边数对照。
- 截图：`Page.captureScreenshot`（1280 暗/浅、900/600、抽屉）；本轮共 9 张，关键图在 §6。

### 1.2 测试数据（示例 Run `r_01JQ8Z3K9V1`）

- 10 个任务：T1/T2/T3 done、T4 running、T5 pending、T6/T7/T10 blocked、T8 failed、T9 cancelled。
- 12 条 dependsOn 边（6 satisfied / 6 blocking），5 个拓扑层。
- 3 名成员：arch（activity=running，Token 四桶完整）、reviewer（inactive，四桶完整）、qa（unknown，无 tokens）。
- 期望指标：进度 3/10=30%；活跃 1/3；Token input=204k、output=28k、合计 232k、2/3 覆盖；缓存命中 114k/(114k+80k)=59%。

---

## 2. 逐项验收（任务 8 条）

### 1) 统计卡四个指标存在且数值与内部数据一致；无来源显示 N/A/模拟 — ✓

| 断言 | 结果 | 证据（DOM / 独立计算） |
|---|---|---|
| B1.1 四个指标卡 | ✓ | 任务进度 / 活跃成员 / Token / 缓存命中率（4 个 `.board-stat`） |
| B1.2 进度环 | ✓ | DOM `3 / 10`、`30%`；独立计算 raw `[done 3, total 10, pct 30]`；附「失败 1 · 取消 1」 |
| B1.3 活跃成员 | ✓ | DOM `1 / 3` +「1 未知」badge；raw `[running 1, members 3, unknown 1]` |
| B1.4 Token 四桶 | ✓ | DOM `≥ 232k`，输入 204k / 输出 28k / 未缓存 80k；raw total=232000、input=204000、output=28000、uncached=80000、covered=2/3；badge「模拟」「2/3」 |
| B1.5 缓存命中率 | ✓ | DOM `59%`、cacheRead 114k、cacheWrite 10k、badge「derived」；独立公式 114000/(114000+80000)=0.5876→59% |
| B1.6 来源标记 | ✓ | 模拟 Token 标「模拟」、缓存标「derived」、未知成员标「1 未知」；无不可追溯数字 |
| B6.1/6.2 无任务 Run | ✓ | 待审批 Run：进度环 `—`（不画 0%）、tasks=0、无 SVG；Token/缓存均 `—` +「宿主未提供 / 缺少 cacheRead」原因 |
| 纯函数边界 | ✓ | `total=0 → pct=null`；全员 unknown → `running=null, available=false`；deleted tombstone 不计入节点（1 live / 1 deleted） |

### 2) 任务状态条带格数 = 任务数，颜色/状态一致，悬停信息正确 — ✓

| 断言 | 结果 | 证据 |
|---|---|---|
| B2.1 格数 | ✓ | 10 格 / 10 任务 |
| B2.2 状态类 | ✓ | 每格 `state-*` 与独立派生一致：T1/T2/T3 done、T4 running、T5 pending、T6/T7/T10 blocked、T8 failed、T9 cancelled |
| B2.3 悬停信息 | ✓ | T6 title：`T6 · 原型交互评审：看板与成员编辑（派生状态：等待依赖；等待 T5）` |
| B2.4 图例计数 | ✓ | 执行中 1 / 等待依赖 3 / 待派发 1 / 失败 1 / 已取消 1 / 已完成 3，逐项等于派生计数 |
| B2.5 颜色可区分 | ✓ | 6 种 `border-left-color` 非透明且互不相同：done/running/pending/blocked/failed/cancelled |

### 3) 任务依赖图 — ✗（平移与窄屏详情不通过；其余通过）

| 断言 | 结果 | 证据 |
|---|---|---|
| B3.1 节点/边数 | ✓ | 10 节点 / 12 边 = 任务数 / dependsOn 关系数 |
| B3.2 状态配色 | ✓ | 节点 `data-node-state` 与 6 态派生一致（3 done、1 running、3 blocked、1 pending、1 failed、1 cancelled） |
| B3.3/3.4 分层 | ✓ | x 层坐标 `[24,344,664,984,1304]`，层距 320；所有依赖 `from.x < to.x`；5 层 |
| B3.5 节点颜色 | ✓ | 6 态均渲染对应色（条带/图例/节点一致） |
| B3.6 边 | ✓ | 全部带 `marker-end=#dag-arrow-*`；blocking 6 / satisfied 6 |
| B3.8/3.9 抽屉 | ✓ | 点 T4 出抽屉：标题、执行中、负责人 arch、依赖 T3、被依赖 T7/T9、任务 Token N/A、质量闸 N/A；Esc 关闭 |
| B3.10 缩放按钮 | ✓ | 100%→110%，SVG width 1568→1725 |
| B3.11 Ctrl+滚轮 | ✓ | 110%→120% |
| B3.12 适应 | ✓ | 适应后 60% |
| **B3.13 拖拽平移** | **✗** | 拖拽中 scrollLeft 120→260（`panning=true`），mouseup 后 **0**；scrollWidth 2360 / clientWidth 1104。viewport click 处理器在拖拽结束时 `app.render()` 重置滚动 |
| **B8.4 窄屏列表行详情** | **✗** | ≤900px 列表 10 行渲染正常，但点击行后 `drawer=false`；抽屉只在图模式分支创建 |
| B3.7 图模式 | ✓ | 1280px `data-dag-mode=graph` |
| 键盘/折叠/空点 | ✓ | 节点 tabindex=0，Enter 打开抽屉；空白点击关闭；收起 DAG 显示「10 项任务 · 3 完成 · 3 等待依赖 · 1 执行中 · 1 失败 · 1 取消」 |
| 环检测 | ✓（纯函数） | 合成 A↔B：`{ok:false, hasCycle:true, cycleIds:[A,B]}`；不尝试修复 |

### 4) 暂停 → 任务不推进、按钮变恢复；恢复继续；归档仍可看历史 — ✓

| 断言 | 结果 | 证据 |
|---|---|---|
| B4.1 暂停控件 | ✓ | 按钮变「恢复团队（模拟）」；自动刷新 checkbox disabled；「推进一步」disabled |
| B4.2 任务保留 | ✓ | 暂停前后任务 `[id,status,attempt]` 完全一致；pausedAt 非空；epoch 0→1；条带 `.task-cell.is-held` 1 个 |
| B4.3 成员 | ✓ | 暂停后 3/3 成员 activity=inactive |
| B4.4 不推进 | ✓ | 暂停态「推进一步」禁用 |
| B4.5 恢复 | ✓ | running、epoch 2；任务仍完全一致（不重排、不重跑） |
| B4.6 只唤醒有未收尾任务者 | ✓ | m_1a2b3c4d（T4 归属）running，其余 inactive |
| B4.7 恢复后继续 | ✓ | 手动推进 done 3→4 |
| B4.8 归档只读 | ✓ | 团队 archived；板仍 10 节点/10 任务；控件显示「团队已归档 · 只读」+「恢复为启用」，无暂停/归档 |
| B4.9 恢复归档 | ✓ | 恢复为 active |

### 5) 自动刷新开关生效，模拟推进时 DAG/进度环/条带同步更新 — ✓

| 断言 | 结果 | 证据 |
|---|---|---|
| B5.1 开关 | ✓ | 勾选后 2s 内 done 4→5、进度环 40%→50%，checkbox 保持 checked |
| B5.2 同步 | ✓ | 条带 class 从 T5 pending 变 T5 done；DAG 节点 class 随任务状态更新 |
| B5.3 关闭 | ✓ | 取消勾选后 2.6s 内 done 保持 5/5，不再自动推进 |

### 6) 暗色对比度可读；浅色正常 — ✗（文字/节点 ✓，依赖连线 ✗）

| 断言 | 结果 | 证据（WCAG 比值） |
|---|---|---|
| B7.1 暗色文字 | ✓ | body 15.58、指标 14.10、节点标题 9.56、条带 9.85 |
| **B7.2 暗色连线** | **✗** | 2.30（`rgb(74,88,110)` on 面板 `#1a1f26`）；低于 3:1，也低于规格下限 `#6E7681`（对 `#0D1117` 为 4.12） |
| B7.3 浅色文字 | ✓ | body 15.63、指标 16.90、节点标题 13.80、条带 8.72 |
| **B7.4 浅色连线** | **✗** | 2.01（`#aeb8c6` on `#fff`），低于 3:1 |
| 状态色 | ✓ | 6 态文字标签齐全，节点色/条带色/图例一致；文字不依赖颜色单独表达 |

### 7) 响应式 1280 / 900 / 600 无溢出、无遮挡 — ✓

| 断言 | 结果 | 证据 |
|---|---|---|
| B8.1 1280 | ✓ | doc scrollWidth=clientWidth=1280；graph 模式；指标 4 列 |
| B8.2 900 | ✓ | doc=900；`dag-list` 10 行，无 SVG；指标 2 列；overflow=0 |
| B8.3 600 | ✓ | doc=600；列表单列；指标 1 列（`572px`）；overflow=0；条带内部横向滚动 |
| 视觉 | ✓ | 全页截图确认无重叠/遮挡；≤900 抽屉本应为静态 sheet（当前因 M2 未渲染） |

### 8) 无 console error / 未捕获异常；示例可清空且不影响角色库 — ✓（看板快照）

| 断言 | 结果 | 证据 |
|---|---|---|
| B10.1 看板快照 | ✓ | 55 条断言期间 console error 0、exception 0、Log error 0 |
| B9.1 清空模拟数据 | ✓ | tasks=0、节点=0、进度 `—`；Token/缓存 `—`，无假数 |
| B9.2 无来源 | ✓ | Token「宿主未提供 Token 四桶」、缓存「缺少 cacheRead」 |
| B9.3 横幅 | ✓ | 清空后模拟横幅消失，显示「任务板未接入」 |
| B9.4 清空示例 | ✓ | sampleTeams=0；**真实角色库仍 8 个**；runs 0、teams 0 |
| B9.5 删除后看板 | ✓ | 团队不存在空态，不伪造数据 |

> 注：当前集成快照（t11 进行中）`views-collab.js` 有语法错误，整页会记录 1 个未捕获异常；看板三文件与该异常无关，详见 §7。

---

## 3. 必须修项

### M1 · DAG 拖拽平移在 mouseup 后被重置（high）

- **复现**：1280×1000，`#/teams/t_5a1c0d21/board`，缩放 150%，在 DAG 空白处按下并拖动 260px：
  - 拖动过程中 `viewport.scrollLeft` 从 0→120→260，`panning=true`；
  - mouseup 后 `scrollLeft=0`，画面回到起点。
- **根因**：`views-board.js:817-830` 的 pointerdown/move 正确设置 `scrollLeft`；但 `views-board.js:831-835` 的 `click` 处理器对任何非节点点击都执行 `app.render()`，拖拽结束产生的 click 重新渲染 viewport，滚动位置归零（同时会清空选中任务）。
- **修法（任一）**：
  1. 记录 drag 距离（如 >4px），在 click 处理器里检测到「刚拖拽」时直接 return（preventDefault/stopPropagation），不渲染；
  2. 或在 `endDrag` 保存 `scrollLeft/scrollTop` 并在 render 后恢复；仅在无拖拽时清空选中。
- **回归**：拖动后 scrollLeft 保持；无拖拽的空白点击仍关闭抽屉。

### M2 · <900px 列表行点击不显示详情（high）

- **复现**：600/900 宽，`dag-list` 有 10 行；点击任一行，`boardSelectedTaskId` 被设置，但 DOM 无 `.dag-drawer`，页面无任何详情变化。
- **根因**：`views-board.js:802-807` 列表分支只追加 `buildTaskList`；`buildDrawer` 仅在 `else` 图分支 `views-board.js:851-853` 创建。CSS 已为 ≤900px 把 `.dag-drawer` 改为静态 sheet（`app.css:1311`），说明列表态本应展示。
- **修法**：在列表分支也 `const drawer = buildDrawer(app, ctx); if (drawer) wrap.appendChild(drawer)`（或全屏 sheet）；`row` 点击已设置选中，只需渲染。
- **回归**：600/900 点列表行出现详情（含标题/负责人/依赖/N/A）；Esc 关闭；再次点击收起。

### M3 · DAG 依赖连线对比度不足（medium）

- **证据**：暗色 satisfied 边 `#4a586e` 对面板 `#1a1f26` = **2.30:1**；浅色 `#aeb8c6` 对 `#fff` = **2.01:1**；均低于非文本图形 3:1。06 §3.6 明确「暗色下已满足的灰不要低于 `#6E7681`」（该色对 `#0D1117` 为 4.12:1）。
- **根因**：`app.css:106` `--dag-edge:#4a586e`（暗）、`app.css:58` `--dag-edge:#aeb8c6`（浅）。
- **修法**：暗色把 `--dag-edge` 提到不低于 `#6E7681`（建议 `#6E7681`–`#8B949E`，保持与 blocked 琥珀区分）；浅色至少 3:1（如 `#6E7781`/`#57606A`）。不要靠加粗代替对比度。
- **回归**：两种主题用同一对比度脚本 ≥3:1；6 态节点色与边色仍可区分。

---

## 4. 对照 06 的 6 项能力

| # | 能力（06 §7 / 截图） | 实现 | 证据 |
|---|---|---|---|
| 1 | 跨工作区 | ✓ 有（看板显示其他 workspace Run 并标「其他工作区」；列表卡片「其他工作区 1 条运行」） | B6.3；无跨 Run/跨工作区相加 |
| 2 | 任务进度 | ✓ | 环 30%、3/10、失败/取消计数；条带图例 |
| 3 | 活跃成员 | ✓ | 1/3 + 1 未知；成员表 activity / 任务结果态 / 负责任务 / Token |
| 4 | 实时 Token | ✓ | 四桶 204k/28k/80k/合计 232k；2/3 + 模拟 badge |
| 5 | 任务状态条带 | ✓ | 10 格、6 态、图例计数、悬停 title |
| 6 | 任务依赖 DAG | ✓（交互有 M1/M2 缺陷） | 10 节点/12 边/5 层、状态色、抽屉、缩放/适应/收起、窄屏列表 |

> 与 06 §5.2「Run 详情只展示当前 workspaceKey 的 Run」字面不一致：看板允许查看其他工作区 Run，但明确标「其他工作区（只读）」且指标只按单 Run 计算，不聚合。建议在 02/06 回写中把看板定义为「跨工作区只读查看」，否则评审会按字面判违规。

---

## 5. 06 规格遗漏 / 非阻断建议

| # | 缺口 | 规格 | 现状 | 建议 |
|---|---|---|---|---|
| S1 | 成员抽屉 | §3.5 / §7#3 点击成员打开抽屉（会话/模型/工具/用量） | 成员表行不可点（`buildMembers` 无 onClick），只能看表内 Token | 补成员行点击 → 成员抽屉 |
| S2 | 悬停依赖链高亮 | §3.5 hover 高亮祖先/后代，其余 0.35，500ms 浮层 | 只有原生 `<title>`；无链高亮 | 加 hover 计算与样式 |
| S3 | advisory 虚线边 | §3.3 评审/返工关联，默认开 | `DAG.edgesOf` 只输出 dependsOn；无虚线/开关 | 视需求补；至少标注未实现 |
| S4 | 暂停/完成态 30s 刷新或手动刷新 | §2.3 | 只有 running 的 2s 自动；暂停/结束后 checkbox 禁用，无手动刷新 | 加 30s 轮询/刷新按钮 |
| S5 | 抽屉 480px | §3.5 480px | `app.css:1256` 420px | 改成 480 或更新规格 |
| S6 | 进度卡三计数 | §7#2 进行中/等待依赖/已交付 | 卡内只有「失败/取消」；三计数在条带图例 | 卡内补三计数或说明 |
| S7 | 耗时/上下文/重试 | §2.1 M5–M7 | 未展示 timing/context/retry | 成员抽屉或指标扩展（可后续） |
| S8 | 队长卡精简版 | §7 | 未实现 | 团队页头一行摘要 |
| S9 | `pausing/resuming` 中间态 | §4.1 | model 已有状态与 meta，但 UI/host 直接 paused | 若保留状态机需补中间态；否则文档说明 |
| S10 | 节点色 hex | §3.4 | 实现色（done #3ddc97 等）与规格 hex 不同但可区分 | 更新规格或对齐色板 |

> 这些不影响本次 8 条验收中已通过的部分；S1/S4 与「监控面板完整性」关系较大，建议排入下一轮。

---

## 6. 证据与截图

- 1280 暗色：`30-board-dark-1280.png`；1280 浅色：`31-board-light-1280.png`
- DAG 暗色：`37-dag-dark-view.png`；DAG 浅色：`38-dag-light-view.png`
- 900：`39-board-900-full.png`；600：`40-board-600-full.png`；抽屉：`32-board-drawer-dark.png`
- 断言日志：`board2.log`（55 条：51 pass / 4 fail）；当前集成快照 smoke：`current-smoke.log`（同一组 M1/M2/M3 复现，看板 hash 稳定）。
- 关键数值：节点 10 / 边 12 / 层 x `[24,344,664,984,1304]`；Token 232k；缓存 59%；条带 10 格；暂停 epoch 0→1、恢复 epoch→2；自动 done 4→5；对比度 2.30 / 2.01。

---

## 7. 卫生、并发与未验证

- 本报告只新增 `07-monitor-review.md`；未修改 prototype、01–06 或任何插件。
- 测试快照的看板三文件哈希首尾一致（`B9E8B1E4AF00` / `E7C98A8A24AC` / `553B0123F0A3`）；`views-board.js:817-835`、`:802-807/851-853`、`app.css:58/106` 为问题定位。
- **并发提示**：验收期间 `ui` 正在 t11（协作流），`views-collab.js` 有语法错误（`SyntaxError: Unexpected token ')'`，行 541）；`app.js/host.js/fixtures.js/views-team.js` 也在变动。该异常与本报告 M1–M3 无关，但会在整页 console 断言中出现。**t11 完成后请复跑 §2.8 的 console 断言**；看板三文件未变，M1–M3 的结论仍适用。
- 未验证：>500 节点/ >12 层 强制列表的 UI 实测（纯函数/代码路径存在）；环数据 UI 降级（纯函数已验）；触控板捏合（只用 Ctrl+wheel）；真实 Host 遥测（fixture 模拟）；Safari/Firefox。
- 数据源：示例 Run 的 Token/活动标 `sample`；真实 Host 接入时需用 `ctx.sessionProjections` / `subagents.catalog` 替换 fixture，并按 06 §2 的 N/A 规则处理。

---

**最终结论：需修改。** 先修 M1（平移）、M2（窄屏列表详情）、M3（依赖连线对比度）；其余 6 项通过，06 的 6 个能力均已实现。修完这三条后，用同一套 55 条断言回归即可；t11 完成后另跑整页 console。
