/**
 * t211：删除墓碑（INC-20261219-1723 现场事故）。
 *
 * 现场：`runs.stop → runs.delete` 之后，承载团队的活跃会话仍在回写成员结果，
 * `#save` 的 `ensureDir + atomicWriteJson` 把整个 run 目录复活 ——
 *   index.json: runs=[] · run.json: state=running · project.json: runState=staged
 * 三方打架，且被删的 run 又"活"了过来。
 *
 * 现在：归档成功即落墓碑 `runs/_deleted/<k>/<runId>.json`；所有写入路径先读墓碑，
 * 命中就拒绝写盘（tc/not-found 且带 archivedTo）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  deleteRunDir,
  ensureProject,
  listProjectKeys,
  readTombstone,
  tombstonePath,
} from '../lib/project.js'
import { RunManager } from '../lib/launch.js'

const KEY = 'ws1_0123456789ab'
const RUN = 'r_testtombstone1'

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t211-'))
  const dataDir = join(root, 'team-console')
  const runDir = join(dataDir, 'runs', KEY, RUN)
  await mkdir(runDir, { recursive: true })
  await writeFile(
    join(runDir, 'run.json'),
    JSON.stringify({ id: RUN, projectKey: KEY, state: 'stopped', revision: 1, members: [] }),
    'utf8',
  )
  await writeFile(join(runDir, 'events.jsonl'), '{"type":"run.created"}\n', 'utf8')
  await ensureProject(dataDir, { projectKey: KEY, displayName: 't211' })
  return { root, dataDir, runDir, cleanup: () => rm(root, { recursive: true, force: true }) }
}

const managerOf = (dataDir) =>
  new RunManager({ store: { dataDir, readOnly: false }, host: { interrupt() {} } })

test('deleteRunDir：归档成功即落墓碑，重复删除幂等刷新', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const result = await deleteRunDir(env.dataDir, KEY, RUN)
  assert.equal(result.deleted, true)
  const tomb = await readTombstone(env.dataDir, KEY, RUN)
  assert.equal(tomb.ok, true)
  assert.equal(tomb.value.runId, RUN)
  assert.equal(tomb.value.archivedTo, result.archivedTo)
  assert.match(String(tomb.value.deletedAt), /^\d{4}-\d{2}-\d{2}T/)

  // 二次删除：目录已不在 → archivedTo 为 null，但墓碑仍在（幂等，不丢审计）
  const again = await deleteRunDir(env.dataDir, KEY, RUN)
  assert.equal(again.deleted, true)
  assert.equal(again.archivedTo, null)
  assert.equal((await readTombstone(env.dataDir, KEY, RUN)).ok, true)
  // 墓碑与归档目录同级，不会混进 run 目录扫描
  assert.match(tombstonePath(env.dataDir, KEY, RUN), /runs[\\/]_deleted[\\/]ws1_0123456789ab[\\/]r_testtombstone1\.json$/)
})

test('删除后目录被复活：迟到写入必须被墓碑挡住，磁盘不被改写', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const manager = managerOf(env.dataDir)
  await writeFile(
    join(env.runDir, 'run.json'),
    JSON.stringify({ id: RUN, projectKey: KEY, state: 'stopped', revision: 1, members: [] }),
    'utf8',
  )
  await manager.delete(KEY, RUN)
  await assert.rejects(() => stat(env.runDir), (error) => error.code === 'ENOENT')

  // 模拟现场：活跃会话把目录又写回来（这正是修复前发生的事）
  await mkdir(env.runDir, { recursive: true })
  const resurrected = { id: RUN, projectKey: KEY, state: 'running', revision: 9, members: [] }
  await writeFile(join(env.runDir, 'run.json'), JSON.stringify(resurrected), 'utf8')

  // 任何写入路径都必须拒绝（stop → #mutate 命中墓碑守卫）
  await assert.rejects(
    () => manager.stop(KEY, RUN),
    (error) => {
      assert.equal(error.code, 'tc/not-found')
      assert.match(error.message, /已删除并归档/)
      assert.match(String(error.details?.archivedTo ?? ''), /_deleted/)
      return true
    },
  )

  // 磁盘上的复活副本保持原样：守卫拒绝的是写入，不是回滚
  const after = JSON.parse(await readFile(join(env.runDir, 'run.json'), 'utf8'))
  assert.equal(after.state, 'running')
  assert.equal(after.revision, 9)
})

test('delete：清空 project.json 的 runId 并把 runState 置 deleted', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const manager = managerOf(env.dataDir)
  // 先让它处于 running（stop 才是合法的状态迁移），再走 stop → delete 的真实序列。
  await writeFile(
    join(env.runDir, 'run.json'),
    JSON.stringify({ id: RUN, projectKey: KEY, state: 'running', revision: 2, members: [] }),
    'utf8',
  )
  const stopped = await manager.stop(KEY, RUN)
  assert.equal(stopped.state, 'stopped')
  await manager.delete(KEY, RUN)

  const project = JSON.parse(await readFile(join(env.dataDir, 'projects', KEY, 'project.json'), 'utf8'))
  assert.equal(project.runId, null)
  assert.equal(project.runState, 'deleted')
  assert.ok(Number.isInteger(project.revision) && project.revision > 1)
})

test('状态迁移：project.json 的 runState 不再永远停在 staged', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const before = JSON.parse(await readFile(join(env.dataDir, 'projects', KEY, 'project.json'), 'utf8'))
  assert.equal(before.runState, undefined) // ensureProject 不写 run 指针

  const manager = managerOf(env.dataDir)
  await writeFile(
    join(env.runDir, 'run.json'),
    JSON.stringify({ id: RUN, projectKey: KEY, state: 'running', revision: 2, members: [] }),
    'utf8',
  )
  await manager.stop(KEY, RUN)

  const project = JSON.parse(await readFile(join(env.dataDir, 'projects', KEY, 'project.json'), 'utf8'))
  assert.equal(project.runId, RUN)
  assert.equal(project.runState, 'stopped')
})

test('setGoal：goal.json 的写入路径同样被墓碑挡住（不走 #mutate 也不能复活目录）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const manager = managerOf(env.dataDir)
  await manager.delete(KEY, RUN)

  // 复活副本（无 run.json 也行：真实 patch 是 writeGoal 先建目录再写 goal.json）
  await mkdir(env.runDir, { recursive: true })
  await writeFile(
    join(env.runDir, 'run.json'),
    JSON.stringify({ id: RUN, projectKey: KEY, state: 'stopped', revision: 5, members: [] }),
    'utf8',
  )

  await assert.rejects(
    () => manager.setGoal({ projectKey: KEY, runId: RUN, goal: { title: '不该写进去' } }),
    (error) => {
      assert.equal(error.code, 'tc/not-found')
      assert.match(String(error.details?.archivedTo ?? ''), /_deleted/)
      return true
    },
  )
  // goal.json 不应被写出来
  await assert.rejects(() => stat(join(env.runDir, 'goal.json')), (error) => error.code === 'ENOENT')
})

test('listProjectKeys：归档区 runs/_deleted 不算项目', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  await deleteRunDir(env.dataDir, KEY, RUN)
  const keys = await listProjectKeys(env.dataDir)
  assert.equal(keys.includes('_deleted'), false)
  assert.equal(keys.includes(KEY), true)
})
