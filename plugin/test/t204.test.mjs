/**
 * t204：内置 6 个分类团队（seedBuiltin 幂等、删除不重建、list 标记）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { createService } from '../index.js'
import { seedBuiltinTeams } from '../lib/team-seed.js'

const EXPECTED = { software: 13, 'solo-company': 7, media: 7, quant: 6, ops: 6, general: 4 }

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t204-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.10.36-test' })
  await store.init()
  await mkdir(join(dataDir, 'roles'), { recursive: true })
  const service = createService(store, { defaultDataDir: dataDir, runsFor: () => null, rolesSource: join(root, 'roles.json'), selfTest: null })
  return {
    root,
    dataDir,
    store,
    service,
    async cleanup() {
      await store.close().catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

test('t204 seedBuiltin：6 团队/成员数/leader/profile/roleId 溯源', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const result = await env.service.teams.seedBuiltin()
  assert.equal(result.seeded.length, 6, `seeded=${JSON.stringify(result.seeded)}`)
  assert.ok(typeof result.flag === 'string')

  const list = await env.service.teams.list()
  const builtin = list.teams.filter((team) => team.builtin === true)
  assert.equal(builtin.length, 6)
  for (const row of builtin) {
    assert.equal(row.category in EXPECTED, true, `未知分类 ${row.category}`)
    assert.equal(row.memberCount, EXPECTED[row.category], `${row.category} 成员数`)
    assert.ok(row.leaderId, '每个团队都有 leader')
    const detail = await env.service.teams.get(row.id)
    const team = detail.team
    assert.equal(team.leaderId, team.members[0].id, 'leader = 分类第一个成员')
    assert.ok(team.sharedPrompt.length > 0, 'sharedPrompt = 分类描述')
    for (const member of team.members) {
      assert.ok(member.profile, '成员应带 profile')
      assert.ok(member.profile.prompt.length > 0)
      assert.ok(typeof member.roleId === 'string' && member.roleId.length > 0, 'roleId 溯源')
      assert.ok(Array.isArray(member.profile.tools))
    }
  }
})

test('t204 幂等：二次播种不新增；删除后不重建（builtinSeededAt）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const first = await env.service.teams.seedBuiltin()
  assert.equal(first.seeded.length, 6)
  const again = await env.service.teams.seedBuiltin()
  assert.equal(again.seeded.length, 0, '二次播种应跳过（flag）')
  assert.ok(again.skipped.length >= 6)

  const list = await env.service.teams.list()
  const builtin = list.teams.filter((team) => team.builtin === true)
  assert.equal(builtin.length, 6, '不应重复创建')

  // 删除一个内置团队（归档后删除）→ 再播种不重建
  const victim = builtin[0]
  await env.store.archive(victim.id)
  await env.store.remove(victim.id)
  const afterDelete = await env.service.teams.list()
  assert.equal(afterDelete.teams.filter((team) => team.builtin === true).length, 5)
  const third = await env.service.teams.seedBuiltin()
  assert.equal(third.seeded.length, 0, '删除后不重建')
  const finalList = await env.service.teams.list()
  assert.equal(finalList.teams.filter((team) => team.builtin === true).length, 5)
})

test('t204 直接调用 seedBuiltinTeams：team_id/计数与 list 标记一致', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  const builtinDir = join(process.cwd(), 'builtin', 'roles')
  const result = await seedBuiltinTeams({ store: env.store, builtinDir })
  const byCategory = Object.fromEntries(result.seeded.map((item) => [item.category, item]))
  for (const [category, count] of Object.entries(EXPECTED)) {
    assert.equal(byCategory[category]?.members, count, `${category} 成员数`)
  }
  const listed = await env.service.teams.list()
  const builtinTeams = listed.teams.filter((team) => team.builtin === true)
  assert.equal(builtinTeams.length, 6)
  assert.deepEqual(builtinTeams.map((team) => team.category).sort(), Object.keys(EXPECTED).sort())
})
