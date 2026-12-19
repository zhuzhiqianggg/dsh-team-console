/**
 * t161（captain 实现）：补齐方法的回归测试
 * - teams.duplicate / teams.unarchive
 * - members.list / rename / setEnabled / summary / rebuildSession
 * - console.teamCount
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { createService } from '../index.js'

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t161-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.10.8-test' })
  await store.init()
  await mkdir(join(dataDir, 'roles'), { recursive: true })
  await writeFile(
    join(dataDir, 'roles', 'architect.json'),
    JSON.stringify({
      schemaVersion: 1, id: 'architect', roleName: 'architect', displayName: '架构师', description: '',
      prompt: '你是架构师。', promptSha256: 'x', provider: 'skyze', model: 'm', tools: ['read'], skills: [],
      enabled: true, revision: 1,
    }),
    'utf8',
  )
  const service = createService(store, {
    defaultDataDir: dataDir,
    runsFor: () => null,
    rolesSource: join(root, 'roles.json'),
    selfTest: null,
  })
  const team = (await store.create({ displayName: '测试组', members: [{ displayName: '甲', roleId: 'architect' }] })).team
  return { root, dataDir, store, service, team, cleanup: () => rm(root, { recursive: true, force: true }) }
}

test('teams.duplicate：复制团队、成员 id 重生成、ext 溯源', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const duplicated = await env.service.teams.duplicate({ teamId: env.team.id })
  assert.notEqual(duplicated.teamId, env.team.id)
  assert.equal(duplicated.sourceTeamId, env.team.id)
  assert.equal(duplicated.team.ext.copiedFrom, env.team.id)
  assert.equal(duplicated.team.members.length, 1)
  assert.notEqual(duplicated.team.members[0].id, env.team.members[0].id)
})

test('teams.unarchive：归档后取消，幂等', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  await env.store.archive(env.team.id)
  const back = await env.service.teams.unarchive(env.team.id)
  assert.equal(back.changed, true)
  const again = await env.service.teams.unarchive(env.team.id)
  assert.equal(again.changed, false)
  const { team } = await env.store.get(env.team.id)
  assert.equal(team.archived, false)
})

test('members.list/summary/rename/setEnabled', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const listed = await env.service.members.list({ teamId: env.team.id })
  assert.equal(listed.members.length, 1)
  assert.ok(Array.isArray(listed.members[0].tools))

  const renamed = await env.service.members.rename({ teamId: env.team.id, memberId: env.team.members[0].id, displayName: '乙' })
  assert.equal(renamed.member.displayName, '乙')

  const disabled = await env.service.members.setEnabled({ teamId: env.team.id, memberId: env.team.members[0].id, enabled: false })
  assert.equal(disabled.enabled, false)

  const summary = await env.service.members.summary({ teamId: env.team.id })
  assert.equal(summary.total, 1)
  assert.equal(summary.disabled, 1)
  assert.equal(summary.active, 0)
  assert.equal(summary.byRole.architect, 1)
})

test('members.rebuildSession：generation 递增且下次名字合法', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const rebuilt = await env.service.members.rebuildSession({ teamId: env.team.id, memberId: env.team.members[0].id })
  assert.equal(rebuilt.sessionId, null)
  assert.equal(rebuilt.generation, 1)
  assert.match(rebuilt.nextName, /^tc-[a-z0-9-]+$/)
  assert.doesNotMatch(rebuilt.nextName, /:/)
  await assert.rejects(
    () => env.service.members.rebuildSession({ teamId: env.team.id, memberId: 'm_missing' }),
    (error) => error.code === 'tc/not-found',
  )
})

test('console.teamCount 返回计数', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const counts = await env.service.console.teamCount()
  assert.equal(typeof counts.teams, 'number')
  assert.ok(counts.teams >= 1)
  assert.ok(counts.members >= 1)
})