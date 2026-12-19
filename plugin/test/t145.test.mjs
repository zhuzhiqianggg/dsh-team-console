/**
 * t145：内置角色目录（catalog / catalogItem / install + 校验与隔离）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { createService } from '../index.js'
import { cjkCount, loadBuiltinRoles, validateBuiltinRole, TOOL_WHITELIST, SKILL_WHITELIST } from '../lib/builtin-roles.js'

const longPrompt = (marker) => `${marker}。` + '你是这个岗位的专业角色，对结果质量负责。'.repeat(12)

function roleJson(id, category, overrides = {}) {
  return {
    schemaVersion: 1,
    id,
    name: id,
    displayName: `${id} 显示名`,
    description: `${id} 描述`,
    prompt: longPrompt(id),
    enabled: true,
    provider: 'skyze',
    model: 'deepseek-v4.1-flash-1017',
    reasoningEffort: 'high',
    fast: false,
    tools: ['read', 'grep'],
    skills: ['quant-a-share'],
    fallbacks: [{ provider: 'skyze', model: 'glm-5.3', reasoningEffort: 'high' }],
    category,
    tags: [category],
    recommendedFor: ['示例'],
    ...overrides,
  }
}

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t145-'))
  const dataDir = join(root, 'team-console')
  const builtinDir = join(root, 'builtin', 'roles')
  await mkdir(join(builtinDir, 'quant'), { recursive: true })
  await mkdir(join(builtinDir, 'general'), { recursive: true })
  await writeFile(join(builtinDir, 'quant', 'quant-demo.json'), JSON.stringify(roleJson('quant-demo', 'quant'), null, 2))
  await writeFile(join(builtinDir, 'general', 'general-demo.json'), JSON.stringify(roleJson('general-demo', 'general', { skills: [] }), null, 2))
  const store = new TeamConsoleStore({ dataDir, version: '0.10.3-test' })
  await store.init()
  const service = createService(store, { defaultDataDir: dataDir, runsFor: () => null, rolesSource: join(root, 'roles.json'), selfTest: null, builtinRolesDir: builtinDir })
  return {
    root,
    dataDir,
    builtinDir,
    store,
    service,
    async cleanup() {
      await store.close().catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

test('t145 校验：prompt 过短 / 工具越界 / 交易角色含下单工具 → 拒绝', () => {
  const base = roleJson('ok-role', 'general')
  assert.equal(validateBuiltinRole(base).ok, true)
  const short = validateBuiltinRole({ ...base, prompt: '太短' })
  assert.equal(short.ok, false)
  assert.match(short.reasons.join(), /prompt 过短/)
  const badTool = validateBuiltinRole({ ...base, tools: ['read', 'terminal'] })
  assert.equal(badTool.ok, false)
  assert.match(badTool.reasons.join(), /tools 越界/)
  // 传入 knownSkills 时才校验技能存在性；加载内置角色默认放行（插件技能需运行时目录）
  const badSkill = validateBuiltinRole({ ...base, skills: ['no-such-skill'] }, { knownSkills: ['quant-a-share'] })
  assert.equal(badSkill.ok, false)
  assert.match(badSkill.reasons.join(), /skills 不存在/)
  const Trading = validateBuiltinRole({ ...base, category: 'quant', tools: ['read', 'buy'] })
  assert.equal(Trading.ok, false)
  assert.match(Trading.reasons.join(), /下单工具/)
  // 白名单本身不含任何下单工具
  for (const tool of TOOL_WHITELIST) assert.equal(/(order|buy|sell|trade)/.test(tool), false)
  assert.equal(SKILL_WHITELIST.length, 10)
  assert.ok(cjkCount(longPrompt('x')) >= 200)
})

test('t145 catalog：按分类聚合 + installed 标记；catalogItem 返回完整定义', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  // 预装一个角色，catalog 应标记 installed
  await env.service.roles.install({ roleIds: ['general-demo'] })

  const catalog = await env.service.roles.catalog()
  assert.equal(catalog.total, 2)
  const ids = catalog.categories.map((category) => category.id).sort()
  assert.deepEqual(ids, ['general', 'quant'])
  const general = catalog.categories.find((category) => category.id === 'general')
  assert.equal(general.name, '通用')
  assert.equal(general.roles[0].installed, true)
  const quant = catalog.categories.find((category) => category.id === 'quant')
  assert.equal(quant.roles[0].installed, false)
  assert.ok(quant.roles[0].tools.includes('read'))

  const item = await env.service.roles.catalogItem({ id: 'quant-demo' })
  assert.equal(item.id, 'quant-demo')
  assert.match(item.prompt, /quant-demo/)
  await assert.rejects(() => env.service.roles.catalogItem({ id: 'nope' }), (error) => error.code === 'tc/not-found')
})

test('t145 install：复制为用户角色（source:builtin）、幂等 skipped', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const first = await env.service.roles.install({ roleIds: ['quant-demo'] })
  assert.equal(first.installed.length, 1)
  assert.equal(first.skipped.length, 0)
  const onDisk = JSON.parse(await readFile(join(env.dataDir, 'roles', 'quant-demo.json'), 'utf8'))
  assert.equal(onDisk.source, 'builtin')
  assert.equal(onDisk.mirror, undefined)
  assert.equal(onDisk.category, 'quant')
  assert.ok(onDisk.promptSha256.length > 10)

  const second = await env.service.roles.install({ roleIds: ['quant-demo'] })
  assert.equal(second.installed.length, 0)
  assert.equal(second.skipped.length, 1)
  assert.match(second.skipped[0].reason, /已存在/)

  // 部分已存在 + 缺失
  const mixed = await env.service.roles.install({ roleIds: ['quant-demo', 'general-demo', 'no-such'] })
  assert.equal(mixed.installed.length, 1)
  assert.equal(mixed.skipped.length, 1)
  assert.deepEqual(mixed.missing, ['no-such'])
  await assert.rejects(() => env.service.roles.install({ roleIds: [] }), (error) => error.code === 'tc/validation')
})

test('t145 坏 JSON 与非法角色被隔离到 .invalid，不阻塞加载', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  await writeFile(join(env.builtinDir, 'general', 'broken.json'), '{ not json ')
  await writeFile(join(env.builtinDir, 'general', 'short.json'), JSON.stringify(roleJson('short-role', 'general', { prompt: '短' })))
  await writeFile(join(env.builtinDir, 'general', 'dup.json'), JSON.stringify(roleJson('general-demo', 'general')))

  const loaded = await loadBuiltinRoles(env.builtinDir, { logger: () => {} })
  assert.equal(loaded.roles.size, 2, '合法角色仍应加载（不阻塞）')
  assert.equal(loaded.roles.has('general-demo'), true)
  assert.ok(loaded.invalid.length >= 2)
  const quarantined = await readdir(join(env.builtinDir, '.invalid'))
  assert.ok(quarantined.some((name) => name.includes('broken.json')))
  assert.ok(quarantined.some((name) => name.includes('short.json')))

  const catalog = await env.service.roles.catalog()
  assert.equal(catalog.total, 2)
  assert.ok(catalog.invalid >= 2)
})
