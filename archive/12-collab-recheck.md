# 12 · S1 复核报告：任务引用 chip 标题 + 群聊回归

> 任务：`t19`（qa）· 只读复核；**未修改 prototype/ 或 01–11 任何文件**（仅新增本报告）
> 对象：t18 对 S1（群聊输入区任务引用 chip 不显示标题）的修复
> 环境：DSH 0.3.0-rc.1；Node v24.14.0；headless Chrome 158.0.8127.37（CDP）；`node serve.mjs 8791`；1440×1200
> 时间：2026-12-14 22:32–22:37（Asia/Shanghai）
> 快照：`views-collab.js` sha256 前 12 位 `0BA5F36218C7`（22:24:33）；复核期间未变化；18 个 assets JS + `serve.mjs` 全部 `node --check` 通过。

---

## 0. 结论

**通过。S1 已关闭，协作四页可进 M2。**

- `# 任务` 插入 chip 文本为 **`#T4 · 接口契约：团队控制台 Host API`**，与实际 `run.tasks[T4].title` 逐字一致；`title` 属性为 `#T4 · 完整标题`。
- 超长标题注入（40 字）后，chip 可见文本按 **24 字 + `…`** 截断，`title` 保留全文；恢复原快照后正常。
- 发送后气泡里的任务 chip 显示标题，`taskId=T4` 不变；`/team @reviewer #T6` 仍投 `reviewer`、`taskId=T6`、命令输入清空。
- 专项 9/9；协作 **47/47**（t11+t12 全覆盖的超集；t12 原 28 条未随交付目录提供，t18 自测 28/28）；console error 0、未捕获异常 0。

---

## 1. 逐项复核

### 1) `#` 选择器插入 chip、标题与数据一致、超长截断 — ✓

| 断言 | 结果 | 证据 |
|---|---|---|
| S1.1 文本 `#T4 · 实际标题` | ✓ | 数据 `T4.title="接口契约：团队控制台 Host API"`；chip 文本 `#T4 · 接口契约：团队控制台 Host API` |
| S1.2 title 属性全文 | ✓ | `title="#T4 · 接口契约：团队控制台 Host API"` |
| S1.3 正常标题不截断 | ✓ | 文本/title 均无 `…` |
| S1.4 超长标题 24 字截断 | ✓ | 注入 40 字标题后可见 `#T4 · 这是一个用于验证群聊任务引用芯片超长标题必须按二…`（前 24 字 + `…`） |
| S1.5 title 保留完整标题 | ✓ | `title="#T4 · 这是一个用于验证群聊任务引用芯片超长标题必须按二十四字符截断并保留全文的任务标题"`；导入数据同串 |
| S1.7 恢复测试数据 | ✓ | 重新导入原快照后 `T4.title` 回到「接口契约：团队控制台 Host API」 |

实现核对：`views-collab.js:790-803 syncTaskChip()`：`title.length > 24 ? slice(0,24)+'…' : title`，badge 文本 `#<id> · <shortTitle>`，`title` 为 `#<id> · <fullTitle>`。**测试用长标题只通过临时导入快照注入，随后恢复，不落交付文件。**

### 2) 发送后气泡 chip / `/team` 路径 — ✓

| 断言 | 结果 | 证据 |
|---|---|---|
| S1.6 气泡 chip 显示标题 | ✓ | 发送 `长标题发送 @qa #T4` 后气泡 chip 文本含 `T4` + 标题前 10 字；`taskId=T4`、`to=qa` |
| F4.7 普通发送 | ✓ | `from=user`、`to=qa`、`taskId=T4`、delivered、标「模拟投递」 |
| S1.8 `/team @reviewer #T6` | ✓ | 预览「目标 reviewer / 任务 #T6 / 正文 帮我看」；投递后 `to=reviewer`、`taskId=T6`、命令输入清空 |

### 3) t12 回归 + F4.5 / F4.6b / F4.7 + console — ✓

- t12 的 28 条脚本未随交付目录提供（t18 记录 28/28）；本轮使用覆盖 t11+t12 全部路径的 **47 条**套件（`20-collab.mjs`）复跑，**47/47 通过**：
  - 沟通流 5 筛选 16/4/3/4/5、搜索 T8=4、未读 5；成员卡计数/进度/chips/停用；时间线 3 阶段 3/10、组 100/17/0%、耗时/阻塞/事件流；群聊 @/#/发送/失败重试//team/@all/用量卡；暗色/600px/console。
  - 关键 3 条逐项：F4.5 `#T4 · 接口契约…` ✓；F4.6b 可见标题 ✓；F4.7 发送/taskId/气泡 ✓。
- 专项 S1：9/9（上表）。
- console：协作 47/47 与 S1 9/9 期间 `consoleAPICalled(error)=0`、`exceptionThrown=0`、`Log.error=0`；18 JS + serve `node --check` 全通过。

---

## 2. 证据与卫生

- 断言：`collab-report.json` 47/47（console 0/exception 0）；`chip-report.json` 9/9（console 0/exception 0）。
- 截图：`prototype/screenshots/23-chat-task-chip.png`（t18 新增）；本轮长标题 DOM 证据见 §1 S1.4/S1.5。
- 未修改 prototype；S1 修复文件 `views-collab.js` 哈希稳定 `0BA5F36218C7`。
- 临时长标题仅注入内存快照并恢复；导出/导入、消息、taskId 未改。

---

## 3. 残余（非阻断，t18 已声明 S2/S4 未做）

- S2：系统消息时间仍只有头部 global「示例消息来源 local」，无逐条「示例时间」badge。
- S4：时间线无甘特条/缩放拖拽/每任务 blockedMs；为 07 规格增量，不影响本次 S1。
- t12 的 28 条原始脚本未落在交付目录；建议后续把 28 条并入交付的回归脚本，避免「28 vs 47」口径漂移。

---

**最终结论：通过。S1 已关闭，协作四页（沟通流 / 成员卡片 / 任务时间线 / 群聊）可进 M2。**
