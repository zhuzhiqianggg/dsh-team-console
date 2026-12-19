#!/usr/bin/env node
/**
 * 角色只读镜像 CLI（M2-c）。
 *
 *   node scripts/mirror-roles.mjs                     # 默认 dry-run，只打印清单与 sha256 对比
 *   node scripts/mirror-roles.mjs --apply             # 确认后落盘
 *   node scripts/mirror-roles.mjs --source <path> --data-dir <path>   # 测试/自定义
 *   node scripts/mirror-roles.mjs --json              # 机器可读输出
 *
 * 约束：
 *   - **只读源**：从不写 `agent-roles/` 下任何文件，也不改 `roles.json`；
 *   - 幂等：内容未变 → skip（不写文件、不 bump revision）；
 *   - 变更 → 新 revision + `roles/<roleId>.history.jsonl`（旧版本 + 时间 + 来源 sha）。
 *
 * 退出码：0 成功（dry-run 也算成功）；1 源读取/校验/落盘失败；2 参数错误。
 */
import { join } from 'node:path'
import { homedir } from 'node:os'
import { existsSync } from 'node:fs'
import { readJsonFile } from '../lib/fsx.js'
import { planMirror, applyMirror, formatPlan } from '../lib/roles.js'
import { LOCK_FILE, isPidAlive } from '../lib/lock.js'

const USAGE = `用法：node scripts/mirror-roles.mjs [--apply] [--source <roles.json>] [--data-dir <team-console 根>] [--json]

  （默认）dry-run：只输出将新增/更新/跳过的清单与 sha256 对比，不写任何文件
  --apply         确认后落盘：写 roles/<roleId>.json、roles/index.json 与变更角色的 history.jsonl
  --source        源 roles.json（默认 $DSH_HOME/agent-roles/roles.json）
  --data-dir      目标 store 根目录（默认 $DSH_HOME/data/team-console；也读 TEAM_CONSOLE_DATA_DIR）
  --json          输出 JSON（便于脚本/测试断言）
`

/** 解析参数。 */
function parseArgs(argv) {
  const options = { apply: false, json: false, source: null, dataDir: null, help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--apply') options.apply = true
    else if (arg === '--json') options.json = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--source') {
      options.source = argv[i + 1]
      i += 1
      if (!options.source) throw new Error('--source 需要一个路径')
    } else if (arg === '--data-dir') {
      options.dataDir = argv[i + 1]
      i += 1
      if (!options.dataDir) throw new Error('--data-dir 需要一个路径')
    } else {
      throw new Error(`未知参数：${arg}`)
    }
  }
  return options
}

function dshHome() {
  const env = process.env.DSH_HOME
  if (typeof env === 'string' && env.trim() !== '') return env.trim()
  return join(homedir(), '.dsh')
}

function resolveSource(explicit) {
  if (explicit) return explicit
  return join(dshHome(), 'agent-roles', 'roles.json')
}

function resolveDataDir(explicit) {
  if (explicit) return explicit
  const env = process.env.TEAM_CONSOLE_DATA_DIR
  if (typeof env === 'string' && env.trim() !== '') return env.trim()
  return join(dshHome(), 'data', 'team-console')
}

/** Host 在跑时提示一句（镜像只写 roles/，不与团队索引抢写）。 */
async function hostRunningNote(dataDir) {
  if (!existsSync(join(dataDir, LOCK_FILE))) return null
  const lock = await readJsonFile(join(dataDir, LOCK_FILE))
  if (!lock.ok || !lock.value) return null
  const { pid, beatAt } = lock.value
  if (!isPidAlive(pid)) return null
  return `提示：检测到 Host 正在运行（pid=${pid}，心跳 ${beatAt ?? '?'}）。镜像只写 roles/，不会与团队索引互相覆盖。`
}

async function main() {
  let options
  try {
    options = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(String(error.message ?? error))
    console.error(USAGE)
    process.exit(2)
  }
  if (options.help) {
    console.log(USAGE)
    return
  }

  const sourcePath = resolveSource(options.source)
  const dataDir = resolveDataDir(options.dataDir)

  const { readRolesSource } = await import('../lib/roles.js')
  const source = await readRolesSource(sourcePath)
  const plan = await planMirror(source, { dataDir })
  const note = await hostRunningNote(dataDir)

  if (!options.apply) {
    if (options.json) {
      console.log(
        JSON.stringify(
          {
            mode: 'dry-run',
            source: {
              path: source.path,
              revision: source.revision,
              sha256: source.sha256,
              roles: source.roles.length,
            },
            dataDir,
            summary: plan.summary,
            rows: plan.rows.map((row) => ({
              roleId: row.roleId,
              action: row.action,
              fromRevision: row.fromRevision,
              toRevision: row.toRevision,
              sourcePromptSha256: row.sourcePromptSha256,
              storePromptSha256: row.storePromptSha256,
              reason: row.reason,
            })),
            note,
          },
          null,
          2,
        ),
      )
      return
    }
    console.log(formatPlan(plan))
    if (note) console.log(`\n${note}`)
    console.log('\nDRY-RUN：未写入任何文件（roles.json 与 agent-roles/ 始终只读）。')
    console.log('确认无误后执行： node scripts/mirror-roles.mjs --apply')
    return
  }

  const result = await applyMirror(plan)
  // 落盘后立刻复算一次：正常情况下应全部 skip（幂等证据）。
  const verify = await planMirror(await readRolesSource(sourcePath), { dataDir })

  if (options.json) {
    console.log(
      JSON.stringify(
        {
          mode: 'apply',
          source: { path: source.path, revision: source.revision, sha256: source.sha256 },
          dataDir,
          planned: plan.summary,
          written: result.written,
          skipped: result.skipped,
          history: result.historyEntries,
          indexRevision: result.indexRevision,
          verify: verify.summary,
          note,
        },
        null,
        2,
      ),
    )
    if (verify.summary.add + verify.summary.update > 0) process.exitCode = 1
    return
  }

  console.log(formatPlan(plan))
  if (note) console.log(`\n${note}`)
  console.log('\n已落盘：')
  for (const item of result.written) {
    console.log(`  ${item.action.padEnd(7)} roles/${item.roleId}.json  revision ${item.revision}  sha ${item.promptSha256.slice(0, 12)}`)
  }
  for (const item of result.historyEntries) {
    console.log(`  history roles/${item.roleId}.history.jsonl  ${item.fromRevision} → ${item.toRevision}`)
  }
  if (result.written.length === 0) console.log('  （无变化，没有写任何角色文件）')
  console.log(`  roles/index.json revision ${result.indexRevision}`)
  console.log(
    `\n复算：新增 ${verify.summary.add} / 更新 ${verify.summary.update} / 跳过 ${verify.summary.skip}（幂等：应全为跳过）`,
  )
  if (verify.summary.add + verify.summary.update > 0) {
    console.error('警告：落盘后复算仍有差异，请检查目标目录权限或并发写入。')
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error(`镜像失败：${error?.message ?? error}`)
  if (error?.details && Object.keys(error.details).length > 0) {
    console.error(`详情：${JSON.stringify(error.details)}`)
  }
  process.exit(1)
})
