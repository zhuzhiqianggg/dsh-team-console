/**
 * t182：WORKFLOW 契约 + per-task worktree + proof + GC + blocked（P0 五项）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import { createService } from '../index.js'
import { readWorkflow } from '../lib/workflow.js'

const run = promisify(execFile)
const git = (cwd, args) => run('git', args, { cwd, windowsHide: true })

async function gitRepo(root) {
  await mkdir(root, { recursive: true })
  await git(root, ['init'])
  await git(root, ['config', 'user.email', 'tc@example.com'])
  await git(root, ['config', 'user.name', 'TC'])
  await writeFile(join(root, 'README.md'), '# demo\n', 'utf8')
  await git(root, ['add', '.'])
  await git(root, ['commit', '-m', 'init'])
}

async function makeEnv({ gitRoot = null } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'tc-t182-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.10.24-test' })
  await store.init()
  await mkdir(join(dataDir, 'roles'), { recursive: true })
  await writeFile(
    join(dataDir, 'roles', 'architect.json'),
    JSON.stringify({ schemaVersion: 1, id: 'architect', roleName: 'architect', displayName: 'architect', description: '', prompt: '你是架构师。', promptSha256: 'x', provider: 'skyze', model: 'm', tools: ['read'], skills: [], enabled: true, revision: 1 }),
  )
  const host = {
    pickParent: () => ({ id: 'root-1' }),
    pickProvider: () => 'spawn',
    findAgent: (id) => (id === 'root-1' ? { id: 'root-1' } : undefined),
    async spawnMember() { return { childId: 'sess-1', messageId: 'm', result: new Promise(() => {}), model: null } },
    interrupt: () => {},
    wakeMember: async () => {},
    unfinishedTasks: async () => ({}),
    createTaskFor: async () => ({ id: 't', revision: 1 }),
    deliverToMember: async () => {},
    deliverToRoot: async () => ({ channel: 'followup' }),
  }
  const runs = new RunManager({ store, host })
  const service = createService(store, { defaultDataDir: dataDir, runsFor: () => runs, rolesSource: join(root, 'roles.json'), selfTest: null })
  const team = (await store.create({ displayName: '工程组', members: [{ displayName: '甲', roleId: 'architect' }] })).team
  const projectRoot = gitRoot ?? join(root, 'workspace')
  await mkdir(projectRoot, { recursive: true })
  const created = await service.projects.create({ displayName: 'Symphony 项目', rootPath: projectRoot, teamId: team.id })
  return { root, dataDir, store, runs, service, team, projectRoot, created, async cleanup() { await store.close().catch(() => {}); await rm(root, { recursive: true, force: true }) } }
}

test('t182 WORKFLOW：默认生成、往返、非法字段/越界/非法 maxTurns 拒绝', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const got = await env.service.projects.workflow.get({ projectKey: env.created.projectKey })
  assert.equal(got.exists, false)
  assert.equal(got.agent.maxTurns, 20)
  assert.equal(got.tracker.kind, 'local')
  assert.ok(got.agent.maxConcurrentAgents >= 1 && got.agent.maxConcurrentAgents <= 8)

  const written = await env.service.projects.workflow.set({
    projectKey: env.created.projectKey,
    tracker: { kind: 'github' },
    workspace: { root: env.projectRoot },
    agent: { maxTurns: 33, maxConcurrentAgents: 3 },
    hooks: { after_create: 'echo ok' },
    body: '# 项目 prompt\n\n先读 README。',
  })
  assert.equal(written.agent.maxTurns, 33)
  assert.equal(written.tracker.kind, 'github')
  const reread = await readWorkflow(env.dataDir, env.created.projectKey)
  assert.equal(reread.agent.maxConcurrentAgents, 3)
  assert.match(reread.body, /先读 README/)

  await assert.rejects(() => env.service.projects.workflow.set({ projectKey: env.created.projectKey, agent: { maxTurns: 999 } }), (error) => error.code === 'tc/validation')
  await assert.rejects(() => env.service.projects.workflow.set({ projectKey: env.created.projectKey, workspace: { root: tmpdir() } }), (error) => error.code === 'tc/validation')
  await assert.rejects(() => env.service.projects.workflow.set({ projectKey: env.created.projectKey, unknownField: { x: 1 } }), (error) => error.code === 'tc/validation')
})

test('t182 非 git 项目：worktreeMode=none 降级，不谎称 worktree', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const staged = await env.runs.launch({ teamId: env.team.id, projectRoot: env.projectRoot })
  assert.equal(staged.worktreeMode, 'none')
  assert.deepEqual(staged.worktrees, [])
})

test('t182 git 项目：per-task worktree 创建 + dirty patch + gc 清理', async (t) => {
  const env = await makeEnv({ gitRoot: null })
  t.after(() => env.cleanup())
  // 把项目根替换成真 git 仓库后重新建项目记录（同 rootPath 幂等会返回旧记录，直接写 project.json）
  const gitRoot = join(env.root, 'repo')
  await gitRepo(gitRoot)
  const created = await env.service.projects.create({ displayName: 'Git 项目', rootPath: gitRoot, teamId: env.team.id, autoLaunch: false })
  const staged = await env.runs.launch({ teamId: env.team.id, projectRoot: gitRoot, tasks: [{ id: 'task-alpha' }] })
  assert.equal(staged.worktreeMode, 'worktree')
  assert.equal(staged.worktrees.length, 1)
  const wt = staged.worktrees[0]
  assert.ok(wt.path.includes('task-alpha'))
  assert.equal(wt.branch, `tc/${staged.id}/task-alpha`)
  assert.ok((await readFile(join(wt.path, 'README.md'), 'utf8')).includes('demo'), 'worktree 应有仓库内容')

  // 污点：worktree 里改文件 → gc 应存 dirty.patch 并移除 worktree
  await writeFile(join(wt.path, 'dirty.txt'), 'uncommitted\n', 'utf8')
  await writeFile(join(wt.path, 'README.md'), '# demo\nchanged\n', 'utf8')
  const gc = await env.service.runs.gc({ projectKey: staged.projectKey, runId: staged.id })
  assert.equal(gc.mode, 'worktree')
  assert.ok(gc.dirtyPatch && gc.dirtyPatch.endsWith('dirty.patch'), '应保存 dirty patch')
  const patch = await readFile(gc.dirtyPatch, 'utf8')
  assert.match(patch, /dirty\.txt/)
  assert.equal(gc.removed.length, 1, 'worktree 应被移除')
  // projectRoot 本体绝不能被删
  assert.ok((await readFile(join(gitRoot, 'README.md'), 'utf8')).includes('demo'))
})

test('t182 proof：字段齐全 + sha256 + evidence 越界拒绝', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const staged = await env.runs.launch({ teamId: env.team.id, projectRoot: env.projectRoot })
  await writeFile(join(env.projectRoot, 'note.txt'), 'evidence\n', 'utf8')
  const proof = await env.service.runs.proof({
    projectKey: staged.projectKey,
    runId: staged.id,
    taskId: 'task-alpha',
    workspacePath: env.projectRoot,
    evidenceFiles: [join(env.projectRoot, 'note.txt')],
  })
  for (const key of ['taskId', 'startedAt', 'endedAt', 'commands', 'changedFiles', 'diffStat', 'evidenceFiles', 'sha256']) {
    assert.ok(key in proof, `proof 缺少 ${key}`)
  }
  assert.equal(proof.taskId, 'task-alpha')
  assert.equal(proof.evidenceFiles.length, 1)
  assert.equal(proof.evidenceFiles[0].sha256.length, 64)
  assert.ok(proof.incidents.some((text) => /不是 git/.test(text)))
  const onDisk = JSON.parse(await readFile(join(env.dataDir, 'runs', staged.projectKey, staged.id, 'tasks', 'task-alpha', 'proof.json'), 'utf8'))
  assert.equal(onDisk.sha256, proof.sha256)

  const outside = join(env.root, 'outside.txt')
  await writeFile(outside, 'outside\\n', 'utf8')
  await assert.rejects(
    () => env.service.runs.proof({ projectKey: staged.projectKey, runId: staged.id, taskId: 'x', workspacePath: env.projectRoot, evidenceFiles: [outside] }),
    (error) => error.code === 'tc/validation',
  )
})

test('t182 blocked：持久化、running→paused、resolve 清除', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const staged = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  await env.runs.approve('p1', staged.id)
  const blocked = await env.service.runs.block({ projectKey: 'p1', runId: staged.id, reason: '等用户选方案', taskId: 'task-alpha' })
  assert.equal(blocked.state, 'paused')
  assert.equal(blocked.blocked.reason, '等用户选方案')
  const onDisk = JSON.parse(await readFile(join(env.dataDir, 'runs', 'p1', staged.id, 'run.json'), 'utf8'))
  assert.equal(onDisk.blocked.taskId, 'task-alpha')
  assert.equal(onDisk.state, 'paused', 'blocked 不能假装 running')

  const resolved = await env.service.runs.resolveBlock({ projectKey: 'p1', runId: staged.id })
  assert.equal(resolved.blocked, null)
  const after = JSON.parse(await readFile(join(env.dataDir, 'runs', 'p1', staged.id, 'run.json'), 'utf8'))
  assert.equal(after.blocked, null)
})
test('t182 blockedSweep：blocked 超时自动 pause + incident（不假装 running）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const staged = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  await env.runs.approve('p1', staged.id)
  const blocked = await env.service.runs.block({ projectKey: 'p1', runId: staged.id, reason: '等输入' })
  assert.equal(blocked.state, 'paused')
  // 把 blocked.at 提前 1 小时 → sweep 应命中并写 incident
  const run = await env.runs.get('p1', staged.id)
  await env.runs.setBlocked('p1', staged.id, { ...run.blocked, at: new Date(Date.now() - 60 * 60 * 1000).toISOString() })
  const swept = await env.service.runs.blockedSweep({})
  assert.ok(swept.affected.some((item) => item.runId === staged.id && item.action === 'blocked-timeout'))
  const messages = await env.runs.readMessages('p1', staged.id)
  assert.ok(messages.some((message) => message.kind === 'incident' && message.content === 'blocked-timeout'))
})