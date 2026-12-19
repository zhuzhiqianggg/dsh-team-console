# 32 · postMessage 数据桥 + iframe 真实验收（t82）

> 任务：`t82`（qa）· 真实 DSH `0.3.0-rc.2`；插件 `@local/dsh-team-console@0.8.9`；干净 Chrome + 页面认证；1440×1200
> 时间：2026-12-15 21:43–21:52（Asia/Shanghai）
> 截图：`screenshots-e2e/32-open-10s.png`、`33-blank-panel-1440.png`、`33-blank-panel-clean-1440.png`（t83 同现象）

---

## 0. 结论

**需修改（blocker）。不能写“可以交付”。**

PostMessage 桥的路由/安全检查不差，但**首包竞态**仍存在：打开面板后 iframe 停在 boot-skeleton（3 个空白卡片），**没有列表数据**，无法继续验证看板/沟通/群聊/新建/错误透传/并排布局。

---

## 1. iframe 列表数据 — ✗（blocker）

真实打开「团队控制台」等 10s：

- 1 个 iframe 已加载：`/api/team-console/ui/index.html?theme=dark`；
- `contentWindow.location.href` 同源；`contentDocument.body.innerHTML.length≈2996`；
- iframe 内 `#main` 是 `.boot-skeleton`：`sk-title` + **3 个 `.sk-card`**，`aria-busy=true`；
- **没有** `t_781b032e` 团队列表 / 统计 / 指标；
- `host.booted=false`、`host.snapshot()=null`；超时后 `host.bootError={code:'tc/timeout', message:'...console.snapshot'}`。
- 父页 `tc-frame-wrap` 与 iframe 均存在；有些时序下父页 5s 后显示 `团队控制台 UI 未加载 / tc/timeout：iframe 未响应 tc:ping`，有些时序下只停在骨架（ping/pong 通但 data 首包丢失）。

截图：`32-open-10s.png`、`33-blank-panel-1440.png`。

---

## 2. 看板 / 沟通 / 群聊 / 新建持久化 — ✗（被第 1 项阻断）

无法进入列表或详情页，因此：

- 看板/沟通/群聊数据、新建团队、刷新持久化均**未执行**；
- 不能把原型的静态按钮/接口当作通过。

---

## 3. 安全 — 部分 ✓（静态）/ 链路阻断

### 3.1 iframe 无直连 API — ✓

`plugin/public/assets/*.js` 全仓 grep `/api/team-console/api` = **0**；iframe 通过 `tc:req` postMessage，不直接 `fetch` Host API。

### 3.2 父页 origin/source + 白名单 — ✓（源码）

`ui/assembly.js:55`：
```js
if (event.origin !== window.location.origin || event.source !== frame.contentWindow) return
```
`:60` 白名单拒绝：
```js
if (!WHITELIST.has(data.method)) {
  reply({ ok:false, error:{ code:'tc/forbidden', message:'方法不在父页白名单：' + data.method } })
  return
}
```
生成物 `client.js:2106-2127` 同逻辑。

### 3.3 非法 method 实际注入 — 未得回包

从 iframe 以 `tc:req id=bad-1 method=evil.method` 注入后 800ms **没有收到 `tc:forbidden` 回包**；与第 4 节的首包/监听竞态一致，不能算实际通过。

---

## 4. 首包/桥接证据 — 根因

父页 message 记录器（打开前注入）捕获：

```json
[
  { "type": "tc:req", "id": "tc-1", "method": "console.snapshot" },
  { "type": "tc:pong" }
]
```

- `tc:pong` 收到，说明 iframe 的 ping 响应可用；
- `tc-1` **没有对应 `tc:res`**；父页实际 `onMessage` 在 iframe `onLoad` 的 effect 才注册，首包在监听挂载前丢失；
- 父页 ping 之后的 `console.snapshot` 首包没有重试，`host.boot()` 等 30s timeout，`#main` 停在骨架。

手动在父页监听就绪后执行 iframe `host.boot()`，父页回复 `tc-2..9` 全 200：

```text
tc-2 console.snapshot   keys: dataDir/layoutVersion/schemaVersion/readOnly/counts/teams/incidents/warnings
tc-3 teams.get          keys: team/revision
tc-4 roles.list         keys: total/roles
tc-5 projects.list      array
tc-6..9 runs.list       array each project
```

组装后 snapshot：`teams=1, members=3, roles=8, runs=4`，**字段形状与 host.js 期望一致**。所以不是数据形状/网络问题，而是首次请求早于父监听。

---

## 5. 错误透传 — ✗（被阻断）

未进入任何数据页，无法触发 `tc/conflict` 或 `tc/role-in-use` 并检查 UI 可读错误；需要在首包修复后重跑。

---

## 6. 卸载 / 重装 — 部分 ✓

- `plugin_manager remove_bundle @local/dsh-team-console` 返回 `application: restart-required`（unmanaged-plugin），但页面刷新后入口消失、`/api/team-console/ui/index.html` = **404**；符合卸载回归。
- `install_bundle link:...` 返回 `restart-required`，页面刷新后入口恢复、iframe 静态路由 = **200**；data 保留。
- 重装后仍回到第 1 项骨架问题，桥没有恢复。

---

## 7. 与原型并排 — 未完成

iframe 本身加载了同一套 `public/assets`，但停在 boot-skeleton；无法形成有数据的看板/沟通/群聊并排对比。原型直接打开可显示，说明是桥接首包而非布局差异。

---

## 8. console / 网络

- DevTools console error/warn = **0**；未捕获异常 = **0**；Log.error = **0**；无 401 噪音。
- 未发现 Network 失败（静态路由与 `/api/team-console/api` 均 200；失败的是 postMessage 首包，不是 HTTP）。
- 说明：静默失败比报错更糟——用户只看到空框。

---

## 9. 根因（一条）与修法

**根因**：iframe 的 `public/assets/host.js` 在脚本加载时立即 `tc:req console.snapshot`，父页 `ui/assembly.js` 的 `message` 监听在 iframe `onLoad` 后才注册；首个 data 请求在监听前丢失，父页只完成 ping/pong，没有重试，host 30s timeout 后停在骨架。

**修法（指向具体位置）**：

1. **父页提前挂监听**：`ui/assembly.js:50-76`（生成 `client.js:2106-2127`）把 `message` 监听从 `loaded` effect 提到组件挂载/iframe 创建前；或在 iframe `onLoad` 后先 ping，收到 pong 再让 iframe boot。
2. **iframe 等 ready**：`public/assets/host.js:1206-1235` 的 remote bridge 在收到 `tc:ping`/`tc:ready` 前不要发 `console.snapshot`；pong 后再 `load()`。
3. **首包重试**：`host.js:1221-1228` 的 `call` 对首个 `console.snapshot` 做 500ms–1s 重试；`boot()` 失败自动重试一次，不要一直 skeleton。
4. **错误可读**：修正后在 iframe 显示 `tc/timeout`/`tc/conflict` 的可操作错误，而非空框。

---

**最终结论：需修改（blocker）。** 安全源码与静态路由基本正确，但真实 DSH 中首包/监听竞态仍导致列表为空、后续 2–5 项无法验收；修好握手后重跑 t82 全部 1–7。
