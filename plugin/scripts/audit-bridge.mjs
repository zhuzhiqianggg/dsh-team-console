#!/usr/bin/env node
/**
 * 桥一致性审计：Host 注册的方法 vs 前端实际调用的方法。
 *
 * 用法：node scripts/audit-bridge.mjs
 * 退出码：0 = 前端调用的方法 Host 都有；1 = 有缺失（打印清单）。
 *
 * 说明：
 * - "注册"取自 plugin/index.js 的 `case '<ns>.<method>'`；
 * - "调用"取自 prototype/assets/*.js 的 `app.host.<ns>.<method>` / `state.host.<ns>.<method>`；
 * - 原型 local 演示模式专用方法列在 ALLOW_LOCAL 里，不计缺失（但会打印提示）。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const pluginRoot = join(here, '..')
const repoRoot = join(pluginRoot, '..')
const assetsDir = join(repoRoot, 'prototype', 'assets')

/** 只在本地演示模式存在、remote 模式不应调用的方法。 */
const ALLOW_LOCAL = new Set([
  'data.exportJSON', 'data.importJSON', 'data.loadSample', 'data.reset', 'data.resetAll',
  'data.dismissBootError', 'runs.simulateTick', 'runs.clearDemo', 'runs.advance',
  // 属性访问（不是桥方法）：remote host 上由 host.js 提供 persistence:{available:true}
  'persistence.available',
])

  // t216：桥方法已抽到 lib/dispatch.js 的 METHODS 表
  const dispatchSource = readFileSync(join(pluginRoot, 'lib', 'dispatch.js'), 'utf8')
  const registered = new Set([...dispatchSource.matchAll(/^  '([a-z]+\.[a-zA-Z0-9]+)':/gm)].map((m) => m[1]))

const used = new Map()
for (const file of readdirSync(assetsDir).filter((name) => name.endsWith('.js'))) {
  const source = readFileSync(join(assetsDir, file), 'utf8')
  for (const match of source.matchAll(/(?:app|state)\.host\.([a-z]+)(?:\.([a-zA-Z]+))?/g)) {
    const ns = match[1]
    const method = match[2]
    if (method === undefined) continue
    const key = `${ns}.${method}`
    if (!used.has(key)) used.set(key, new Set())
    used.get(key).add(file)
  }
}

const missing = [...used.keys()].filter((key) => !registered.has(key) && !ALLOW_LOCAL.has(key)).sort()
const localOnly = [...used.keys()].filter((key) => ALLOW_LOCAL.has(key)).sort()
const unused = [...registered].filter((key) => !used.has(key)).sort()

console.log(`registered: ${registered.size}`)
console.log(`used-by-ui: ${used.size}`)
console.log(`local-only (allowed): ${localOnly.length}${localOnly.length ? ' -> ' + localOnly.join(' ') : ''}`)
console.log(`MISSING (ui uses, host lacks): ${missing.length}`)
for (const key of missing) console.log(`  ${key} <- ${[...used.get(key)].join(', ')}`)
console.log(`registered-but-unused: ${unused.length}${unused.length ? ' -> ' + unused.join(' ') : ''}`)

if (missing.length > 0) {
  console.error('\nFAIL: 前端调用了 Host 未注册的方法')
  process.exit(1)
}
console.log('\nPASS: 前端调用的方法都有 Host 实现')
