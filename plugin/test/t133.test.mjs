/**
 * t133：S4-G6 Run Goal/验收 + G12 记忆治理。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'
import { createService } from '../index.js'
import { listMemory, deleteMemory, exportMemory, readMemoryAudit, parseMemoryId } from '../lib/memory.js'
import { deriveGoalStatus, goalSummary } from '../lib/goal.js'

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t133-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.9.9-test' })
  await store.init()
  await mkdir(join(dataDir, 'roles'), { recursive: true })
  await writeFile(
    join(dataDir, 'roles', 'architect.json'),
    JSON.stringify({ schemaVersion: 1, id: 'architect', roleName: 'architect', displayName: 'architect', description: '', prompt: '你是架构师。', promptSha256: 'x', provider: 'skyze', model: 'm', tools: ['read'], skills: [], enabled: true, revision: 1 }, null, 2),
    'utf8',
  )
  const prompts = []
  const host = {
    pickParent: () => ({ id: 'root-1' }),
    pickProvider: () => 'spawn',
    findAgent: () => undefined,
    async spawnMember(input) {
      prompts.push(input.prompt)
      return { childId: `sess-${prompts.length}`, messageId: 'm', result: new Promise(() => {}), model: null }
    },
    interrupt: () => {},
    wakeMember: async () => {},
    unfinishedTasks: async () => ({}),
    createTaskFor: async () => ({ id: 't', revision: 1 }),
    deliverToMember: async () => {},
    deliverToRoot: async () => ({ channel: 'followup' }),
  }
  const runs = new RunManager({ store, host })
  const service = createService(store, { defaultDataDir: dataDir, runsFor: () => runs, rolesSource: join(root, 'roles.json'), selfTest: null })
  const team = (await store.create({ displayName: 'Goal组', members: [{ displayName: '甲', roleId: 'architect' }] })).team
  return { root, dataDir, store, runs, service, team, prompts, async cleanup() { await store.close().catch(() => {}); await rm(root, { recursive: true, force: true }) } }
}

test('G6 Goal：设置/读取/逐条勾选/状态推导；不存在 tc/not-found', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const staged = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })

  const goal = await env.runs.setGoal({
    projectKey: 'p1',
    runId: staged.id,
    goal: { title: '交付 v1', description: '可验收', acceptance: [{ id: 'a1', text: '能启动' }, { id: 'a2', text: '有测试' }], dueAt: '2026-12-31T00:00:00.000Z' },
  })
  assert.equal(goal.status, 'pending')
  const onDisk = JSON.parse(await readFile(join(env.dataDir, 'runs', 'p1', staged.id, 'goal.json'), 'utf8'))
  assert.equal(onDisk.title, '交付 v1')
  assert.equal(onDisk.acceptance.length, 2)
  assert.equal(onDisk.dueAt, '2026-12-31T00:00:00.000Z')

  // 逐条勾选（只传 id+status）
  const partial = await env.runs.setGoal({ projectKey: 'p1', runId: staged.id, goal: { acceptance: [{ id: 'a1', status: 'passed', text: '能启动' }] } })
  assert.equal(partial.acceptance.find((x) => x.id === 'a1').status, 'passed')
  assert.equal(partial.acceptance.find((x) => x.id === 'a2').status, 'pending')
  assert.equal(partial.status, 'pending')

  const allPassed = await env.runs.setGoal({ projectKey: 'p1', runId: staged.id, goal: { acceptance: [{ id: 'a1', text: '能启动', status: 'passed' }, { id: 'a2', text: '有测试', status: 'passed' }] } })
  assert.equal(allPassed.status, 'passed')

  const failed = await env.runs.setGoal({ projectKey: 'p1', runId: staged.id, goal: { acceptance: [{ id: 'a1', text: '能启动', status: 'passed' }, { id: 'a2', text: '有测试', status: 'failed' }] } })
  assert.equal(failed.status, 'failed')

  const read = await env.runs.getGoal({ projectKey: 'p1', runId: staged.id })
  assert.equal(read.status, 'failed')
  // run.json 里也有轻量 goal 快照
  const runJson = JSON.parse(await readFile(join(env.dataDir, 'runs', 'p1', staged.id, 'run.json'), 'utf8'))
  assert.equal(runJson.goal.status, 'failed')

  // 校验与错误码
  await assert.rejects(() => env.runs.setGoal({ runId: staged.id, goal: { title: '' } }), (e) => e.code === 'tc/validation')
  await assert.rejects(() => env.runs.setGoal({ runId: staged.id, goal: { title: 'x', acceptance: [{ id: 'a', text: 't', status: 'weird' }] } }), (e) => e.code === 'tc/validation')
  // 没有 goal 的运行 → tc/not-found
  const other = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  await assert.rejects(() => env.runs.getGoal({ projectKey: 'p1', runId: other.id }), (e) => e.code === 'tc/not-found')
  await assert.rejects(() => env.runs.getGoal({ runId: 'r_none' }), (e) => e.code === 'tc/not-found')
  assert.equal(deriveGoalStatus([]), 'pending')
  assert.equal(deriveGoalStatus([{ status: 'passed' }]), 'passed')
  assert.match(goalSummary({ title: 'T', acceptance: [{ text: 'a', status: 'passed' }] }), /1\/1 项通过/)
})

test('G6 includeGoal：开关打开时首轮提示词带 goal 摘要，关闭时不带', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const withGoal = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1', includeGoal: true })
  await env.runs.setGoal({ projectKey: 'p1', runId: withGoal.id, goal: { title: '带目标的运行', acceptance: [{ id: 'a1', text: '完成', status: 'pending' }] } })
  await env.runs.approve('p1', withGoal.id)
  assert.match(env.prompts.at(-1), /验收目标：\*\*带目标的运行\*\*/)

  const withoutGoal = await env.runs.launch({ teamId: env.team.id, projectKey: 'p1' })
  await env.runs.setGoal({ projectKey: 'p1', runId: withoutGoal.id, goal: { title: '不应出现' } })
  await env.runs.approve('p1', withoutGoal.id)
  assert.equal(env.prompts.at(-1).includes('验收目标'), false)
})

test('G12 memory.list：team/member/project 分页与截断', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const member = env.team.members[0]

  await mkdir(join(env.dataDir, 'teams', env.team.id), { recursive: true })
  const teamLines = Array.from({ length: 5 }, (_, i) => JSON.stringify({ at: `2026-12-1${i}T00:00:00.000Z`, kind: 'note', text: `团队记忆 ${i}` }))
  await writeFile(join(env.dataDir, 'teams', env.team.id, 'learnings.jsonl'), `${teamLines.join('\n')}\n`, 'utf8')

  await mkdir(join(env.dataDir, 'members', member.id, 'ws1_aaaaaaaaaaaa'), { recursive: true })
  await writeFile(join(env.dataDir, 'members', member.id, 'ws1_aaaaaaaaaaaa', 'memory.jsonl'), `${JSON.stringify({ at: '2026-12-15T00:00:00.000Z', kind: 'decision', text: '成员记忆 A' })}\n`, 'utf8')

  const teamList = await listMemory(env.dataDir, { scope: 'team', teamId: env.team.id, limit: 3 })
  assert.equal(teamList.total, 5)
  assert.equal(teamList.truncated, true)
  assert.equal(teamList.items.length, 3)
  assert.equal(teamList.items[0].source, `teams/${env.team.id}/learnings.jsonl`)

  const memberList = await listMemory(env.dataDir, { scope: 'member', memberId: member.id })
  assert.equal(memberList.total, 1)
  assert.match(memberList.items[0].source, /memory\.jsonl$/)

  const projectList = await listMemory(env.dataDir, { scope: 'project', projectKey: 'ws1_aaaaaaaaaaaa' })
  assert.equal(projectList.total, 0, '没有项目 learnings 就是空')

  await assert.rejects(() => listMemory(env.dataDir, { scope: 'nope' }), (e) => e.code === 'tc/validation')
  await assert.rejects(() => listMemory(env.dataDir, { scope: 'team' }), (e) => e.code === 'tc/validation')
})

test('G12 memory.delete：只删指定行、留 .bak 与 memory-audit；不存在 tc/not-found', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const member = env.team.members[0]
  const file = join(env.dataDir, 'teams', env.team.id, 'learnings.jsonl')
  await mkdir(join(env.dataDir, 'teams', env.team.id), { recursive: true })
  await writeFile(file, `${JSON.stringify({ at: '2026-12-15T00:00:00.000Z', text: '保留A' })}\n${JSON.stringify({ at: '2026-12-15T00:00:01.000Z', text: '删除我' })}\n${JSON.stringify({ at: '2026-12-15T00:00:02.000Z', text: '保留B' })}\n`, 'utf8')

  const list = await listMemory(env.dataDir, { scope: 'team', teamId: env.team.id })
  const victim = list.items.find((item) => item.text === '删除我')
  assert.ok(victim)

  const deleted = await deleteMemory(env.dataDir, { scope: 'team', id: victim.id })
  assert.equal(deleted.deleted, true)
  assert.equal(deleted.remaining, 2)
  const after = await readFile(file, 'utf8')
  assert.equal(after.includes('删除我'), false)
  assert.equal(after.includes('保留A'), true)
  assert.equal(after.includes('保留B'), true)

  // 备份 + 审计
  const backups = (await readdir(join(env.dataDir, 'teams', env.team.id))).filter((name) => name.endsWith('.bak'))
  assert.deepEqual(backups, ['learnings.jsonl.bak'])
  const audit = await readMemoryAudit(env.dataDir)
  assert.equal(audit.total, 1)
  assert.equal(audit.items[0].action, 'memory.delete')
  assert.equal(audit.items[0].scope, 'team')

  // 再删同一条 → tc/not-found（内容/行号都变了）
  await assert.rejects(() => deleteMemory(env.dataDir, { scope: 'team', id: victim.id }), (e) => e.code === 'tc/not-found')
  // 非法 id / scope / 跨路径
  await assert.rejects(() => deleteMemory(env.dataDir, { scope: 'team', id: 'bad' }), (e) => e.code === 'tc/validation')
  await assert.rejects(() => deleteMemory(env.dataDir, { scope: 'role', id: victim.id }), (e) => e.code === 'tc/validation')
  const parsed = parseMemoryId(victim.id)
  assert.ok(parsed && parsed.relPath.startsWith('teams/'))
  assert.equal(parsed.line >= 0, true)
})

test('G12 memory.export：Markdown 含条目与来源', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const file = join(env.dataDir, 'teams', env.team.id, 'learnings.jsonl')
  await mkdir(join(env.dataDir, 'teams', env.team.id), { recursive: true })
  await writeFile(file, `${JSON.stringify({ at: '2026-12-15T00:00:00.000Z', kind: 'decision', text: '决定使用 DuckDB 副本' })}\n`, 'utf8')

  const exported = await exportMemory(env.dataDir, { scope: 'team', teamId: env.team.id })
  assert.equal(exported.contentType, 'text/markdown')
  assert.match(exported.filename, /^team-console-memory-team-.*\.md$/)
  assert.match(exported.content, /# 记忆导出（team/)
  assert.match(exported.content, /决定使用 DuckDB 副本/)
  assert.match(exported.content, new RegExp(`teams/${env.team.id}/learnings\\.jsonl`))
  assert.equal(exported.total, 1)
})

test('服务/桥：runs.setGoal/getGoal 与 memory.* 均已挂上', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  assert.equal(typeof env.service.runs.setGoal, 'function')
  assert.equal(typeof env.service.runs.getGoal, 'function')
  assert.equal(typeof env.service.memory.list, 'function')
  assert.equal(typeof env.service.memory.delete, 'function')
  assert.equal(typeof env.service.memory.export, 'function')
  const empty = await env.service.memory.list({ scope: 'team', teamId: env.team.id })
  assert.equal(empty.total, 0)
})
