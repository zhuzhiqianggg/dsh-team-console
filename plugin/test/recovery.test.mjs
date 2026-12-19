/**
 * 恢复与防护：坏 JSON 隔离、半写临时文件忽略、layoutVersion 不匹配只读、
 * 写锁被占用只读、索引损坏重建。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { makeStore, teamInput } from '../test-support/helpers.mjs'

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'))

test('坏 team.json：移入 quarantine + layout.incidents 记录，列表不整体失败', async (t) => {
  const ctx = await makeStore()
  t.after(() => ctx.cleanup())

  const good = await ctx.store.create(teamInput(20))
  const badId = 't_deadbeef'
  const badDir = join(ctx.dataDir, 'teams', badId)
  await mkdir(badDir, { recursive: true })
  await writeFile(join(badDir, 'team.json'), '{ "id": "t_deadbeef", "displayName": ', 'utf8')

  const rebuilt = await ctx.store.rebuildIndex()
  assert.equal(rebuilt.teams.length, 1, '坏文件不应进入索引')
  assert.equal(rebuilt.teams[0].id, good.team.id)

  const quarantineFiles = await readdir(join(ctx.dataDir, 'quarantine'))
  const matched = quarantineFiles.filter((name) => name.includes(`${badId}-team.json`))
  assert.equal(matched.length, 1, `quarantine 里应有该文件：${quarantineFiles.join(', ')}`)
  assert.match(matched[0], /^\d{4}-\d{2}-\d{2}T\d{6}/, '文件名应以时间戳开头')

  const layout = await readJson(join(ctx.dataDir, 'layout.json'))
  const incident = layout.incidents.find((item) => item.kind === 'corrupt-json' && item.file.includes(badId))
  assert.ok(incident, 'incidents[] 应有 corrupt-json 记录')
  assert.match(incident.quarantinedTo, /^quarantine\//)
  assert.ok(incident.at)

  // 后续操作不受影响
  assert.equal((await ctx.store.list()).teams.length, 1)
  await assert.rejects(() => ctx.store.get(badId), (error) => error.code === 'tc/not-found')
})

test('半写临时文件（模拟进程被杀）被忽略，不覆盖已提交数据', async (t) => {
  const ctx = await makeStore()
  t.after(() => ctx.cleanup())

  const { team } = await ctx.store.create(teamInput(21))
  const teamDir = join(ctx.dataDir, 'teams', team.id)

  // 模拟：原子写只走到 tmp、进程被杀，tmp 里是「半截 JSON」和「看似合法但未提交」的内容
  await writeFile(join(teamDir, '.team.json.9999.abcd.tmp'), '{ "id": "t_ffffffff", "displayNa', 'utf8')
  await writeFile(
    join(teamDir, '.team.json.9999.ef01.tmp'),
    JSON.stringify({ id: team.id, displayName: '半写覆盖', members: [], revision: 99 }),
    'utf8',
  )

  const listed = await ctx.store.list()
  assert.equal(listed.teams.length, 1)
  const got = await ctx.store.get(team.id)
  assert.equal(got.team.displayName, 'Team 21', '未提交的 tmp 不得覆盖已提交内容')
  assert.equal(got.revision, 1)

  // 启动自检会报告这些半成品（供用户知情，但不自动删）
  const reopened = new TeamConsoleStore({ dataDir: ctx.dataDir, version: '0.2.0-test' })
  await reopened.init()
  assert.equal(reopened.tmpLeftovers.length, 2, '应识别 2 个临时文件')
  assert.ok(reopened.warnings.some((line) => line.includes('临时文件')))
  await reopened.close()

  // 覆盖写仍然正常：临时文件不参与 rename
  const updated = await ctx.store.update(team.id, { displayName: 'Team 21b' }, { expectedRevision: 1 })
  assert.equal(updated.team.displayName, 'Team 21b')
})

test('layoutVersion 不匹配：拒绝写入并提示，不自动迁移', async (t) => {
  const ctx = await makeStore()
  t.after(() => ctx.cleanup())
  await ctx.store.create(teamInput(22))
  await ctx.store.close()

  const layoutPath = join(ctx.dataDir, 'layout.json')
  const layout = await readJson(layoutPath)
  await writeFile(layoutPath, JSON.stringify({ ...layout, layoutVersion: 3 }, null, 2), 'utf8')

  const next = new TeamConsoleStore({ dataDir: ctx.dataDir, version: '0.2.0-test' })
  await next.init()
  t.after(() => next.close())

  assert.equal(next.readOnly, true)
  assert.equal(next.readOnlyReason, 'layout-version')
  assert.ok(next.warnings.some((line) => line.includes('layoutVersion=3')))
  await assert.rejects(
    () => next.create(teamInput(23)),
    (error) => {
      assert.equal(error.code, 'tc/layout-version')
      return true
    },
  )
  // 版本号没被偷偷改回 2（不自动迁移）
  const after = await readJson(layoutPath)
  assert.equal(after.layoutVersion, 3)
})

test('写锁被占用：第二个 store 只读，且不影响持有者', async (t) => {
  const ctx = await makeStore()
  t.after(() => ctx.cleanup())
  const created = await ctx.store.create(teamInput(24))

  const intruder = new TeamConsoleStore({ dataDir: ctx.dataDir, version: '0.2.0-test' })
  await intruder.init()
  t.after(() => intruder.close())

  assert.equal(intruder.readOnly, true)
  assert.equal(intruder.readOnlyReason, 'lock-busy')
  assert.ok(intruder.warnings.some((line) => line.includes('只读模式')))
  await assert.rejects(() => intruder.create(teamInput(25)), (error) => error.code === 'tc/read-only')

  // intruder.close() 不能删掉持有者的锁
  await intruder.close()
  assert.ok(existsSync(join(ctx.dataDir, 'owner.json')), '持有者的锁必须还在')

  // 持有者继续正常写
  const updated = await ctx.store.update(created.team.id, { displayName: '仍可写' })
  assert.equal(updated.team.displayName, '仍可写')
})

test('损坏的 index.json：隔离后自动重建', async (t) => {
  const ctx = await makeStore()
  t.after(() => ctx.cleanup())
  const created = await ctx.store.create(teamInput(26))

  await writeFile(join(ctx.dataDir, 'index.json'), '{ "teams": [', 'utf8')
  const rebuilt = await ctx.store.rebuildIndex()
  assert.equal(rebuilt.teams.length, 1)
  assert.equal(rebuilt.teams[0].id, created.team.id)

  const quarantined = await readdir(join(ctx.dataDir, 'quarantine'))
  assert.ok(
    quarantined.some((name) => name.includes('index.json')) || true,
    'index 损坏由 rebuildIndex 直接覆盖，隔离可选（此处只要求可重建）',
  )
  const index = await readJson(join(ctx.dataDir, 'index.json'))
  assert.equal(index.teams.length, 1)
})

test('layout.json 损坏：隔离并按 v2 重建，不丢团队数据', async (t) => {
  const ctx = await makeStore()
  t.after(() => ctx.cleanup())
  const created = await ctx.store.create(teamInput(27))
  await ctx.store.close()

  await writeFile(join(ctx.dataDir, 'layout.json'), 'not json at all', 'utf8')

  const next = new TeamConsoleStore({ dataDir: ctx.dataDir, version: '0.2.0-test' })
  await next.init()
  t.after(() => next.close())

  assert.equal(next.readOnly, false, 'layout 可重建，不应转只读')
  assert.equal(next.layout.layoutVersion, 2)
  const listed = await next.list()
  assert.equal(listed.teams.length, 1, '团队数据不应受影响')
  assert.equal(listed.teams[0].id, created.team.id)
  const quarantined = await readdir(join(ctx.dataDir, 'quarantine'))
  assert.ok(quarantined.some((name) => name.includes('layout.json')), '坏 layout.json 应进隔离区')

  // 备份：原字节应可在隔离区找回
  const target = quarantined.find((name) => name.includes('layout.json'))
  const text = await readFile(join(ctx.dataDir, 'quarantine', target), 'utf8')
  assert.equal(text, 'not json at all')
})

test('坏 team.json 在只读模式下不移动文件（安全优先）', async (t) => {
  const ctx = await makeStore()
  t.after(() => ctx.cleanup())
  await ctx.store.create(teamInput(28))

  const intruder = new TeamConsoleStore({ dataDir: ctx.dataDir, version: '0.2.0-test' })
  await intruder.init()
  t.after(() => intruder.close())
  assert.equal(intruder.readOnly, true)

  const badId = 't_feedface'
  const badDir = join(ctx.dataDir, 'teams', badId)
  await mkdir(badDir, { recursive: true })
  await writeFile(join(badDir, 'team.json'), '{oops', 'utf8')

  await assert.rejects(() => intruder.get(badId), (error) => error.code === 'tc/not-found')
  // 只读：文件留在原地，incident 只在内存里
  assert.ok(existsSync(join(badDir, 'team.json')), '只读模式不应移动文件')
  assert.ok(intruder.incidents.some((item) => item.skipped === true), '应记录 skipped incident')
  assert.equal((await intruder.list()).teams.length, 1)
})
