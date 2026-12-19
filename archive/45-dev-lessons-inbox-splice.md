# 45 · 交给开发 agent 的事故经验：inbox 投递写坏 captain 会话

> 事故 ID：INC-20261216-2323
> 受影响：`session-2ac51732-…`（team `team-console` 的 captain 会话）
> 结果：会话一度完全无法加载、团队无法 resume，**看起来像"整个上下文被删了"**，实际数据都在。
> 已修复：2026-12-16 23:40:44，会话恢复 `live, persisted`。

---

## 0. 给开发 agent 的一句话

**往 agent inbox 投递消息时，`inserted` 数组里只能放"消息对象"；任何 `content` 块数组、字符串、`undefined` 混进去，都会让整条会话日志在下次加载时被判为 corrupt —— 一条坏行 = 整个会话打不开，而且不会自动降级。**

---

## 1. 事故时间线（本地时间 Asia/Shanghai）

| 时间 | 事件 |
| --- | --- |
| 23:19:12–23:23:25 | qa 执行 t157 全量冒烟，期间向 captain 会话注入 8 条格式非法的 `agent/inbox/spliced` 事件 |
| 23:23:26 | captain 会话最后一条 `turn/end` 记录 `reason.kind = "error"`：`Cannot read properties of undefined (reading 'kind')`，随后进程退出 |
| 23:29:48 | DSH 重启 |
| 23:30:33 | 团队自动 resume → `captain session … could not be attached` |
| 23:31 起 | 现象：该会话「历史加载失败」，团队控制台显示失败，用户以为数据被删 |
| 23:40:44 | 修复写回，DSH 立刻追加 `session/end-seed`（seq 5848），会话恢复 live |

---

## 2. 根因（格式契约）

DSH 会话日志是 v4 事件流，`agent/inbox/spliced` 的 payload 契约：

```jsonc
{
  "type": "agent/inbox/spliced",
  "seq": 5846,
  "time": 1797434605885,
  "data": {
    "target": "next-turn",   // 或 next-step
    "start": 0,
    "removedCount": 0,        // 可选
    "inserted": [ /* 必须是"消息对象"数组 */ ]
  }
}
```

**消息对象**长这样（`content` 是内容块数组，`content` 自己不是消息）：

```jsonc
{
  "role": "user",
  "id": "6262a818-fe2c-477a-bece-21c4773acb93",
  "content": [{ "type": "text", "text": "smoke" }],
  "source": { "kind": "user" }
}
```

**这次写进去的非法形态：**

```jsonc
// ✗ 直接把 content 块数组当成一条消息
"inserted": [[{"type":"text","text":"smoke"}]]

// ✗ 把 message.content 而不是 message 塞进数组
"inserted": [goodMessage, [{"type":"text","text":"AgentTeams inbox receipt: …"}]]
```

DSH 的 v3→v4 编解码 `mapEventMessages()` 会逐元素校验：

```ts
if (!isSessionFormatJsonObject(message)) throw new SessionFormatError(event.type + " requires message objects")
```

命中即抛 `SessionFormatError` → 持久层包成 `SessionPersistenceCorruptionError` →
查询层对上层报 `SESSION_QUERY_CORRUPT_SESSION` → **会话无法 attach** → 团队 resume 失败。

受影响 seq：`5781, 5784, 5790, 5810, 5816, 5828, 5834, 5846`
（5 条是纯 `smoke` 注入，3 条是"正常回执消息 + 裸块数组"混合）

---

## 3. 为什么这个 bug 后果被放大

1. **读取是严格的，不做部分降级**：只要有一条已提交事件解不开，整条日志就 `corrupt`，会话直接打不开（不像 JSON 数组能跳过坏元素）。
2. **会话打不开 → 团队无法 attach → 连锁失败**：团队 resume 依赖 captain 会话可 attach，于是报的是"could not be attached"，用户看到的是"上下文没了/团队被删了"，误导性极强。
3. **错误信息藏在链尾**：真正有用的那句 `agent/inbox/spliced requires message objects` 只出现在最后一层 `SessionFormatError` 里，前面全是 `stored session … is corrupt` 的套壳，很容易误判成磁盘/文件损坏。

---

## 4. 开发规则（硬性 checklist）

写任何 inbox 投递 / 消息注入代码时逐条过：

- [ ] `inserted` 一定是 `Array`，且**每个元素都是普通对象**（不是数组、不是字符串、不是 `null`/`undefined`）。
- [ ] 消息对象至少有 `role` + `content`（`content` 是块数组）；补 `id`（uuid）避免投影去重异常；`source.kind` 用真实来源（`user` / 成员投递）。
- [ ] 用户或成员正文如果本身是"内容块数组"，**必须包一层消息对象**，不能直接当消息投。
- [ ] 投递前先 `JSON.stringify` 再 `JSON.parse` 一遍，或直接用断言（见下）；**不要相信上游类型**——这次就是 `content` 顺着变量穿透进来的。
- [ ] 冒烟 / E2E / 测试脚本走**同一个**投递 API 和**同一套**校验，禁止"为了测快一点直接拼数组"。
- [ ] 破坏性冒烟**不要打 captain 会话**，用一次性独立 session。
- [ ] 追加写入必须一条事件一完整 JSON 行，末尾换行；不要中途截断（半行 = 下一次加载直接 corrupt）。

### 可直接粘贴的断言

```ts
export function assertInboxMessages(inserted: unknown): asserts inserted is any[] {
  if (!Array.isArray(inserted)) throw new TypeError('inbox splice: inserted must be an array')
  inserted.forEach((m, i) => {
    if (m === null || typeof m !== 'object' || Array.isArray(m)) {
      throw new TypeError(`inbox splice: inserted[${i}] must be a message object, got ${Array.isArray(m) ? 'array(content blocks?)' : typeof m}`)
    }
    if (typeof m.role !== 'string') throw new TypeError(`inbox splice: inserted[${i}].role missing`)
    if (!Array.isArray(m.content)) throw new TypeError(`inbox splice: inserted[${i}].content must be a block array`)
  })
}
```

投递前：

```ts
const messages = buildMessages(...)          // 可能来自回执、成员正文、UI
assertInboxMessages(messages)                // ← 加这一行
session.inbox.splice('next-turn', 0, 0, messages)
```

---

## 5. 自查脚本（每次冒烟后跑一次，5 秒）

> ⚠️ **必须逐帧解压，不要对整个文件调用 `zstdDecompressSync()` 一次了事。**
> DSH 日志是 `header 帧 + N 个事件帧` 的拼接容器（实测见到的有 2 / 556 / 2863 帧）。
> `zstdDecompressSync` 对多帧输入的行为**随 Node 小版本不同**：旧版本只解第一帧，
> 于是脚本只会读到 1 条记录、然后**静默判 OK**——比没有兜底更危险。
> 因此下面显式按魔数切帧、逐帧解压，并强制 `records <= 1 → 失败`。

```js
// scripts/check-session-log.mjs <session.v4.jsonl.zstd>
import { readFileSync } from 'node:fs'
import { zstdDecompressSync } from 'node:zlib'   // Node >= 22.15 / 24

const MAGIC = 0xfd2fb528

/** 按 zstd 帧头/块头切出所有完整帧（DSH 的日志是多帧拼接容器）。 */
function splitFrames(buf) {
  const frames = []
  let o = 0
  while (o < buf.length) {
    const start = o
    if (buf.readUInt32LE(o) !== MAGIC) throw new Error(`非法帧魔数 @${o}`)
    o += 4
    const d = buf.readUInt8(o); o += 1
    const cs = d >>> 6, single = (d & 32) !== 0, chk = (d & 4) !== 0, dict = d & 3
    const dictBytes = dict === 3 ? 4 : dict
    const csBytes = cs === 0 ? (single ? 1 : 0) : 1 << cs
    o += (single ? 0 : 1) + dictBytes + csBytes
    for (;;) {
      const bh = buf.readUIntLE(o, 3); o += 3
      const last = (bh & 1) !== 0, type = (bh >>> 1) & 3, size = bh >>> 3
      o += type === 1 ? 1 : size          // RLE 块只占 1 字节
      if (last) break
    }
    if (chk) o += 4
    frames.push(buf.subarray(start, o))
  }
  return frames
}

const path = process.argv[2]
const lines = splitFrames(readFileSync(path))
  .flatMap((f) => zstdDecompressSync(f).toString('utf8').split('\n'))
  .filter(Boolean)

// 空扫描/只读到 header 必须是失败，而不是 OK
if (lines.length <= 1) {
  console.error(`BAD  ${path}: 只读到 ${lines.length} 条记录，疑似未解出事件帧`)
  process.exit(1)
}
const bad = []
for (const line of lines.slice(1)) {             // 第 1 行是 session header
  const e = JSON.parse(line)
  if (e.type !== 'agent/inbox/spliced') continue
  for (const m of e.data?.inserted ?? []) {
    if (!m || typeof m !== 'object' || Array.isArray(m)) bad.push(e.seq)
  }
}
if (bad.length) { console.error('BAD seq:', [...new Set(bad)].join(',')); process.exit(1) }
console.log('OK', lines.length, 'records')
```

建议挂到冒烟流程末尾：坏日志要在**退出前**发现，而不是等下次重启。

---

## 6. 真出事了怎么办（10 分钟修复手册）

不要重新开一个会话、不要删 `.agent-teams`——**数据通常都还在**。

**Step 1 判断是"文件坏"还是"内容坏"**

```powershell
# 文件是否可解压、记录是否连续
node -e "const z=require('zlib'),f=require('fs');const b=z.zstdDecompressSync(f.readFileSync(process.argv[1]));const l=b.toString().split('\n').filter(Boolean);console.log('records',l.length);l.slice(1).forEach((x,i)=>{try{JSON.parse(x)}catch{console.log('bad line',i+2)}})" <路径>
```

能解压、记录连续 → 是 payload 契约问题（本次就是），**不要动团队目录**。

**Step 2 照着报错里点名的事件类型定位**

报错形如 `SessionFormatError: <event/type> requires …`，直接扫该类型事件里不合规的元素。

**Step 3 就地修 payload，不要删事件**

必须保持 `seq` 连续、事件条数不变（后续 splice 的 `start` 下标依赖条数）。
把裸数组**包装成消息对象**，数组长度不变。

**Step 4 重新封装 zstd 容器（DSH 的硬规则）**

- 第 1 帧**恰好一行** header（`type:"session"`），以 `\n` 结尾；
- 其余事件可以放一帧或多帧，但每一帧结束处必须落在完整 JSON 行边界；
- 压缩要带校验和：`{ params: { [zlib.constants.ZSTD_c_checksumFlag]: 1 } }`；
- 写回前先备份原文件到工作区。

**Step 5 验证**

不用重启也能验证：调用会话查询（`session_trace`）——
从 `SESSION_QUERY_CORRUPT_SESSION` 变成 `Availability: live, persisted` 即成功；
成功的标志还有 DSH 会立刻在日志末尾追加新事件、投影缓存被重算。

本次修复产物与备份：`D:\Projects\.repair\`（见 `44-session-log-repair.md`）。

---

## 7. 待办（交给开发 agent）

1. 定位注入点：`agent/inbox/spliced` 的投递方（时间戳 23:19–23:23，与 t157 冒烟、`smoke-matrix.md` 生成时间吻合），确认是谁把 `content` 块数组塞进了 `inserted`。
2. 在该处加 `assertInboxMessages()`（第 4 节），并给"回执消息 + 成员正文"这条混合路径补单测。
3. 冒烟脚本改为在独立 session 里跑，并在收尾执行第 5 节的自查脚本。
4. 复查插件里所有 `splice` / 消息构造点，统一走一个 `toMessage()` 构造函数，禁止散落手写对象。

---

## 8. 本项目的落地与责任边界（2026-12-17 补）

### 8.1 责任边界（查证结论）

- **team-console 插件不直接写 session 日志**：全仓 grep `agent/inbox/spliced` 只命中本文档与 `44`，代码里 0 处；投递一律走 `ctx.subagents.sendMessage(...)`，由 DSH 自己构造消息对象。
- `@nanmicoder/dsh-agent-teams` 的 `lib/mailbox.js` 也**没有**裸写 `inserted`：它在 `agent/pre-step` 里改写 `decision.messages`，回执正文用 `{ type:'text', text }` 块包裹（`mailbox.js:185`），形态合法。
- 因此这次坏事件**不是插件的投递路径**写出来的，最可能是冒烟/修复脚本为了"造消息"直接拼了 `inserted`（时间戳与 t157 吻合）。**结论：禁止任何脚本直写 session 日志**；要造消息就用 `subagents.sendMessage` 或本节的 `toMessage()`。

### 8.2 已加入的守卫（plugin/）

| 产物 | 作用 |
|---|---|
| `lib/inbox-message.js` | `toMessage(text)`：文本 → 合法消息对象；`assertInboxMessages(inserted)`：逐元素断言（数组/对象/role/content 块）；`inboxMessagesFromTexts([...])`：一步到位 |
| `scripts/check-session-log.mjs` | 解压 `.v4.jsonl.zstd`，扫所有 `agent/inbox/spliced`，坏元素打印 seq，退出码 1 |

自查（冒烟收尾跑一次）：

```powershell
node scripts/check-session-log.mjs <session.v4.jsonl.zstd>
```

### 8.3 冒烟与测试纪律（已写入 QA 要求）

1. **不碰 captain 会话**：破坏性冒烟只用一次性独立 session，结束后删除；
2. **不直写日志**：造消息只用 `subagents.sendMessage` 或 `toMessage()` + 官方 inbox API；
3. **收尾自查**：跑了投递类用例，就用 `check-session-log.mjs` 扫一遍，坏日志在退出前发现；
4. **失败降级**：如果会话已 corrupt，按 `44-session-log-repair.md` 就地修 payload（保 seq、保条数、重封 zstd 容器），**不要删会话或团队目录**。

### 8.4 一句给后续 agent 的话

> 看见 `stored session … is corrupt` / `could not be attached`，先按本文第 2 节查 `inserted` 形态，
> 再看第 6 节修 payload；不要先怀疑磁盘、不要重建会话、不要删 `.agent-teams`。

