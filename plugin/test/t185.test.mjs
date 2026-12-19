/**
 * t185：Symphony 样本脚本（任务/worktree/proof/blocked/gc/cleanup）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const script = join(process.cwd(), 'scripts', 'make-symphony-sample.mjs')

const runScript = async (dataDir, ...args) => {
  const result = await run(process.execPath, [script, '--data-dir', dataDir, ...args])
  return JSON.parse(result.stdout.trim().split('\n').at(-1))
}

test('t185 样本：创建 run + proof；--block 进入 blocked+paused', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tc-t185-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dataDir = join(root, 'tc')

  const summary = await runScript(dataDir)
  assert.ok(summary.runId.startsWith('r_'))
  assert.ok(summary.projectKey.startsWith('ws1_'))
  assert.equal(summary.taskId, 'T1')
  assert.equal(summary.runState, 'running')
  assert.equal(summary.worktreeMode, 'none', '非 git 样本降级为 none')
  const proof = JSON.parse(await readFile(summary.proof.path, 'utf8'))
  for (const key of ['taskId', 'startedAt', 'endedAt', 'commands', 'changedFiles', 'diffStat', 'evidenceFiles', 'sha256']) {
    assert.ok(key in proof, `proof 缺 ${key}`)
  }
  assert.equal(proof.sha256, summary.proof.sha256)
  assert.ok(proof.incidents.some((text) => /不是 git/.test(text)))

  const blocked = await runScript(dataDir, '--block')
  assert.equal(blocked.runState, 'paused')
  assert.equal(blocked.blocked.reason, '等待人工确认接口契约')
  assert.equal(blocked.blocked.taskId, 'T1')
})

test('t185 --gc 清理 + --cleanup 归档删除（仅 sample 项目）', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tc-t185b-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dataDir = join(root, 'tc')

  const summary = await runScript(dataDir)
  const gc = await runScript(dataDir, '--gc')
  assert.equal(gc.runState, 'stopped')
  assert.ok(gc.gc, '应返回 gc 结果')
  assert.equal(gc.gc.mode, 'none')
  assert.ok(Array.isArray(gc.gc.marked), '非 git 目录只标记')

  const cleaned = await runScript(dataDir, '--cleanup')
  assert.equal(cleaned.cleanup.projectDeleted, true)
  const projectDir = join(dataDir, 'projects', cleaned.projectKey)
  assert.equal(await stat(projectDir).then(() => true).catch(() => false), false, 'sample 项目应被删除')
  // run 目录归档删除（runs.delete 会移除 run 目录）
  const runDir = join(dataDir, 'runs', cleaned.projectKey, cleaned.runId)
  assert.equal(await stat(runDir).then(() => true).catch(() => false), false)
})