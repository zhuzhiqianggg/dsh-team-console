# 47 · 夜间工作报告（2026-12-16 23:50 → 12-17 00:2x）

> 一句话：**代码侧已收口并全部自测通过**；剩下唯一一步是你在早晨冷启动 DSH，然后在界面上点五次。

## 1. 今晚实际完成

| 项目 | 结果 |
|---|---|
| 冒烟 3 个 blocker | 全部修复（见 §2） |
| UI 调用但 Host 缺失的方法 | 12 个补齐（含 `teams.duplicate/unarchive`、`members.rename/setEnabled/summary/rebuildSession`、`runs.snapshot/timeline/retryMessage/abort`、`audit.recent`、`console.teamCount`） |
| 前端原型专用调用 | remote 模式不再调用；导出/导入改走真实 `data.export/import`；`loadSample/resetAll` 在 remote 明确提示不支持；错误页重置按钮隐藏 |
| 桥一致性审计 | 新增 `scripts/audit-bridge.mjs`，当前 **MISSING 0 / PASS** |
| 事故守卫 | `lib/inbox-message.js`、`scripts/check-session-log.mjs`、`test/t159`（5 例） |
| 全量测试 | **178/178**（连跑稳定） |
| 静态检查 | `check.mjs` **15/15**、`build:client` 一致 |
| 版本 | 插件 **0.10.7**、界面资源 `?v=0.9.1-t161` |

## 2. 三个 blocker 具体改法

1. **`members.chat` 名字非法**（`INVALID_AGENT_NAME`）
   - 根因：`tc:${teamId}:${memberId}` 含冒号，DSH agent name 不允许；
   - 修复：新增 `memberSessionName()` → `tc-<team>-<member>[-r<n>]`，非法字符转 `-`、≤64 字符；
   - 测试：t142 断言首建/续聊/重建名字均合法且不含 `:`。
2. **4 个未注册方法**：`members.list`、`runs.delete`（RunManager 已有，补桥）、`audit.recent`、`console.teamCount`。
3. **`sendMessage` 误投**：仅 `running/paused` 接受投递（`tc/run-not-active`）；指定成员不在本 run → `tc/no-session`，**绝不回退 root**。

## 3. 早晨你要做的（5 步）

1. 双击桌面「DeepSeek Harness 启动器.vbs」冷启动（Host 从 0.10.6 → 0.10.7）；
2. 打开「团队控制台」，左树找「研发小队 · 协作测试」（`t_62bf8107`）；
3. 点成员「阿构」→ 发一句「你好」→ 刷新 → 消息还在；
4. 团队 → 拉起 → 项目选 `D:\Projects\_team-test` → 批准 → 看板出现 3 个成员状态 → 活动面板看「运行中 N」；
5. 角色库 → 软件研发 → 随便装 2 个角色 → 出现在列表并可打开详情。

## 4. 自检命令（不看界面也能确认）

```powershell
cd D:\Projects\_planning\team-console\plugin
node --test                     # 期望 178/178
node scripts/check.mjs          # 15/15
node scripts/audit-bridge.mjs   # PASS（MISSING 0）
```

## 5. 已知未完成（不影响上述 5 步）

- 端到端"成员真的在项目里改代码并让测试变绿"需要真实拉起后验证（等冷启动后的 e2e）；
- 成员卡片（非表格）状态行、活动面板 <700 单列、4 张截图；
- approval「成员回问」通道仍未接（显示 `unsupported` + 原因，不假装）；
- token 多数 `available:false`（依赖宿主 result.usage），成本需 `settings/pricing.json`。

## 6. 夜间自测记录

- `node --test`：178/178（含新增 t159 事故守卫 5 例、t161 补齐方法 5 例）；
- `audit-bridge.mjs`：registered 84 / used 74 / MISSING 0；
- 修复过程也修了两个测试脆弱点：t142 的 60ms 等待改轮询；t161 成员 id 生成改为 `m_`+8hex 符合校验。
## 7. 0.10.9 追加（00:2x）

- `runs.delete` 改为**先归档再删**：`runs/_deleted/<projectKey>/<runId>-<戳>/`，归档失败不动索引（`lib/project.js`）。
- 修 t158 复核发现的 4 个漏洞：消息无 `id`（retryMessage 永远 not-found）、`duplicateTeam` 漏 `member.ext`（写范围丢失）、`rebuildSession` 丢旧 sessionId、`runs.timeline` 忽略 projectKey。
- 测试：新增 `t163`（归档删除 2 例）；`t130` 增加 `runs.delete` 桥断言；`t162`（be）4 例。
- 版本 **0.10.9**，`node scripts/verify.mjs` 全绿（test/check/audit/client 四项）。
- Host 已热加载（`owner.json.producer=team-console/0.10.9`）。
- 剩余：qa 对"归档语义"的浏览器侧复测（单测已覆盖）；截图与 UI 视觉核对。

## 8. 归档语义实测证据（00:23，qa 真实环境）

```
runs/_deleted/ws1_87980c0ef589/r_mxqca67h7d1317-20261216162313/
  run.json      14,710 B   ← id/state/teamId 完整
  events.jsonl   1,980 B
  messages.jsonl 3,252 B
  inbox.json     1,993 B
原目录 runs/ws1_87980c0ef589/r_mxqca67h7d1317 → 已不存在
```

结论：`runs.delete` 在真实环境里"归档→删目录→摘索引"顺序正确，数据可回溯。

## 9. 最终验证（00:25）

`node scripts/verify.mjs`：
- node --test **全绿**（189 例）
- check.mjs **15/15**
- audit-bridge **PASS（MISSING 0）**
- build-client --check **up to date**

版本 **0.10.9** · 界面 `?v=0.9.1-t162` · Host 已热加载（owner.json producer=team-console/0.10.9）。

## 10. 矩阵全绿（00:29，qa 第 11 节）

- `health=0.10.10`；UI `?v=0.9.1-t162`
- `runs.delete` 200 `{deleted:true, archivedTo:'runs\_deleted\ws1_87980c0ef589\r_mxqchzzy78df34-20261216162913'}`；原目录不存在；归档内 run.json/events/messages/inbox 四个 SHA256 与删除前一致
- 不存在 run → `tc/not-found`
- 相关 session 的 `check-session-log` 全部 OK；未直写日志、未碰 captain
- **结论：冒烟矩阵全绿，无剩余红项**

## 11. 最终状态（交给你验收）

```
插件 0.10.10（Host 已热加载，owner.json producer 验证）
界面 ?v=0.9.1-t162
node --test 189/189 · check 15/15 · audit-bridge PASS · client up-to-date
测试团队 t_62bf8107（阿构/阿后/阿测）· 项目 D:\Projects\_team-test
```

一键自检：`cd D:\Projects\_planning\team-console\plugin; node scripts/verify.mjs`

## 12. P0/P1 收口（01:4x，qa 结论：通过，可以交付）

最终版本：**Host 0.10.12 · UI `?v=0.9.1-t177`**，verify 四项全绿。

qa 逐项通过（报告 `t167-p0p1.md` 最终节，截图 `screenshots-e2e/final11/`）：
- 角色页：8 个镜像角色显示「镜像已有」+「查看/编辑」，点击跳 `#/roles/architect`；
- 数据页：`Host 持久化` / `Host 数据目录`，无 localStorage；成本显示 `—`，无 `[object Object]`；
- CSV 四类实际下载成功：teams 482B、members 709B、runs ~819B、audit 656B，文件名 `team-console-*.csv`；
- 回放：runId + 11 事件 + 四 chips；
- 活动 3 秒刷新、运行时间线路由、用量页回归通过。

保留项（非必须）：现有数据没有 0 事件 run，"无事件回放"分支未实际触发，等有样本再补只读回归。

## 13. 终验通过（08:5x，qa：通过，可以交付）

- 版本：**Host 0.10.14 · UI `?v=0.9.1-t182`**（t182 仅修 `<1024` 主导航被整体隐藏的问题，改为横向滚动保留 4 个主项 + 「…」收纳 3 项）。
- i18n：`?lang=en` 下 Usage 表头/指标、Activity 状态、Demand 标题与空态为英文；未翻译处标 `[zh]`（Teams 正文仍中文+[zh]，按约定口径）。
- 键盘：父页 `g` + `t/c/d/a/u` 正常跳转；`?` 帮助列出 g 导航（父页 keydown 已转发进 iframe）。
- 390px：Usage 指标卡 2 列（159+159），chat/activity 无横向溢出。
- 回归：成本 15（配单价+样本）、无事件回放、审批闭环、CSV 四类、角色镜像入口全部通过。
- 证据：`t167-p0p1.md`、`screenshots-e2e/final14/`。

## 14. 项目为主 IA 通过（12:0x，qa：项目主流程可交付）

- 版本：**Host 0.10.19 · UI `?v=0.9.1-t190`**。
- 通过项：新建项目（自动 staged，同目录幂等/换团队冲突）、项目工作区批准→运行中、sessions 行、团队页 5 tabs、旧 `#/teams/:id/runs` 重定向、`_team-test` adopted。
- 修复链：项目页 async 视图未 await → render 支持 Promise；`projects.get` 形状 `{project,team,runs}` 字段映射；`runs.approve` 两参映射（projectKey+runId）；已有项目无活跃 run 时按本次团队补 staged（adopted）。
- 证据：`t185-projects.md`、`screenshots-e2e/final20/`。
- 剩余打磨（t175）：项目工作区六页签、换团队 UI、团队卡片接管计数、旧路由补全。

## 15. 项目为主 IA 完整收口（13:0x，qa：项目工作区可交付）

- 版本：**Host 0.10.20 · UI `?v=0.9.1-t199`**。
- 看板：项目名 `ws1_36038473790b · approve-test`，质量闸「未配置 · 任务板未接入」，无 tc/validation、无 undefined。
- 沟通：6 条消息正文/时间正常，发送者「—」、状态「未知」，无 undefined。
- 设置：无活跃 run 时可直接换团队；停止后切换成功（projects.get.teamId 已变更）。
- 项目列表/团队接管计数/导航点击/旧路由/sessions 全部通过。
- 关键修复链：projects.list 数组读取；parseHash 支持查询参数；run.id→runId 统一；messages content→text 归一；mutate 只读方法不再 load（消除递归重渲染）；bootError 只留核心写操作；质量闸无任务不调用 tasks.gate。

## 16. 角色库完整配置（14:0x，qa：通过）

- 版本：**Host 0.10.23 · UI `?v=0.9.1-t211`**。
- 左树：单一角色树（分类折叠 + 本地角色组），搜索过滤；页头徽章「已安装 N」。
- 编辑器：基本/提示词/工具/技能/成员/高级 六页签；提示词自动补拉 roles.get。
- 技能：catalog 24 项（dsh 15 + plugin 9），可搜索/勾选/导入 SKILL.md/删除自定义；DSH 内置只读（tc/forbidden）。
- 镜像语义：镜像角色只读，保存生成副本并提示一键把成员切到副本（members.setRole）。
- 下发：run.members[].skills 快照 + systemPrompt「可用技能」；实测阿测 role=qa-engineer-copy skills=['db-ops']。
- 修复链：roles.update 桥映射 patch；技能双通道收集；MEMBER_ID_RE 8→8..16 hex（潜伏校验 bug）；roles.skills 只读白名单（消除递归）。

## 17. 角色人格自动补齐 + Symphony P0 收口（01:0x，qa：通过）

- 版本：**Host 0.10.26 · UI `?v=0.9.1-t224`**。
- 角色：43/43 补齐 persona（7 字段）与技能（23 个空技能角色补 50 条真实技能）；启动注入 `members[].persona` + systemPrompt；编辑器人格表单 + 摘要 + 技能计数。
- P0：WORKFLOW（tracker/workspace/agent/hooks/body，get/set/重置）、per-task worktree（git 才隔离，非 git 标 none）、proof（命令/exit/diffStat/sha256，Host 采集）、终态清理（dirty patch 优先，绝不删 projectRoot）、blocked（持久化 + 解决恢复）。
- 样本：`make-symphony-sample.mjs`（Host 停时可生成）+ 直写样本（Host 运行时）。
- 修复链：roles persona schema、enrich 脚本、proof 对象格式化、blocked 横幅/恢复、WORKFLOW 嵌套载荷与 body 字段、members 数量归一、projects/workflow Proxy 陷阱、清理入口状态列表、gc toast 详情。
- 证据：`t214-persona-symphony.md`、`screenshots-e2e/final49/`。

## 18. IA 收敛与流程体检（01:4x，qa：通过）

- 版本：**Host 0.10.26 · UI `?v=0.9.1-t230`**；导航 项目/团队/角色库/数据（活动/用量/需求在「…」）。
- 会话归项目：项目工作区六页签（概览/看板/成员/会话/时间线/设置），按成员列会话可进 `#/chat/:team/:member`。
- 「需要你处理」：`console.attention` 聚合 blocked/审批/提问/失败；顶栏徽章 + 面板四组 + 活动页计数（实测 0/1/0/0 与面板一致）。
- 项目头部绑定真实显示名/目录/接管团队/运行状态 + 主操作；概览入口全部改为项目内路由。
- 团队卡「正在接管 N 个项目」过滤；`#/sessions` 重定向项目页。
- 关键修复：`projects` remote 代理漏 `get/setTeam`（头部空数据根因）、项目会话成员三级兜底、applyLanguage 覆写「数据」、sessions 页 `h` 未定义、概览旧路由链接。
- 文档：`51-system-flow.md`（对象模型/主流程/唯一口径/剩余结构性问题）。
- 证据：`t214-persona-symphony.md`、`screenshots-e2e/final54/`。

## 19. 聚合收口（02:1x，qa：Network 通过）

- 版本：**Host 0.10.29 · UI `?v=0.9.1-t233`**。
- 启动：一次 `runs.listAll`（此前逐项目 `runs.list`×7；根因是父页桥白名单漏了 `runs.listAll` 且回退静默）。
- 项目页：只有 `projects.get`；无 `runs.get/snapshot/getGoal/tasks.gate`（聚合模式显示「未配置」）。
- 数据契约：`projects.get` 顶层 tasks/tasksCount/blocked、members/null+reasons、nextAction、sessionsCount；`projects.list` 带 tasksCount/blocked。
- 前端：主按钮用 nextAction；成员/会话只用聚合；看板用 runs[].tasks；删除 detailCache 与三级兜底。
- 证据：`t192-aggregation.md`、`screenshots-e2e/final58/`。

## 20. 任务板投影接入（第一步，0.10.30）

- `projects.get` 内部读 `agentTeams.listTasks(pickParent)`，按 task.id 合并：命中 → source:'board' + 板上 status；未命中 → source:'snapshot'；
- 顶层 `tasksSource: board|mixed|snapshot`；读不到板 → `tasksProjectionReason`（不污染 reasons）；
- 局限：run 与板任务没有显式绑定，只有 id 相同才合并；要完整统一需"发起运行时在板上建任务并记录 taskId"。
- 验证：verify 全绿；qa 待验。

## 21. 任务来源统一（0.10.30–0.10.32，qa 通过）

- `runs.launch` 为每个 tasks[] 在官方板建任务并写 `boardTaskId`（拿不到板 → boardError，不阻断拉起）。
- `projects.get` 优先按 boardTaskId 合并，其次 id；命中 → `source:'board'` + 板上状态；顶层 `tasksSource: board|mixed|snapshot`。
- 修了聚合层丢弃 boardTaskId 的真 bug；新增 `test/t195.test.mjs`（stub 板）证明合并路径；`npm test` 228/228（t195 已入清单）。
- 环境限制：当前 Host 会话未启用官方任务板 → boardError "enable Agent Teams for this Session"，如实暴露不编造。

## 22. 团队模型最终收口（0.10.33–0.10.37 / t244，qa 通过）

- 团队 = 队长 + 成员（profile：提示词/模型/工具/技能/人格）+ 共享上下文（sharedPrompt/sharedNotes）；项目启动时指定团队。
- 角色降级为模板：`teams.templates()` 43 个内置（中文分类）、`teams.create({fromRole})` 一键生成团队（1 成员+队长），`#/roles` 重定向团队页。
- 成员 profile 自包含；roleId 仅作模板来源记录；旧成员读取时从角色回退，保存后固化。
- 修：内置角色技能白名单误杀（archify 等插件技能）→ 加载只校验类型；模板去重（镜像/copy 排除）；添加成员从模板取 roles.get 详情（避免空 prompt）。
- 证据：t239-unified.md、screenshots-e2e/final61–67。

