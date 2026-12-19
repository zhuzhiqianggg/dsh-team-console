#!/usr/bin/env node
/**
 * layoutVersion 1 → 2 迁移（M2-e）：**复制 + 改名，绝不原地改写**。
 *
 *   node scripts/migrate-layout-v1-v2.mjs                      # dry-run（只打印计划）
 *   node scripts/migrate-layout-v1-v2.mjs --apply              # 复制到 v2 布局
 *   node scripts/migrate-layout-v1-v2.mjs --data-dir <dir>     # 指定 store 根
 *   node scripts/migrate-layout-v1-v2.mjs --rollback <manifest> # 按清单回滚（删本次新建的 v2 文件）
 *
 * 幂等：目标已存在的条目记为 skip，不重复复制；v1 文件与目录**始终不动**（源永远可回滚）。
 * 清单：每次 --apply 写 `backups/migrate-<ts>-manifest.json`（创建了哪些文件、哪些跳过）。
 */
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { homedir } from 'node:os'

const USAGE = `用法：node scripts/migrate-layout-v1-v2.mjs [--apply] [--data-dir <dir>] [--rollback <manifest>]

  （默认）dry-run：打印 v1 → v2 的复制计划，不动磁盘
  --apply          复制到 v2 布局（v1 原样保留）+ 写 layout.json(v2) + 写清单
  --rollback <f>   读清单，删掉本次新建的 v2 文件；layout.json 恢复为备份
`

const nowIso = () => new Date().toISOString()
const stamp = () => nowIso().replace(/[:.]/g, '').replace('T', 'T').replace('Z', 'Z')

function parseArgs(argv) {
  const options = { apply: false, dataDir: null, rollback: null }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--apply') options.apply = true
    else if (arg === '--data-dir') options.dataDir = argv[++i]
    else if (arg === '--rollback') options.rollback = argv[++i]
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

const exists = (path) => existsSync(path)

async function listFiles(dir) {
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    return entries.filter((entry) => entry.isFile()).map((entry) => entry.name)
  } catch {
    return []
  }
}

async function listDirs(dir) {
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    return entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.')).map((entry) => entry.name)
  } catch {
    return []
  }
}

/** 计算迁移计划（v1 → v2，全部是 copy）。 */
async function buildPlan(dataDir) {
  const ops = []
  // 1) teams/<id>.json → teams/<id>/team.json
  for (const name of await listFiles(join(dataDir, 'teams'))) {
    if (!name.endsWith('.json') || name === 'index.json') continue
    const teamId = basename(name, '.json')
    ops.push({
      kind: 'team',
      from: join(dataDir, 'teams', name),
      to: join(dataDir, 'teams', teamId, 'team.json'),
    })
  }
  // 2) runs/<k>/<runId>.json → runs/<k>/<runId>/run.json（+ messages 同伴）
  for (const projectKey of await listDirs(join(dataDir, 'runs'))) {
    const runDir = join(dataDir, 'runs', projectKey)
    for (const name of await listFiles(runDir)) {
      if (name === 'index.json') continue
      if (name.endsWith('.messages.jsonl')) {
        ops.push({
          kind: 'messages',
          from: join(runDir, name),
          to: join(runDir, basename(name, '.messages.jsonl'), 'messages.jsonl'),
        })
        continue
      }
      if (!name.endsWith('.json')) continue
      ops.push({
        kind: 'run',
        from: join(runDir, name),
        to: join(runDir, basename(name, '.json'), 'run.json'),
      })
    }
  }
  // 3) workspaces.json → projects/index.json
  if (exists(join(dataDir, 'workspaces.json'))) {
    ops.push({
      kind: 'projects-index',
      from: join(dataDir, 'workspaces.json'),
      to: join(dataDir, 'projects', 'index.json'),
    })
  }
  return ops
}

async function readLayout(dataDir) {
  for (const name of ['layout.json', 'manifest.json']) {
    const path = join(dataDir, name)
    if (!exists(path)) continue
    try {
      return { file: name, value: JSON.parse(await readFile(path, 'utf8')) }
    } catch {
      return { file: name, value: null, corrupt: true }
    }
  }
  return { file: null, value: null }
}

async function dryRun(dataDir) {
  const layout = await readLayout(dataDir)
  const ops = await buildPlan(dataDir)
  console.log(`store      : ${dataDir}`)
  console.log(
    `layout     : ${layout.file ?? '(缺失)'} layoutVersion=${layout.value?.layoutVersion ?? '?'}${layout.corrupt ? '（损坏）' : ''}`,
  )
  console.log('')
  if (ops.length === 0) {
    console.log('没有可迁移的 v1 文件（已是 v2 布局，或有别的目录结构）。')
  }
  for (const op of ops) {
    const state = exists(op.to) ? 'skip（目标已存在）' : 'copy'
    console.log(`  [${op.kind}] ${short(dataDir, op.from)} → ${short(dataDir, op.to)}   ${state}`)
  }
  console.log('')
  console.log(`合计 ${ops.length} 项；本命令是 dry-run，未写任何文件（v1 永远原地保留）。`)
  console.log('确认后执行： node scripts/migrate-layout-v1-v2.mjs --apply')
}

const short = (root, path) => path.replace(root, '.').replace(/\\/g, '/')

async function apply(dataDir) {
  const layout = await readLayout(dataDir)
  if (layout.value !== null && layout.value.layoutVersion === 2) {
    console.log('layoutVersion 已是 2：只做幂等补齐（新目标会复制，已存在的跳过）。')
  }
  const ops = await buildPlan(dataDir)
  const manifest = {
    at: nowIso(),
    dataDir,
    from: { file: layout.file, layoutVersion: layout.value?.layoutVersion ?? null },
    created: [],
    skipped: [],
    layoutBackup: null,
  }
  for (const op of ops) {
    if (exists(op.to)) {
      manifest.skipped.push({ kind: op.kind, to: op.to })
      continue
    }
    await mkdir(dirname(op.to), { recursive: true })
    await copyFile(op.from, op.to)
    manifest.created.push({ kind: op.kind, to: op.to })
    console.log(`  copied ${short(dataDir, op.from)} → ${short(dataDir, op.to)}`)
  }

  // layout.json：先备份旧文件（若有），再写 v2。
  const layoutPath = join(dataDir, 'layout.json')
  const backups = join(dataDir, 'backups')
  await mkdir(backups, { recursive: true })
  if (exists(layoutPath)) {
    const backup = join(backups, `layout-${stamp()}.json`)
    await copyFile(layoutPath, backup)
    manifest.layoutBackup = backup
  }
  const nextLayout = {
    schemaVersion: 2,
    layoutVersion: 2,
    producer: 'team-console/migrate-layout-v1-v2',
    createdAt: layout.value?.createdAt ?? nowIso(),
    updatedAt: nowIso(),
    lastWriter: 'host',
    migrations: [
      ...(Array.isArray(layout.value?.migrations) ? layout.value.migrations : []),
      {
        id: 'layout-1-to-2',
        at: nowIso(),
        created: manifest.created.length,
        skipped: manifest.skipped.length,
        manifest: null,
      },
    ],
    incidents: Array.isArray(layout.value?.incidents) ? layout.value.incidents : [],
  }
  const manifestPath = join(backups, `migrate-${stamp()}-manifest.json`)
  nextLayout.migrations[nextLayout.migrations.length - 1].manifest = manifestPath
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  await writeFile(layoutPath, `${JSON.stringify(nextLayout, null, 2)}\n`, 'utf8')

  console.log('')
  console.log(`已复制 ${manifest.created.length} 项，跳过 ${manifest.skipped.length} 项（幂等）。`)
  console.log(`layout.json → layoutVersion 2（旧文件备份：${manifest.layoutBackup ?? '无'}）`)
  console.log(`清单：${manifestPath}`)
  console.log('回滚： node scripts/migrate-layout-v1-v2.mjs --rollback ' + manifestPath)
}

async function rollback(manifestPath) {
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  let removed = 0
  for (const item of manifest.created ?? []) {
    if (!exists(item.to)) continue
    // 只删本次新建的 v2 文件；空出来的目录顺手清掉（失败不影响）。
    await rm(item.to, { force: true })
    removed += 1
    try {
      await rm(dirname(item.to), { recursive: false })
    } catch {
      /* 目录非空：保留 */
    }
  }
  if (manifest.layoutBackup && exists(manifest.layoutBackup)) {
    await copyFile(manifest.layoutBackup, join(manifest.dataDir, 'layout.json'))
    console.log(`layout.json 已恢复自 ${manifest.layoutBackup}`)
  } else {
    console.log('没有 layout 备份：保持现有 layout.json（v2 为空布局也能启动）。')
  }
  console.log(`回滚完成：删除 ${removed} 个 v2 文件；v1 文件从未被改过。`)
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
  if (options.rollback) {
    await rollback(resolve(options.rollback))
    return
  }
  const dataDir = resolve(options.dataDir ?? join(dshHome(), 'data', 'team-console'))
  if (!exists(dataDir)) throw new Error(`store 不存在：${dataDir}`)
  if (options.apply) await apply(dataDir)
  else await dryRun(dataDir)
}

main().catch((error) => {
  console.error(`迁移失败：${error?.message ?? error}`)
  process.exit(1)
})
