#!/usr/bin/env node
/**
 * t185：生成一条可点验的 Symphony 样本（任务 / worktree / proof / blocked / gc）。
 *
 * 用法：
 *   node scripts/make-symphony-sample.mjs --data-dir <TC> [--project-key <key>|--project-root <path>]
 *        [--team-id <t_xxx>] [--block] [--gc] [--cleanup]
 *
 * 行为：
 *   1) 确保项目存在（无 project 则创建，标 `sample:true`）；
 *   2) 建 staged→running run，tasks:[{id:'T1',title:'样本任务'}]（git 项目会建 per-task worktree）；
 *   3) 写任务完成事件 + 采集 proof.json（含 commands/diffStat/sha256）；
 *   4) `--block`：把 run 置为 blocked + paused；
 *   5) `--gc`：若 run 未停止先 stop，再 gc（打印 dirty patch / 未清理原因）；
 *   6) `--cleanup`：归档删除样本 run 与 sample 项目（只删 sample:true）。
 *
 * 输出：一行 JSON 摘要。
 */
import { mkdir, readFile, writeFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import { createProject } from '../lib/project-lifecycle.js'
import { collectProof, gcWorktrees } from '../lib/worktree.js'
import { atomicWriteJson, readJsonFile } from '../lib/fsx.js'
import { createRole } from '../lib/roles-store.js'

const argOf = (name, fallback = null) => {
  const index = process.argv.indexOf(name)
  return index >= 0 && process.argv[index + 1] !== undefined ? process.argv[index + 1] : fallback
}
const has = (name) => process.argv.includes(name)

const dataDir = argOf('--data-dir', null)
if (dataDir === null) {
  console.error('缺少 --data-dir')
  process.exit(2)
}
const store = new TeamConsoleStore({ dataDir, version: '0.10.25-sample' })
await store.init()

const stubHost = {
  pickParent: () => ({ id: 'sample-root' }),
  pickProvider: () => 'sample',
  findAgent: () => undefined,
  async spawnMember() {
    return { childId: `sample-sess-${randomBytes(3).toString('hex')}`, messageId: 'm', result: new Promise(() => {}), model: null }
  },
  interrupt: () => {},
  wakeMember: async () => {},
  unfinishedTasks: async () => ({}),
  createTaskFor: async () => ({ id: 't', revision: 1 }),
  deliverToMember: async () => {},
  deliverToRoot: async () => ({ channel: 'followup' }),
}
const runs = new RunManager({ store, host: stubHost, logger: () => {} })

async function ensureTeam() {
  const requested = argOf('--team-id', null)
  if (requested !== null) {
    const { team } = await store.get(requested)
    return team
  }
  const { teams } = await store.list()
  if (teams.length > 0) return (await store.get(teams[0].id)).team
  // 没有团队 → 造一个 sample 角色 + 团队
  let roleId
  const rolesDir = join(dataDir, 'roles')
  const files = (await (await import('node:fs/promises')).readdir(rolesDir).catch(() => [])).filter((name) => name.endsWith('.json'))
  if (files.length > 0) roleId = files[0].replace(/\.json$/, '')
  else roleId = (await createRole(dataDir, { id: 'sample-role', displayName: '样本角色', prompt: '你是样本角色，用于演示。', provider: 'sample', model: 'sample', tools: ['read'], enabled: true })).role.id
  const created = await store.create({ displayName: '样本团队', members: [{ displayName: '样本成员', roleId }], ext: { sample: true } })
  return created.team
}

const team = await ensureTeam()
const projectRoot = argOf('--project-root', join(dataDir, 'sample-workspace'))
await mkdir(projectRoot, { recursive: true })
const projectKeyArg = argOf('--project-key', null)
let projectKey = projectKeyArg
let createdProject = false
if (projectKey === null) {
  const created = await createProject({ store, runs, dataDir }, { displayName: 'Symphony 样本项目', rootPath: projectRoot, teamId: team.id, autoLaunch: false })
  projectKey = created.projectKey
  createdProject = true
} else {
  await mkdir(projectRoot, { recursive: true })
}
// 标 sample（便于 --cleanup 只清理样本）
const recordFile = join(dataDir, 'projects', projectKey, 'project.json')
const record = await readJsonFile(recordFile)
if (!record.ok) throw new Error(`项目 ${projectKey} 不存在`)
await atomicWriteJson(recordFile, { ...record.value, sample: true })

// 样本 run
const staged = await runs.launch({ teamId: team.id, projectRoot: projectKeyArg === null ? projectRoot : undefined, projectKey: projectKeyArg ?? undefined, tasks: [{ id: 'T1', title: '样本任务' }] })
await runs.approve(staged.projectKey, staged.id).catch(() => null)
const run = await runs.get(staged.projectKey, staged.id)
const runDir = join(dataDir, 'runs', staged.projectKey, staged.id)
const wt = run.worktrees?.find((item) => item.taskId === 'T1')
const workspacePath = wt?.path ?? projectRoot
await mkdir(workspacePath, { recursive: true })
const evidence = join(workspacePath, 'evidence.txt')
await writeFile(evidence, `sample evidence ${new Date().toISOString()}\n`, 'utf8')
await mkdir(join(runDir, 'tasks', 'T1'), { recursive: true })
await writeFile(join(runDir, 'tasks', 'T1', 'event.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), kind: 'task.completed', taskId: 'T1' })}\n`, 'utf8')
const proof = await collectProof({ runDir, taskId: 'T1', workspacePath, startedAt: run.createdAt ?? null, commands: [{ command: 'echo sample', exitCode: 0, outputTail: 'sample' }], evidenceFiles: [evidence] })

let blocked = null
if (has('--block')) {
  const result = await runs.setBlocked(run.projectKey, run.id, { reason: '等待人工确认接口契约', taskId: 'T1' })
  blocked = result.blocked
}

let gcResult = null
if (has('--gc')) {
  const fresh = await runs.get(run.projectKey, run.id)
  if (['staged', 'running', 'paused'].includes(fresh.state)) {
    if (fresh.state === 'staged') await runs.approve(run.projectKey, run.id).catch(() => null)
    await runs.stop(run.projectKey, run.id).catch(() => null)
  }
  gcResult = await gcWorktrees({ rootPath: projectRoot, runDir, runId: run.id, logger: () => {} })
}

let cleanupResult = null
if (has('--cleanup')) {
  const fresh = await runs.get(run.projectKey, run.id).catch(() => null)
  if (fresh !== null) {
    if (fresh.state === 'running') await runs.stop(run.projectKey, run.id).catch(() => null)
    await runs.delete(run.projectKey, run.id).catch(() => null)
  }
  const current = await readJsonFile(recordFile)
  if (current.ok && current.value?.sample === true) {
    await rm(join(dataDir, 'projects', run.projectKey), { recursive: true, force: true })
    cleanupResult = { projectDeleted: true }
  } else {
    cleanupResult = { projectDeleted: false, reason: '项目不是 sample:true，拒绝删除' }
  }
}

console.log(JSON.stringify({
  runId: run.id,
  projectKey: run.projectKey,
  teamId: team.id,
  taskId: 'T1',
  runState: (await runs.get(run.projectKey, run.id).catch(() => null))?.state ?? null,
  worktreeMode: run.worktreeMode ?? 'none',
  worktrees: run.worktrees ?? [],
  proof: { path: join(runDir, 'tasks', 'T1', 'proof.json'), sha256: proof.sha256, evidenceFiles: proof.evidenceFiles.length, incidents: proof.incidents },
  blocked,
  gc: gcResult,
  cleanup: cleanupResult,
  createdProject,
}))
await store.close().catch(() => {})