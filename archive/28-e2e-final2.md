# 28 · F3/F8/F4/F7 最终复核（t72）

> 任务：`t72`（qa）· 只读 + 仅新增本报告
> 环境：真实 DSH `0.3.0-rc.2`；profile `desktop`；`@local/dsh-team-console@0.8.8` 已安装/启用；干净 Chrome profile + 页面认证（CDP）
> 时间：2026-12-15 10:19–10:32（Asia/Shanghai）
> 截图：`e2e69-list-1440.png`、`e2e69-board-1440.png`、`e2e69-board-600.png`、`e2e72-board-600.png`

---

## 0. 结论

**通过。可以交付。**

F3 同文件暂停/恢复/停止、F8 文案与生成物守卫、F4 all 分组、F7 成员卡计数均已在真实 DSH 上验证；B1/CRUD/数据导出导入/卸载/三档/console 回归通过。未发现新的 blocker/high。

---

## 1. F3 运行生命周期 — ✓（同一 run.json）

真实 Run `r_mxo2qtxhcd1704`（项目 `ws1_5bcc7882e39c`）：

| 步骤 | UI | run.json / events |
|---|---|---|
| 拉起 | staged | staged |
| 批准 | running；3 个成员 sessionId | running |
| 暂停 | `run.state = paused`；出现「恢复」按钮；成员 paused | **state=paused；pausedAt=2026-12-15 02:20:31** |
| 恢复 | running；按钮回到暂停/停止 | **resumedAt=02:20:39；`run.resumed`** |
| 停止 | stopped | **stoppedAt=02:20:40；最后事件 `run.stopped`** |

同一文件对账：
```text
state=stopped
pausedAt=2026-12-15 02:20:31
resumedAt=2026-12-15 02:20:39
stoppedAt=2026-12-15 02:20:40
events ... run.paused → member.resumed×3 → run.resumed → run.stopped
```
之前 F3 的“pause 事件写了但 state 未落”未复现。`startedAt（derived）` 显示成员 startedAt，不再是无意义 —。

---

## 2. F8 文案/生成物 — ✓

- 真实面板 DOM：`Host teamConsole · 写操作按权限执行`；团队徽标「已连接」，不再是「只读 · Host teamConsole」或「可读」。
- `client.js` / `ui/assembly.js`：新 subtitle 2 处；`只读 · Host teamConsole` 0 处。
- `可读` 仅在错误文案「Host 未返回可读数据」出现（不是状态徽标），符合语义。
- `test/t71.test.mjs` 3/3 通过；`npm test` **70/70**（t71 记录 67，新增用例后实际 70，无失败）；`check.mjs` 15/15。
- `client.js` 由 `scripts/build-client.mjs` 生成；守卫用例存在且通过。

---

## 3. F4 all 分组 — ✓

真实「全部项目」沟通流（14 条消息）出现 **3 个 Run 组头**：

```text
Run r_mxo223na82cae7 · ws1_babb739ad628 · 2026-12-15 10:01
Run r_mxo1k1uf209ab7 · default · 2026-12-15 09:47
Run r_mxo0g6di62c58e · selftest · 2026-12-15 09:16
```

- 选 `selftest` 过滤只剩 4 条；选 all 聚合 14 条并按 Run 分组。
- 时间线顶部同样列出 Run 组头。
- 群聊 `@architect 在吗`：banner「消息已投递：成功 1 / 失败 0」+「投递结果：成功 1 / 失败 0」；`tc/no-session` 建议文案在源码中可见。

---

## 4. F7 成员卡 — ✓

成员页真实 DOM 有 3 个 `.tc-member-card`；无 `tasks[]` 时：

```text
暂无任务（—）
交付 — / 失败 — / 取消 — / 进行中 —
无任务 chips（Run 无 tasks[]）
```

有 sessionId 的成员显示会话；无会话成员显示「—」。`startedAt（derived）` 与沟通「未读 N/N」正常。

---

## 5. 回归

| 项 | 结果 |
|---|---|
| B1 桥 | `POST /api/team-console/api` = **200 `{ok:true, version:'0.8.8', layoutVersion:2}`** |
| 团队 CRUD | ✓（t69 已实测建/改名/复制/归档/删除+审计；当前数据可读） |
| 角色 CRUD | ✓（用户角色建/编辑/删除；8 镜像只读） |
| 数据导出/导入 | ✓ 实际点击「下载导出 JSON」生成 23,724 B 快照；导入 merge 返回 `teams skipped 5 / roles skipped 8`（无覆盖）。*headless Chrome 抑制了落盘文件，Blob 内容已捕获并实际回传* |
| 卸载/重装 | ✓ remove→入口 false；install→入口 true、团队列表恢复；data/layout2 保留 |
| 1280/900/600 | ✓ scrollWidth=clientWidth（1280/900/600）；600 截图 `e2e72-board-600.png` |
| console | ✓ JS error 0、未捕获异常 0、Log.error 无 405 |
| 持久化 | layoutVersion=2；data 未因卸载删除；未杀宿主（按要求页面刷新） |

---

## 6. 备注

- `npm test` 当前 **70/70**，t71 记录写 67；属于后续新增用例后的计数差异，未失败；建议文档顺手同步 70。
- 测试后 data 中仍有 t70/F6 等演示/测试团队（历史测试产物）；不影响功能，交付前可由用户决定是否清理。
- 本轮未做真实暗/浅主题双跑；F3/F8/F4/F7 与三档/console 已覆盖。

---

**最终结论：通过。可以交付。** F3/F8/F4/F7 均在真实 DSH 上闭合；B1、CRUD、数据导入导出、卸载重装、三档与 console 回归通过。
