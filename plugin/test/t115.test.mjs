/**
 * t115：S3 后端（G5 成员换角色 / G8 模板库 / G10 CSV / G13 上下文）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { createService } from '../index.js'
import { setMemberRole } from '../lib/member-role.js'
import { exportCsv, CSV_HEADERS, csvCell } from '../lib/csv.js'
import { contextSummary } from '../lib/context.js'

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'))

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t115-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.9.5-test' })
  await store.init()
  await mkdir(join(dataDir, 'roles'), { recursive: true })
  const writeRole = async (id, shape) => {
    await writeFile(
      join(dataDir, 'roles', `${id}.json`),
      JSON.stringify({ schemaVersion: 1, id, roleName: id, displayName: id, description: '', prompt: '你是助手。', promptSha256: 'x', enabled: true, revision: 1, ...shape }, null, 2),
      'utf8',
    )
  }
  await writeRole('architect', { provider: 'skyze', model: 'base-model', tools: ['read', 'grep'], skills: ['dsh-doc'] })
  await writeRole('qa', { provider: 'skyze', model: 'qa-model', tools: ['read'], skills: [] })
  await writeRole('disabled', { enabled: false })
  const service = createService(store, { defaultDataDir: dataDir, runsFor: () => null, rolesSource: join(root, 'roles.json'), selfTest: null })
  return {
    root,
    dataDir,
    store,
    service,
    writeRole,
    async cleanup() {
      await store.close().catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

test('G5 换角色：更新 roleId/roleName + 重解析 tools/skills；不触碰 run.json', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const created = await env.store.create({ displayName: '换角组', members: [{ displayName: '甲', roleId: 'architect' }] })
  const member = created.team.members[0]

  // 伪造一份历史 run.json（模拟已启动成员）
  const runDir = join(env.dataDir, 'runs', 'p', 'r_hist')
  await mkdir(runDir, { recursive: true })
  const historyRun = {
    id: 'r_hist',
    teamId: created.team.id,
    state: 'stopped',
    revision: 1,
    members: [{ id: member.id, roleId: 'architect', roleSnapshot: { roleId: 'architect', prompt: '你是架构师。' } }],
  }
  await writeFile(join(runDir, 'run.json'), JSON.stringify(historyRun, null, 2), 'utf8')

  const result = await setMemberRole(env.store, { teamId: created.team.id, memberId: member.id, roleId: 'qa' })
  assert.equal(result.unchanged, false)
  assert.equal(result.member.roleId, 'qa')
  assert.equal(result.member.roleName, 'qa')
  assert.deepEqual(result.member.tools, ['read'], 'tools 按新角色重解析')
  assert.deepEqual(result.member.skills, [])
  assert.equal(result.member.model.source, 'role')
  assert.equal(result.member.model.model, 'qa-model')
  assert.equal(result.member.ext.roleHistory.at(-1).to, 'qa')

  // 历史 run 原样（roleSnapshot 未被改）
  const after = await readJson(join(runDir, 'run.json'))
  assert.equal(after.members[0].roleId, 'architect')
  assert.equal(after.members[0].roleSnapshot.roleId, 'architect')

  // 同角色再设置 → unchanged
  const same = await setMemberRole(env.store, { teamId: created.team.id, memberId: member.id, roleId: 'qa' })
  assert.equal(same.unchanged, true)

  // 未启用角色 → tc/role-disabled；不存在 → tc/role-not-found；缺参 → tc/validation
  await assert.rejects(() => setMemberRole(env.store, { teamId: created.team.id, memberId: member.id, roleId: 'disabled' }), (e) => e.code === 'tc/role-disabled')
  await assert.rejects(() => setMemberRole(env.store, { teamId: created.team.id, memberId: member.id, roleId: 'nope' }), (e) => e.code === 'tc/role-not-found')
  await assert.rejects(() => setMemberRole(env.store, { teamId: created.team.id, memberId: member.id }), (e) => e.code === 'tc/validation')
  await assert.rejects(() => setMemberRole(env.store, { teamId: created.team.id, memberId: 'm_none', roleId: 'qa' }), (e) => e.code === 'tc/not-found')
})

test('G8 模板库：save→list→apply→delete；apply 走 store.create 并带 templateId', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const created = await env.store.create({ displayName: '源团队', members: [{ displayName: '甲', roleId: 'architect', ext: { writeScopes: ['dsh-team-console/**'] } }] })

  const saved = await env.service.templates.save({ name: '标准三件套', teamId: created.team.id, description: '演示' })
  assert.match(saved.id, /^tpl_[0-9a-f]{8}$/)
  const listed = await env.service.templates.list()
  assert.equal(listed.total, 1)
  assert.equal(listed.templates[0].memberCount, 1)

  const applied = await env.service.templates.apply({ templateId: saved.id, teamName: '模板新团队' })
  assert.match(applied.teamId, /^t_[0-9a-f]{8}$/)
  assert.equal(applied.templateId, saved.id)
  const newTeam = (await env.store.get(applied.teamId)).team
  assert.equal(newTeam.ext.templateId, saved.id)
  assert.deepEqual(newTeam.members[0].ext.writeScopes, ['dsh-team-console/**'])
  assert.equal(newTeam.members[0].displayName, '甲')

  await assert.rejects(() => env.service.templates.apply({ templateId: 'tpl_ffffffff', teamName: 'x' }), (e) => e.code === 'tc/not-found')
  await assert.rejects(() => env.service.templates.apply({ templateId: 'bad' }), (e) => e.code === 'tc/validation')
  await assert.rejects(() => env.service.templates.save({ name: '', teamId: created.team.id }), (e) => e.code === 'tc/validation')

  const removed = await env.service.templates.delete({ id: saved.id })
  assert.equal(removed.deleted, true)
  assert.equal((await env.service.templates.list()).total, 0)
  await assert.rejects(() => env.service.templates.delete({ id: saved.id }), (e) => e.code === 'tc/not-found')
})

test('G10 CSV：空数据也给表头；正常数据 ISO/无千分位；转义正确', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const empty = await exportCsv(env.dataDir, { kind: 'teams' })
  assert.equal(empty.contentType, 'text/csv')
  assert.match(empty.filename, /^team-console-teams-\d{8}T\d{6}Z\.csv$/)
  assert.equal(empty.rowCount, 0)
  const lines = empty.content.replace(/^\ufeff/, '').trimEnd().split('\r\n')
  assert.equal(lines.length, 1)
  assert.equal(lines[0], CSV_HEADERS.teams.join(','))

  const created = await env.store.create({ displayName: '导出组, 带逗号', description: '含"引号"', members: [{ displayName: '甲', roleId: 'architect' }] })
  const teams = await exportCsv(env.dataDir, { kind: 'teams' })
  assert.equal(teams.rowCount, 1)
  assert.match(teams.content, /"导出组, 带逗号"/)
  assert.match(teams.content, /"含""引号"""/)
  assert.ok(teams.content.startsWith('\ufeff'))
  assert.match(teams.content, new RegExp(created.team.createdAt.replace(/\./g, '\\.')))

  const members = await exportCsv(env.dataDir, { kind: 'members' })
  assert.equal(members.rowCount, 1)
  assert.match(members.content, /architect/)

  // runs：写入一个 run 后导出
  const runDir = join(env.dataDir, 'runs', 'ws1_aaaaaaaaaaaa', 'r_TEST0001')
  await mkdir(runDir, { recursive: true })
  await writeFile(join(runDir, 'run.json'), JSON.stringify({ id: 'r_TEST0001', teamId: created.team.id, state: 'stopped', revision: 2, createdAt: '2026-12-15T00:00:00.000Z' }), 'utf8')
  const runs = await exportCsv(env.dataDir, { kind: 'runs' })
  assert.equal(runs.rowCount, 1)
  assert.match(runs.content, /2026-12-15T00:00:00\.000Z/)

  // audit 行存在（create 写审计）
  const audit = await exportCsv(env.dataDir, { kind: 'audit' })
  assert.ok(audit.rowCount >= 1)
  assert.match(audit.content, /team\.create/)

  await assert.rejects(() => exportCsv(env.dataDir, { kind: 'nope' }), (e) => e.code === 'tc/validation')
  assert.equal(csvCell(undefined), '')
  assert.equal(csvCell(1234.5), '1234.5')
})

test('G13 上下文：无 run 时 injectedSections unknown；project 未知标 unknown；memory 真实计数', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const created = await env.store.create({ displayName: '上下文组', members: [{ displayName: '甲', roleId: 'architect' }] })

  const summary = await contextSummary(env.dataDir, { teamId: created.team.id })
  assert.equal(summary.injectedSections.length, 0)
  assert.equal(summary.injectedSectionsUnknown, true)
  assert.match(summary.reason, /roleSnapshot|读不到/)
  assert.equal(summary.projectRoot, null)
  assert.equal(summary.projectKnown, false)
  assert.equal(summary.memory.project, 0)
  assert.ok(Array.isArray(summary.leaks))

  await assert.rejects(() => contextSummary(env.dataDir, {}), (e) => e.code === 'tc/validation')
  await assert.rejects(() => contextSummary(env.dataDir, { teamId: 't_ffffffff' }), (e) => e.code === 'tc/not-found')
  // 未知项目不应抛，只标 unknown
  const unknownProject = await contextSummary(env.dataDir, { teamId: created.team.id, projectKey: 'ws1_nope' })
  assert.equal(unknownProject.projectKnown, false)
  assert.equal(unknownProject.projectRoot, null)
})
