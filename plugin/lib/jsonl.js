/**
 * JSONL 追加与窗口轮转。
 *
 * - 追加：`O_APPEND` 语义 + 每次 fsync，崩溃最多丢最后半行；
 *   半行在读取时按「解析失败」计入坏行，不阻塞其余行。
 * - 轮转：活跃文件超过窗口（audit 200 条）时，把最旧的 N 条整体**追加**到
 *   `audit.1.jsonl`，再把活跃文件重写为剩余部分（唯一的重写，且只移动不删除）。
 */
import { open, readFile, stat } from 'node:fs/promises'
import { ensureDir, atomicWriteText } from './fsx.js'
import { dirname } from 'node:path'

/**
 * 追加一行 JSON。
 * @param {string} file
 * @param {unknown} value
 * @returns {Promise<{ bytes: number }>}
 */
export async function appendJsonl(file, value) {
  await ensureDir(dirname(file))
  const line = `${JSON.stringify(value)}\n`
  const handle = await open(file, 'a')
  try {
    await handle.writeFile(line, 'utf8')
    await handle.sync()
  } finally {
    await handle.close().catch(() => {})
  }
  return { bytes: Buffer.byteLength(line) }
}

/**
 * 读原始行（保留原文，便于轮转时不改写字节）。
 * @param {string} file
 * @returns {Promise<{ lines: string[], missing: boolean, bytes: number }>}
 */
export async function readRawLines(file) {
  let text
  try {
    text = await readFile(file, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return { lines: [], missing: true, bytes: 0 }
    throw error
  }
  const lines = text.split('\n').filter((line) => line.trim() !== '')
  return { lines, missing: false, bytes: Buffer.byteLength(text) }
}

/**
 * 解析行并计数坏行（坏行不抛出，交给上层决定是否记录 incident）。
 * @param {string[]} lines
 * @returns {{ values: unknown[], bad: { index: number, message: string }[] }}
 */
export function parseLines(lines) {
  const values = []
  const bad = []
  lines.forEach((line, index) => {
    try {
      values.push(JSON.parse(line))
    } catch (error) {
      bad.push({ index, message: error instanceof Error ? error.message : String(error) })
    }
  })
  return { values, bad }
}

/**
 * 窗口轮转：活跃文件行数 > window 时，旧的 N 条移到归档文件。
 * @param {string} file 活跃文件
 * @param {{ window: number, archiveFile?: string }} options
 * @returns {Promise<{ lines: number, rolled: number, archivedTo?: string }>}
 */
export async function rollWindow(file, options) {
  const { window, archiveFile = file.replace(/\.jsonl$/, '.1.jsonl') } = options
  const { lines } = await readRawLines(file)
  if (lines.length <= window) return { lines: lines.length, rolled: 0 }
  const overflow = lines.length - window
  const older = lines.slice(0, overflow)
  const keep = lines.slice(overflow)
  await ensureDir(dirname(file))
  const handle = await open(archiveFile, 'a')
  try {
    await handle.writeFile(`${older.join('\n')}\n`, 'utf8')
    await handle.sync()
  } finally {
    await handle.close().catch(() => {})
  }
  await atomicWriteText(file, keep.length > 0 ? `${keep.join('\n')}\n` : '')
  return { lines: keep.length, rolled: overflow, archivedTo: archiveFile }
}

/** 文件大小（字节；不存在返回 0）。 */
export async function fileSize(file) {
  try {
    return (await stat(file)).size
  } catch {
    return 0
  }
}
