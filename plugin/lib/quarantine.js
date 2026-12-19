/**
 * 隔离区：坏文件不删、不覆盖，移到 `quarantine/<ts>-<相对路径>.json`，
 * 再由调用方在 `layout.json.incidents[]` 追加一条记录（02 §5.2 恢复策略）。
 */
import { join } from 'node:path'
import { ensureDir, renameWithRetry, readTextIfExists, atomicWriteText } from './fsx.js'

export const QUARANTINE_DIR = 'quarantine'

/** 把相对路径变成单段安全文件名：`teams/t_ab/team.json` → `teams-t_ab-team.json`。 */
export function quarantineName(relativePath, stamp = new Date()) {
  const iso = stamp.toISOString().replace(/[:.]/g, '').replace('T', 'T').replace('Z', 'Z')
  const safe = relativePath
    .split(/[\\/]+/)
    .filter(Boolean)
    .join('-')
    .replace(/[^A-Za-z0-9._-]/g, '_')
  return `${iso}-${safe}`
}

/**
 * 把坏文件移入隔离区（优先 rename；跨设备/占用时退化为「拷贝 + 删除」）。
 * @param {string} dataDir
 * @param {string} file 绝对路径
 * @param {string} relativePath 记录用相对路径
 * @param {{ reason?: string, error?: Error }} [context]
 * @returns {Promise<{ moved: boolean, to?: string, relativeTo?: string, reason?: string }>}
 */
export async function quarantineFile(dataDir, file, relativePath, context = {}) {
  const dir = join(dataDir, QUARANTINE_DIR)
  await ensureDir(dir)
  const target = join(dir, quarantineName(relativePath))
  try {
    await renameWithRetry(file, target)
  } catch {
    // rename 失败（跨卷 / 占用）：保留内容再删除原文件，任一失败都如实返回。
    const text = await readTextIfExists(file)
    if (text === null) return { moved: false, reason: 'unreadable' }
    await atomicWriteText(target, text)
    try {
      const { rm } = await import('node:fs/promises')
      await rm(file, { force: true })
    } catch {
      return { moved: false, reason: 'unlink-failed', relativeTo: relativePath }
    }
  }
  return {
    moved: true,
    to: target,
    relativeTo: `${QUARANTINE_DIR}/${quarantineName(relativePath)}`,
    reason: context.reason ?? 'corrupt-json',
  }
}
