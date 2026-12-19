/**
 * 持久化层主路径：目录布局、创建/更新/归档、CAS、成员、索引重建、100 并发。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { makeStore, teamInput } from '../test-support/helpers.mjs'

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'))

test('初始化：layout.json v2 + 完整目录树', async (t) => {
  const ctx = await makeStore()
  t.after(() => ctx.cleanup())

  for (const dir of ['teams', 'roles', 'projects', 'members', 'runs', 'quarantine']) {
    assert.ok(existsSync(join(ctx.dataDir, dir)), `缺少目录 ${dir}`)
  }
  const layout = await readJson(join(ctx.dataDir, 'layout.json'))
  assert.equal(layout.layoutVersion, 2)
  assert.equal(layout.schemaVersion, 2)
  assert.ok(Array.isArray(layout.migrations))
  assert.ok(Array.isArray(layout.incidents))
  assert.ok(existsSync(join(ctx.dataDir, 'owner.json')), '启动后应持有写锁')

  const health = ctx.store.health()
  assert.equal(health.readOnly, false)
  assert.equal(health.layoutVersion, 2)
})

test('创建团队：team.json / audit.jsonl / learnings.jsonl / 索引', async (t) => {
  const ctx = await makeStore()
  t.after(() => ctx.cleanup())

  const created = await ctx.store.create({ ...teamInput(1), actor: 'tester' })
  assert.equal(created.revision, 1)
  assert.match(created.team.id, /^t_[0-9a-f]{8}$/)
  assert.equal(created.team.members.length, 2)
  assert.equal(created.indexRevision, 1)

  const teamDir = join(ctx.dataDir, 'teams', created.team.id)
  const team = await readJson(join(teamDir, 'team.json'))
  assert.equal(team.displayName, 'Team 1')
  assert.equal(team.revision, 1)
  assert.equal(team.auditSummary.count, 1)

  const audit = await readFile(join(teamDir, 'audit.jsonl'), 'utf8')
  const entries = audit.trim().split('\n').map((line) => JSON.parse(line))
  assert.equal(entries.length, 1)
  assert.equal(entries[0].action, 'team.create')
  assert.equal(entries[0].actor, 'tester')
  assert.ok(existsSync(join(teamDir, 'learnings.jsonl')), 'learnings.jsonl 应为空文件存在')

  const index = await readJson(join(ctx.dataDir, 'index.json'))
  assert.equal(index.teams.length, 1)
  assert.equal(index.teams[0].memberCount, 2)

  const listed = await ctx.store.list()
  assert.equal(listed.teams.length, 1)
  const got = await ctx.store.get(created.team.id)
  assert.equal(got.team.displayName, 'Team 1')
})

test('更新与 CAS：旧 revision → tc/conflict（409），不落盘', async (t) => {
  const ctx = await makeStore()
  t.after(() => ctx.cleanup())

  const { team } = await ctx.store.create(teamInput(2))
  await ctx.store.update(team.id, { displayName: 'Renamed' }, { expectedRevision: 1 })
  const after = await ctx.store.get(team.id)
  assert.equal(after.revision, 2)
  assert.equal(after.team.displayName, 'Renamed')

  await assert.rejects(
    () => ctx.store.update(team.id, { displayName: 'Stale' }, { expectedRevision: 1 }),
    (error) => {
      assert.equal(error.code, 'tc/conflict')
      assert.equal(error.status, 409)
      assert.equal(error.details.currentRevision, 2)
      return true
    },
  )
  const unchanged = await ctx.store.get(team.id)
  assert.equal(unchanged.team.displayName, 'Renamed')
  assert.equal(unchanged.revision, 2)
})

test('归档：幂等，索引 archived 标记', async (t) => {
  const ctx = await makeStore()
  t.after(() => ctx.cleanup())

  const { team } = await ctx.store.create(teamInput(3))
  const first = await ctx.store.archive(team.id)
  assert.equal(first.changed, true)
  assert.equal(first.team.archived, true)

  const second = await ctx.store.archive(team.id)
  assert.equal(second.changed, false)
  assert.equal(second.revision, first.revision)

  const index = await readJson(join(ctx.dataDir, 'index.json'))
  assert.equal(index.teams[0].archived, true)
  const snapshot = await ctx.store.snapshot()
  assert.equal(snapshot.counts.archived, 1)
})

test('成员 upsert / remove：CAS、重名拒绝、成员×项目目录', async (t) => {
  const ctx = await makeStore()
  t.after(() => ctx.cleanup())

  const { team } = await ctx.store.create(teamInput(4))
  const added = await ctx.store.upsertMember({
    teamId: team.id,
    member: { displayName: 'qa-1', roleId: 'qa-engineer' },
    expectedRevision: 1,
    projectKey: 'a1b2c3d4e5f60718',
  })
  assert.equal(added.team.members.length, 3)
  assert.equal(added.revision, 2)
  const memberId = added.member.id
  assert.ok(existsSync(join(ctx.dataDir, 'members', memberId)), 'members/<id>/ 应存在')
  assert.ok(
    existsSync(join(ctx.dataDir, 'members', memberId, 'a1b2c3d4e5f60718', 'member.json')),
    'members/<id>/<projectKey>/member.json 应存在',
  )

  await assert.rejects(
    () => ctx.store.upsertMember({ teamId: team.id, member: { displayName: 'QA-1', roleId: 'qa-engineer' }, expectedRevision: 2 }),
    (error) => error.code === 'tc/validation',
  )

  const removed = await ctx.store.removeMember({ teamId: team.id, memberId, expectedRevision: 2 })
  assert.equal(removed.team.members.length, 2)
  assert.ok(existsSync(join(ctx.dataDir, 'members', memberId)), '移除成员不删成员目录（历史保留）')

  await assert.rejects(
    () => ctx.store.removeMember({ teamId: team.id, memberId: 'm_ffffffff', expectedRevision: removed.revision }),
    (error) => error.code === 'tc/not-found',
  )
})

test('索引可重建：删掉 index.json 后 list() 自动重建', async (t) => {
  const ctx = await makeStore()
  t.after(() => ctx.cleanup())

  const a = await ctx.store.create(teamInput(5))
  await ctx.store.create(teamInput(6))
  const before = await readJson(join(ctx.dataDir, 'index.json'))
  assert.equal(before.teams.length, 2)

  await rm(join(ctx.dataDir, 'index.json'), { force: true })
  const listed = await ctx.store.list()
  assert.equal(listed.teams.length, 2, '重建后应扫描出 2 个团队')
  const rebuilt = await readJson(join(ctx.dataDir, 'index.json'))
  assert.equal(rebuilt.teams.length, 2)
  assert.ok(rebuilt.revision >= 1)

  // 文件为准：索引里有但文件没了 → 重建后剔除
  await rm(join(ctx.dataDir, 'teams', a.team.id, 'team.json'), { force: true })
  const afterRemoval = await ctx.store.rebuildIndex()
  assert.equal(afterRemoval.teams.length, 1)
})

test('100 个团队并发创建：CAS 不丢更新', async (t) => {
  const ctx = await makeStore()
  t.after(() => ctx.cleanup())

  const started = Date.now()
  const results = await Promise.all(
    Array.from({ length: 100 }, (_, index) =>
      ctx.store.create({ displayName: `并发团队 ${index}`, description: 'load', members: [] }),
    ),
  )
  const elapsed = Date.now() - started

  assert.equal(results.length, 100)
  assert.equal(new Set(results.map((item) => item.team.id)).size, 100, '团队 id 不应重复')

  const index = await readJson(join(ctx.dataDir, 'index.json'))
  assert.equal(index.teams.length, 100, '索引不应丢条目')
  assert.equal(index.revision, 100, `索引 revision 应为 100，实际 ${index.revision}`)

  const listed = await ctx.store.list()
  assert.equal(listed.teams.length, 100)
  assert.equal(listed.indexRevision, 100)

  const entries = await readdir(join(ctx.dataDir, 'teams'), { withFileTypes: true })
  assert.equal(entries.filter((entry) => entry.isDirectory()).length, 100, '目录数应为 100')

  const snapshot = await ctx.store.snapshot()
  assert.equal(snapshot.counts.teams, 100)
  t.diagnostic(`100 并发创建耗时 ${elapsed} ms`)
})

test('非法入参：空名 / 超长 / 非法 id', async (t) => {
  const ctx = await makeStore()
  t.after(() => ctx.cleanup())

  await assert.rejects(() => ctx.store.create({ displayName: '   ' }), (error) => error.code === 'tc/validation')
  await assert.rejects(() => ctx.store.create({ displayName: 'x'.repeat(65) }), (error) => error.code === 'tc/validation')
  await assert.rejects(
    () => ctx.store.create({ ...teamInput(7), id: '../../etc' }),
    (error) => error.code === 'tc/validation',
  )
  await assert.rejects(() => ctx.store.get('t_00000000'), (error) => error.code === 'tc/not-found')
  // 失败不产生任何团队文件
  assert.equal((await ctx.store.list()).teams.length, 0)
})
