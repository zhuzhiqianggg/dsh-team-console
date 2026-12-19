/**
 * 单写者锁：`owner.json`（pid + 启动时间 + 心跳），抢不到 = 只读模式。
 *
 * 规则（02 §5.2 / 11 §2.6）：
 *   - 独占创建（`wx`）获胜；
 *   - 已存在时判断陈旧：心跳超过 `staleMs`，或持有者 pid 已不存在 → 夺锁；
 *   - 否则返回 `acquired:false`，调用方进入只读模式并记一条 incident。
 */
import { writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { ensureDir, readJsonFile } from './fsx.js'

export const LOCK_FILE = 'owner.json'
/** 心跳超过 30s 视为陈旧（02 §5.2）。 */
export const LOCK_STALE_MS = 30_000

/** pid 是否还活着（EPERM 表示存在但无权限 → 视为活着）。 */
export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code === 'EPERM'
  }
}

/**
 * 读锁文件；损坏或缺失返回 null（视为陈旧，可夺）。
 * @param {string} dataDir
 */
export async function readLock(dataDir) {
  const result = await readJsonFile(join(dataDir, LOCK_FILE))
  if (!result.ok) return null
  const value = result.value
  if (value === null || typeof value !== 'object') return null
  return value
}

/**
 * 抢锁。
 * @param {string} dataDir
 * @param {{ ownerId: string, staleMs?: number, now?: number, meta?: Record<string, unknown> }} options
 * @returns {Promise<{ acquired: boolean, path: string, holder?: object, reason?: string, attempts?: number }>}
 */
export async function acquireLock(dataDir, options) {
  const { ownerId, staleMs = LOCK_STALE_MS, now = Date.now(), meta = {} } = options
  await ensureDir(dataDir)
  const path = join(dataDir, LOCK_FILE)
  const body = (beatAt) =>
    `${JSON.stringify(
      {
        ownerId,
        pid: process.pid,
        startedAt: new Date(now).toISOString(),
        beatAt: new Date(beatAt).toISOString(),
        host: meta.host ?? 'host',
        producer: meta.producer ?? 'team-console',
      },
      null,
      2,
    )}\n`

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await writeFile(path, body(now), { encoding: 'utf8', flag: 'wx' })
      return { acquired: true, path, attempts: attempt }
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error
      const holder = await readLock(dataDir)
      const holderBeat = holder ? Date.parse(holder.beatAt ?? holder.startedAt ?? 0) : 0
      const age = Number.isFinite(holderBeat) ? now - holderBeat : Number.POSITIVE_INFINITY
      const stale = holder === null || age > staleMs || !isPidAlive(holder.pid)
      if (!stale) {
        return { acquired: false, path, holder, reason: 'busy' }
      }
      // 陈旧：清掉再抢（下一轮 wx 会再竞争一次）。
      await rm(path, { force: true })
    }
  }
  const holder = await readLock(dataDir)
  return { acquired: false, path, holder, reason: 'busy', attempts: 3 }
}

/**
 * 心跳：只有自己持有才更新（写操作前调用）。
 * @param {string} dataDir
 * @param {string} ownerId
 * @param {number} [now]
 * @returns {Promise<boolean>}
 */
export async function touchLock(dataDir, ownerId, now = Date.now()) {
  const holder = await readLock(dataDir)
  if (holder === null || holder.ownerId !== ownerId) return false
  const path = join(dataDir, LOCK_FILE)
  await writeFile(
    path,
    `${JSON.stringify({ ...holder, beatAt: new Date(now).toISOString() }, null, 2)}\n`,
    'utf8',
  )
  return true
}

/**
 * 释放：只有自己持有才删（避免误删别人的锁）。
 * @param {string} dataDir
 * @param {string} ownerId
 */
export async function releaseLock(dataDir, ownerId) {
  const holder = await readLock(dataDir)
  if (holder === null) return false
  if (holder.ownerId !== ownerId && isPidAlive(holder.pid)) return false
  await rm(join(dataDir, LOCK_FILE), { force: true })
  return true
}
