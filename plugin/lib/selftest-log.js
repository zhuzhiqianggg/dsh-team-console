/**
 * 自检引导日志（t61 追加）：把每次激活时自检的决策点写进 `selftest/boot.log`，
 * 便于在没有控制台日志的环境里定位「自检为什么没跑」。
 *
 * 放在 lib/ 里而不是 index.js：index.js 只做编排，文件 IO 一律收敛在 lib/（见 scripts/check.mjs 的约束）。
 */
import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

/**
 * 追加一行引导日志（同步，失败静默——日志不能影响主流程）。
 * @param {string} selftestDir `$TC/selftest`
 * @param {string} line 文本
 */
export function appendBootLog(selftestDir, line) {
  try {
    mkdirSync(selftestDir, { recursive: true })
    appendFileSync(join(selftestDir, 'boot.log'), `${new Date().toISOString()} ${line}\n`)
  } catch {
    /* 日志写入失败不影响自检 */
  }
}
