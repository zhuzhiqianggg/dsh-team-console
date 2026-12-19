/**
 * 自检留证（t70）：把跑动中的 run.json 快照复制到 `selftest/evidence/`，
 * 供「同一个文件改前/改后」的验收对照（文件 IO 收敛在 lib/，index.js 只调用）。
 */
import { copyFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

/**
 * 复制一份文件到 `selftest/evidence/<name>`（失败静默，不能影响自检）。
 * @param {string} selftestDir `$TC/selftest`
 * @param {string} source 绝对路径
 * @param {string} name 目标文件名
 * @returns {string | null} 目标绝对路径（失败返回 null）
 */
export function snapshotEvidence(selftestDir, source, name) {
  try {
    const dir = join(selftestDir, 'evidence')
    mkdirSync(dir, { recursive: true })
    const target = join(dir, name)
    copyFileSync(source, target)
    return target
  } catch {
    return null
  }
}
