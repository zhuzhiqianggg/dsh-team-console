#!/usr/bin/env node
/**
 * repair-deleted-run.mjs —— 删除墓碑上线后的**一次性现场修复**工具（只处理 team-console 自己的数据目录）。
 *
 * 修复目标（INC-20261219-1723）：`runs.stop → runs.delete` 之后，活跃会话继续回写把 run 目录复活，
 * 于是出现 index.json(空) / run.json(running) / project.json(staged) 三方不一致。
 *
 * 本工具做的事（每个项目一行，可重复执行，幂等）：
 *   1) 若 `runs/<k>/<runId>/` 还在 → 走 `deleteRunDir()` 正规归档（顺带写墓碑、摘索引）；
 *   2) 若目录已不在 → 按最新归档目录补写墓碑（老删除没有墓碑，补上才挡得住迟到写入）；
 *   3) 把 `projects/<k>/project.json` 的 runId/runState 纠正为 (null, 'deleted')。
 *
 * 用法：
 *   node scripts/repair-deleted-run.mjs --data-dir "<dataDir>" --project ws1_xxx [--run r_xxx]        # 干跑，只打印
 *   node scripts/repair-deleted-run.mjs --data-dir "<dataDir>" --project ws1_xxx --apply              # 真改
 */
import { readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  deleteRunDir,
  readTombstone,
  updateProjectRunState,
  writeTombstone,
  runsIndexPath,
} from '../lib/project.js'

const argv = process.argv.slice(2)
const arg = (name, fallback = null) => {
  const at = argv.indexOf(`--${name}`)
  return at >= 0 && argv[at + 1] && !argv[at + 1].startsWith('--') ? argv[at + 1] : fallback
}
const apply = argv.includes('--apply')
const dataDir = arg('data-dir', join(homedir(), '.dsh', 'data', 'team-console'))
const projectKey = arg('project')
const onlyRun = arg('run')

if (!projectKey) {
  console.error('用法：node scripts/repair-deleted-run.mjs --project ws1_xxx [--run r_xxx] [--apply] [--data-dir ...]')
  process.exit(2)
}

const exists = async (p) => {
  try {
    await stat(p)
    return true
  } catch {
    return false
  }
}

/** 列出该项目的归档目录（`<runId>-<yyyyMMddHHmmss>`），按时间戳倒序。 */
async function archivesOf(projectKey) {
  const dir = join(dataDir, 'runs', '_deleted', projectKey)
  if (!(await exists(dir))) return []
  const entries = await readdir(dir, { withFileTypes: true })
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .reverse()
}

/** 从归档目录名 `<runId>-<stamp>` 反解 runId（runId 自身含 `-`，所以取最后一段 14 位时间戳）。 */
function runIdOfArchive(name) {
  const at = name.lastIndexOf('-')
  return at > 0 ? name.slice(0, at) : name
}

async function repairOnce(runId) {
  const liveDir = join(dataDir, 'runs', projectKey, runId)
  const live = await exists(liveDir)
  const tomb = await readTombstone(dataDir, projectKey, runId)
  const archives = (await archivesOf(projectKey)).filter((name) => runIdOfArchive(name) === runId)
  const latest = archives[0] ?? null

  console.log(`\n── ${projectKey} / ${runId}`)
  console.log(`   现役目录: ${live ? '存在（僵尸，需再归档）' : '不存在'}`)
  console.log(`   墓碑:     ${tomb.ok ? `有（archivedTo=${tomb.value?.archivedTo ?? 'null'}）` : '无'}`)
  console.log(`   已有归档: ${archives.length ? archives.join(', ') : '无'}`)

  if (!apply) {
    console.log('   干跑：加 --apply 才落盘')
    return
  }

  if (live) {
    const result = await deleteRunDir(dataDir, projectKey, runId)
    console.log(`   → 重新归档: ${result.archivedTo ?? '（目录已不在）'}`)
  } else if (!tomb.ok) {
    const archivedTo = latest ? join('runs', '_deleted', projectKey, latest) : null
    await writeTombstone(dataDir, projectKey, runId, { archivedTo })
    console.log(`   → 补写墓碑: archivedTo=${archivedTo ?? 'null'}`)
  } else {
    console.log('   → 墓碑已在，跳过')
  }

  const synced = await updateProjectRunState(dataDir, projectKey, { runId: null, runState: 'deleted' })
  console.log(`   → project.json: ${synced.ok ? `runId=null runState=deleted（revision=${synced.project?.revision}）` : `跳过（${synced.reason}）`}`)
}

async function main() {
  console.log(`dataDir = ${dataDir}`)
  console.log(`模式    = ${apply ? '真改（--apply）' : '干跑'}`)
  console.log(`索引    = ${runsIndexPath(dataDir, projectKey)}`)
  const runId = onlyRun ?? runIdOfArchive((await archivesOf(projectKey))[0] ?? '')
  if (!runId) {
    console.error('该目录下没有归档记录，且未用 --run 指定 runId')
    process.exit(2)
  }
  await repairOnce(runId)
}

main().catch((error) => {
  console.error('修复失败：', error?.message ?? error)
  process.exit(1)
})
