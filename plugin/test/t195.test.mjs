/**
 * t195：run 任务与官方任务板绑定 + projects.get 合并（用 stub host 证明代码路径，
 * 真实 board 环境需会话启用 Agent Teams）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import { createService } from '../index.js'

test('t195 任务绑定 boardTaskId 并合并为 source=board', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tc-t195-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.10.31-test' })
  await store.init()
  t.after(() => store.close().catch(() => {}))
  await mkdir(join(dataDir, 'roles'), { recursive: true })
  await writeFile(join(dataDir, 'roles', 'architect.json'), JSON.stringify({
    schemaVersion: 1, id: 'architect', roleName: 'architect', displayName: '架构师', description: '',
    prompt: '你是架构师。', promptSha256: 'x', provider: 'skyze', model: 'm', tools: ['read'], skills: [], enabled: true, revision: 1,
  }))

  const host = {
    pickParent: () => ({ id: 'root-1' }),
    pickProvider: () => 'spawn',
    findAgent: () => undefined,
    async spawnMember() { return { childId: 'sess-1', messageId: 'm', result: new Promise(() => {}), model: null } },
    interrupt: () => {},
    wakeMember: async () => {},
    unfinishedTasks: async () => ({}),
    deliverToMember: async () => {},
    deliverToRoot: async () => ({ channel: 'followup' }),
    // 关键：stub 官方任务板
    async createTaskOnly(_parent, input) { return { id: 'task-1', revision: 1, subject: input.subject } },
    async boardTasks() { return [{ id: 'task-1', subject: '验收任务', status: 'in_progress', revision: 1 }] },
  }
  const runs = new RunManager({ store, host })
  const service = createService(store, { defaultDataDir: dataDir, runsFor: () => runs, rolesSource: join(root, 'roles.json'), selfTest: null })
  const team = (await store.create({ displayName: '绑定团队', members: [{ displayName: '甲', roleId: 'architect' }] })).team
  const projectRoot = join(root, 'workspace')
  await mkdir(projectRoot, { recursive: true })
  const created = await service.projects.create({ displayName: '绑定项目', rootPath: projectRoot, teamId: team.id, autoLaunch: false })

  const run = await runs.launch({ teamId: team.id, projectKey: created.projectKey, projectRoot, tasks: [{ id: 'T1', title: '验收任务' }] })
  assert.equal(run.tasks[0].boardTaskId, 'task-1', 'launch 应写入 boardTaskId')

  const detail = await service.projects.get({ projectKey: created.projectKey })
  const task = detail.runs[0].tasks[0]
  assert.equal(task.source, 'board')
  assert.equal(task.state, 'in_progress')
  assert.equal(detail.tasksSource, 'board')
  assert.equal(detail.tasks[0].source, 'board')
})
