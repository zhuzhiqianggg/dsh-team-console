#!/usr/bin/env node
/**
 * t171：向 `$TC/usage.jsonl` 追加**样本**用量（供 qa 验证「配单价后成本 > 0」）。
 *
 * 用法：
 *   node scripts/seed-usage.mjs --data-dir <TC> [--team-id t_xxx] [--run-id r_xxx] [--member-id m_xxx] \
 *        [--model deepseek-v4.1-flash-1017] [--count 2]
 *   node scripts/seed-usage.mjs --data-dir <TC> --cleanup
 *
 * 注意：样本 entry 的 `source` 标记为 `'sample'`；**usage 聚合会把它算进去**（这正是验证成本用的），
 * 但可用 `--cleanup` 一键剔除，不会污染真实 run 账本。
 */
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'

function argOf(name, fallback = null) {
  const index = process.argv.indexOf(name)
  return index >= 0 && process.argv[index + 1] !== undefined ? process.argv[index + 1] : fallback
}

const dataDir = argOf('--data-dir', join(process.env.DSH_HOME ?? process.cwd(), 'data', 'team-console'))
const file = join(dataDir, 'usage.jsonl')
const cleanup = process.argv.includes('--cleanup')
const nowIso = () => new Date().toISOString()

async function readLines() {
  const text = await readFile(file, 'utf8').catch(() => '')
  return text.split('\n').map((line) => line.trim()).filter(Boolean)
}

async function writeAtomic(lines) {
  await mkdir(dataDir, { recursive: true })
  const tmp = `${file}.${randomBytes(3).toString('hex')}.tmp`
  await writeFile(tmp, lines.length === 0 ? '' : `${lines.join('\n')}\n`, 'utf8')
  await rename(tmp, file)
}

if (cleanup) {
  const lines = await readLines()
  const kept = lines.filter((line) => {
    try {
      return JSON.parse(line).source !== 'sample'
    } catch {
      return true
    }
  })
  await writeAtomic(kept)
  console.log(JSON.stringify({ cleaned: lines.length - kept.length, remaining: kept.length, dataDir }))
} else {
  const teamId = argOf('--team-id', null)
  const runId = argOf('--run-id', null)
  const memberId = argOf('--member-id', null)
  const model = argOf('--model', 'deepseek-v4.1-flash-1017')
  const provider = argOf('--provider', 'skyze')
  const count = Math.max(1, Math.min(5, Number(argOf('--count', '2')) || 2))
  const lines = await readLines()
  const seeded = []
  for (let index = 0; index < count; index += 1) {
    const entry = {
      at: nowIso(),
      runId: runId ?? `r_sample_${randomBytes(3).toString('hex')}`,
      teamId,
      memberId,
      projectKey: argOf('--project-key', null),
      provider,
      model,
      tokens: { input: 1_000_000, output: 1_000_000, cacheRead: 0, cacheWrite: 0 },
      costCny: null,
      source: 'sample',
    }
    lines.push(JSON.stringify(entry))
    seeded.push({ runId: entry.runId, model, tokens: entry.tokens, at: entry.at })
  }
  await writeAtomic(lines)
  console.log(JSON.stringify({ seeded: seeded.length, model, teamId, dataDir, entries: seeded }))
}