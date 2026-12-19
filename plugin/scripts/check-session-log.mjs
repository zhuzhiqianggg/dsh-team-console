#!/usr/bin/env node
/**
 * 会话日志自查（INC-20261216-2323）。
 *
 * 用法：
 *   node scripts/check-session-log.mjs <session.v4.jsonl.zstd> [more...]
 *
 * 检查每条 `agent/inbox/spliced` 的 `data.inserted` 是否都是消息对象。
 * 退出码：0 = 全部合法；1 = 发现坏事件（打印 seq）。
 *
 * 说明：DSH 会话日志是 zstd 容器，首帧恰好一行 header，其余为事件行。
 * 本脚本只读，不修改任何文件。
 */
import { readFileSync } from 'node:fs'
import { zstdDecompressSync } from 'node:zlib'

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

const ZSTD_MAGIC = 0xfd2fb528

/**
 * 按 zstd 帧头/块头切出所有完整帧。
 *
 * DSH 的日志是「header 帧 + N 个事件帧」的拼接容器（实测见过的有 2/556/2863 帧）。
 * 直接对整个 buffer 调一次 zstdDecompressSync 的行为随 Node 小版本而变：
 * 部分版本只解第一帧，于是脚本只读到 header、然后静默判 OK——比没有兜底更危险。
 */
function splitFrames(buffer) {
  const frames = []
  let offset = 0
  while (offset < buffer.length) {
    const start = offset
    if (buffer.readUInt32LE(offset) !== ZSTD_MAGIC) throw new Error(`非法帧魔数 @${offset}`)
    offset += 4
    const descriptor = buffer.readUInt8(offset)
    offset += 1
    const contentSizeFlag = descriptor >>> 6
    const singleSegment = (descriptor & 32) !== 0
    const checksum = (descriptor & 4) !== 0
    const dictionaryFlag = descriptor & 3
    const dictionaryBytes = dictionaryFlag === 3 ? 4 : dictionaryFlag
    const contentSizeBytes = contentSizeFlag === 0 ? (singleSegment ? 1 : 0) : 1 << contentSizeFlag
    offset += (singleSegment ? 0 : 1) + dictionaryBytes + contentSizeBytes
    for (;;) {
      const header = buffer.readUIntLE(offset, 3)
      offset += 3
      const lastBlock = (header & 1) !== 0
      const blockType = (header >>> 1) & 3
      const blockSize = header >>> 3
      offset += blockType === 1 ? 1 : blockSize // RLE 块只占 1 字节
      if (lastBlock) break
    }
    if (checksum) offset += 4
    frames.push(buffer.subarray(start, offset))
  }
  return frames
}

function readRecords(file) {
  const frames = splitFrames(readFileSync(file))
  return frames.flatMap((frame) => zstdDecompressSync(frame).toString('utf8').split('\n')).filter((line) => line !== '')
}

function checkFile(file) {
  const lines = readRecords(file)
  // 只读到 header（或干脆没读到）必须是失败，不能静默退化成「OK」。
  if (lines.length <= 1) {
    return { file, records: lines.length, bad: [{ seq: '(none)', reason: `只读到 ${lines.length} 条记录，疑似未解出事件帧` }] }
  }
  const bad = []
  for (const line of lines.slice(1)) {
    let event
    try {
      event = JSON.parse(line)
    } catch {
      bad.push({ seq: '(unparsable line)', reason: 'JSON 解析失败' })
      continue
    }
    if (event?.type !== 'agent/inbox/spliced') continue
    const inserted = event?.data?.inserted
    if (!Array.isArray(inserted)) {
      bad.push({ seq: event.seq, reason: `inserted 不是数组（${typeof inserted}）` })
      continue
    }
    inserted.forEach((message, index) => {
      if (!isPlainObject(message)) {
        bad.push({ seq: event.seq, reason: `inserted[${index}] 不是消息对象` })
        return
      }
      if (typeof message.role !== 'string') bad.push({ seq: event.seq, reason: `inserted[${index}].role 缺失` })
      if (!Array.isArray(message.content)) bad.push({ seq: event.seq, reason: `inserted[${index}].content 不是数组` })
    })
  }
  return { file, records: lines.length, bad }
}

const files = process.argv.slice(2)
if (files.length === 0) {
  console.error('用法: node scripts/check-session-log.mjs <session.v4.jsonl.zstd> [...]')
  process.exit(2)
}

let failed = false
for (const file of files) {
  try {
    const result = checkFile(file)
    if (result.bad.length === 0) {
      console.log(`OK   ${file}（${result.records} 条记录）`)
    } else {
      failed = true
      console.error(`BAD  ${file}`)
      for (const item of result.bad.slice(0, 20)) console.error(`     seq ${item.seq}: ${item.reason}`)
      if (result.bad.length > 20) console.error(`     …共 ${result.bad.length} 处`)
    }
  } catch (error) {
    failed = true
    console.error(`ERR  ${file}: ${error?.message ?? error}`)
  }
}
process.exit(failed ? 1 : 0)
