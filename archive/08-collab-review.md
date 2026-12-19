# 08 · 协作验收报告（沟通流 / 成员卡片 / 任务时间线 / 群聊）

> 任务：`t13`（qa）· 只读验收；**未修改 prototype/ 或 01–07 任何文件**（仅新增本报告）
> 验收对象：`D:\Projects\_planning\team-console\prototype\` 的 t11（沟通流 / 成员卡片 / 任务时间线）与 t12（群聊 / `/team`）
> 环境：DSH 0.3.0-rc.1；Node v24.14.0；headless Chrome 158.0.8127.37（CDP）；`node serve.mjs 8791`；1440×1200，另测 600×1000
> 时间：2026-12-14 22:10–22:22（Asia/Shanghai）
> 测试快照（首尾 hash 一致）：`collab.js CCE60B44B080`、`views-collab.js 1BC54CA90B57`、`host.js 725670944A28`、`fixtures.js 3AB5A163F770`、`views-team.js F71EFB68C843`、`app.js 77387A3EE245`、`index.html D5FF31A1400B`。

---

## 0. 结论

**需修改**（只有 1 个必须修项 S1；其余 5 项 ✓、46/47 断言通过）。

- 5 项验收 ✓：沟通流 5 筛选/搜索/未读/时间；成员卡片计数/chips/进度/停用；时间线阶段/百分比/耗时/阻塞/事件流；无假数据 5 处可追溯；暗色/600px/console。
- 群聊 4 项主流程 ✓（@ 插入、发送、重试、用量卡），但 **S1 不通过**：输入区引用 chip 只显示 `引用任务 #T4`，任务标题只在 hover `title` 与发送后的气泡 chip 中；任务明确要求「任务引用 chip 可插入并**显示任务标题**」。
- 47 条 CDP 断言：**46 通过 / 1 失败**（F4.6b）。S1 是低风险 UI 修复（一处 chip 文本），不涉及数据/发送/落库，但按任务验收项 4 的字面要求判为必须修。
- 对照 `07-collab-spec`：四类视图 / 同一消息模型 / 三档时间来源 / 成员计数同源 / 时间线 derived / 群聊不伪造身份 均落地；未落地的是 Gantt 条/缩放拖拽、system 合并 ×N、分页/新消息提示、成员头像/计数点击等（§4）。
- 看板 t9 的 M1–M3（平移、窄屏抽屉、边对比度）是另一个任务范围，本报告不重复；协作数据本身没有新发现的功能性阻断。

---

## 1. 方法与环境

- 只读：`node serve.mjs 8791` + headless Chrome/CDP 真实点击、输入、键盘（Esc）、`Emulation.setDeviceMetricsOverride`。
- 数字不拿实现函数自证：消息计数/kind 分组、成员卡计数/进度、时间线阶段/done/total、耗时（首个事件到当前、扣暂停）、Token 四桶，先在页面内从 `run.messages / run.tasks / run.members / run.events` 独立计算，再与 DOM 文本逐项比对。
- 47 条断言分 F1–F6；失败仅 F4.6b（见 §3 S1）。
- 关键证据：`collab-report.json`（46/47、console 0、exception 0、hash stable）；截图 `15-messages-dark`、`16-member-cards-dark`、`17-timeline-dark`、`18-timeline-narrow`、`19-chat-dark`、`20-chat-narrow`（t11/t12 提供）与本轮 `41-chat-dark-1440`、`42-chat-narrow-600`。

---

## 2. 逐项验收（任务 6 条）

### 1) 沟通流：5 筛选 / 搜索 / 未读 / 时间 — ✓

| 断言 | 结果 | 证据 |
|---|---|---|
| 5 个 tab 与计数 | ✓ | 全部 16、指派 4（assign+handoff）、汇报 3、成员直连 4、系统 5；与 `kind` 独立计数一致 |
| 每个 tab 过滤结果 | ✓ | 指派只含「指派/交接」，汇报只含「汇报」，直连只含「成员直连」，系统只渲染 `feed-system`；全部 16 |
| 搜索 T8 | ✓ | 命中 4 条 = 独立文本匹配（from/text/taskId/to）4 条 |
| 只看未读 | ✓ | 5 条；每行均带未读点/`is-unread`，badge「5 未读」；取消后恢复 16 |
| 时间显示 | ✓ | 非系统消息 11 条均标「示例时间」，时间非空；系统消息时间也显示（来源由头部「示例消息来源 local」说明，见 S2） |
| 空态 | ✓ | 无消息 Run（前端原型评审）显示「这个运行还没有消息」；全部已读 Run（数据管线迁移）点未读显示「暂无未读消息」 |
| 消息 chip | ✓ | 点击 T4 任务 chip 打开协作抽屉（标题/负责人/依赖/任务 Token N/A/相关消息），Esc 关闭 |

补充：消息正序（首条「团队已启动」、末条「评审链接」失败示例）；队长/用户靠右、系统弱化；`deliveryState`（queued/claimed/delivered/read/discarded/failed）逐条显示。

### 2) 成员卡片：计数 / chips / 停用 / 进度 — ✓

| 断言 | 结果 | 证据 |
|---|---|---|
| 3 张卡 | ✓ | arch / reviewer / qa（Run 成员 3，队长 arch 仅用于排序/样式） |
| 计数逐条一致 | ✓ | arch 交付 2/4、失败 0、取消 1、进行中 1；reviewer 0/3、0/0/0；qa 1/3、失败 1、取消 0、进行中 0；与任务 T1–T10 归属/状态逐条对拍 |
| 进度条 | ✓ | arch 50%、reviewer 0%、qa 1/3→33%；`width` 与 `aria-valuenow` 一致（total=0 不画 0%） |
| qa 失败红边 | ✓ | `has-failure` + 失败计数红色 |
| 任务 chips | ✓ | arch 有 4 个 chip（T4/T9/T1/T3 顺序按 running→cancelled→done）；点 T4 打开任务详情 |
| 成员详情 | ✓ | qa 抽屉显示计数（交付 1/3、进行中 0、等待 1、失败 1、取消 0）、Token、负责任务 |
| 停用成员 | ✓ | team3 qa `is-disabled`、activity 未知、失败/取消 `—`；Run 成员快照只有 data/backend（2 人），qa 不计入 |

补充：卡片中 failed/cancelled 在无来源时返回 null 并以 `—` 显示（team3 实测），未把未知当 0。

### 3) 任务时间线：阶段 / 百分比 / 已用时 / 阻塞 / 耗时 — ✓

| 断言 | 结果 | 证据 |
|---|---|---|
| 3 阶段 / 10 行 | ✓ | 阶段 1（T1,T2）、阶段 2（T3,T4,T5,T6,T8,T9）、阶段 3（T7,T10）；共 10 行 |
| 总进度 | ✓ | 3/10、30%、阻塞 3（仅存在 blocked 任务时出现） |
| 阶段百分比 | ✓ | 阶段 1 2/2=100%；阶段 2 1/6=17%（四舍五入）；阶段 3 0/2=0%；2/3 阶段带 `partial` |
| 已用时 derived | ✓ | `39m5s（derived，已扣暂停 1m）`；独立手算 first event→now 减去 1m 暂停 = 39m5s |
| 抽样耗时 | ✓ | T1 7m、T3 10m、T8 9m（均由事件差手算）；T4 运行中 `≥15m5s`；T5/T6/T7/T10 起止/耗时 `—` |
| 事件流 | ✓ | 24 条，倒序，时间只取 `run.events` 的 seq+time；文末说明「fixture startedAt/endedAt 不参与展示」 |
| 无事件 Run | ✓ | 前端原型评审只显示「没有可核实的时间事件」，0 行、无阻塞徽章，不画假时间 |
| 分组规则 | ✓ | 团队自定义 stages 优先；去掉 stages 后纯函数返回「并行层 1–5」（依赖层），验证缺省路径 |
| 行交互 | ✓ | 点时间线行打开任务抽屉 |

说明：任务原文「阶段分组与任务依赖层一致」在示例团队被自定义 stages 覆盖（07 §4.1 规定 stages 优先）；无 stages 的依赖层分组已单独用纯函数验证。

### 4) 群聊：@ / 任务引用 / 发送 / 重试 / 用量卡 — ✗（仅 S1 未过；其余主流程 ✓）

| 断言 | 结果 | 证据 |
|---|---|---|
| 整页模拟 | ✓ | 「模拟群聊」横幅 + 标题「模拟」；文案「群聊 / 投递均为模拟」；成本 `— 无单价表` |
| 成员栏 | ✓ | 3 人，队长 arch 固定第一位；点击 qa 插入 `@qa` |
| 任务引用 | ✗ | `# 任务` 弹层 10 个任务，选 T4 插入 `#T4`；但**输入区 chip 只显示「引用任务 #T4」**，标题仅 hover `title`；发送后的气泡 chip 才常显标题（S1） |
| 普通发送 | ✓ | `from=user`、`to=qa`、`taskId=T4`、delivered；消息上屏并带「模拟投递」；toast 明示不伪造身份 |
| 失败重试 | ✓ | 两条 failed（msg_01JQ9A2011 / 2016）均可点「重试」→ delivered；重试按钮随之消失（2016 与 2011 分别验证） |
| @all | ✓ | 投给 arch（队长），toast「@全员不会群发：已改为投给队长」 |
| `/team` 命令 | ✓ | `/team @reviewer 帮我看 #T6` 预览目标 reviewer/任务 T6/正文；投递后消息 to=reviewer、taskId=T6，命令输入清空 |
| 用量卡 | ✓ | Token ≥232k（输入 204k/输出 28k）、成员 3、消息 16→19、成本 `—`；发送后消息数与内部数组一致 |
| 消息顺序/滚动 | ✓ | 正序、自动跟随底部；`41` 截图显示最新消息在底部 |

### 5) 无假数据：5 处数字可追溯 — ✓

| # | 页面数字 | 内部出处 |
|---|---|---|
| 1 | 沟通流 16（4/3/4/5） | `run.messages.length` 与 kind 分组（t12 新增第 16 条 direct） |
| 2 | arch 卡 2/4、50% | T1/T3 done、T4 running、T9 cancelled；`deriveTaskStates` 计数 |
| 3 | qa 卡 1/3、33%、失败 1 | T2 done、T7 blocked、T8 failed |
| 4 | 阶段 2 1/6、17% | T3 done；T4/T5/T6/T8/T9 非 done；`Math.round(1/6*100)=17` |
| 5 | Token 232k / 成员 3 / 消息 16 | 三个成员四桶求和（204k input + 28k output）；`run.members.length`；`messages.length` |
| 6 | 已用时 39m5s derived | 首事件 −40m 到 now，扣 paused 1m（run.events） |

来源标注：非系统消息「示例时间」（tsSource=local）、时间线「derived」、模拟投递「模拟投递」、Token「模拟」、成本「— 无单价表」；未发现无出处的数字。

### 6) 暗色可读 / 窄屏降级 / console — ✓

| 断言 | 结果 | 证据 |
|---|---|---|
| 暗色文字 | ✓ | 聊天气泡 12.59:1；feed 卡片 10.99:1；系统消息 6.85:1；时间线行 17.87:1（均 ≥4.5） |
| 600px | ✓ | feed/timeline/chat/members 四视图 `scrollWidth=clientWidth=600`；chat 成员栏 `flex-direction:row`；成员卡网格单列 572px；无页面横向溢出 |
| console | ✓ | 全流程 console error 0、未捕获异常 0、Log error 0 |
| 视觉 | ✓ | 截图 15–20 与本轮 41/42；暗色气泡/时间线/事件流可读，系统消息弱化但可辨 |

---

## 3. 必须修项（1 条）

### S1 · 输入区任务引用 chip 不显示任务标题（low）

- **复现**：群聊 → 点「# 任务」→ 选 `T4`；输入区 chip 文本为「引用任务 #T4」，没有「接口契约：团队控制台 Host API」。任务标题只在 chip 的 `title` 属性（hover）与发送后的消息气泡 chip 中。
- **影响**：任务项 4 要求「任务引用 chip 可插入并显示任务标题」；当前用户在发送前无法直接确认引用的是哪个任务（只能 hover 或记住 T4）。不影响 `taskId`、发送、落库与消息气泡（气泡 chip 已常显标题）。
- **位置**：`prototype/assets/views-collab.js:790-796` `syncTaskChip()`：
  ```js
  selectedTaskChip.appendChild(U.badge('引用任务 #' + taskId, 'info', { title: task ? task.title : '' }));
  ```
- **修法**：chip 文本追加 `task.title`（如 `引用任务 #T4 · 接口契约：团队控制台 Host API`，过长截断 24 字），`title` 保留全文；不改消息模型。
- **回归**：F4.5/F4.6b（可见标题）、F4.7（发送 taskId），并补一张输入区截图。

---

## 4. 对照 07-collab-spec 的差异 / 遗漏

| # | 项 | 规格 | 现状 | 级别/处置 |
|---|---|---|---|---|
| S1 | 输入区引用 chip 可见标题 | 任务 chip 显示任务标题 | 输入区 chip 只有「引用任务 #T4」+ `title` 属性；发送后气泡 chip 常显标题 | **必须修（low）**；在 chip 文本追加标题（不影响 taskId/发送） |
| S2 | 系统消息时间来源 | 每个时间应可核实 | 系统消息显示时间，但只有头部「示例消息来源 local」，无逐条「示例时间」badge | 低；建议统一 meta |
| S3 | system 消息合并 ×N | §5.2 连续同 from/to 合并 | 5 条系统消息逐条显示，未合并 | 低/中；feed 更接近审计流，可后续补 |
| S4 | Gantt 条/缩放/拖拽/每任务 blockedMs | §4.3/§4.4 | 时间线是「阶段条 + 任务行 + 事件流」，没有甘特条、时间缩放/拖拽；`blockedMs` 固定 null，仅显示总体阻塞 3 | 中；任务本单只要求阶段/百分比/耗时/阻塞徽章，故非阻断；建议排后续 |
| S5 | 成员头像/计数点击 | §3.1 头像→成员抽屉、计数→过滤 | 只有「成员详情」按钮；头像与计数不可点 | 低；补交互即可 |
| S6 | 分页/新消息提示/hover DAG | §5.2 40/页、N 条新消息、hover 联动 | 16 条一次渲染；无分页/新消息提示/hover 联动 | 低；演示数据量小 |
| S7 | 真实来源 | 官方 event / nanmicoder jsonl | fixture 全部 `tsSource:'local'`；真实 `event/jsonl` 未接 | 已声明（原型）；上线前必须替换 |
| S8 | 成本 configured | 用户配置单价表后显示 | 成本恒 `—`，无配置入口 | 预期 N/A（本阶段） |
| S9 | 成员计数官方来源 null | 官方无 failed/cancelled → `—` | 纯函数支持，但示例团队是 rich 模式；team3 验证了 null 分支 | 通过；真实来源需回归 |

> 07 §7 的四项能力（总览/沟通流/时间线/群聊）均有实现；上面是细节增量，不改变其余 5 项 ✓，但 S1 仍需修。

---

## 5. 证据附录

- 断言：`collab-report.json` 46/47；唯一 FAIL 为 F4.6b（S1 严格子检查）；console 0 / exception 0 / Log.error 0；快照 hash 首尾一致（stable=true）。
- 数据核验：初始消息 16（4/3/4/5）、unread 5、搜索 T8=4；Token 四桶 232k（204k+28k）、3 成员、16 消息；时间线阶段 2 1/6=17%；已用时 39m5s（事件−暂停 1m）。
- 截图：`prototype/screenshots/15-messages-dark.png`、`16-member-cards-dark.png`、`17-timeline-dark.png`、`18-timeline-narrow.png`、`19-chat-dark.png`、`20-chat-narrow.png`；本轮 `41-chat-dark-1440.png`、`42-chat-narrow-600.png`。
- 静态检查：16 个 assets JS + `serve.mjs` 全部 `node --check` 通过（22:01 快照）。

---

## 6. 未验证 / 限制

1. 真实 `agent-message` / `subagent-settled` / nanmicoder `inbox/*.jsonl` 来源未接入；fixture 全部 local，时间来源规则只验证 local 分支。
2. 没有「缺 ts」消息（规格要求缺时不生成），因此 N/A 分支未在 UI 实测。
3. Gantt 条、缩放/拖拽、任务 blockedMs、分页/新消息提示未实现（§4 S4/S6）。
4. 系统消息未合并 ×N；如需与 nanmicoder 对齐需补。
5. 成员卡的 avatar/计数交互未接；成员抽屉已用按钮打开。
6. 外部导出/导入对消息的保留由 t11 声明，本轮仅通过 reload/发送验证当前数据未丢，未做导入往返。

---

**最终结论：需修改。** 5 项验收 ✓；群聊主流程 4/5 通过，唯一必须修项是输入区引用 chip 的可见标题（S1，low；不影响 taskId/发送/落库）。修 S1 后只需回归 F4.5/F4.6b + 发送截图；S2–S6 为后续增量。
