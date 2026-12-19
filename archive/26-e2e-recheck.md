# 26 · 路由修复复核 + E2E 重跑（t66）

> 任务：`t66`（qa）· 只读 + 仅新增本报告
> 环境：真实 DSH `0.3.0-rc.2`（Host PID 29612）；profile `desktop`；`@local/dsh-team-console@0.8.6` 已安装/启用；干净 Chrome profile + 页面认证（CDP）
> 时间：2026-12-15 09:36–09:56（Asia/Shanghai）
> 截图：`e2e66-list-1440.png`、`e2e66-board-1440.png`、`e2e66-board-600.png`、`e2e66-600.png`（均在 `C:\Users\ADMINI~1\AppData\Local\Temp\tc-review-808df0dc\`）

---

## 0. 结论

**仍需修改。不能写“可以交付”。**

B1（桥 405）和 B3（“只读”文案）已修好，但重跑 E2E 发现 **5 个新的功能性问题**，其中 3 个 high、2 个 medium：

- **F1（high）**：团队列表选「全部项目」打开看板时，**任何 Run 都不显示**（`loadBoard` 把同一个 `runs` 数组清空，`scoped` 与 `runs` 同引用）。切到具体项目才显示。
- **F2（high）**：看板「拉起（staged）」不写 projectRoot 时，新 Run 落到 `default` 项目；随后 `projects.list` 才出现 default，且受 F1 影响，用户在「全部项目」看不到新 Run。
- **F3（high）**：运行页「暂停」返回「运行操作完成：pause」，但 Run 仍是 `running`、`pausedAt=null`、没有「恢复」按钮；到停止前状态链 `paused → running` 未成立。
- **F4（high）**：沟通/时间线/群聊不按项目过滤，直接取所有项目里**最新一条 Run**；因此已有 selftest 4 条消息被新的 default Run 盖掉，群聊显示错误 Run，发送 `@architect 在吗` 得到 `tc/no-session`，只显示错误、没有 delivered/failed 表。
- **F5（medium）**：成员新增时模型留空（UI 标「可空」）→ Host 返回 `tc/validation overrides.model 必须是对象`；填模型才能添加。
- **F6（medium）**：一句话修改的「diff 预览」只改 goal；没有加人/改名/改提示词/删人的 diff/应用入口（t48 第 4 项未覆盖）。
- **F7（medium）**：`startedAt` 在 run.json/看板为空（显示 —）；实际成员已 started/running。另有沟通页无「未读」筛选、成员页无成员卡任务计数（task item 5 口径）。

---

## 1. B1 路由 — ✓

| 检查 | 结果 |
|---|---|
| `POST /api/team-console/api`（页面认证） | **200 `{ok:true, result:{ok:true, version:'0.8.6', layoutVersion:2, readOnly:false}}`** |
| 旧 `/team-console/api` | 不再被面板请求；页面请求全部新前缀 |
| 面板打开 | **不再出现“读不到 Host 服务 405”**；显示团队列表、当前 1 个团队 `t_781b032e`、筛选器 |
| `console.snapshot` | 200，teams=1（清理后），layoutVersion=2 |

截图：`e2e66-list-1440.png`。

---

## 2. 团队 CRUD — ✓（主流程）

真实 UI 完成：

- 新建「E2E 验收团队」→ 自动打开详情；团队数 1→2。
- 改名「E2E 验收团队-改名」→ 标题/列表更新，revision 8。
- 复制 → 新团队 `t_d998cb34`，成员复制；归档 → 状态「已归档」；再次删除（勾选不可恢复）→ 物理删除，`teams/` 无 `t_d998cb34` 残留。
- 刷新列表/页面后团队仍在。
- 审计：设置页 8 条记录（create/update/member.upsert/remove），改名后历史保留。

---

## 3. 成员与角色 — ⚠ 部分

| 操作 | 结果 |
|---|---|
| 添加成员（填模型） | ✓ `arch-e2e`、`qa-e2e` 添加成功 |
| 添加成员（模型留空，UI 标可空） | **✗ `tc/validation overrides.model 必须是对象`**（F5） |
| 编辑/改名 | ✓ `arch-e2e` → `arch-e2e-renamed` |
| 停用/启用 | ✓ 需确认弹窗；状态 是/否 |
| 删除成员 | ✓ 勾选不可恢复后移除；列表/审计同步 |
| 角色库 | ✓ 镜像 8 个只读；新建「E2E 验收角色」、编辑显示名、删除均成功（user 角色） |
| 角色审计 | 成员/团队变更审计可见；角色变更不在团队审计（按现有设计） |

---

## 4. 一句话建团队 / 修改 — ⚠ 部分

- **建团队**：一句话「4 人研发团队，负责 Python 后端 + 前端管理页，能跑测试」→ 草案 3 名成员（backend/frontend/qa）→ 可编辑成员/访谈字段 → 保存；`builder.apply` 原子创建 `t_0a514b78`（3 成员）。
- **访谈**： modal 有 6 个访谈字段，但本轮未填答案；保存按空值走默认；没有看到 assumptions 摘要。
- **一句话修改**：设置页打开「一句话修改（diff 预览）」只有一个“一句话描述”，**只生成 goal patch**；没有加人/改名/改提示词/删人的 diff/应用入口（F6）。

截图：`e2e66-board-1440.png`（团队列表/看板可见）。

---

## 5. 协作 — ✗

- 沟通页/时间线/群聊能打开，但 **Run 选择错误**：
  - 沟通页显示 `r_mxo1k1uf209ab7`（default）而不是用户选中的 selftest `r_mxo0g6di62c58e`；
  - 直接向 Host 查询 selftest `runs.messages` = **4 条**，UI 群聊初始显示 0 条/错误 Run；
  - 发送 `@architect 在吗` 得到错误 `tc/no-session 成员尚未激活（无 sessionId）`，没有结构化的 delivered/failed 卡片；
  - 没有「未读」筛选项；成员页是表格，无成员卡任务计数（F4/F7）。
- 时间线显示 default Run 的 2 条事件，`derived` 标记正确，但同样不是 selftest 的 9 条事件。

---

## 6. 看板与运行 — ✗

- **F1**：项目筛选「全部项目」→ 看板 `.run.state=无 Run`；切到 `selftest` 才出现 `r_mxo0g6di62c58e`。根因 `ui/panel.js:335-338`：
  ```js
  const scoped = projectFilter === 'all' ? runs : runs.filter(...)
  runs.length = 0
  runs.push(...scoped)
  ```
  当 `all` 时 `scoped === runs`，先清空自己。
- **F2**：在 demo 看板点「拉起」不填 projectRoot → 新 `r_mxo1k1uf209ab7` 写入 `runs/default`；项目筛选先显示 default 后又被 F1 隐藏。
- **F3**：点击暂停 → banner「运行操作完成：pause」，但看板仍 `run.state = running`，成员 `idle`，按钮仍是暂停/停止；Host `run.json` 的 `pausedAt` 仍 null，没有 resume 可用。随后停止成功 → stopped，sessionId 可见。
- **F7**：`startedAt` 看板始终 `—`；`run.json` 没有顶层 `startedAt`，但成员 startedAt/会话存在。
- 已显示：sessionId（architect/qa）、`Token 四桶 —`、`缓存 — derived`、`无 tasks[] N/A`、成员快照；这些 N/A 标注正确。

---

## 7. 持久化 / layout — ✓（部分流程）

- `layout.json` `layoutVersion=2`；`quarantine` 空；data 仍含 `t_781b032e` 与 selftest run。
- `plugin_manager remove_bundle @local/dsh-team-console` → 入口消失；`install_bundle link:...` → 入口恢复、团队列表回来；data 未删。
- **未杀宿主进程**（按任务要求页面刷新）；因此未做真实 DSH 进程重启。

---

## 8. 诚实性 / 数字溯源 — ⚠

- N/A/derived 标记存在：Token/缓存/任务/进度 —，`derived`；无假 Token。
- 但 `startedAt —` 与实际 startedAt 矛盾（F7）；沟通页消息 Run 错误，无法作为 5 处数字的可信来源。
- 一句话建团队 3 名成员，而输入说“4 人”；至少应有 3–5，未作为 blocker。

---

## 9. 质量 — ✓（除暗/浅未完整）

- 1280 / 900 / 600：`scrollWidth=clientWidth`，无横向溢出；600 截图 `e2e66-600.png`。
- JS console error 0、未捕获异常 0。
- Log.error 中 **无 405**（旧问题已消）。
- 暗色/浅色：本轮未切换 DSH 主题完成双主题数据页验证；作为剩余项。

---

## 10. 卸载回归 — ✓

- remove_bundle：入口消失（`entry:false`）。
- install_bundle：入口恢复（`entry:true`），团队列表/`t_781b032e` 可打开。
- data/layout 保留（layoutVersion=2）。
- 恢复后 bridge 正常；F1–F7 仍存在。

---

## 11. 必须修项

### F1（high）全部项目看板清空 Run 数组

`ui/panel.js:335-338`，`all` 分支的 `scoped` 与 `runs` 同引用，`runs.length=0` 清掉结果。改为 `runs.slice()` 或先复制再清空。

### F2（high）拉起 Run 默认 projectKey=`default` 且 UI 不选择

`ui/panel.js:440-444` 只传 projectRoot；空值走 `lib/launch.js:213-217` 的 `default`。应由当前项目/必填 projectRoot/项目选择器决定；`projects.list` 需在拉起前包含 default 或禁止空项目。

### F3（high）暂停不落状态 / 无法恢复

`ui/panel.js` 点击暂停后 banner 成功，但 Host run 仍 running、pausedAt null、无恢复按钮。检查 `lib/launch.js:368-390` 的保存/状态与 UI `loadBoard` 刷新；补 staged→running→paused→running→stopped 的端到端断言。

### F4（high）协作页选 Run 不按项目过滤

`ui/panel.js:371-378` 取所有项目最新 Run；应使用 `projectFilter` 或当前 Run，沟通/时间线/群聊共享同一选择。否则消息/时间线/投递都落到错误 Run。

### F5（medium）成员模型留空被 Host 拒绝

UI 标「可空」，但 `members.upsert` 收到 `overrides.model=null` 报 `tc/validation`。允许 null/省略，或在 UI 用角色默认模型填充；补空模型添加测试。

### F6（medium）一句话修改只有 goal

`ui/panel.js:436-439` 只 patch goal；t48 要求的加人/改名/改提示词/删人 diff/应用+审计未实现。需接 `builder.parseIntent`/diff 或明确降级为“只改目标”。

### F7（medium）startedAt/未读/成员卡

`startedAt` 应在 approve 时落到 run 顶层并显示；沟通页补「未读」筛选；成员页/成员卡补任务计数，或明确交付口径为表格无卡片。

---

**最终结论：仍需修改（F1–F4 high）。** B1/B3 已修，但真实 DSH 的看板/运行/协作仍有阻塞性缺陷；修复后重跑 t66 与 t48 的 2–6、8–9，才能写“可以交付”。
