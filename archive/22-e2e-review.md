# 22 · M2 全量端到端验收（交付前最后一道闸）

> 任务：`t48`（qa）· **只读 + 仅新增本报告**
> 环境：真实 DSH Desktop `0.3.0-rc.2`（Host PID 29612）；profile `desktop`；插件 `@local/dsh-team-console@0.8.5` 已安装/启用；干净 Chrome profile（1440×1200，CDP）通过 browser-session 认证访问 `http://127.0.0.1:62701/`
> 时间：2026-12-15 09:26–09:40（Asia/Shanghai）
> 截图：`C:\Users\ADMINI~1\AppData\Local\Temp\tc-review-808df0dc\e2e-plugin-bridge-405.png`（1440）、`e2e-405-600.png`（600）

---

## 0. 结论

**需修改（blocker）。不能交付。**

- **B1（blocker）**：真实 DSH 里团队控制台面板一打开就是 **「读不到 Host 服务 · Host 桥返回 HTTP 405（/team-console/api）」**。`POST /team-console/api` 稳定 405，`GET` 404；`/api/team-console/api` 404。桥路径与 DSH `0.3.0-rc.2` 的 `/api` 前缀路由不匹配。入口和面板外壳存在，但**没有团队列表/空态**，后续 CRUD、协作、看板、运行、持久化 UI 全部无法开始。
- **B2（consequence）**：2–6 项无法验证（不是“通过”）。这不是测试遗漏，而是被 B1 阻断。
- **B3（medium，诚实性）**：面板标题仍是「只读 · Host teamConsole」，但插件已支持团队/成员/角色/数据写操作；文案与实际能力矛盾。
- 7 项部分：插件 remove/install 后数据仍在，layoutVersion=2、quarantine=0、owner 存在；但**未做真实 DSH 进程重启**（会杀掉当前测试宿主/本会话）。
- 8/9 项无法在有数据的 UI 上验证；error 页 1280/900/600 无横向溢出，但 console **Log.error 有 405**，不满足“0”。
- 10 项卸载回归可做：remove 后入口消失；install 后入口恢复；数据仍在。但恢复后仍是 405。

---

## 1. 入口与骨架 — ✗（blocker B1）

- 点击左栏「团队控制台」按钮后，侧栏/主面板出现标题「团队控制台」、筛选器「全部项目」、数据/角色入口。
- 面板内容为错误态：
  > 读不到 Host 服务  
  > Host 桥返回 HTTP 405（/team-console/api）  
  > 原因已由 Host 返回；下一步：刷新或重试，仍失败请检查 Host 服务。
- **没有团队列表**、没有真实空态、没有「新建团队」可用入口；`hasList` 仅是 `.tc-page` 外壳，不是列表。
- 截图：`e2e-plugin-bridge-405.png`。

### 路由证据

| 请求 | 结果 |
|---|---|
| `POST /team-console/api` `{"method":"health"}` | **405**，空 body |
| `GET /team-console/api` | 404 |
| `POST /api/team-console/api` | 404 `not found` |
| `POST /team-console/api/` | 405 |
| 62701/62703–62705 `/team-console/api` POST | 405；62702 为 401（不同认证面） |

DSH `client-connection` 源码：`API_PATH = '/api'`，exact Fetch routes 只通过 `/api` prefix 的 shared handler 分发；插件 `index.js:738-739` 用 `connection.fetch.register({path:'/team-console/api', ...})`，`client.js`/`ui/panel.js` 的 `API_PATH` 也是 `/team-console/api`。该路径不在 `/api` prefix 下，落到静态 WebServer 的 POST 处理 → 405。桥 `ctx` 本身是 active（plugin_manager `include:team-console` fiberPhase=active），不是插件未加载。

**修法**：把 route path 与 client API_PATH 统一到 `/api/team-console/api`（并验证 shared handler 能命中），或改用 `/api` prefix 的 RPC channel，或通过 `webServer.register` 显式挂载 `/team-console` 前缀并 bridge；然后重跑本 E2E。

---

## 2. 团队 CRUD — ✗（被 B1 阻断，未验证）

无法进入团队列表，故新建/改名/复制/归档/删除（二次确认）、刷新保持、删除不残留均未执行。没有把“源码里有按钮”当作通过。

---

## 3. 成员与角色 — ✗（被 B1 阻断，未验证）

成员新增/编辑/停用/删除、角色库增删改、改名后历史审计保留，均需先打开团队详情/角色页；面板在列表读取阶段已失败。

---

## 4. 一句话建团队 — ✗（被 B1 阻断，未验证）

无法从列表打开「用一句话建团队」入口；草案/访谈/创建/一句话修改/diff/审计均未在真实 DSH 中执行。

---

## 5. 协作 — ✗（被 B1 阻断，未验证）

沟通流筛选/搜索/未读、成员卡计数、时间线 derived 耗时手算、群聊 @/#/投递均未进入；插件源码中的实现不能替代真实 DSH 点击证据。

---

## 6. 看板与运行 — ✗（被 B1 阻断，未验证）

无法打开 team 详情/看板；selftest 生命周期（staged→running→paused→running→stopped）、run.json 对账、sessionId、输出摘要、刷新保持均未在 UI 验证。

---

## 7. 持久化 — ⚠ 部分

| 检查 | 结果 |
|---|---|
| data 目录 | layoutVersion=2；teams=1；runs/selftest=1；quarantine=0；owner.json 存在 |
| remove_bundle 后 | `teams/t_781b032e`、`runs/r_mxo0g6di62c58e`、index 仍在 |
| install_bundle 后 | 数据仍在，index `t_781b032e` / 2 成员 |
| 杀 DSH 进程重启 | **未执行**：本测试运行在 DSH Host 内，杀主进程会终止本会话；需用户或独立测试机执行。remove/install 只证明插件卸载不清 data。 |

---

## 8. 诚实性（N/A / derived / 未接通 / 数字溯源）— ✗（无法在有数据 UI 验证）

- 面板错误态本身没有伪造数字，但无法进入有数据的页面，故无法抽查 5 处数字/Token/耗时。
- 额外发现 **B3**：面板 subtitle「只读 · Host teamConsole」与当前写能力（团队/成员/角色/数据 CRUD）不一致，属于诚实性文案问题。
- 静态代码中没有发现假 Token；但 E2E 要求的是 UI 数字溯源，不能以静态审计代替。

---

## 9. 质量（console / 明暗 / 三档）— ✗

| 项 | 结果 |
|---|---|
| 1280 / 900 / 600 横向溢出 | error 页 `scrollWidth=clientWidth` 三档通过（1280/900/600） |
| console JS error / exception | 0 |
| Log.error | **非 0**：`Failed to load resource: 405 /team-console/api`（多条） |
| 暗色/浅色 | 面板在错误态，无法验证有数据列表/看板；不当作通过 |

截图：`e2e-405-600.png`。

---

## 10. 卸载回归 — ✓（但恢复后仍 B1）

| 步骤 | 结果 |
|---|---|
| `plugin_manager remove_bundle @local/dsh-team-console` | changed=true, applied；刷新后左栏「团队控制台」**消失** |
| `plugin_manager install_bundle link:D:\Projects\_planning\team-console\plugin` | changed=true, applied；入口**恢复**，版本 0.8.5 |
| data 目录 | remove/install 后 `layout.json`、team、run 均在 |
| 恢复后入口 | 仍显示同一 405（B1 未因重装消失） |

---

## 11. 必须修项

### B1 · Host 桥路由不可达（blocker）

- 位置：`plugin/index.js:738-739`（`path:'/team-console/api'`）+ `client.js:1315` / `ui/panel.js:9`（同路径）。
- 影响：真实 DSH 0.3.0-rc.2 下整个控制台不可用；E2E 2–6 全部阻断。
- 修：统一为 `/api/team-console/api` 或改用 `/api` prefix RPC/webServer 挂载；补真实 DSH 的 POST smoke。
- 验证：`POST /api/team-console/api` 返回 `{ok:true}`；面板出现团队列表/空态；console Log.error=0。

### B3 · 「只读」文案与写能力矛盾（medium）

- 位置：`ui/assembly.js` subtitle / `client.js` 对应文案「只读 · Host teamConsole」。
- 修：改为「团队控制台 · Host teamConsole」或按实际读写状态标注；不要在实际可写时写“只读”。

### B2 · 修复 B1 后重跑全量 E2E（high，流程要求）

- 2–6、8–9 必须在 B1 修复后重新执行；本报告不能按“通过”计入。

---

**最终结论：需修改（blocker B1）。** 当前真实 DSH 只有一个错误态 shell，不能交付；修复桥路径并重跑 t48 全量端到端后再放行。
