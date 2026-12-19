# 35 · iframe 修复复核 + 真实验收（t90）

> 任务：`t90`（qa）· 真实 DSH `0.3.0-rc.2`；插件 `@local/dsh-team-console@0.9.1`；干净 Chrome + 页面认证；1440×1200
> 时间：2026-12-15 22:00–22:06（Asia/Shanghai）
> 截图：`screenshots-e2e/36-open-3s.png`；原型 8787: `http://127.0.0.1:8787/` 200

---

## 0. 结论

**需修改，不能写“可以交付”。**

t88/t89 已让 iframe **在 3s 内渲染出团队列表**，但仍有 **2 个确定错误 + 1 个部署/运行时问题**：

- **F1**：父页 WHITELIST 仍没有 `data.stats`；Host 直连 `data.stats` 也返回 400（运行中的 Host 仍是旧版），iframe 报 `tc/forbidden data.stats`，`host.bootError` 保持该错误。
- **F2**：remote host 对象没有 `persistence`；原型 `renderNotices` 读 `host.persistence.available` 抛 `TypeError`，console exception ≠ 0。
- **F3**：运行中的 Host `teams.get` 仍返回无 `defaults`（source 已有 team-defaults，但未加载），remote host.js 的 defaults 兜底避免了列表崩溃；但 Host 与 source 不一致，需真正重载。

因此 3s 列表能出现（item 1 基本通过），**console/exception、data.stats、创建/页面、并排和卸载复验不能算通过**。

---

## 1. 3 秒列表 — 基本 ✓（但有 bootError）

打开面板 3.0s 后：

- iframe 1 个，`host.booted=true`；
- `#main` 已显示「团队」列表：1 个团队、`t_781b032e`「M2-d 演示组 01:16:10」；
- 无 `.boot-skeleton`、无「页面渲染失败」、无父页 6s timeout；
- 但 `host.bootError = tc/forbidden 方法不在父页白名单：data.stats`（不阻塞首屏，后续 create/数据页会受影响）。

截图：`36-open-3s.png`。

---

## 2. console / Network / data.stats — ✗

| 检查 | 结果 |
|---|---|
| console error/warn | 0（首屏） |
| **未捕获异常** | **2**：`renderNotices TypeError Cannot read properties of undefined (reading 'available')`（app.js:236）；`tc/forbidden data.stats`（host.js:1201） |
| Network 失败 | 0；静态与 API 均 200；无 401 |
| `data.stats` | 父页 **forbidden**；Host 直连 = **400 未知只读方法**（运行中 Host 未加载 0.9.1 的 case） |
| `teams.get` | 200，但返回 team keys **无 defaults**（旧 Host 运行时） |

---

## 3. 各页数据 — ✗（被 data.stats 错误阻断）

- 列表/概览/成员首屏可见；但点击创建等会进入「本地数据加载失败（tc/forbidden data.stats）」错误页。
- 沟通/看板/设置等未形成完整可用状态；没有把静态源码当成通过。

---

## 4. 新建团队 / 刷新 — ✗

在 iframe 点「新建团队」→ 填 `T90验收团队` → 点「创建团队」：

- 表单仍留在 dialog；
- `#main` 变成 `本地数据加载失败（tc/forbidden） ... data.stats`；
- 无法确认持久化/刷新；这一点被 F1 阻断。

---

## 5. 与原型 8787 并排 — 部分

原型 `http://127.0.0.1:8787/` 返回 200；iframe 首屏列表结构与原型可见内容基本一致，但 iframe 的 `data.stats`/persistence 异常，不能作为“布局一致”的完整对比通过。

---

## 6. 卸载 / 重装 — 未完成

本轮未重新执行 0.9.1 的 remove/install（此前 t82 在 0.8.9 已证明 route/入口行为）；本轮主阻塞在 data.stats/persistence，应先修再复验。

---

## 7. 必须修项

### F1（high）data.stats 白名单 + Host runtime 不一致
- 父页 `ui/assembly.js:37-40` WHITELIST 仍无 `data.stats`；Host `index.js:842` 虽已有 case，但运行中 API 直连 `data.stats` = 400（旧 Host 进程未加载 0.9.1）。
- 修：白名单加入 `data.stats`；重载/重启 DSH 让 Host 0.9.1 生效；用 `POST data.stats` 验证 200。

### F2（high）remote host 缺 `persistence`，renderNotices 抛异常
- 位置：`public/assets/app.js:236` 读 `host.persistence.available`；remote bridge（`public/assets/host.js` 的 `remote`）没有 `persistence` / `persistError`。
- 修：在 remote host 补 `persistence:{available:true,reason:''}`（Host 持久化真实可用）和 `persistError:null`，或用 `host.storage` 兼容形状；消除 console exception。

### F3（medium/high）Host teams.get 仍无 defaults（运行时旧）
- source `lib/team-defaults.js` 已接 store，但运行中的 Host 直接 `teams.get` 仍无 defaults；iframe 目前靠 remote host.js 兜底，未崩溃。
- 修：重载 Host 到 0.9.1，验证 `teams.get.team.defaults.maxMembers` 存在；remote 兜底保留。

---

**最终结论：需修改（F1/F2 high）。** 3s 列表已出现，但 exception=2、data.stats forbidden/400、创建被错误页阻断；修好白名单/persistence/Host 重载后重跑 t90 全部 1–6。
