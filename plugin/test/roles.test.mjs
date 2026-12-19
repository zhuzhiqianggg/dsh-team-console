/**
 * 角色只读镜像：dry-run / apply / 幂等 / 变更 → 新 revision + history / 源只读。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import {
  planMirror,
  applyMirror,
  readRolesSource,
  roleFile,
  roleHistoryFile,
  rolesIndexFile,
  sha256,
} from '../lib/roles.js'

const sha = (text) => createHash('sha256').update(text, 'utf8').digest('hex')
const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'))
const lines = async (path) => (await readFile(path, 'utf8')).split('\n').filter((line) => line.trim() !== '')

/** 造一个 3 角色的 roles.json（结构对齐真实文件）。 */
function fixture() {
  return {
    version: 1,
    revision: 2,
    roles: [
      {
        id: 'architect',
        name: 'architect',
        displayName: '系统架构师',
        description: '总架构：边界、契约、迁移路线',
        prompt: '你是系统架构师。\n第一行\n第二行：含 emoji 🧭 与 \t 制表符',
        enabled: true,
        provider: 'skyze',
        model: 'deepseek-v4.1-flash-1017',
        reasoningEffort: 'high',
        fast: false,
        tools: ['read', 'glob', 'grep'],
        skills: [],
        fallbacks: [{ provider: 'skyze', model: 'glm-5.3', reasoningEffort: 'high', fast: false }],
      },
      {
        id: 'qa-engineer',
        name: 'qa-engineer',
        displayName: '测试工程师',
        description: '验证与回归',
        prompt: '你是测试工程师。',
        enabled: true,
        provider: 'skyze',
        model: 'deepseek-v4.1-flash-1017',
        reasoningEffort: 'medium',
        fast: false,
        tools: ['read', 'grep'],
        skills: [],
      },
      {
        id: 'code-reviewer',
        name: 'code-reviewer',
        displayName: '代码评审',
        description: '只读评审',
        prompt: '你是代码评审。',
        enabled: false,
        provider: 'skyze',
        model: 'glm-5.3',
        reasoningEffort: null,
        fast: false,
        tools: ['read'],
        skills: [],
      },
    ],
  }
}

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-roles-'))
  const sourcePath = join(root, 'agent-roles', 'roles.json')
  const dataDir = join(root, 'team-console')
  await mkdir(join(root, 'agent-roles'), { recursive: true })
  await writeFile(sourcePath, JSON.stringify(fixture(), null, 2), 'utf8')
  return {
    root,
    sourcePath,
    dataDir,
    async cleanup() {
      await rm(root, { recursive: true, force: true })
    },
  }
}

test('dry-run：只出清单不写文件，sha256 与源一致', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const source = await readRolesSource(env.sourcePath)
  const plan = await planMirror(source, { dataDir: env.dataDir })

  assert.equal(plan.summary.add, 3)
  assert.equal(plan.summary.update, 0)
  assert.equal(plan.summary.skip, 0)
  assert.deepEqual(plan.rows.map((row) => row.roleId).sort(), ['architect', 'code-reviewer', 'qa-engineer'])
  for (const row of plan.rows) {
    assert.equal(row.sourcePromptSha256, sha(source.roles.find((role) => role.id === row.roleId).prompt))
  }
  // dry-run 绝不落盘
  assert.equal(existsSync(join(env.dataDir, 'roles', 'architect.json')), false)
  assert.equal(existsSync(join(env.dataDir, 'roles')), false)
})

test('apply：写 3 个角色文件，prompt 逐字节保留 + sha256 校验 + 只读镜像标记', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const source = await readRolesSource(env.sourcePath)
  const plan = await planMirror(source, { dataDir: env.dataDir })
  const result = await applyMirror(plan)

  assert.equal(result.written.length, 3)
  assert.equal(result.historyEntries.length, 0, '首次镜像不应产生 history')
  assert.equal(result.indexRevision, 1)

  for (const sourceRole of source.roles) {
    const file = await readJson(roleFile(env.dataDir, sourceRole.id))
    assert.equal(file.schemaVersion, 1)
    assert.equal(file.id, sourceRole.id)
    assert.equal(file.name, sourceRole.name)
    assert.equal(file.roleName, sourceRole.name, '分发名 roleName 应等于源 name')
    assert.equal(file.displayName, sourceRole.displayName)
    assert.equal(file.description, sourceRole.description)
    assert.equal(file.prompt, sourceRole.prompt, 'prompt 必须逐字节保留')
    assert.equal(file.promptSha256, sha(sourceRole.prompt))
    assert.equal(file.provider, sourceRole.provider)
    assert.equal(file.model, sourceRole.model)
    assert.deepEqual(file.tools, sourceRole.tools)
    assert.deepEqual(file.skills, sourceRole.skills)
    assert.equal(file.enabled, sourceRole.enabled)
    assert.equal(file.revision, 1)
    assert.equal(file.legacy.source, 'agent-roles')
    assert.equal(file.legacy.sourceRevision, 2)
    assert.equal(file.legacy.sourceSha256, source.sha256)
    assert.equal(file.mirror.readOnly, true)
    assert.equal(file.mirror.sourceRevision, 2)
  }

  const index = await readJson(rolesIndexFile(env.dataDir))
  assert.equal(index.revision, 1)
  assert.equal(index.source.readOnly, true)
  assert.equal(index.counts.total, 3)
  assert.equal(index.counts.enabled, 2)
  // 源文件没被改
  assert.equal(sha(await readFile(env.sourcePath, 'utf8')), source.sha256)
})

test('幂等：第二次 apply 全跳过，revision 不变、不写 history', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const first = await readRolesSource(env.sourcePath)
  await applyMirror(await planMirror(first, { dataDir: env.dataDir }))
  const architecture = await readJson(roleFile(env.dataDir, 'architect'))
  const indexBefore = await readJson(rolesIndexFile(env.dataDir))

  const second = await readRolesSource(env.sourcePath)
  const plan = await planMirror(second, { dataDir: env.dataDir })
  assert.equal(plan.summary.skip, 3, '内容未变应全部 skip')
  assert.equal(plan.summary.add + plan.summary.update, 0)

  const result = await applyMirror(plan)
  assert.equal(result.written.length, 0)
  assert.equal(result.historyEntries.length, 0)
  assert.equal(result.indexRevision, indexBefore.revision, '无变化不应 bump 索引 revision')

  const after = await readJson(roleFile(env.dataDir, 'architect'))
  assert.equal(after.revision, 1)
  assert.equal(after.updatedAt, architecture.updatedAt, '跳过时不得改写 updatedAt')
  assert.equal(existsSync(roleHistoryFile(env.dataDir, 'architect')), false)
})

test('改一个 prompt：只更新该角色，revision+1 并写 history（旧版本 + 来源 sha）', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  const first = await readRolesSource(env.sourcePath)
  await applyMirror(await planMirror(first, { dataDir: env.dataDir }))
  const beforeArchitect = await readJson(roleFile(env.dataDir, 'architect'))
  const beforeQa = await readJson(roleFile(env.dataDir, 'qa-engineer'))

  // 只改 architect 的 prompt（源文件在临时目录，不碰真实 roles.json）
  const mutated = fixture()
  mutated.revision = 3
  mutated.roles[0].prompt = `${mutated.roles[0].prompt}\n新增一行：只读镜像测试`
  await writeFile(env.sourcePath, JSON.stringify(mutated, null, 2), 'utf8')

  const second = await readRolesSource(env.sourcePath)
  const plan = await planMirror(second, { dataDir: env.dataDir })
  assert.equal(plan.summary.update, 1)
  assert.equal(plan.summary.skip, 2)
  const updateRow = plan.rows.find((row) => row.action === 'update')
  assert.equal(updateRow.roleId, 'architect')
  assert.equal(updateRow.fromRevision, 1)
  assert.equal(updateRow.toRevision, 2)
  assert.match(updateRow.reason, /prompt 变更/)

  const result = await applyMirror(plan)
  assert.equal(result.written.length, 1)
  assert.equal(result.written[0].roleId, 'architect')
  assert.equal(result.historyEntries.length, 1)

  const afterArchitect = await readJson(roleFile(env.dataDir, 'architect'))
  assert.equal(afterArchitect.revision, 2)
  assert.equal(afterArchitect.prompt, mutated.roles[0].prompt)
  assert.equal(afterArchitect.promptSha256, sha(mutated.roles[0].prompt))
  assert.equal(afterArchitect.createdAt, beforeArchitect.createdAt, 'createdAt 不应变')

  const afterQa = await readJson(roleFile(env.dataDir, 'qa-engineer'))
  assert.equal(afterQa.revision, beforeQa.revision, '未变的角色不得 bump revision')
  assert.equal(afterQa.updatedAt, beforeQa.updatedAt)

  const history = (await lines(roleHistoryFile(env.dataDir, 'architect'))).map((line) => JSON.parse(line))
  assert.equal(history.length, 1)
  assert.equal(history[0].roleId, 'architect')
  assert.equal(history[0].fromRevision, 1)
  assert.equal(history[0].toRevision, 2)
  assert.equal(history[0].previousPrompt, beforeArchitect.prompt, 'history 应保留旧 prompt 全文')
  assert.equal(history[0].previousPromptSha256, beforeArchitect.promptSha256)
  assert.equal(history[0].sourceRevision, 3)
  assert.equal(history[0].sourceSha256, second.sha256)
  assert.ok(typeof history[0].at === 'string' && history[0].at.includes('T'))

  // 再跑一次：全跳过（幂等）
  const third = await planMirror(await readRolesSource(env.sourcePath), { dataDir: env.dataDir })
  assert.equal(third.summary.skip, 3)
})

test('源文件损坏 / 字段缺失：原样报错，不落盘', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())

  await writeFile(env.sourcePath, '{ "revision": 2, "roles": [', 'utf8')
  await assert.rejects(
    () => readRolesSource(env.sourcePath),
    (error) => {
      assert.equal(error.code, 'tc/validation')
      assert.match(error.message, /roles\.json 解析失败/)
      return true
    },
  )
  assert.equal(existsSync(join(env.dataDir, 'roles')), false, '解析失败不得创建 roles 目录')

  const broken = fixture()
  delete broken.roles[1].provider
  await writeFile(env.sourcePath, JSON.stringify(broken, null, 2), 'utf8')
  await assert.rejects(
    () => readRolesSource(env.sourcePath),
    (error) => {
      assert.match(error.message, /qa-engineer\.provider 必填/)
      return true
    },
  )
})

test('真实 roles.json：dry-run 只读（不改源、不写目标）', async (t) => {
  const sourcePath = join(process.env.DSH_HOME ?? join(tmpdir(), '.dsh'), 'agent-roles', 'roles.json')
  if (!existsSync(sourcePath)) {
    t.skip(`真实 roles.json 不存在：${sourcePath}`)
    return
  }
  const before = await readFile(sourcePath, 'utf8')
  const beforeSha = sha(before)
  const root = await mkdtemp(join(tmpdir(), 'tc-roles-real-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  const source = await readRolesSource(sourcePath)
  const plan = await planMirror(source, { dataDir: join(root, 'team-console') })
  assert.equal(source.revision >= 2, true, '真实源 revision 应 ≥2')
  assert.equal(plan.rows.length, source.roles.length)
  assert.equal(plan.rows.every((row) => row.action === 'add'), true, '空目标应全部为新增')
  assert.equal(plan.rows.some((row) => row.roleId === 'architect'), true)

  const after = await readFile(sourcePath, 'utf8')
  assert.equal(sha(after), beforeSha, 'dry-run 不得改动源 roles.json')
  assert.equal(existsSync(join(root, 'team-console', 'roles')), false)
  t.diagnostic(`真实源：revision ${source.revision}、${source.roles.length} 个角色、sha ${beforeSha.slice(0, 12)}`)
})
