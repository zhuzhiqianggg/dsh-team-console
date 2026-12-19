# 34 · iframe 竞态修复复核 + 真实验收（t85）

> 任务：`t85`（qa）· 真实 DSH `0.3.0-rc.2`；插件 `@local/dsh-team-console@0.9.0`；干净 Chrome + 页面认证；1440×1200
> 时间：2026-12-15 21:52–21:57（Asia/Shanghai）
> 截图：`D:\Projects\_planning\team-console\screenshots-e2e\35-open-3s.png`（打开 3.5s）

---

## 0. 结论

**需修改，不能写“可以交付”。**

t84 的“首包丢失”已被替换成 **另一组确定性错误**：iframe 内 Host 已 `booted=true`、snapshot 也拿到了 1 个团队，但：

1. `team.defaults` 缺失 → 原型渲染 `maxMembers` 崩溃；
2. `data.stats` 不在父页白名单、Host 也没有该 method → `tc/forbidden`；
3. 父页 6s `pongTimer` 等的是 **iframe 发来的 pong**，但双方只做了“iframe ping → 父页 pong”，父页永远等不到 pong，6s 后误报 `tc/timeout` 并替换 iframe。

因此 **3 秒内没有团队列表**，console error/exception 非 0，后续页面/新建/并排未通过。

---

## 1. 打开面板 3s — ✗

3.5s 状态：

- iframe 数量 1，src/location 同源；Host `booted=true`、`snapshot.teams=1`（`t_781b032e`）。
- `#main` 不是 skeleton，而是错误页：
  ```
  页面渲染失败
  TypeError: Cannot read properties of undefined (reading 'maxMembers')
  at teamCard (public/assets/views-teams.js:177:95)
  at renderCollection (views-teams.js:310)
  ```
- `host.bootError = tc/forbidden 方法不在父页白名单：data.stats`；最后一条 `tc:req` 是 `tc-9 data.stats`。
- 控制台 error 1（render failed）、exception 2（renderNotices available / tc/forbidden）；6s 后父页显示：
  `UI 未加载 / tc/timeout：iframe 未完成 tc:ping/tc:pong 握手`，iframe 被替换。

截图：[35-open-3s.png](<D:\Projects\_planning\team-console\screenshots-e2e\35-open-3s.png>)

---

## 2. console / Network / timeout — ✗

| 检查 | 结果 |
|---|---|
| console error/warn | **非 0**：`[team-console] render failed TypeError maxMembers`；`renderNotices available`；`tc/forbidden data.stats` |
| Network 失败 | 0（静态/API 均 200；无 401） |
| tc/timeout | 有：父页 6s `tc/timeout：iframe 未完成 tc:ping/tc:pong 握手` |

---

## 3. 各页数据 / 新建持久化 — ✗（被列表错误阻断）

概览/成员/看板/沟通/群聊均未进入；新建团队/刷新未执行。

---

## 4. 与原型 8787 并排 — 未完成

iframe 有数据但渲染在 `team.defaults` 崩溃；无法形成同尺寸有效对比。

---

## 5. 卸载/重装 — 部分 ✓

- `remove_bundle` 后：入口消失；`GET /api/team-console/ui/index.html` = **404**。
- `install_bundle link:...` 后：入口恢复；iframe 静态 route = **200**。
- 但重装后仍是本节 3 个渲染/握手错误。

---

## 6. 慢加载 — 未执行

列表未通过，慢加载兜底不作为通过项。

---

## 7. 必须修项

### F1（high）父页 pongTimer 方向错误，6s 误报 timeout
- `ui/assembly.js:58` 只处理收到的 `tc:pong`；`:59` 收到 iframe `tc:ping` 回 pong；但 `:78` 的 timer 等的是 iframe 的 pong，iframe 实际只发 ping（host.js `ping()`），所以 timer 永不清。
- 修：父页自己主动 ping 并等 pong，或收到 iframe `tc:ping` 时清 timer；当前双方协议要统一为“谁 ping、谁 pong”的单向约定。
- 位置：`ui/assembly.js:58-59,77-78`（生成 `client.js:2110-2130`）/ `public/assets/host.js:1203`。

### F2（high）teams.get 缺 defaults，原型 maxMembers 崩溃
- Host 返回 team keys：`schemaVersion/id/displayName/description/goal/tags/members/archived/createdAt/updatedAt/revision/auditSummary/ext`，**没有 defaults**。
- 原型 `views-teams.js:177/253` 直接读 `team.defaults.maxMembers`。
- 修：Host `teams.get` 返回 defaults，或 remote `public/assets/host.js` load 时补默认 defaults（兼容旧 team.json）。
- 位置：`public/assets/host.js` remote `load()`（约 1207）/`teams.get` proxy；`public/assets/views-teams.js:177,253`。

### F3（medium/high）data.stats 不在白名单且 Host 无实现
- 父页 WHITELIST 无 `data.stats`；Host `data.stats` 返回 `未知只读方法`；原型 `views-data.js:57` / `views-teams.js:406` 调用它，导致 `bootError=tc/forbidden`。
- 修：父页白名单加 `data.stats`，Host 实现聚合方法；或删除原型的 `data.stats()` 调用（数据页用 `data.export`/counts）。
- 位置：`ui/assembly.js` WHITELIST（36-40）/ `index.js` data methods / `public/assets/views-data.js:57`、`views-teams.js:406`。

---

**最终结论：需修改（F1/F2 high）。** 3s 列表未出现，console 非 0；修好父页 pong 方向、teams.defaults 和 data.stats 后重跑 t85 全部 1–6。
