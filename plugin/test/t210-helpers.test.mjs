/**
 * t212（Batch1 守卫）：run-states 唯一来源 + prototype/public 资源一致性逻辑。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ACTIVE_RUN_STATES, isActiveRunState } from '../lib/run-states.js'
import { compareAssetDirs } from '../scripts/check-public-assets.mjs'

test('run-states：活跃集合为 staged/running/paused，其余一律 false', () => {
  assert.deepEqual([...ACTIVE_RUN_STATES], ['staged', 'running', 'paused'])
  assert.equal(Object.isFrozen(ACTIVE_RUN_STATES), true, '常量应冻结防篡改')
  for (const state of ['staged', 'running', 'paused']) assert.equal(isActiveRunState(state), true)
  for (const state of ['stopped', 'failed', 'pausing', 'resuming', 'partial', null, undefined, '']) {
    assert.equal(isActiveRunState(state), false, `${state} 不应算活跃`)
  }
})

test('check-public-assets：一致通过；内容/文件集差异均失败', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tc-t212-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const proto = join(root, 'prototype')
  const pub = join(root, 'public')
  await mkdir(join(proto, 'sub'), { recursive: true })
  await mkdir(join(pub, 'sub'), { recursive: true })
  await writeFile(join(proto, 'app.js'), 'console.log(1)\n')
  await writeFile(join(pub, 'app.js'), 'console.log(1)\n')
  await writeFile(join(proto, 'sub', 'style.css'), 'body{}\n')
  await writeFile(join(pub, 'sub', 'style.css'), 'body{}\n')

  const same = await compareAssetDirs(proto, pub)
  assert.equal(same.ok, true)
  assert.equal(same.compared, 2)

  // 内容不同 → sha256 不一致
  await writeFile(join(pub, 'app.js'), 'console.log(2)\n')
  const diff = await compareAssetDirs(proto, pub)
  assert.equal(diff.ok, false)
  assert.ok(diff.mismatches.some((item) => item.file === 'app.js' && item.kind === 'sha256'))

  // public 缺文件
  await writeFile(join(proto, 'only-prototype.js'), 'x\n')
  const missing = await compareAssetDirs(proto, pub)
  assert.equal(missing.ok, false)
  assert.deepEqual(missing.missingInPublic, ['only-prototype.js'])

  // public 多文件
  await writeFile(join(pub, 'only-public.js'), 'y\n')
  const extra = await compareAssetDirs(proto, pub)
  assert.equal(extra.ok, false)
  assert.deepEqual(extra.extraInPublic, ['only-public.js'])

  // 目录不存在 → 空对比（不抛错）
  const empty = await compareAssetDirs(join(root, 'nope'), join(root, 'nope2'))
  assert.equal(empty.compared, 0)
  assert.equal(empty.ok, true)
})