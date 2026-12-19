# 39 · UI 最终复验（t131 后，0.9.8）

> 任务：`t109`（qa）· 真实 DSH `0.3.0-rc.2` 冷启动 `0.9.8`；干净 Chrome + 页面认证；1600×1200
> 资源戳：`?v=0.9.1-t131`；Host health `0.9.8`
> 时间：2026-12-16 09:00–09:08（Asia/Shanghai）
> 截图：`screenshots-e2e/final2/10-demo-overview-1600.png`、`11-demo-members-1600.png`、`01-home-*.png`

---

## 0. 结论

**仍需修改，不能写“可以交付”。**

t131 已通过：
- 资源戳 `?v=0.9.1-t131`；health `0.9.8`；
- 12 个新 API HTTP 全 200；
- **F1 已修**：demo `t_781b032e`（run state=stopped）概览正常，无 `label` 崩溃；
- **F5 通过**：T90 无 Run 看板显示「暂无运行 + 拉起」；
- 状态条 `收件箱 0` 有值。

剩余：
- **F2（high）**：成员页仍卡「读取 members.get…」；左列表 3 人可见，但无 10 组编辑、保存/刷新/dirty 无法测；超过 10s 仍未回包。
- **F3（medium）**：状态栏 `UI v0.9.8-t131 · Host —`，footer `0.9.8-t131`；没有分开显示 `UI ?v=0.9.1-t131` 与 `Host 0.9.8`。
- **F4（medium）**：`as-of —`、`预算余量 —`、`待审批 —`；只有 `待审批 —` 带 unsupported title，`as-of`/预算没有 title。

---

## 1. F1 demo 概览 — ✓

打开 `#/teams/t_781b032e/overview`：

- 页面显示「健康检查 通过 / 当前项目最近运行：已停止 / 成员速览 / 团队配置 / 定义与运行态」；
- 没有 `页面渲染失败`；`tabs` 8 个可见。
- 修复点：`MEMBER_RUN_STATUS_META` 已覆盖 stopped（t131）。

截图：`10-demo-overview-1600.png`（t130 版仍可代表布局；t131 DOM 已验证）。

---

## 2. F2 成员页 — ✗（high）

打开 `#/teams/t_781b032e/members`：

```text
成员 3
architect · architect
qa-engineer · qa-engineer
follow-e2e · qa-engineer
专业配置
members.get / members.upsert
读取 members.get…
```

- 左列表正常，但中间编辑器 **10 组字段不出现**；
- 等待 >10s 仍是「读取 members.get…」；没有错误提示/超时结束；
- 因此无法执行：改 6 字段（displayName/skills/writeScopes/promptAppend/limits/notes）→ 保存 → 刷新；也无法测 dirty 切人确认；
- 直连 `members.get` 200；问题在 UI 的 `members.get` 回包/超时链路，t131 的 10s + AbortSignal 未使页面恢复。

截图：`11-demo-members-1600.png`。

---

## 3. F3 版本展示 — ✗（medium）

页面状态栏：

```text
健康   as-of —
phase-1 · DEMO
UI v0.9.8-t131 · Host —
```

footer：

```text
Host teamConsole · 0.9.8-t131 数据保存在本机 localStorage...
```

期望：`UI ?v=0.9.1-t131` 与 `Host 0.9.8` 分开且 Host 正确；当前 Host 显示 `—`，资源戳/UI 版本混在一起。

---

## 4. F4 状态条 — ✗（medium）

```text
as-of
—
收件箱
0
预算余量
—
待审批
—
```

- 收件箱有值 `0`；
- `as-of —`、`预算 —` 没有 title；
- `待审批 —` 有 title（官方任务板不可用）；
- 不符合“有值或 `—` + title”的统一要求。

---

## 5. F5 无 Run 看板 — ✓

T90 `t_76b2620d` 看板：

```text
当前项目暂无运行记录；该团队可能在其他项目运行过，可在「项目」页查看。
还没有运行记录
拉起团队
```

满足要求。

---

## 6. API / console

- health 200 `version=0.9.8`。
- 12 个新方法（members.get/upsert/setRole、inbox.list、approvals.list、budget.get、tasks.gate、templates.list、data.exportCsv、runs.memberMessages、runs.sendMessage、context.summary）：HTTP **全 200**；部分业务为 unsupported/empty/unknown。
- 首页 console error/exception 0；成员页卡住未产生 HTTP 400/forbidden；无 401/405。

---

## 7. 必须修项（附文件:行号）

### F2（high）members.get 回包悬挂
- `public/assets/host.js` remote `members.get` / `public/assets/app.js` 父页 `onMessage`（约 `host.js:1201`、`ui/assembly.js` 的 `members.get` 分支）。
- 现像：UI 一直「读取 members.get…」>10s；直连 200。需要确认 reply 实际 `postMessage` 是否成功、`pending` 是否清理、AbortSignal 超时是否触发 UI 错误/reload。
- 修后必须验证 10 组编辑器、6 字段保存→刷新、dirty 切人确认。

### F3（medium）版本显示
- `public/assets/app.js` 状态栏/页脚（约 `app.js:197`）：应分别显示 `UI ?v=0.9.1-t131` 与 `Host 0.9.8`，当前 Host 为 `—`。

### F4（medium）状态条填充
- `public/assets/app.js` 状态条（约 `app.js:213`）：`as-of`/预算没有 title；应有值或 `—` + title/来源。

---

**最终结论：需修改（F2 high）。** F1/F5 已通过；成员编辑区仍无法加载，F3/F4 仍不达标，不能交付。修 F2 后重跑成员 6 字段/dirty；F3/F4 按上述行号补。
