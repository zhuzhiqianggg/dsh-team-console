/**
 * t96：角色 `tools/skills/fallbacks` 的 Host 契约——**恒为数组**。
 *
 * 背景：镜像角色 JSON（`agent-roles/roles.json` 派生的旧文件）可能省略 `skills`/`tools`/`fallbacks`，
 * 前端 `role.skills.length` 直接崩。Host 在 `roles.list/get`（以及 create/update/duplicate 的返回）里统一补齐，
 * 前端可以不再防御。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import { listRoles, getRole, withRoleArrays } from '../lib/roles-store.js'

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'))

async function makeStore() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t96-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.9.2-test' })
  await store.init()
  return {
    root,
    dataDir,
    store,
    async cleanup() {
      await store.close().catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

/** 写一个「缺字段」的角色文件。 */
async function writeRole(dataDir, id, shape) {
  await mkdir(join(dataDir, 'roles'), { recursive: true })
  await writeFile(join(dataDir, 'roles', `${id}.json`), JSON.stringify({ schemaVersion: 1, id, roleName: id, displayName: id, description: `${id} 角色`, prompt: '你是助手。', promptSha256: 'x', provider: 'skyze', model: 'm', enabled: true, revision: 1, ...shape }, null, 2), 'utf8')
}

test('roles.get：缺 tools/skills/fallbacks（或 null）→ 返回三个数组', async (t) => {
  const env = await makeStore()
  t.after(() => env.cleanup())
  await writeRole(env.dataDir, 'no-arrays', { skills: null, tools: null, fallbacks: null })
  await writeRole(env.dataDir, 'only-tools', { tools: ['read', 'grep'] })

  const bare = await getRole(env.dataDir, 'no-arrays')
  assert.deepEqual(bare.tools, [])
  assert.deepEqual(bare.skills, [])
  assert.deepEqual(bare.fallbacks, [])
  assert.equal(bare.skills.length, 0)

  const onlyTools = await getRole(env.dataDir, 'only-tools')
  assert.deepEqual(onlyTools.tools, ['read', 'grep'], '已有值不能动')
  assert.deepEqual(onlyTools.skills, [])
  assert.deepEqual(onlyTools.fallbacks, [])
})

test('roles.list：每个角色（用户 + 镜像）都有三个数组字段', async (t) => {
  const env = await makeStore()
  t.after(() => env.cleanup())
  await writeRole(env.dataDir, 'user-role', {})
  await writeRole(env.dataDir, 'mirror-role', { mirror: { readOnly: true, source: 'agent-roles' }, legacy: { source: 'agent-roles' } })

  const { total, roles } = await listRoles(env.dataDir)
  assert.equal(total, 2)
  for (const role of roles) {
    assert.ok(Array.isArray(role.tools), `${role.id}.tools 必须是数组`)
    assert.ok(Array.isArray(role.skills), `${role.id}.skills 必须是数组`)
    assert.ok(Array.isArray(role.fallbacks), `${role.id}.fallbacks 必须是数组`)
  }
  const mirror = roles.find((role) => role.id === 'mirror-role')
  assert.equal(mirror.readOnly, true)
  assert.deepEqual(mirror.skills, [])
})

test('roles.get 对镜像角色同样补齐；withRoleArrays 不修改入参', async (t) => {
  const env = await makeStore()
  t.after(() => env.cleanup())
  await writeRole(env.dataDir, 'mirror-only', { mirror: { readOnly: true, source: 'agent-roles' } })
  const role = await getRole(env.dataDir, 'mirror-only')
  assert.equal(role.readOnly, true)
  assert.deepEqual(role.tools, [])
  assert.deepEqual(role.skills, [])
  assert.deepEqual(role.fallbacks, [])

  const input = { skills: null }
  withRoleArrays(input)
  assert.equal(input.skills, null, 'withRoleArrays 必须是纯函数')
})

test('镜像写盘：mirrorApply 生成的角色文件显式写 [] 而不是省略字段', async (t) => {
  const env = await makeStore()
  t.after(() => env.cleanup())
  const { applyMirror } = await import('../lib/roles.js')
  const sourcePath = join(env.root, 'roles.json')
  await writeFile(
    sourcePath,
    JSON.stringify(
      {
        revision: 7,
        roles: [
          { id: 'architect', displayName: '架构师', roleName: 'architect', description: '架构', prompt: '你是架构师。', tools: ['read'], provider: 'skyze', model: 'm' },
        ],
      },
      null,
      2,
    ),
    'utf8',
  )
  const { readRolesSource, planMirror: plan } = await import('../lib/roles.js')
  const source = await readRolesSource(sourcePath)
  const mirrorPlan = await plan(source, { dataDir: env.dataDir })
  await applyMirror(mirrorPlan, { dataDir: env.dataDir })
  const written = await readJson(join(env.dataDir, 'roles', 'architect.json'))
  assert.ok(Array.isArray(written.tools), 'tools 必须写成数组')
  assert.ok(Array.isArray(written.skills), 'skills 必须写成数组')
  assert.ok(Array.isArray(written.fallbacks), 'fallbacks 必须写成数组')
  assert.deepEqual(written.skills, [])
  assert.deepEqual(written.fallbacks, [])
})
