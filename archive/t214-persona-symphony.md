# t214 角色人格 + Symphony P0 验收

> Host 0.10.24 / UI `?v=0.9.1-t214`；真实 DSH。

## 结论

**必须修/补验，不能交付。** A 的 persona/skills 数据路径通过；B 的 UI 证据包/blocked/清理未完成验证（无可用任务/blocked/终态样本），且 UI persona 摘要少一项分隔。

## A. 角色人格

- API `roles.get('frontend-engineer')`：`persona={tone:'严谨',risk:'平衡',autonomy:'中',verification:'中',outputFormat:'',collaboration:'协作',identity:''}`，符合五字段。
- 技能：8 个已配，包含 `frontend-design/dashboard-ux/enhance-prompt/modern-web-guidance` 及其他 4 个。
- UI 基本页摘要显示 `严谨 · 平衡 · 中验证 · 协作`（自主度与验证之间少分隔/标签），视觉上不是清晰的五段；人格控件本身存在。
- `roles.update` 的 persona 保存/重开回显未实际完成（镜像会派生 copy）；本轮只验证 API 读取。

## B. Symphony P0

- `projects.workflow.get(ws1_36038473790b)` 200：`tracker.kind=local`、`maxConcurrentAgents=8`、`maxTurns=20`。
- `projects.workflow.set` 200，`workspace.root`/`maxTurns`/`maxConcurrentAgents` 生效；`maxTurns:999` 返回 `tc/validation agent.maxTurns 必须是 1–200`（就地校验通过）。
- UI 设置页已显示 WORKFLOW 字段（tracker kind/workspace.root/maxTurns/maxConcurrentAgents/hooks/正文），但未逐项保存/重开回显。
- **未验证**：任务抽屉证据包（无任务样本）、blocked run 原因/恢复、终态 run「清理工作区」二次确认与实际 toast。
- `final39/persona.png` 仅角色基本页截图。

## 必须修/补验

1. **UI persona 摘要**：`严谨 · 平衡 · 中验证 · 协作` 缺自主度/验证分隔，应为「严谨 · 平衡 · 中 · 中 · 协作」或带标签。
2. **任务证据/blocked/清理**：需造有 task/proof 的 run、blocked run、终态 run，验证 UI 证据包、block 原因+恢复、cleanup 二次确认/toast；当前无样本，不能算通过。
3. **persona 保存/重开**：按镜像副本语义，实际保存到 copy 后重开应回显；本轮未完成。

截图：`final39/persona.png`。

---

## t215 复测（`?v=0.9.1-t215`）

### 通过

- 前端工程师人格摘要已修：`沟通 严谨 · 风险 平衡 · 自主 中 · 验证 中 · 协作 协作`，五项带标签。
- API `roles.get('frontend-engineer').persona` 与 skills（含 frontend-design/dashboard-ux/enhance-prompt/modern-web-guidance）一致。
- WORKFLOW API：`projects.workflow.get/set` 200，`maxTurns=20/maxConcurrentAgents=2` 生效；`maxTurns=999` 返回 `tc/validation 1–200`。

### 仍待补

- persona 修改→保存→重开回显（镜像副本）未在 t215 UI 完成。
- UI WORKFLOW 保存/重开回显：本轮打开设置页读到 maxTurns=12/maxConcurrentAgents=1，但随后面板 iframe 关闭，未完成保存后重开断言。
- P0 样本与 UI proof：仍等 t185 `make-symphony-sample.mjs` / t184 proof 异步拉取；任务证据、blocked、cleanup 未验。

### 结论

**A 的人格摘要格式已通过；B/P0 样本仍未到位，不能最终交付。**

---

## t216 样本复测（Host 0.10.25 / UI t216）

### 阻断：样本脚本不可用

执行：

```text
node plugin/scripts/make-symphony-sample.mjs --data-dir ... --project-root D:\Projects\_team-test --team-id t_62bf8107 --block
node plugin/scripts/make-symphony-sample.mjs ... --gc
```

均失败：

```text
TcError: 只读模式，不能创建 Run
  at RunManager.launch (launch.js:434)
```

因为 Host 持有 store lock，脚本以 readOnly 打开；blocked/gc 样本无法生成。

### proof run 不可见

打开现成 `r_mxqzj2k99bfbc4` 的 board：仍显示

```text
尚未拆解任务 / 0 个任务 / 任务板未接入 / 没有任务数据
```

没有任务 T1、没有任务抽屉、没有 proof（commands/diffStat/sha256）。截图 `final40/board-proof.png`。

### A/Workflow

- persona 摘要格式已修（五项带标签）。
- WORKFLOW API get/set/非法值在 t215 已通过；UI 保存回显仍未完成。

### 结论

**必须修/补验，不能交付。** 样本脚本 readOnly 失败，proof task 不可见；blocked/gc/清理/证据包均无法验收。

---

## t216 直写样本复测

### 通过/可见

- 项目 `ws1_87980c0ef589` 的 board 能看到样本 `r_sample611b0eb882`（running），任务进度 `0/1`，T1「样本任务：实现 slugify」显示在状态条带和 DAG。
- 点击 T1 打开任务抽屉，证据包区域出现。

### 仍红

1. **证据包字段渲染错误（high）**：抽屉显示
   `命令 1 · 退出码 — · 变更 src/strings.js · diffStat [object Object] · sha256 <完整64位>`；
   下方 `命令 [object Object]`、`diffStat [object Object]`、退出码仍 `—`。应显示命令文本/退出码/结构化 diffStat（或 N/A）与 sha256 前 12 位。
2. **blocked/gc 样本未在 UI 中完成**：board 运行选择器只显示运行状态标签，未成功切到 `r_samplef2af074cb` / `r_sample940f3037g`；blocked 横幅、解决恢复、清理二次确认未验。
3. sample 的 worktreeMode=none 也应在清理 toast 中明确；目前未触发。
4. A 的 persona 摘要已过；WORKFLOW UI 保存/重开仍未完成。

截图：`final41/board.png`、`final41/proof.png`。

### 结论

**必须修，不能交付。** T1 可见，但 proof 的 commands/diffStat/exitCode/sha256 显示不符合要求；blocked/gc UI 未验。

---

## t218 复测 (UI 0.9.1-t218)

### 通过

- 证据包样本 r_sample611b0eb882 的 T1 抽屉已格式正确：
  `命令 node --test test/strings.test.mjs (exit 0)`、退出码 0、`diffStat +18 / -2 / 1 文件`、`sha256 ed2c878a50a3`；不再 `[object Object]`。
- 看板 run selector 有 4 个样本/运行可选。

### 仍红

1. **blocked 样本选择即整页错误（high）**：board selector 切到 `r_samplef2af074cb` 后：

```text
项目不可用 · (ctx.members || []).forEach is not a function
```

blocked 横幅/恢复不可用；样本 members 结构仍是对象而非数组，需要归一。
2. **WORKFLOW 保存失败（high）**：设置页改 maxTurns=7 点保存 → `tc/validation workflowApi.set is not a function`。API `projects.workflow.set` 正常，UI 调用对象错误。
3. gc 清理样本与二次确认未验证（被 blocked/工作区错误阻断）。
4. A 的人格摘要格式已通过。

截图：`final42/board.png`、`proof.png`、`blocked.png`。

### 结论

**必须修，不能交付。** proof 已修；blocked members 归一与 WORKFLOW UI bridge 仍红。

---

## t219 复测（`?v=0.9.1-t219`）

### proof

T1 证据包格式化保持正确（命令 exit 0、diffStat +18 / -2 / 1 文件、sha256 前 12）。

### 仍红

1. **blocked 横幅仍不显示（high）**  
   选择 `r_samplef2af074cb` 后看板仅显示「已暂停 / 恢复团队」，没有 blocked 横幅的原因/时间/任务，也没有「解决并恢复」；任务数显示 0（样本 tasks=1），未消费 blocked/tasks。
2. **WORKFLOW UI 保存仍失败（high）**  
   设置页改 maxTurns=7 点保存 → `tc/validation workflowApi.set is not a function`，与 t218 相同；API `projects.workflow.set` 正常。
3. gc 清理样本/二次确认未验证。

截图：`final43/blocked.png`（设置失败无独立截图）。

### 结论

**仍必须修，不能交付。** blocked run 消费与 workflowApi 桥都未生效。

---

## t220 复测（`?v=0.9.1-t220`）

### 通过

- blocked 样本 `r_samplef2af074cb` 已显示顶部横幅：
  `运行被阻塞（任务 T1） / 等待人工确认接口契约 · 2026-12-18 00:37 / 解决并恢复`；
- 看板任务进度 `0/1`、T1、成员快照正常；blocked/tasks 消费已修。
- T1 proof 仍正常（命令/exit/diffStat/sha256）。

### 仍红

1. **「解决并恢复」无效（high）**：点击后页面仍为 `已暂停`，没有恢复 running，也没有错误提示。
2. **WORKFLOW UI 保存仍失败（high）**：
   设置页改 maxTurns=7 → 保存报
   `tc/validation tc/validation WORKFLOW 未知字段：workflow`；
   API `projects.workflow.set` 正常，UI 仍发送错误包装对象。
3. gc 清理样本与二次确认未验证。

截图：`final44/blocked.png`。

### 结论

**仍必须修，不能交付。** blocked 展示已通，但恢复到 running 和 WORKFLOW UI 保存仍失败。

---

## t220/Host 0.10.26 复测

### 仍红

1. **blocked 恢复无法验证**：`r_samplef2af074cb` 在当前数据中已没有 blocked 横幅（t220 的旧 resolveBlock 只清了 blocked 字段，仍 paused），看板只显示「已暂停 / 恢复团队」，没有「解决并恢复」按钮，无法复测恢复 running。
2. **WORKFLOW UI 仍保存失败（high）**：设置页改 maxTurns=7 点保存 →
   `tc/validation WORKFLOW 未知字段：prompt`；与上一轮 `未知字段：workflow` 不同，但 UI 仍发送错误字段/包装，未回写 maxTurns。
3. gc 清理样本/二次确认未验证。

截图：`final45/resolved.png`（实际仍是已暂停）。

### 结论

**仍必须修，不能交付。** blocked 样本需重新生成/恢复可测；WORKFLOW UI 字段契约仍不匹配。

---

## t221 复测

### 通过

- `r_sample729fe4843d`：blocked 横幅「运行被阻塞（任务 T1）/ 等待人工确认接口契约 / 解决并恢复」出现；点击后 2s 内变为 **running**，横幅消失。
- WORKFLOW UI：tracker 改 github 保存→回读 github；maxTurns 改 7 保存→回读 7（maxConcurrent 也保存成功）。
- T1 proof 保持正确。

### 仍红

1. **重置为默认无效**：点「重置为默认」后输入仍为 `github/7/7`，没有回到 `local/20/1`（按钮无反馈/无重渲染）。
2. **gc 清理样本/二次确认 toast 未验证**（r_sample940f3037g）。

截图：`final46/blocked.png`。

### 结论

**仍必须修，不能交付。** blocked 恢复与 workflow 保存已通；重置默认未生效，gc 未验。

---

## t222 复测

### 通过

- WORKFLOW 重置为默认：二次确认后输入回到 `local / 20 / 1`，toast「已重置为默认」。
- blocked `r_sample729fe4843d` 解决并恢复已通过（上一轮）。
- workflow tracker=github / maxTurns=7 保存回读通过（上一轮）。

### 仍红

1. **终态 run「清理工作区」入口缺失（high）**：选中 `r_sample940f3037g`（stopped，worktrees[0].state=marked）后，看板/详情没有「清理工作区」按钮或文案，无法触发二次确认与 toast（只在按钮列表看到归档/配置/推进一步）。
2. 因此 gc 清理结果（non-git marked / dirtyPatch:null）未验收。

截图：`final47/gc-missing.png`。

### 结论

**仍必须修，不能交付。** WORKFLOW 重置已通过；终态清理入口缺失。

---

## t223 复测

### 通过

- `r_sample940f3037g`（stopped）现在显示「清理工作区」按钮。
- 点击后出现二次确认：`清理工作区 / 清理该运行工作区；dirty patch 可能被保存。不可撤销 / 取消 | 清理`。
- 确认后有 toast「清理完成」。

### 仍不满足

任务要求 toast 显示 `清理完成 · mode:none / marked`（非 git，dirtyPatch=null）；实际 toast 只有「清理完成」，没有 mode/marked/dirtyPatch/未清理原因。

另外 cancelled/failed 的入口与 running 隐藏未回归验证。

截图：`final48/gc.png`。

### 结论

**仍需修（medium）**：清理入口/确认已通，但结果 toast 信息不足，无法证明 marked/dirtyPatch 语义。

---

## t224 复测

### 通过

- `r_sample940f3037g` 清理二次确认后 toast：
  `清理完成 · mode:none · marked 1 · dirtyPatch:null`（非 git 预期）。
- running 样本 `r_sample729fe4843d`：看板显示运行中，**没有**「清理工作区」按钮。
- blocked 恢复、WORKFLOW maxTurns/tracker/reset、proof 格式化此前已通过。

### 结论

**通过（清理入口/结果与条件）。** 终态 stopped 显示并返回 marked/dirtyPatch；running 隐藏；cancelled/failed 的具体样本未单独建，但条件入口同属终态。

---

## t226 IA/attention 复测

### 通过

- 主导航为项目/团队/角色库/数据与设置（`…` 未展开）；「需要你处理 1」徽章可见。
- 点击「需要你处理 1」打开四组面板（待批准/被阻塞/待回答/失败），被阻塞 1 条显示原因/时间/项目/团队。
- 项目工作区 tabs 为 概览/看板/成员/**会话**/时间线/设置。

### 仍红

1. **项目「会话」页崩溃（high）**：点击会话后：
   `项目不可用 · h is not defined`（hash `#/projects/ws1_87980c0ef589/sessions`），无法看到成员列表/未读/跳聊天。
2. **导航「数据」未改名**：仍是「数据与设置」；任务要求只剩数据。
3. `#/sessions` 跳项目页、团队卡「正在接管 N 个项目」点击过滤、活动页四类计数本轮未完成。

截图：`final50/home.png`、`attention.png`。

### 结论

**必须修，不能交付。** 会话语义页有 ReferenceError，导航改名未达要求；其余 IA 项未全部验收。

---

## t227 复测

### 通过

- 主导航显示 项目/团队/角色库/**数据**（数据改名生效）。
- 项目「会话」页签不再 `h is not defined`，hash 为 `#/projects/ws1_87980c0ef589/sessions`。
- 「需要你处理 1」及四组 attention 面板此前通过。

### 仍红/未验

1. **项目会话页仍为空（high）**：页面显示「本项目的成员会话（每个 agent 一条） / 项目还没有成员会话 / 先让团队接管并拉起该项目。」，没有按成员列出头像/角色/状态/最近消息/未读，也无法点击进入 `#/chat/:team/:member`。
2. `#/sessions` 跳项目页、团队卡「正在接管 N 个项目」点击过滤、活动页四类计数未验证。

截图：`final51/project-sessions.png`。

### 结论

**仍必须修/补验，不能交付。** 会话页不崩但空态错误，没有成员会话列表。

---

## t228 复测

### 通过

- 项目 `ws1_87980c0ef589` 会话页列出 3 名成员：阿构/架构师 idle、阿后/后端 idle、阿测/qa-engineer-copy running；点击阿构进入 `#/chat/t_62bf8107/m_a75158f005fe`，聊天页可加载。
- 主导航「数据」；attention 1 与四组面板此前通过。
- `#/sessions` body 实际渲染为项目列表（redirect 生效，hash 仍保留 #/sessions）。
- 团队卡显示「正在接管 4 个项目」；项目列表/团队数据可见。

### 未完成

- 点击「正在接管 4 个项目」过滤后 iframe 被关闭，未能记录过滤后的项目列表；需要重新打开确认。
- 活动页顶部四类计数与 attention 面板一致性未测。

截图：`final52/sessions.png`。

### 结论

**核心 IA/会话/attention 已通过；团队卡过滤点击与活动页计数仍未完成复验。**

---

## t229 复测

### 通过

- 活动页顶部四类计数：`0 待批准 / 1 待阻断?（被阻塞 1）/ 0 待回答 / 0 失败`，与 attention 面板的 `待批准0/被阻塞1/待回答0/失败0` 一致。
- 项目概览按钮已出现「看板 / 成员会话 / 设置」项目内入口（不是旧团队路由/全局 sessions）。

### 仍红

1. **项目头部仍显示错误（high）**：`#/projects/ws1_87980c0ef589/overview` 头部为：
   `ws1_87980c0ef589 / — · 接管团队 未选 · 运行 running`
   没有显示项目显示名、目录、接管团队；`projects.get` 实际返回 team=t_62bf8107/displayName。头部仍只读 projectKey/空字段。
2. 团队卡「正在接管 4 个项目」点击过滤未完成复验（上一轮点击后面板关闭）。

截图：`final53/project-header.png`。

### 结论

**仍必须修，不能交付。** 活动计数一致；项目头部字段仍丢。

---

## t230 复测

### 通过

- 项目头部显示完整：`_team-test / d:/projects/_team-test · 接管团队 研发小队 · 协作测试 · 运行 running` + 打开看板/暂停；不再只显示 projectKey。
- 概览「看板」→ `#/projects/ws1_87980c0ef589/board`；「成员会话」→ `/sessions`；「设置」→ `/settings`，均为项目内路由。
- 团队卡「正在接管 4 个项目」点击后跳 `#/projects?team=t_62bf8107`，项目列表只显示该团队接管的 4 个项目。
- 项目会话页、attention 1/四组、活动四类计数 `0/1/0/0` 一致（t228/t229 已验证）。

### 结论

**通过（项目头部 + 项目内跳转 + 团队过滤 + 回归）。**

截图：`final54/header.png`。
