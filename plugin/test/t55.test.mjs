/**
 * t55：teams.remove 删除前归档审计（audit.jsonl / audit.1.jsonl）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'))

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t55-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.8.1-test' })
  await store.init()
  return {
    dataDir,
    store,
    async cleanup() {
      await store.close().catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

test('teams.remove：删除前把 audit.jsonl 归档到 archive/teams/<id>/，内容与删除前一致', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const team = await env.store.create({ displayName: '带审计的团队', members: [] })
  const teamId = team.team.id
  await env.store.appendAudit({ teamId, entry: { action: 'demo.one', summary: '第一条' } })
  await env.store.appendAudit({ teamId, entry: { action: 'demo.two', summary: '第二条' } })
  await env.store.archive(teamId)

  const auditPath = join(env.dataDir, 'teams', teamId, 'audit.jsonl')
  const before = await readFile(auditPath, 'utf8')
  const linesBefore = before.split('\n').filter((line) => line.trim() !== '')
  assert.ok(linesBefore.length >= 3, '删除前应已有审计行（create + 2 次 append + archive）')

  const removed = await env.store.remove(teamId)
  assert.equal(removed.removed, true)
  assert.equal(existsSync(join(env.dataDir, 'teams', teamId)), false, '团队目录应删除')

  const archivedPath = join(env.dataDir, 'archive', 'teams', teamId, 'audit.jsonl')
  assert.ok(existsSync(archivedPath), '删除后 archive 下应有审计副本')
  const after = await readFile(archivedPath, 'utf8')
  const linesAfter = after.split('\n').filter((line) => line.trim() !== '')
  assert.equal(linesAfter.length, linesBefore.length + 1, '归档应包含删除前的全部行 + team.remove 那条')
  for (const line of linesBefore) assert.ok(after.includes(line), '原审计行必须逐行保留')
  assert.match(after, /team\.remove/)

  const layout = await readJson(join(env.dataDir, 'layout.json'))
  const incident = layout.incidents.filter((item) => item.kind === 'team-removed').at(-1)
  assert.equal(incident.teamId, teamId)
  assert.equal(incident.auditArchive, `archive/teams/${teamId}/audit.jsonl`)
})

test('teams.remove：审计归档失败 → 中止删除，团队仍在，返回 tc/audit-archive-failed', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const team = await env.store.create({ displayName: '归档会失败的团队', members: [] })
  const teamId = team.team.id
  await env.store.archive(teamId)

  // 让归档目标路径变成目录 → atomicWriteText 的 rename 必然失败
  await mkdir(join(env.dataDir, 'archive', 'teams', teamId, 'audit.jsonl'), { recursive: true })

  await assert.rejects(
    () => env.store.remove(teamId),
    (error) => {
      assert.equal(error.code, 'tc/audit-archive-failed')
      assert.match(error.message, /审计归档失败，已中止删除/)
      assert.equal(error.details.teamId, teamId)
      return true
    },
  )

  assert.ok(existsSync(join(env.dataDir, 'teams', teamId, 'team.json')), '团队必须仍在（宁可删不掉）')
  const index = await readJson(join(env.dataDir, 'index.json'))
  assert.ok(index.teams.some((item) => item.id === teamId), '索引条目必须保留')

  const layout = await readJson(join(env.dataDir, 'layout.json'))
  assert.equal(
    layout.incidents.some((item) => item.kind === 'team-removed' && item.teamId === teamId),
    false,
    '失败时不得写入 team-removed incident',
  )
})
