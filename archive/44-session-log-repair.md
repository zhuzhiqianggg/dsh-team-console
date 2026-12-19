# 44 · Captain 会话日志损坏与修复记录

- 时间：2026-12-16 23:40（本地 Asia/Shanghai）
- 对象：`session-2ac51732-8a1d-4001-ae57-b2bc7893d008`（team `team-console` 的 captain 会话）
- 结论：**团队与会话都没有被删除**；是日志中 8 条事件格式非法导致 DSH 拒绝加载，已就地修复，会话恢复为 `live, persisted`。

## 1. 现象

重启 DSH 后团队自动恢复失败：

```
resume failed for session "session-2ac51732-…": SessionQueryError:
stored session "session-2ac51732-…" is corrupt: stored log is corrupt:
SessionFormatError: agent/inbox/spliced requires message objects
(raw log: C:\Users\Administrator\.dsh\sessions\--D-Projects--\session-2ac51732-…\session.v4.jsonl.zstd)
```

表面后果：该会话打不开（历史加载失败）、`team-console` 无法重新 attach，看起来像"上下文全丢了"。

## 2. 排查证据（逐层排除）

| 检查项 | 结果 |
| --- | --- |
| `.agent-teams\team-console\team.json` | 完好：5 名成员、158 条任务、phase=running |
| 成员信箱 `inbox\*.jsonl` | 完好（captain 358KB / be 67KB / ui 91KB / qa 14KB / arch 11KB） |
| zstd 容器结构（2863 帧） | 全部校验和通过，最后一帧正好结束在 EOF，无截断 |
| 解压后 JSONL | 14.7MB / 5849 条记录全部可 `JSON.parse` |
| seq 连续性 | 0 → 5847 连续无空洞，末条为 `turn/end` |
| 事件白名单 / `validateStoredEvents` | 通过（`plugin:timeline/*` 带 `ignorable:true`） |
| 会话头 id 与目录名 | 一致 |

也就是说：**文件没坏、没截断、没丢事件**，坏在事件 *payload 结构* 上。

## 3. 根因

8 条 `agent/inbox/spliced` 事件里，`data.inserted` 混入了"裸内容块数组"而不是消息对象：

```json
{"type":"agent/inbox/spliced","seq":5846, …,
 "data":{"target":"next-turn","start":0,
         "inserted":[[{"type":"text","text":"smoke"}]]}}   // ← 应为消息对象
```

合法形态应为：

```json
"inserted":[{"role":"user","content":[{"type":"text","text":"smoke"}]}]
```

受影响的 seq：`5781, 5784, 5790, 5810, 5816, 5828, 5834, 5846`（时间 23:19–23:23，正好是 qa 执行 t157 全量冒烟的那几分钟）。其中 3 条是"正常消息 + 裸数组"混合，5 条是纯 `smoke` 注入。

DSH 的 v3→v4 编解码在 `mapEventMessages` 里要求 `agent/inbox/spliced.inserted` 中每个元素都是 JSON 对象，否则抛 `SessionFormatError`；持久层把它归类为
`SessionPersistenceCorruptionError` → 查询层报 `SESSION_QUERY_CORRUPT_SESSION` → 团队 resume 时 attach 失败。

> 首次崩溃的直接诱因另有其事：会话最后一条 `turn/end` 的 reason 是
> `{"kind":"error","error":{"message":"Cannot read properties of undefined (reading 'kind')","code":"UNKNOWN"}}`，
> 说明 23:23 那次异常先让进程退出，脏事件才被留在日志里。

## 4. 修复做法

1. 解压原日志 → 逐行解析；
2. 把 8 条事件 `inserted` 里的裸数组**包装成消息对象**（保留 `content` 原样，补 `role`/`id`/`source`，数组长度不变，避免影响后续 splice 的 `start` 下标）；
3. 重新封装成合法 zstd 帧容器：第 1 帧只放 header 行（DSH 强制要求首帧恰好一行），第 2 帧放全部事件；带 `ZSTD_c_checksumFlag`；
4. 结构自检通过后写回原路径。

自检结果：2 帧、header 独占首帧、5849 条记录、seq 0→5847 连续、裸数组 0、以换行结尾、末条 `turn/end`。

写回后 DSH 立即在末尾追加了 `session/end-seed`（seq 5848），`session_trace` 返回
**Availability: live, persisted**，标题恢复为「DeepSeek harness 团队管理插件开发」。

## 5. 备份

- 原始（坏）日志：`D:\Projects\.repair\session.v4.jsonl.zstd.original`（5,498,417 字节）
- 修复后日志：`D:\Projects\.repair\session.v4.jsonl.zstd`（2,506,404 字节）
- 原始解压文本：`D:\Projects\.repair\original-decompressed.jsonl`（14,734,965 字节）

回滚方式：把 `.original` 复制回
`C:\Users\Administrator\.dsh\sessions\--D-Projects--\session-2ac51732-8a1d-4001-ae57-b2bc7893d008\session.v4.jsonl.zstd`
即可（会重新变回不可读，仅用于留证）。

## 6. 防复发建议

- 向 agent inbox 注入消息必须走"消息对象"形态，**任何** `content` 块数组都要包一层 `{role, content, id}`；
  冒烟/E2E 脚本里的“注入 smoke 消息”最容易踩这个坑。
- 注入前先 `JSON.parse` 一遍并断言 `Array.isArray(inserted) && inserted.every(x => x && typeof x === 'object' && !Array.isArray(x))`。
- 追查来源：`agent/inbox/spliced` 的注入方是 t157 冒烟链路（时间戳 23:19–23:23 与 `smoke-matrix.md` 生成时间吻合），
  建议定位到具体脚本/插件代码后加校验，避免再次把 captain 会话写坏。
