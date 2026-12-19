# 33 · 团队控制台面板「卡住 / 空白框」诊断（iframe 集成）

> 任务：`t83`（qa）· 只读诊断，不改代码
> 环境：真实 DSH `0.3.0-rc.2`；插件 `@local/dsh-team-console@0.8.8`；干净 Chrome + 页面认证；1440×1200
> 时间：2026-12-15 21:43–21:47（Asia/Shanghai）
> 截图：
> - `D:\Projects\_planning\team-console\screenshots-e2e\33-blank-panel-1440.png`（打开 10s，空骨架 + DSH 预览弹窗）
> - `D:\Projects\_planning\team-console\screenshots-e2e\33-blank-panel-clean-1440.png`（同面板，超时后的错误态）

---

## 0. 结论（先给根因）

**父页与 iframe 的握手机制没有避免首包竞态**：iframe 里的 `host.js` 在脚本加载时立即 `parent.postMessage(tc:req console.snapshot)`，而父页 `client.js` 的 `message` 监听要等 iframe `onLoad` 后的 React effect 才注册；首包 `tc-1` 在监听挂载前丢失，父页只处理了后续 ping/pong，Host 的 `console.snapshot` 等 30s 后 `tc/timeout`，`#main` 一直停在 boot-skeleton（几个空白框）或错误卡。

不是网络失败，也不是 snapshot 字段不匹配：在父页监听就绪后手动重试 `host.boot()`，`console.snapshot`/`teams.get`/`roles.list`/`projects.list`/`runs.list` 全部 200，snapshot 结构 1 teams / 3 members / 8 roles / 4 runs 正确。

---

## 1. 现象（打开 10s）

- 面板 iframe 已加载：顶部「团队控制台 / phase-1 prototype / 团队 / 角色库 / 数据与设置」可见，但 `#main` 仍是：
  - `.boot-skeleton`
  - 1 个 `.sk-title`
  - 3 个 `.sk-card`（用户说的“几个空白框”）
  - `aria-busy="true"`，无团队列表 / 指标 / 消息。
- 10s 后仍无列表；再等过 30s 的请求超时后，iframe 内显示错误卡：
  `本地数据加载失败（tc/timeout） / tc/timeout 请求超时：console.snapshot`。
- DSH 自己的「预览版说明」modal 在截图时覆盖在面板上（截图 1）；它不是本次卡住的原因，但会挡住初次查看。

截图：`33-blank-panel-1440.png`、`33-blank-panel-clean-1440.png`。

---

## 2. iframe 是否真的加载

```text
document.querySelectorAll('iframe').length = 1

iframe.src = http://127.0.0.1:62701/api/team-console/ui/index.html?theme=dark
contentWindow.location.href = 同上
contentDocument.body.innerHTML.length = 3006
body.innerText = 顶部导航 + 「数据来自 Host /api/team-console/api」footer
```

- iframe **HTML/CSS/JS 已加载**，不是 `src` 404/白屏。
- `contentDocument.querySelector('#main').innerHTML` = `.boot-skeleton`（3 个空 `.sk-card`）。
- `contentWindow.TC.app.host.booted = false`；`host.snapshot() = null`；`host.bootError = { code: 'tc/timeout', message: 'tc/timeout 请求超时：console.snapshot' }`（超时后）。

---

## 3. 桥接证据：ping 通，首个 req 丢包

在父页打开面板前注入 message 记录器，the 10s 内捕获：

```json
[
  { "origin": "http://127.0.0.1:62701", "type": "tc:req", "method": "console.snapshot", "id": "tc-1" },
  { "origin": "http://127.0.0.1:62701", "type": "tc:pong" }
]
```

- **`tc:pong` 收到了**：父页 ping → iframe 回应正常；不是父页完全没监听，也不是 origin/source 校验永远误杀。
- **只有 `tc-1` 的 req，没有对应响应**：父页实际的 `onMessage` 在 `loaded` effect 中被注册；iframe 首包在 `onLoad`/effect 之前发出，父页没接到，故没有 `tc:res` 回给 `tc-1`。
- 在父页监听已就绪后手动执行 iframe `host.boot()`/`host.reload()`，请求从 `tc-2` 开始，父页回复：

```text
tc-2 -> console.snapshot  (result keys: dataDir/layoutVersion/schemaVersion/readOnly/counts/teams/incidents/warnings)
tc-3 -> teams.get        (result keys: team/revision)
tc-4 -> roles.list       (result keys: total/roles)
tc-5 -> projects.list    (array 4)
tc-6..9 -> runs.list     (array each project)
```

这些回包均 HTTP 200；手动 boot 后 snapshot 可组装：`teams=1, members=3, roles=8, runs=4`。**所以不是数据形状不匹配**，而是首包在监听前丢失导致 boot 超时。

---

## 4. 数据形状核对（父页回包 vs host.js 期望）

| 方法 | 回包 | `public/assets/host.js` 期望 | 结果 |
|---|---|---|---|
| `console.snapshot` | `{teams, counts, ...}` | `base.teams` 后逐个 `teams.get` | ✓ |
| `teams.get` | `{team, revision}` | `res.team` | ✓ |
| `roles.list` | `{total, roles}` | `roleList.roles` | ✓ |
| `projects.list` | `["default",...]` | array | ✓ |
| `runs.list` | `[] / [run]` | array | ✓ |

---

## 5. 空白容器定位

| 容器 | 位置 | 预期内容 | 实际 |
|---|---|---|---|
| 父页 `.tc-frame-wrap` | 面板 1160×1200 | iframe | 有 iframe，无错误 |
| `iframe .tc-frame` | 同上 | 静态页 | 已加载 |
| `iframe #main` | 页面主内容 | 团队列表卡片/指标 | `.boot-skeleton`，`aria-busy=true` |
| `iframe .sk-title` | main 顶部 | 标题骨架 | 空白条 |
| `iframe .sk-card` ×3 | main 中部 | 团队卡骨架 | 三个空白框 |
| 超时后 `.boot-error`/错误卡 | main | 错误修复按钮 | `tc/timeout`，不是列表 |

---

## 6. 建议修法（按优先级）

1. **父页提前挂监听 / 握手后再 boot**（首选）：
   - 父页 `ui/assembly.js`（生成物 `client.js` 的 `FramePanel`）在 iframe 创建/加载前就注册 `message` 监听，而不是等 `loaded` effect；或在 iframe `onLoad` 后先发 `tc:ping`/`tc:ready`，**收到 pong 后**再让 iframe `boot()`。
   - 参考位置：`ui/assembly.js:50-76`（监听/`postMessage` 逻辑）、`:94`（iframe 创建）、生成的 `client.js:2106-2127`。
2. **iframe 等待父页 ready**：
   - `public/assets/host.js:1206-1235`（remote bridge）在 `tc:ping`/`tc:ready` 到达前不要发首包；或首包失败在 `tc:pong` 后重试 `load()`，而不是让 `boot()` 直接等 30s。
3. **增加请求重试/握手超时处理**：
   - `host.js:1221-1228` 的 `call` 可对首个 `console.snapshot` 做一次 500ms-1s 重试；`boot()` 失败时清除 `bootError` 并提供自动 reload，不要停留在 skeleton/错误卡。
4. **父页错误卡可提示刷新**：当前错误卡已有「重新加载页面」，但用户首屏 10s 内只看到三个空框；握手失败应在 1-2s 内显示可操作错误，而不是等 30s。

---

## 7. 备注

- console error/warn = **0**；未捕获异常 = **0**；Network 失败请求 = **0**（iframe 静态资源和 `/api/team-console/api` 均 200）。
- DSH「预览版说明」modal 会覆盖面板，建议首次进入先「继续」；不是空白框根因。
- 只读诊断，未修改 `client.js` / `public/assets/host.js` 或任何代码。
