# 架构

## 1. 总体

```
DSH 宿主
 └─ 插件 @local/dsh-team-console
     ├─ Host（index.js + lib/*）       持久化、运行编排、桥接口
     ├─ Client（client.js，由 ui/assembly.js 构建）  侧栏面板，加载 iframe
     └─ public/（prototype 构建产物）  iframe 内的 UI（app.js + views-*）
```

- iframe 与父页通过 `postMessage` 桥通信，父页白名单代取数据，**token 不进入 iframe**；
- 静态资源由 Host 的 `/api/team-console/ui/*` 提供（`cache-control: no-store`）；
- 数据目录：`$DSH_HOME/data/team-console`（可用 `defaultDataDir` 覆盖）。

## 2. 对象模型

| 对象 | 关键字段 | 说明 |
|---|---|---|
| Project | projectKey、displayName、rootPath、teamId、runId、runState、revision | 项目 = 工作对象；同目录幂等 |
| Team | id、displayName、leaderId、sharedPrompt、sharedNotes、members[]、archived、revision | 现成配置；可接管多个项目 |
| Member | id(m_+hex)、displayName、profile{prompt,model,tools,skills,persona}、roleId? | 成员自带配置；roleId 仅模板来源 |
| Role | id、roleName、displayName、prompt、tools[]、skills[]、persona、provider/model、enabled | 镜像角色只读，编辑生成副本 |
| Run | id、projectKey、projectRoot、teamId、state、tasks[]、members[]、blocked、worktreeMode、worktrees[] | 一次执行 |
| Task | id、title、state、boardTaskId?、proof? | 可绑定官方任务板 |
| Session | sessionId（每成员一条） | 常驻会话，name `tc-<team>-<member>[-rN]` |

不变量：

- 同一项目最多 1 条 active run（staged/running/paused）；
- 团队在项目上的接管冲突用 `tc/conflict`，不静默建第二条；
- 运行状态机：staged → running ⇄ paused → stopped；失败/取消为终态。

## 3. 存储布局

```
$TC/
├─ layout.json                 版本、lastWriter、incidents
├─ teams/<teamId>/team.json    + audit.jsonl
├─ roles/<roleId>.json         + index.json（镜像/用户角色）
├─ skills/<id>/SKILL.md        自定义技能
├─ projects/<key>/project.json
├─ projects/<key>/WORKFLOW.md   tracker/workspace/agent/hooks/body
├─ runs/<key>/<runId>/         run.json、events.jsonl、messages.jsonl、inbox.json
│    ├─ tasks/<taskId>/proof.json
│    └─ wt/<taskId>/            git worktree（非 git 项目为普通目录）
├─ members/<memberId>/home.json
├─ members/<memberId>/chat.jsonl
├─ members/<memberId>/<projectKey>/memory.jsonl
├─ usage.jsonl · memory-audit.jsonl
└─ settings/pricing.json · budget.json
```

## 4. 桥接口（106 个方法）

- 入口：`POST /api/team-console/api`，父页按白名单转发；
- 参数：接受 `(a,b,c)` 位置参数或对象，Host `args-normalize` 统一归一；
- 快照类：`console.snapshot`、`projects.get/list`、`runs.get/snapshot/listAll`、`sessions.list`、`agents.live/summary`、`health.lights`；
- 写操作：`teams.*`、`members.*`、`roles.*`、`projects.*`、`runs.*`（launch/approve/pause/resume/stop/block/resolveBlock/gc）、`data.*`；
- 前端只在 `verify` 的 `audit-bridge` 全绿时才算接得上。

## 5. 关键流程

**建项目 → 接管**
`projects.create` → 校验目录/团队 → 写 project.json + 默认 WORKFLOW → `runs.launch` 建 staged run → 项目页批准 `runs.approve` 拉起成员会话。

**一次执行**
任务（可选）→ worktree（git 项目）→ 成员会话 → 事件/消息落盘 → `runs.proof` 采集证据 → stopped 后 `runs.gc` 清理（先存 dirty.patch）。

**决策回流**
`runs.block`（原因/时间/任务）→ `console.attention` 聚合 → 顶栏徽章/面板 → `runs.resolveBlock`（清 blocked 并 resume）。

## 6. 模块地图（plugin/lib）

| 模块 | 职责 |
|---|---|
| store.js / lock.js / fsx.js | 原子写、CAS、单写者锁、quarantine |
| launch.js | RunManager：launch/approve/pause/resume/stop/blocked/gc/proof |
| worktree.js | per-task worktree、dirty patch、清理 |
| project.js / project-lifecycle.js / project-aggregate.js | 项目键、生命周期、聚合投影 |
| agent-host.js | 子会话拉起、任务板、投递、中断 |
| member-chat.js / member-write.js / roles-store.js | 成员常驻会话、成员写规则、角色 |
| skills.js / builtin-roles.js | 技能目录（dsh/plugin/custom）、43 内置角色 |
| usage-ledger.js / pricing.js | 用量与成本 |
| inbox.js / approvals.js / goal.js / memory.js | 收件箱、审批、目标、记忆 |
| ui-static.js / args-normalize.js | 静态 UI、入参归一 |

更细的历史推导见 `archive/02-data-model.md`、`archive/06-monitor-spec.md`、`archive/07-collab-spec.md`。

