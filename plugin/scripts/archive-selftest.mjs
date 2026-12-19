#!/usr/bin/env node
/**
 * 归档自检产物（t50）。
 *
 * 自检（`launch-2`）会在 store 里留下「M2-d 自检组」团队与 `runs/selftest/*`，它们是**验收证据**、
 * 不是用户数据。本脚本把它们整体移动到 `selftest/archive/<时间戳>/`，真实团队与运行不动。
 *
 *   node scripts/archive-selftest.mjs                     # dry-run：只列出将要归档的项
 *   node scripts/archive-selftest.mjs --apply             # 执行归档（移动目录 + 修剪 teams/index.json）
 *   node scripts/archive-selftest.mjs --data-dir <dir>    # 指定 store 根
 *
 * 幂等：已经归档（目录不存在）的条目自动跳过；重复执行不会重复移动。
 * 安全：只动 `teams/<id>/`（team.json 的 ext.selfTest === true 或 displayName 以「M2-d 自检组」开头）
 *       与 `runs/selftest/`；`index.json` 用 tmp+rename 原子重写并 revision+1。
 */
import { readdir, readFile, rename, mkdir, writeFile, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'

const USAGE = `用法：node scripts/archive-selftest.mjs [--apply] [--data-dir <store 根>]`

const nowIso = () => new Date().toISOString()
const stamp = () => nowIso().replace(/[:.]/g, '').replace('T', 'T').replace('Z', 'Z')

function parseArgs(argv) {
  const options = { apply: false, dataDir: null }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--apply') options.apply = true
    else if (arg === '--data-dir') options.dataDir = argv[++i]
    else if (arg === '--help' || arg === '-h') {
      console.log(USAGE)
      process.exit(0)
    } else throw new Error(`未知参数：${arg}`)
  }
  return options
}

function dshHome() {
  const env = process.env.DSH_HOME
  return typeof env === 'string' && env.trim() !== '' ? env.trim() : join(homedir(), '.dsh')
}

const isSelfTestTeam = (team) =>
  team?.ext?.selfTest === true || String(team?.displayName ?? '').startsWith('M2-d 自检组')

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch {
    return null
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const dataDir = resolve(options.dataDir ?? join(dshHome(), 'data', 'team-console'))
  if (!existsSync(dataDir)) throw new Error(`store 不存在：${dataDir}`)

  const teamsDir = join(dataDir, 'teams')
  const runsDir = join(dataDir, 'runs')
  const selftestRuns = join(runsDir, 'selftest')
  const archiveRoot = join(dataDir, 'selftest', 'archive')
  const tag = stamp()

  const selfTeams = []
  for (const name of await readdir(teamsDir).catch(() => [])) {
    const teamFile = join(teamsDir, name, 'team.json')
    if (!existsSync(teamFile)) continue
    const team = await readJson(teamFile)
    if (isSelfTestTeam(team)) selfTeams.push({ id: name, displayName: team?.displayName ?? name })
  }
  const hasRuns = existsSync(selftestRuns) && (await stat(selftestRuns)).isDirectory()

  console.log(`store    : ${dataDir}`)
  console.log(`归档到   : ${join(archiveRoot, tag)}`)
  console.log('')
  console.log(`自检团队 : ${selfTeams.length} 个${selfTeams.length ? ' → ' + selfTeams.map((t) => t.id).join(', ') : ''}`)
  console.log(`自检运行 : runs/selftest ${hasRuns ? '存在（将整体移动）' : '不存在（跳过）'}`)
  if (!options.apply) {
    console.log('')
    console.log('DRY-RUN：未移动任何文件。确认后加 --apply。')
    return
  }

  const target = join(archiveRoot, tag)
  const manifest = { at: nowIso(), dataDir, tag, teams: [], runs: null, warnings: [] }
  await mkdir(join(target, 'teams'), { recursive: true })

  for (const team of selfTeams) {
    const from = join(teamsDir, team.id)
    const to = join(target, 'teams', team.id)
    try {
      await rename(from, to)
      manifest.teams.push({ id: team.id, displayName: team.displayName, to })
      console.log(`  moved teams/${team.id} → archive/${tag}/teams/${team.id}`)
    } catch (error) {
      manifest.warnings.push(`teams/${team.id}: ${error?.message ?? error}`)
      console.log(`  skip  teams/${team.id}: ${error?.message ?? error}`)
    }
  }
  if (hasRuns) {
    const to = join(target, 'runs-selftest')
    try {
      await rename(selftestRuns, to)
      manifest.runs = { from: selftestRuns, to }
      console.log(`  moved runs/selftest → archive/${tag}/runs-selftest`)
    } catch (error) {
      manifest.warnings.push(`runs/selftest: ${error?.message ?? error}`)
      console.log(`  skip  runs/selftest: ${error?.message ?? error}`)
    }
  }

  // 修剪根索引（store 的索引在 <dataDir>/index.json；旧布局可能还有 teams/index.json）。
  // 规则：条目对应的 teams/<id>/ 目录已不存在 → 移除（既处理本次归档，也能修复历史孤儿）。
  for (const indexPath of [join(dataDir, 'index.json'), join(teamsDir, 'index.json')]) {
    if (!existsSync(indexPath)) continue
    const index = await readJson(indexPath)
    if (index === null || !Array.isArray(index.teams)) continue
    const kept = index.teams.filter((team) => existsSync(join(teamsDir, String(team.id))))
    if (kept.length === index.teams.length) continue
    const next = {
      ...index,
      revision: (Number.isInteger(index.revision) ? index.revision : 0) + 1,
      updatedAt: nowIso(),
      teams: kept,
    }
    const tmp = `${indexPath}.${process.pid}.${Date.now().toString(36)}.tmp`
    await writeFile(tmp, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
    await rename(tmp, indexPath)
    console.log(`  ${indexPath.replace(dataDir, '.')} → revision ${next.revision}，剩 ${kept.length} 个团队（移除孤儿 ${index.teams.length - kept.length}）`)
  }

  await writeFile(join(target, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  console.log('')
  console.log(`归档完成：团队 ${manifest.teams.length} 个、运行目录 ${manifest.runs ? 1 : 0} 个；清单 ${join(target, 'manifest.json')}`)
  if (manifest.warnings.length > 0) {
    console.log(`注意：${manifest.warnings.length} 项跳过（见清单 warnings）`)
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error(`归档失败：${error?.message ?? error}`)
  process.exit(1)
})
