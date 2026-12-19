/**
 * t51：teams.remove / roles CRUD / data 导出导入与清空示例。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'
import {
  listRoles,
  getRole,
  createRole,
  updateRole,
  deleteRole,
  duplicateRole,
  bindRole,
} from '../lib/roles-store.js'
import { exportData, importData, clearSample } from '../lib/data-io.js'

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'))

async function makeStore() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t51-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.7.0-test' })
  await store.init()
  return {
    store,
    dataDir,
    async cleanup() {
      await store.close().catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

/** 造一个团队（带一名成员）+ 一个镜像角色 + 一个用户角色。 */
async function seed(env) {
  const team = await env.store.create({
    displayName: '接口测试组',
    members: [{ displayName: 'arch', roleId: 'architect' }],
  })
  await writeFile(
    join(env.dataDir, 'roles', 'architect.json'),
    JSON.stringify(
      {
        schemaVersion: 1,
        id: 'architect',
        roleName: 'architect',
        displayName: '系统架构师',
        description: '镜像来的',
        prompt: '你是架构师。',
        promptSha256: 'x',
        provider: 'skyze',
        model: 'deepseek-v4.1-flash-1017',
        tools: ['read'],
        skills: [],
        enabled: true,
        revision: 1,
        mirror: { readOnly: true, source: 'agent-roles' },
        legacy: { source: 'agent-roles' },
      },
      null,
      2,
    ),
  )
  await createRole(env.dataDir, {
    id: 'my-reviewer',
    displayName: '我的评审',
    description: '用户自建',
    prompt: '你是评审。',
    provider: 'skyze',
    model: 'deepseek-v4.1-flash-1017',
    tools: ['read', 'grep'],
    skills: [],
    enabled: true,
  })
  return team
}

test('teams.remove：未归档拒绝；归档后可物理删除，索引清除并留 incident', async (t) => {
  const env = await makeStore()
  t.after(() => env.cleanup())
  const team = await env.store.create({ displayName: '待删团队', members: [] })

  await assert.rejects(
    () => env.store.remove(team.team.id),
    (error) => {
      assert.equal(error.code, 'tc/not-archived')
      assert.match(error.message, /先调用 teams\.archive/)
      return true
    },
  )
  assert.ok(existsSync(join(env.dataDir, 'teams', team.team.id, 'team.json')), '未归档时不得删除')

  await env.store.archive(team.team.id)
  const removed = await env.store.remove(team.team.id)
  assert.equal(removed.removed, true)
  assert.equal(removed.teamId, team.team.id)
  assert.equal(removed.revision, 2, '归档后 revision 应为 2')
  assert.equal(existsSync(join(env.dataDir, 'teams', team.team.id)), false, '团队目录应删除')

  const index = await readJson(join(env.dataDir, 'index.json'))
  assert.equal(index.teams.some((item) => item.id === team.team.id), false, '索引条目应清除')

  const layout = await readJson(join(env.dataDir, 'layout.json'))
  assert.ok(
    layout.incidents.some((item) => item.kind === 'team-removed' && item.teamId === team.team.id),
    'layout.incidents 应留 team-removed 凭证',
  )
})

test('roles.list/get：镜像角色带 readOnly，用户角色 source=user', async (t) => {
  const env = await makeStore()
  t.after(() => env.cleanup())
  await seed(env)

  const listed = await listRoles(env.dataDir)
  const mirror = listed.roles.find((role) => role.id === 'architect')
  const user = listed.roles.find((role) => role.id === 'my-reviewer')
  assert.equal(mirror.readOnly, true)
  assert.equal(mirror.source, 'agent-roles')
  assert.equal(user.readOnly, false)
  assert.equal(user.source, 'user')
  assert.equal(user.tools.join(','), 'read,grep')

  const got = await getRole(env.dataDir, 'architect')
  assert.equal(got.prompt, '你是架构师。')
  await assert.rejects(() => getRole(env.dataDir, 'nope'), (error) => error.code === 'tc/not-found')
})

test('roles.update：镜像角色被复制成用户副本（本体不动）；用户角色原地 +1', async (t) => {
  const env = await makeStore()
  t.after(() => env.cleanup())
  await seed(env)

  const copied = await updateRole(env.dataDir, 'architect', { displayName: '架构师（改）', description: '改过' })
  assert.equal(copied.copied, true)
  assert.equal(copied.copiedFrom, 'architect')
  assert.match(copied.role.id, /^architect-copy/)
  assert.equal(copied.role.source, 'user')
  assert.equal(copied.role.displayName, '架构师（改）')

  const mirrorAfter = await getRole(env.dataDir, 'architect')
  assert.equal(mirrorAfter.displayName, '系统架构师', '镜像本体不得被改')
  assert.equal(mirrorAfter.readOnly, true)

  const userUpdate = await updateRole(env.dataDir, 'my-reviewer', { description: '第二版' })
  assert.equal(userUpdate.copied, false)
  assert.equal(userUpdate.role.revision, 2)
})

test('roles.delete：被成员引用拒绝并返回引用；未引用可删；镜像拒绝', async (t) => {
  const env = await makeStore()
  t.after(() => env.cleanup())
  const team = await seed(env)
  // 让团队成员引用用户角色，验证 in-use
  await bindRole(env.store, {
    teamId: team.team.id,
    memberId: team.team.members[0].id,
    roleId: 'my-reviewer',
    expectedRevision: team.revision,
  })

  await assert.rejects(
    () => deleteRole(env.store, 'my-reviewer'),
    (error) => {
      assert.equal(error.code, 'tc/role-in-use')
      assert.equal(error.details.members.length, 1)
      assert.equal(error.details.members[0].teamId, team.team.id)
      return true
    },
  )
  await assert.rejects(() => deleteRole(env.store, 'architect'), (error) => error.code === 'tc/role-read-only')

  await createRole(env.dataDir, {
    id: 'unused-role',
    displayName: '没人用',
    prompt: '空闲角色',
    provider: 'skyze',
    model: 'deepseek-v4.1-flash-1017',
  })
  const removed = await deleteRole(env.store, 'unused-role')
  assert.equal(removed.removed, true)
  assert.equal(existsSync(join(env.dataDir, 'roles', 'unused-role.json')), false)
})

test('roles.duplicate / bind：新 id 复制；bind 连带更新 roleName 并 bump 团队 revision', async (t) => {
  const env = await makeStore()
  t.after(() => env.cleanup())
  const team = await seed(env)

  const dup = await duplicateRole(env.dataDir, 'architect')
  assert.match(dup.role.id, /^architect-copy/)
  assert.equal(dup.role.source, 'user')
  assert.equal(dup.role.copiedFrom, 'architect')
  assert.equal(dup.role.prompt, '你是架构师。')

  const bound = await bindRole(env.store, {
    teamId: team.team.id,
    memberId: team.team.members[0].id,
    roleId: 'my-reviewer',
    expectedRevision: team.revision,
  })
  assert.equal(bound.revision, team.revision + 1)
  const member = bound.team.members.find((item) => item.id === team.team.members[0].id)
  assert.equal(member.roleId, 'my-reviewer')
  assert.equal(member.roleName, 'my-reviewer', 'roleName 应随角色更新')
})

test('data.export：版本号 + sha256 + teams/roles/projects', async (t) => {
  const env = await makeStore()
  t.after(() => env.cleanup())
  await seed(env)

  const payload = await exportData(env.store)
  assert.equal(payload.schemaVersion, 1)
  assert.match(payload.sha256, /^[0-9a-f]{64}$/)
  assert.equal(payload.teams.length, 1)
  assert.equal(payload.roles.length, 2)
  assert.equal(typeof payload.projects.totals.projects, 'number')
  assert.equal(payload.counts.teams, 1)
})

test('data.import：merge 跳过已存在、新增缺失；overwrite 覆盖并 +1', async (t) => {
  const env = await makeStore()
  t.after(() => env.cleanup())
  await seed(env)

  const base = await exportData(env.store)
  const payload = {
    ...base,
    teams: [
      ...base.teams,
      {
        schemaVersion: 2,
        id: 't_77777777',
        displayName: '导入团队',
        description: '',
        goal: '',
        tags: [],
        members: [],
        archived: false,
        createdAt: '2026-12-15T00:00:00.000Z',
        updatedAt: '2026-12-15T00:00:00.000Z',
        revision: 1,
      },
    ],
  }
  payload.sha256 = undefined // 校验和由下方 recompute 覆盖

  const { checksumOf } = await import('../lib/data-io.js')
  payload.sha256 = checksumOf({ teams: payload.teams, roles: payload.roles })

  const merged = await importData(env.store, { payload, mode: 'merge' })
  assert.equal(merged.teams.added, 1)
  assert.equal(merged.teams.skipped, 1, '已存在的团队应跳过')
  assert.ok(existsSync(join(env.dataDir, 'teams', 't_77777777', 'team.json')))

  const overwritten = await importData(env.store, { payload, mode: 'overwrite' })
  assert.equal(overwritten.teams.updated, 2, 'overwrite 应覆盖已有团队')
  const stored = await readJson(join(env.dataDir, 'teams', 't_77777777', 'team.json'))
  assert.equal(stored.revision, 2)
})

test('data.import：版本不支持 / 校验和不符 → 拒绝且不落盘；写失败整体回滚', async (t) => {
  const env = await makeStore()
  t.after(() => env.cleanup())
  await seed(env)
  const base = await exportData(env.store)

  await assert.rejects(
    () => importData(env.store, { payload: { ...base, schemaVersion: 99 } }),
    (error) => error.code === 'tc/validation' && /版本不支持/.test(error.message),
  )
  await assert.rejects(
    () => importData(env.store, { payload: { ...base, sha256: 'deadbeef' } }),
    (error) => error.code === 'tc/validation' && /校验和不匹配/.test(error.message),
  )

  // 回滚：先成功写一个新团队，再让新角色的目标路径是目录 → 写失败 → 之前写入应回滚
  const { checksumOf } = await import('../lib/data-io.js')
  const payload = {
    ...base,
    teams: [
      ...base.teams,
      {
        schemaVersion: 2,
        id: 't_88888888',
        displayName: '回滚团队',
        members: [],
        archived: false,
        revision: 1,
        createdAt: '2026-12-15T00:00:00.000Z',
        updatedAt: '2026-12-15T00:00:00.000Z',
      },
    ],
    roles: [
      ...base.roles,
      { id: 'rollback-role', displayName: '回滚角色', prompt: 'p', provider: 'skyze', model: 'm', tools: [], skills: [], enabled: true, revision: 1 },
    ],
  }
  payload.sha256 = checksumOf({ teams: payload.teams, roles: payload.roles })
  await mkdir(join(env.dataDir, 'roles', 'rollback-role.json'), { recursive: true })

  await assert.rejects(
    () => importData(env.store, { payload, mode: 'merge' }),
    (error) => {
      assert.equal(error.code, 'tc/import-failed')
      assert.match(error.message, /已回滚/)
      return true
    },
  )
  assert.equal(
    existsSync(join(env.dataDir, 'teams', 't_88888888', 'team.json')),
    false,
    '失败时先前写入的团队必须回滚删除',
  )
})

test('data.clearSample：只清 ext.sample 团队，真实团队不动', async (t) => {
  const env = await makeStore()
  t.after(() => env.cleanup())
  const real = await env.store.create({ displayName: '真实团队', members: [] })
  const sample = await env.store.create({ displayName: '示例团队', members: [], ext: { sample: true } })

  const result = await clearSample(env.store)
  assert.deepEqual(result.removed, [sample.team.id])
  assert.equal(existsSync(join(env.dataDir, 'teams', sample.team.id)), false)
  assert.ok(existsSync(join(env.dataDir, 'teams', real.team.id, 'team.json')), '真实团队必须保留')
})
