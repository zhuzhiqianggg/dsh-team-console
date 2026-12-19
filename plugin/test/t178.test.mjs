/**
 * t178：技能目录补齐插件自带 skills（source:'plugin'）+ 优先级与 sources 计数。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { catalogSkills } from '../lib/skills.js'

const md = (name, description = `${name} 描述`) => `---\nname: ${name}\ndescription: ${description}\nwhenToUse: 测试\n---\n\n正文。\n`

async function skillAt(dir, id, description) {
  await mkdir(join(dir, id), { recursive: true })
  await writeFile(join(dir, id, 'SKILL.md'), md(id, description), 'utf8')
}

test('t178 catalog：dsh + plugin（普通/ scoped/ 双层）+ custom，优先级 custom > plugin > dsh', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tc-t178-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const home = join(root, 'dsh-home')
  const dataDir = join(root, 'team-console')

  // dsh 内置：15 个里的两个，其中 dup-skill 与 plugin/custom 冲突
  await skillAt(join(home, 'skills'), 'dup-skill', 'dsh 版')
  await skillAt(join(home, 'skills'), 'dsh-only')

  // 插件：普通包 + scoped 包 + 双层 skills/skills
  const p1 = join(home, 'profiles', 'default', 'node_modules')
  await skillAt(join(p1, 'plain-pkg', 'skills'), 'plugin-only')
  await skillAt(join(p1, 'plain-pkg', 'skills'), 'dup-skill', 'plugin 版')
  await skillAt(join(p1, '@scope', 'some-pkg', 'skills'), 'plugin-scoped')
  await skillAt(join(p1, 'dsh-memory', 'skills', 'skills'), 'plugin-double')

  // custom：与 dsh/plugin 的 dup-skill 冲突
  await skillAt(join(dataDir, 'skills'), 'dup-skill', 'custom 版')

  process.env.DSH_HOME = home
  t.after(() => { delete process.env.DSH_HOME })

  const catalog = await catalogSkills(dataDir)
  assert.equal(catalog.unsupported, false)
  assert.deepEqual(catalog.sources, { dsh: 2, plugin: 4, custom: 1 }, 'sources 统计按扫描到的条目数')

  const byId = new Map(catalog.items.map((item) => [item.id, item]))
  // dsh-only 保留
  assert.equal(byId.get('dsh-only').source, 'dsh')
  // dup-skill 冲突：custom 胜出，并记录 shadowed（plugin/dsh）
  const dup = byId.get('dup-skill')
  assert.equal(dup.source, 'custom')
  assert.equal(dup.description, 'custom 版')
  assert.ok(Array.isArray(dup.shadowed))
  assert.equal(dup.shadowed.length, 2)
  assert.deepEqual(dup.shadowed.map((item) => item.source).sort(), ['dsh', 'plugin'])
  // 插件技能都在，包括 scoped 与双层
  assert.equal(byId.get('plugin-only').source, 'plugin')
  assert.equal(byId.get('plugin-scoped').source, 'plugin')
  assert.equal(byId.get('plugin-double').source, 'plugin')
  // 只保留一条同 id
  assert.equal(catalog.items.filter((item) => item.id === 'dup-skill').length, 1)
})

test('t178 失败目录/非法文件：不影响 catalog，记 invalid', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tc-t178b-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const home = join(root, 'dsh-home')
  const dataDir = join(root, 'team-console')
  process.env.DSH_HOME = home
  t.after(() => { delete process.env.DSH_HOME })

  // 插件包里 skills 目录存在但没有 SKILL.md → invalid，不崩
  await mkdir(join(home, 'profiles', 'p1', 'node_modules', 'broken-pkg', 'skills', 'no-file-skill'), { recursive: true })
  const catalog = await catalogSkills(dataDir)
  assert.ok(Array.isArray(catalog.items))
  assert.ok(catalog.invalid.some((item) => item.id === 'no-file-skill'))
  assert.deepEqual(catalog.sources, { dsh: 0, plugin: 0, custom: 0 })
})

test('t178 import 仍写 $TC/skills（插件技能只读不复制）', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tc-t178c-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const home = join(root, 'dsh-home')
  const dataDir = join(root, 'team-console')
  const p1 = join(home, 'profiles', 'default', 'node_modules')
  await skillAt(join(p1, 'some-pkg', 'skills'), 'plugin-skill')
  process.env.DSH_HOME = home
  t.after(() => { delete process.env.DSH_HOME })

  const { importSkill, deleteSkill } = await import('../lib/skills.js')
  const source = join(p1, 'some-pkg', 'skills', 'plugin-skill', 'SKILL.md')
  const imported = await importSkill(dataDir, { path: source })
  assert.equal(imported.id, 'plugin-skill')
  const copied = await readFile(join(dataDir, 'skills', 'plugin-skill', 'SKILL.md'), 'utf8')
  assert.match(copied, /name: plugin-skill/)

  const catalog = await catalogSkills(dataDir)
  const entry = catalog.items.find((item) => item.id === 'plugin-skill')
  assert.equal(entry.source, 'custom', '导入后为 custom（覆盖展示）')
  assert.ok(entry.shadowed.some((item) => item.source === 'plugin'), 'plugin 来源应记录到 shadowed')

  await deleteSkill(dataDir, 'plugin-skill')
  const after = await catalogSkills(dataDir)
  assert.equal(after.items.find((item) => item.id === 'plugin-skill').source, 'plugin', '删除 custom 后回到 plugin 展示')
})