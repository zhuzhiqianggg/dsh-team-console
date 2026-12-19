/**
 * 多项目分区（M2-e）：projectKey、每项目索引 CAS 并发、删除隔离、团队计数、跨项目只读聚合、v1→v2 迁移。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import {
  projectKeyOf,
  normalizeProjectRoot,
  readRunsIndex,
  teamRunCounts,
  crossProjectView,
  upsertRunIndex,
  deleteRunDir,
} from '../lib/project.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'))

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-project-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.5.0-test' })
  await store.init()
  const calls = { spawn: [] }
  const host = {
    pickParent: () => ({ id: 'lead' }),
    pickProvider: () => 'spawn',
    async spawnMember(input) {
      calls.spawn.push(input.label)
      return {
        childId: 'child-' + calls.spawn.length,
        messageId: 'msg-' + calls.spawn.length,
        result: new Promise(() => {}),
        model: null,
      }
    },
    interrupt: () => {},
    wakeMember: async () => {},
    unfinishedTasks: async () => ({}),
    createTaskFor: async () => ({ id: 'task-1', revision: 1 }),
  }
  const runs = new RunManager({ store, host })
  const team = await store.create({
    displayName: '分区测试组',
    members: [
      { displayName: 'architect', roleId: 'architect' },
      { displayName: 'qa-engineer', roleId: 'qa-engineer' },
    ],
  })
  return {
    root,
    dataDir,
    store,
    runs,
    team: team.team,
    async cleanup() {
      await store.close().catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

test('projectKey：ws1_ + sha256(归一化路径) 前 12 位，写法差异归一', () => {
  const key = projectKeyOf('D:\\Projects\\quant\\')
  assert.match(key, /^ws1_[0-9a-f]{12}$/)
  assert.equal(key, projectKeyOf('d:/projects/quant'))
  assert.equal(key, projectKeyOf('D:/Projects//quant'))
  assert.notEqual(key, projectKeyOf('D:/Projects/ths-trader'))
  assert.equal(normalizeProjectRoot('D:\\Projects\\quant\\'), 'd:/projects/quant')
  assert.throws(() => projectKeyOf(''), (error) => error.code === 'tc/validation')
})

test('两个项目并发建 run：各自 CAS 自己的 runs/<k>/index.json，互不覆盖', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const keyA = projectKeyOf('D:/Projects/project-a')
  const keyB = projectKeyOf('D:/Projects/project-b')
  const beforeA = await readRunsIndex(env.dataDir, keyA)
  assert.equal(beforeA.revision, 0)
  assert.equal(beforeA.runs.length, 0)

  // 真并发：A、B 各 10 条，交错落盘
  const tasks = []
  for (let i = 0; i < 10; i += 1) {
    tasks.push(env.runs.launch({ teamId: env.team.id, projectKey: keyA, actor: 'test' }))
    tasks.push(env.runs.launch({ teamId: env.team.id, projectKey: keyB, actor: 'test' }))
  }
  const created = await Promise.all(tasks)
  assert.equal(created.length, 20)

  const afterA = await readJson(join(env.dataDir, 'runs', keyA, 'index.json'))
  const afterB = await readJson(join(env.dataDir, 'runs', keyB, 'index.json'))
  assert.equal(afterA.runs.length, 10, 'A 项目索引应恰好 10 条')
  assert.equal(afterB.runs.length, 10, 'B 项目索引应恰好 10 条')
  // revision 只需单调；关键不变量是「条目一条不丢」与「两个索引互不污染」
  assert.ok(afterA.revision >= 1 && afterB.revision >= 1, '两个索引都应被写过')
  assert.ok(Number.isInteger(afterA.revision) && Number.isInteger(afterB.revision))
  const idsA = new Set(afterA.runs.map((run) => run.id))
  const idsB = new Set(afterB.runs.map((run) => run.id))
  assert.equal([...idsA].filter((id) => idsB.has(id)).length, 0, '两个项目的 run id 不应串台')
  assert.equal(idsA.size + idsB.size, 20)

  // 每个 run 目录独立存在
  assert.equal((await readdir(join(env.dataDir, 'runs', keyA))).filter((n) => n.startsWith('r_')).length, 10)
  assert.equal((await readdir(join(env.dataDir, 'runs', keyB))).filter((n) => n.startsWith('r_')).length, 10)
})

test('删除 A 的 run 不影响 B；索引不残留幽灵条目', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const keyA = projectKeyOf('D:/Projects/project-a')
  const keyB = projectKeyOf('D:/Projects/project-b')
  const runA = await env.runs.launch({ teamId: env.team.id, projectKey: keyA })
  const runB = await env.runs.launch({ teamId: env.team.id, projectKey: keyB })
  const beforeB = await readJson(join(env.dataDir, 'runs', keyB, 'index.json'))

  await env.runs.delete(keyA, runA.id)
  const afterA = await readJson(join(env.dataDir, 'runs', keyA, 'index.json'))
  const afterB = await readJson(join(env.dataDir, 'runs', keyB, 'index.json'))
  assert.equal(afterA.runs.length, 0, 'A 索引应摘掉该 run')
  assert.equal(afterB.runs.length, 1, 'B 索引不受影响')
  assert.equal(afterB.runs[0].id, runB.id)
  assert.equal(afterB.revision, beforeB.revision, 'B 索引 revision 不应变化')
  assert.equal((await readdir(join(env.dataDir, 'runs', keyA))).includes(runA.id), false, 'A 的 run 目录应删除')
  // 已删除的 run 再 get → not-found
  await assert.rejects(() => env.runs.get(keyA, runA.id), (error) => error.code === 'tc/not-found')
})

test('团队级计数：项目数/运行数/active/lastRunAt，且不含 token/耗时字段', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const keyA = projectKeyOf('D:/Projects/project-a')
  const keyB = projectKeyOf('D:/Projects/project-b')
  const a1 = await env.runs.launch({ teamId: env.team.id, projectKey: keyA })
  const a1running = await env.runs.approve(keyA, a1.id)
  await env.runs.stop(keyA, a1running.id)
  await env.runs.launch({ teamId: env.team.id, projectKey: keyA })
  await env.runs.launch({ teamId: env.team.id, projectKey: keyB })

  const counts = await teamRunCounts(env.dataDir)
  const slot = counts[env.team.id]
  assert.equal(slot.projects, 2, '该团队横跨 2 个项目')
  assert.equal(slot.runs, 3)
  assert.equal(slot.active, 2, 'staged 计入 active，stopped 不计')
  assert.match(slot.lastRunAt, /^\d{4}-/)
  assert.deepEqual(Object.keys(slot).sort(), ['active', 'lastRunAt', 'projects', 'runs'])

  const view = await crossProjectView(env.dataDir)
  assert.equal(view.derived, true)
  assert.equal(view.totals.projects, 2)
  assert.equal(view.totals.runs, 3)
  assert.equal(view.totals.active, 2)
  for (const project of view.projects) {
    assert.deepEqual(Object.keys(project).sort(), ['active', 'lastRunAt', 'projectKey', 'revision', 'runs'])
  }
  const serialized = JSON.stringify(view)
  assert.equal(/token|cost|duration/i.test(serialized), false, '跨项目视图不得出现 token/耗时')
})

test('索引 upsert 幂等：内容不变不 bump revision', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const key = projectKeyOf('D:/Projects/project-a')
  const run = await env.runs.launch({ teamId: env.team.id, projectKey: key })
  const first = await readJson(join(env.dataDir, 'runs', key, 'index.json'))
  const stored = await env.runs.get(key, run.id)
  await upsertRunIndex(env.dataDir, stored)
  await upsertRunIndex(env.dataDir, stored)
  const second = await readJson(join(env.dataDir, 'runs', key, 'index.json'))
  assert.equal(second.revision, first.revision, '同样的 run 不应重复 bump')
  await deleteRunDir(env.dataDir, key, run.id)
  const third = await readJson(join(env.dataDir, 'runs', key, 'index.json'))
  assert.equal(third.runs.length, 0)
})

test('迁移 v1→v2：复制不改写、幂等、可回滚', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tc-migrate-'))
  const dataDir = join(root, 'team-console')
  t.after(() => rm(root, { recursive: true, force: true }))

  // v1 扁平布局
  await mkdir(join(dataDir, 'teams'), { recursive: true })
  await mkdir(join(dataDir, 'runs', 'ws1_aaaaaaaaaaaa'), { recursive: true })
  await writeFile(join(dataDir, 'teams', 't_11111111.json'), JSON.stringify({ id: 't_11111111', displayName: '旧团队', members: [] }))
  await writeFile(
    join(dataDir, 'runs', 'ws1_aaaaaaaaaaaa', 'r_22222222.json'),
    JSON.stringify({ id: 'r_22222222', teamId: 't_11111111', state: 'stopped' }),
  )
  await writeFile(join(dataDir, 'runs', 'ws1_aaaaaaaaaaaa', 'r_22222222.messages.jsonl'), '{"at":"x"}\n')
  await writeFile(join(dataDir, 'workspaces.json'), JSON.stringify({ version: 1, workspaces: [] }))
  await writeFile(join(dataDir, 'layout.json'), JSON.stringify({ schemaVersion: 2, layoutVersion: 1 }))

  const v1Team = await readFile(join(dataDir, 'teams', 't_11111111.json'), 'utf8')
  const script = join(HERE, '..', 'scripts', 'migrate-layout-v1-v2.mjs')
  const runScript = (...args) => {
    try {
      return execFileSync(process.execPath, [script, '--data-dir', dataDir, ...args], { encoding: 'utf8' })
    } catch (error) {
      if (error?.code === 'EPERM' || error?.code === 'EACCES') return null
      throw error
    }
  }

  const dry = runScript()
  if (dry === null) {
    t.skip('当前沙箱禁止子进程捕获输出，跳过 CLI 迁移用例')
    return
  }
  assert.match(dry, /copy/)
  assert.equal(existsSync(join(dataDir, 'teams', 't_11111111', 'team.json')), false, 'dry-run 不得落盘')

  const firstApply = runScript('--apply')
  const firstManifest = firstApply.match(/清单：(.+)/)[1].trim()
  assert.equal(existsSync(join(dataDir, 'teams', 't_11111111', 'team.json')), true)
  assert.equal(existsSync(join(dataDir, 'runs', 'ws1_aaaaaaaaaaaa', 'r_22222222', 'run.json')), true)
  assert.equal(existsSync(join(dataDir, 'runs', 'ws1_aaaaaaaaaaaa', 'r_22222222', 'messages.jsonl')), true)
  assert.equal(existsSync(join(dataDir, 'projects', 'index.json')), true)
  const layout = await readJson(join(dataDir, 'layout.json'))
  assert.equal(layout.layoutVersion, 2)
  assert.equal(layout.migrations.at(-1).id, 'layout-1-to-2')
  // v1 原文件一个字节都没变
  assert.equal(await readFile(join(dataDir, 'teams', 't_11111111.json'), 'utf8'), v1Team)

  // 幂等：第二次 apply 全部 skip，不再新增文件
  const second = runScript('--apply')
  assert.match(second, /跳过 4 项|跳过 5 项/)
  const manifests = (await readdir(join(dataDir, 'backups'))).filter((name) => name.includes('manifest'))
  const latest = manifests.sort().at(-1)
  const manifest = await readJson(join(dataDir, 'backups', latest))
  assert.equal(manifest.created.length, 0, '第二次不应再创建文件')

  // 回滚：删除本次新建的 v2 文件，v1 仍在
  runScript('--rollback', firstManifest)
  assert.equal(existsSync(join(dataDir, 'teams', 't_11111111', 'team.json')), false)
  assert.equal(existsSync(join(dataDir, 'teams', 't_11111111.json')), true)
  assert.equal(await readFile(join(dataDir, 'teams', 't_11111111.json'), 'utf8'), v1Team)
})
