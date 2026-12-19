/**
 * 文件原语：原子写、可靠读、临时文件识别。
 *
 * 原子写 = 同目录临时文件 → 写入 → fsync(数据) → rename（覆盖）→ 尽力 fsync(目录)。
 * Windows 上 rename 可能被占用（EPERM/EBUSY/EACCES），因此重试 3 次；
 * 失败时清掉临时文件再抛错，绝不留下半写的目标文件。
 */
import { mkdir, open, rename, rm, readFile, readdir } from 'node:fs/promises'
import { dirname, basename, join } from 'node:path'
import { TcError } from './errors.js'

/** rename 重试次数（含首次）。 */
export const RENAME_ATTEMPTS = 3

/** 这些 errno 视为「瞬时占用」，值得重试。 */
const RETRYABLE_RENAME = new Set(['EPERM', 'EBUSY', 'EACCES', 'EEXIST', 'ENOENT'])

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** 递归建目录（幂等）。 */
export async function ensureDir(path) {
  await mkdir(path, { recursive: true })
}

/** 同目录临时文件名：隐藏 + 进程 + 时间戳 + 随机后缀（同一毫秒并发写不会撞名）。 */
export function tmpNameFor(file) {
  const nonce = Math.random().toString(36).slice(2, 8)
  return join(dirname(file), `.${basename(file)}.${process.pid}.${Date.now().toString(36)}.${nonce}.tmp`)
}

/** 是否是本模块产生的临时文件（扫描目录时要忽略）。 */
export function isTmpName(name) {
  return name.startsWith('.') && name.endsWith('.tmp')
}

/** 列出目录中的临时文件（用于启动自检报告「上次崩溃留下的半成品」）。 */
export async function listTmpFiles(dir) {
  const found = []
  const walk = async (current) => {
    let entries
    try {
      entries = await readdir(current, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const path = join(current, entry.name)
      if (entry.isDirectory()) {
        if (entry.name === 'quarantine' || entry.name === 'backups') continue
        await walk(path)
        continue
      }
      if (isTmpName(entry.name)) found.push(path)
    }
  }
  await walk(dir)
  return found
}

/** rename，带 Windows 重试。 */
export async function renameWithRetry(from, to, attempts = RENAME_ATTEMPTS) {
  let lastError
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await rename(from, to)
      return { attempts: attempt }
    } catch (error) {
      lastError = error
      if (!RETRYABLE_RENAME.has(error?.code)) break
      if (attempt < attempts) await sleep(10 * attempt)
    }
  }
  throw new TcError('tc/internal', `重命名失败：${basename(to)}（${lastError?.code ?? 'unknown'}）`, {
    from,
    to,
    code: lastError?.code,
    attempts,
  })
}

/**
 * 尽力 fsync 目录项（POSIX 有意义；Windows 打开目录会失败，忽略）。
 * @param {string} dir
 */
async function syncDir(dir) {
  let handle
  try {
    handle = await open(dir, 'r')
    await handle.sync()
  } catch {
    // Windows 不支持对目录 fsync；rename 本身的原子性由 NTFS 保证。
  } finally {
    await handle?.close().catch(() => {})
  }
}

/**
 * 确保文件存在（不存在则创建空文件；已存在绝不改动内容）。
 * 用于 audit.jsonl / learnings.jsonl 这类 append-only 文件。
 * @param {string} file
 * @returns {Promise<{ created: boolean }>}
 */
export async function ensureFile(file) {
  await ensureDir(dirname(file))
  try {
    const handle = await open(file, 'ax')
    await handle.close()
    return { created: true }
  } catch (error) {
    if (error?.code === 'EEXIST') return { created: false }
    throw error
  }
}

/** 删除文件（不存在视为成功）。 */
export async function removeIfExists(file) {
  try {
    await rm(file, { force: true })
  } catch {
    // 忽略：清理失败不改变主流程结果。
  }
}

/**
 * 原子写文本。
 * @param {string} file 目标文件（同目录生成临时文件）
 * @param {string} text 内容
 * @param {{ attempts?: number }} [options]
 * @returns {Promise<{ tmp: string, attempts: number, bytes: number }>}
 */
export async function atomicWriteText(file, text, options = {}) {
  await ensureDir(dirname(file))
  const tmp = tmpNameFor(file)
  const handle = await open(tmp, 'w')
  try {
    await handle.writeFile(text, 'utf8')
    // 数据落盘后再 rename：崩溃时要么旧文件、要么新文件。
    await handle.sync()
  } catch (error) {
    await handle.close().catch(() => {})
    await removeIfExists(tmp)
    throw new TcError('tc/internal', `写临时文件失败：${basename(tmp)}`, {
      file,
      code: error?.code,
    })
  }
  await handle.close()
  try {
    const { attempts } = await renameWithRetry(tmp, file, options.attempts ?? RENAME_ATTEMPTS)
    await syncDir(dirname(file))
    return { tmp, attempts, bytes: Buffer.byteLength(text) }
  } catch (error) {
    await removeIfExists(tmp)
    throw error
  }
}

/**
 * 原子写 JSON（2 空格缩进 + 末尾换行，便于 diff）。
 * @param {string} file
 * @param {unknown} value
 * @param {{ attempts?: number }} [options]
 */
export async function atomicWriteJson(file, value, options = {}) {
  return atomicWriteText(file, `${JSON.stringify(value, null, 2)}\n`, options)
}

/**
 * 读 JSON 但不抛解析错误：调用方决定「隔离 / 重建 / 忽略」。
 * @param {string} file
 * @returns {Promise<{ ok: true, value: unknown, raw: string } | { ok: false, missing?: boolean, parseError?: Error, raw?: string }>}
 */
export async function readJsonFile(file) {
  let raw
  try {
    raw = await readFile(file, 'utf8')
  } catch (error) {
    // 目标存在但不是文件（EISDIR）时按「不可读」处理，让调用方走写入/回滚路径而不是崩在读取。
    if (error?.code === 'ENOENT' || error?.code === 'EISDIR') return { ok: false, missing: true }
    throw error
  }
  try {
    return { ok: true, value: JSON.parse(raw), raw }
  } catch (error) {
    return { ok: false, parseError: error, raw }
  }
}

/** 读文本（不存在返回 null）。 */
export async function readTextIfExists(file) {
  try {
    return await readFile(file, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return null
    throw error
  }
}

/** UTF-8 字节数（用于 256 KB 体积上限判断）。 */
export const byteLength = (text) => Buffer.byteLength(text, 'utf8')
