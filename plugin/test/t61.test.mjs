/**
 * t61：首轮 prompt 完整性 + 版本/文档一致性守卫。
 *
 * M2（high）历史缺陷：`#welcomePrompt` 里两个工具名被写坏成 `\team_task_list`（制表符吃掉 t），
 * 成员收到「	eam_task_list」这种损坏指令。本测试锁死：prompt 必须含完整工具名，
 * 且不得再出现制表符、`\team_`、`\t` 等错误片段。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TeamConsoleStore } from '../lib/store.js'
import { RunManager } from '../lib/launch.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')

async function makeEnv() {
  const root = await mkdtemp(join(tmpdir(), 'tc-t61-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({ dataDir, version: '0.8.3-test' })
  await store.init()
  await writeFile(
    join(dataDir, 'roles', 'architect.json'),
    JSON.stringify(
      {
        schemaVersion: 1,
        id: 'architect',
        roleName: 'architect',
        displayName: 'architect',
        description: '架构角色',
        prompt: '你是架构师。',
        promptSha256: 'x',
        provider: 'skyze',
        model: 'deepseek-v4.1-flash-1017',
        tools: ['read'],
        skills: [],
        enabled: true,
        revision: 1,
        mirror: { readOnly: true, source: 'agent-roles' },
      },
      null,
      2,
    ),
  )
  const prompts = []
  const host = {
    pickParent: () => ({ id: 'root-1' }),
    pickProvider: () => 'spawn',
    findAgent: () => undefined,
    async spawnMember(input) {
      prompts.push(input.prompt)
      return { childId: `sess-${prompts.length}`, messageId: `msg-${prompts.length}`, result: new Promise(() => {}), model: null }
    },
    interrupt: () => {},
    wakeMember: async () => {},
    unfinishedTasks: async () => ({}),
    createTaskFor: async () => ({ id: 'task', revision: 1 }),
    deliverToMember: async () => {},
    deliverToRoot: async () => ({ channel: 'followup' }),
  }
  const runs = new RunManager({ store, host })
  const team = await store.create({
    displayName: '提示词完整性组',
    members: [{ displayName: 'arch', roleId: 'architect' }],
  })
  const staged = await runs.launch({ teamId: team.team.id, projectKey: 'p1' })
  await runs.approve('p1', staged.id)
  return {
    prompts,
    async cleanup() {
      await store.close().catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

test('首轮 prompt 含完整 team_task_list / team_task_update，且无 \\t、\\team 等损坏片段', async (t) => {
  const env = await makeEnv()
  t.after(() => env.cleanup())
  assert.equal(env.prompts.length, 1)
  const prompt = env.prompts[0]

  assert.ok(prompt.includes('team_task_list'), 'prompt 必须包含完整 team_task_list')
  assert.ok(prompt.includes('team_task_update'), 'prompt 必须包含完整 team_task_update')
  assert.equal(prompt.includes('\t'), false, 'prompt 不得含制表符（历史缺陷就是制表符吃掉 t）')
  assert.equal(/\\t/.test(prompt), false, 'prompt 不得含字面 \\t')
  assert.equal(/\\team_?/.test(prompt), false, 'prompt 不得含 \\team_ 开头的损坏工具名')
  assert.equal(/eam_task_/.test(prompt.replace(/team_task_/g, '')), false, '不得出现被吃掉 t 的 eam_task_')
})

test('版本一致性：package.json / index.js / client.js / README 同一版本号', async () => {
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
  const index = await readFile(join(ROOT, 'index.js'), 'utf8')
  const client = await readFile(join(ROOT, 'client.js'), 'utf8')
  const readme = await readFile(join(ROOT, 'README.md'), 'utf8')

  assert.match(index, new RegExp(`PACKAGE_VERSION = '${pkg.version.replace(/\./g, '\\.')}'`), 'index.js 版本应与 package.json 一致')
  assert.match(client, new RegExp(`const VERSION = '${pkg.version.replace(/\./g, '\\.')}'`), 'client.js 版本应与 package.json 一致')
  assert.ok(readme.includes(pkg.version), `README 应提到当前版本 ${pkg.version}`)
  assert.equal(/v0\.6\.\d/.test(readme), false, 'README 不应残留旧版本号')
})

test('测试脚本清单覆盖全部 *.test.mjs（npm test 与 node --test 数一致）', async () => {
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
  const script = String(pkg.scripts?.test ?? '')
  const files = ['store', 'audit', 'recovery', 'roles', 'launch', 'project', 't51', 't53', 't55', 't61'].map(
    (name) => `${name}.test.mjs`,
  )
  for (const file of files) {
    assert.ok(script.includes(file), `package.json 的 test 脚本缺少 ${file}`)
  }
})
