#!/usr/bin/env node
/**
 * t169：造一条「0 事件」run 样本，供 qa 验证「无事件回放」分支。
 *
 * 用法：
 *   node scripts/make-empty-run.mjs [--data-dir <path>] [--project-key ws1_xxxx] [--cleanup <runId>]
 *
 * 行为：
 *   - 在 `<dataDir>/runs/<projectKey>/<runId>/` 写 run.json（state:'stopped'）+ 空 events.jsonl / messages.jsonl；
 *   - 打印 `{runId, projectKey, dataDir}`；
 *   - `--cleanup <runId>` 删除该 run 目录（需同时给 projectKey 或自动扫）。
 */
import { mkdir, writeFile, rm, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'

function argOf(name, fallback = null) {
  const index = process.argv.indexOf(name)
  return index >= 0 && process.argv[index + 1] !== undefined ? process.argv[index + 1] : fallback
}

const dataDir = argOf('--data-dir', join(process.env.DSH_HOME ?? process.cwd(), 'data', 'team-console'))
const projectKey = argOf('--project-key', 'ws1_000000000000')
const teamId = argOf('--team-id', null)
const cleanup = argOf('--cleanup', null)
const nowIso = () => new Date().toISOString()

if (cleanup !== null) {
  const projects = await readdir(join(dataDir, 'runs')).catch(() => [])
  let removed = false
  for (const project of projects) {
    const dir = join(dataDir, 'runs', project, cleanup)
    const exists = await stat(dir).then(() => true).catch(() => false)
    if (!exists) continue
    await rm(dir, { recursive: true, force: true })
    removed = true
    console.log(JSON.stringify({ removed: true, runId: cleanup, projectKey: project, dataDir }))
  }
  if (!removed) {
    console.log(JSON.stringify({ removed: false, runId: cleanup, reason: 'run 不存在', dataDir }))
    process.exitCode = 2
  }
} else {
  const runId = `r_empty_${randomBytes(4).toString('hex')}`
  const at = nowIso()
  const run = {
    schemaVersion: 1,
    id: runId,
    teamId,
    teamDisplayName: '（空样本）',
    projectKey,
    state: 'stopped',
    includeGoal: false,
    writeMode: 'queue',
    revision: 1,
    createdAt: at,
    updatedAt: at,
    approvedAt: null,
    stoppedAt: at,
    parentSessionId: null,
    error: null,
    members: [],
    tasks: [],
    metrics: null,
  }
  const dir = join(dataDir, 'runs', projectKey, runId)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'run.json'), JSON.stringify(run, null, 2), 'utf8')
  await writeFile(join(dir, 'events.jsonl'), '', 'utf8')
  await writeFile(join(dir, 'messages.jsonl'), '', 'utf8')
  console.log(JSON.stringify({ runId, projectKey, teamId, dataDir, state: run.state, events: 0, messages: 0 }))
}