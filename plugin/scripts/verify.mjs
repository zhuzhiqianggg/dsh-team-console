#!/usr/bin/env node
/**
 * 一键验证：测试 + 静态检查 + 桥一致性 + 客户端一致性。
 * 用法：node scripts/verify.mjs
 * 退出码：0 = 全部通过；1 = 有失败项。
 */
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')

function run(label, command, args) {
  const started = Date.now()
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', shell: false })
  const ms = Date.now() - started
  const ok = result.status === 0
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}（${ms}ms）`)
  if (!ok) {
    const tail = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim().split('\n').slice(-25).join('\n')
    console.log(tail)
  }
  return ok
}

const node = process.execPath
const checks = [
  // 并发压到 2：部分用例（t70/t104/t142）在默认并发下偶发时序抖动
  ['全量测试', () => run('node --test --test-concurrency=2', node, ['--test', '--test-concurrency=2'])],
  ['静态检查 check.mjs', () => run('check.mjs', node, ['scripts/check.mjs'])],
  ['桥一致性 audit-bridge', () => run('audit-bridge', node, ['scripts/audit-bridge.mjs'])],
  ['client 生成物一致', () => run('build-client --check', node, ['scripts/build-client.mjs', '--check'])],
  ['public 资源一致', () => run('check-public-assets', node, ['scripts/check-public-assets.mjs', '--quiet'])],
]

let failed = 0
for (const [label, execute] of checks) {
  if (!execute()) failed += 1
}
if (failed === 0) console.log('\n全部通过')
else console.log(`\n${failed} 项失败`)
process.exit(failed === 0 ? 0 : 1)
