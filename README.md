# Team Console · DSH 团队控制台插件

把「项目 → 团队 → 成员会话 → 任务/证据」串成一个可操作的 AI 编程工作台，作为 DSH 插件运行。

- 版本：**Host 0.10.34 · UI `?v=0.9.1-t240`**
- 状态：日常可用的核心链路已验收；扩展项（GitHub Issues 适配、自动合并）有意不做
- 代码：`plugin/`（Host + Client）、`prototype/`（前端唯一源，构建后同步到 `plugin/public/`）

## 一分钟上手

1. DSH 侧栏打开「团队控制台」；
2. 「项目」→ 新建项目：填名称、目录、选接管团队 → 自动生成 staged 运行；
3. 项目工作区点「批准并启动」；
4. 看板看任务/证据，会话看每个 agent 的对话；
5. 顶栏「需要你处理 N」汇总 blocked / 审批 / 提问 / 失败；
6. 卡住时在项目看板点「解决并恢复」。

## 核心概念

```
项目（目录 + 目标 + 执行团队）
  └─ 团队（队长 + 成员 profile + 共享上下文，可接管多个项目）
      └─ 运行 Run（staged → running ⇄ paused → stopped；一个项目同时只有 1 条 active）
          ├─ 任务 Task + 证据包 proof.json
          └─ 成员会话 Session（每个 agent 一条常驻会话）
```

- **会话是成员级的**，不是项目级、也不是每条 run 一条；
- **团队是能力池**，不绑定单个项目；
- 运行控制、看板、证据都在**项目工作区**，团队页只管团队定义。

## 文档

| 文档 | 内容 |
|---|---|
| [docs/architecture.md](docs/architecture.md) | 对象模型、数据分区、模块与接口 |
| [docs/operations.md](docs/operations.md) | 安装/热加载、验证命令、故障排查、已知限制 |
| [docs/roles.md](docs/roles.md) | 角色模板、技能目录、人格字段 |
| [docs/flow.md](docs/flow.md) | 信息架构、用户旅程、Symphony P0（WORKFLOW/worktree/proof） |
| [docs/delivery.md](docs/delivery.md) | 交付状态、验收证据索引、未做项 |
| [docs/changelog.md](docs/changelog.md) | 版本与关键修复时间线 |

历史过程记录已归档到 `archive/`（评审、修复记录、旧方案），只作追溯，不作为当前口径。

## 快速验证

```powershell
cd plugin
node scripts/verify.mjs        # 测试 + check + 桥审计 + client 一致性
npm test                       # 228 例
node scripts/audit-bridge.mjs  # 前端调用 vs Host 注册
```

## 设计原则

1. **不造假**：取不到的字段给 `null` / `unsupported` + 原因，不补 0、不编名字；
2. **单一数据源**：项目详情聚合 `projects.get`，启动只调一次 `runs.listAll`；
3. **只做有意义的功能**：不堆页面、不做旁路同步；扩展能力先进方案再实现；
4. **可审计**：任务/技能/证据/审批都落盘或进快照。

