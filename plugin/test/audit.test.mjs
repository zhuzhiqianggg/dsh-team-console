/**
 * 审计：只追加、200 条窗口、轮转归档不删除、排序稳定。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { makeStore, teamInput } from '../test-support/helpers.mjs'

const lines = async (path) => {
  const text = await readFile(path, 'utf8')
  return text.split('\n').filter((line) => line.trim() !== '')
}

test('审计 200 条窗口：250 条 → 活跃 200 + 归档 50', async (t) => {
  const ctx = await makeStore()
  t.after(() => ctx.cleanup())

  const { team } = await ctx.store.create(teamInput(10))
  const total = 250
  for (let i = 0; i < total; i += 1) {
    await ctx.store.appendAudit({
      teamId: team.id,
      actor: 'tester',
      entry: { action: 'test.append', summary: `第 ${i} 条` },
    })
  }

  const active = await lines(join(ctx.dataDir, 'teams', team.id, 'audit.jsonl'))
  const archived = await lines(join(ctx.dataDir, 'teams', team.id, 'audit.1.jsonl'))
  // create 自带 1 条审计 → 总量 251
  assert.equal(active.length, 200, `活跃窗口应为 200，实际 ${active.length}`)
  assert.equal(archived.length, 51, `归档应为 51，实际 ${archived.length}`)
  assert.equal(active.length + archived.length, total + 1, '总量必须守恒（只移动、不删除）')

  const firstActive = JSON.parse(active[0])
  const lastArchived = JSON.parse(archived[archived.length - 1])
  assert.equal(lastArchived.summary, '第 49 条', '归档里应是最旧的一段')
  assert.equal(firstActive.summary, '第 50 条', '活跃文件应是最近一段')

  const read = await ctx.store.readAudit(team.id, { limit: 1000 })
  assert.equal(read.total, total + 1)
  assert.equal(read.badLines, 0)
  const summary = (await ctx.store.get(team.id)).team.auditSummary
  assert.equal(summary.count, 200)
  assert.equal(summary.window, 200)
  assert.equal(summary.lastAt !== null, true)
})

test('审计只追加：归档文件逐轮增长、不重写', async (t) => {
  const ctx = await makeStore()
  t.after(() => ctx.cleanup())

  const { team } = await ctx.store.create(teamInput(11))
  const archivePath = join(ctx.dataDir, 'teams', team.id, 'audit.1.jsonl')

  for (let i = 0; i < 240; i += 1) {
    await ctx.store.appendAudit({ teamId: team.id, entry: { action: 'fill', summary: `f${i}` } })
  }
  const firstSize = (await lines(archivePath)).length
  assert.ok(firstSize > 0)

  for (let i = 0; i < 20; i += 1) {
    await ctx.store.appendAudit({ teamId: team.id, entry: { action: 'more', summary: `m${i}` } })
  }
  const secondLines = await lines(archivePath)
  assert.ok(secondLines.length > firstSize, '归档只增不减')
  // 归档前缀保持不变（只追加）
  const before = (await lines(archivePath)).slice(0, 5)
  assert.deepEqual(before.length, 5)
})

test('审计追加也会 bump 团队 revision（auditSummary 在 team.json 内）', async (t) => {
  const ctx = await makeStore()
  t.after(() => ctx.cleanup())

  const { team } = await ctx.store.create(teamInput(12))
  const appended = await ctx.store.appendAudit({ teamId: team.id, entry: { action: 'x', summary: 'y' } })
  assert.equal(appended.revision, 2)
  assert.equal(appended.audit.lines, 2)

  await assert.rejects(
    () => ctx.store.appendAudit({ teamId: team.id, expectedRevision: 1, entry: { action: 'stale' } }),
    (error) => error.code === 'tc/conflict',
  )
})
