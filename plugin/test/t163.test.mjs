/**
 * t163（captain 实现）：删除运行必须先归档（INC-20261216-2323 同源教训）。
 * qa 复测发现旧实现直接 rm，任务要求的 `runs/_deleted/` 归档缺失。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deleteRunDir } from '../lib/project.js'
import { RunManager } from '../lib/launch.js'

const KEY = 'ws1_0123456789ab'
const RUN = 'r_testarchive1'

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t163-'))
  const dataDir = join(root, 'team-console')
  const runDir = join(dataDir, 'runs', KEY, RUN)
  await mkdir(runDir, { recursive: true })
  await writeFile(join(runDir, 'run.json'), JSON.stringify({ id: RUN, projectKey: KEY, state: 'stopped' }), 'utf8')
  await writeFile(join(runDir, 'events.jsonl'), '{"type":"run.created"}\n', 'utf8')
  return { root, dataDir, runDir, cleanup: () => rm(root, { recursive: true, force: true }) }
}

test('deleteRunDir：目录先归档到 runs/_deleted，再摘索引', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const result = await deleteRunDir(env.dataDir, KEY, RUN)
  assert.equal(result.deleted, true)
  assert.match(result.archivedTo, /runs[\\/]_deleted[\\/]/)

  // 原目录必须已不在
  await assert.rejects(() => stat(env.runDir), (error) => error.code === 'ENOENT')

  // 归档目录必须存在且内容完整
  const archived = join(env.dataDir, result.archivedTo)
  const runJson = JSON.parse(await readFile(join(archived, 'run.json'), 'utf8'))
  assert.equal(runJson.id, RUN)
  assert.match(await readFile(join(archived, 'events.jsonl'), 'utf8'), /run\.created/)
})

test('deleteRunDir：归档失败的路径不会静默丢数据（二次删除幂等返回）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  await deleteRunDir(env.dataDir, KEY, RUN)
  // 第二次删除：源目录不存在 → rename 失败进 cp 兜底，也不应抛错覆盖索引逻辑
  const again = await deleteRunDir(env.dataDir, KEY, RUN)
  assert.equal(again.deleted, true)
})

test('RunManager.delete 透传 archivedTo（qa 矩阵要求）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const manager = new RunManager({
    store: { dataDir: env.dataDir, readOnly: false },
    host: {},
  })
  const result = await manager.delete(KEY, RUN)
  assert.equal(result.deleted, true)
  assert.equal(typeof result.archivedTo, 'string')
  assert.match(result.archivedTo, /_deleted/)
})
