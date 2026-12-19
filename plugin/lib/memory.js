/**
 * S4-G12：记忆治理（t133）——`memory.list / delete / export`。
 *
 * 三种 scope：
 *   - `team`    → `teams/<teamId>/learnings.jsonl`
 *   - `member`  → `members/<memberId>/<projectKey>/memory.jsonl`（也兼容 `members/<memberId>/learnings.jsonl`）
 *   - `project` → `projects/<projectKey>/learnings.jsonl`（不存在则空）
 *
 * 安全边界：
 *   - **只动上面这些 jsonl**，绝不删团队/角色/运行；
 *   - 删除只删指定行：写前把原文件复制成 `<file>.bak`，重写用原子写；
 *   - 删除记录写入 `$TC/memory-audit.jsonl`（append-only）：`{at, action:'memory.delete', scope, id, file, line, preview}`，
 *     「记忆可删，但审计保留删除记录」。
 *
 * id 设计：`mem_<base64url(relPath)|line>_<contentSha8>`，删除时重新计算并校验，防止删错行。
 */
import { dirname, join, relative } from 'node:path'
import { copyFile, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { TcError } from './errors.js'
import { readRawLines, appendJsonl } from './jsonl.js'
import { atomicWriteText, ensureDir, readJsonFile } from './fsx.js'

export const MEMORY_SCOPES = ['project', 'member', 'team']
const nowIso = () => new Date().toISOString()
const sha8 = (text) => createHash('sha256').update(text).digest('hex').slice(0, 8)
const b64 = (text) => Buffer.from(text, 'utf8').toString('base64url')

/** 解析 id → { relPath, line, hash }；非法返回 null。 */
export function parseMemoryId(id) {
  const match = /^mem_(.+)__([0-9a-f]{8})$/.exec(String(id ?? ''))
  if (match === null) return null
  const decoded = Buffer.from(match[1], 'base64url').toString('utf8')
  const sep = decoded.lastIndexOf('|')
  if (sep < 1) return null
  const line = Number(decoded.slice(sep + 1))
  if (!Number.isInteger(line) || line < 0) return null
  return { relPath: decoded.slice(0, sep), line, hash: match[2] }
}

const makeMemoryId = (relPath, line, text) => `mem_${b64(`${relPath}|${line}`)}__${sha8(text)}`

/** 入口校验 + 目标文件列表。 */
async function targetsFor(dataDir, scope, input = {}) {
  if (!MEMORY_SCOPES.includes(scope)) {
    throw new TcError('tc/validation', `scope 必须是 ${MEMORY_SCOPES.join('|')}`, { field: 'scope' })
  }
  if (scope === 'team') {
    if (typeof input.teamId !== 'string' || input.teamId === '') {
      throw new TcError('tc/validation', 'scope=team 需要 teamId', { field: 'teamId' })
    }
    return [join(dataDir, 'teams', input.teamId, 'learnings.jsonl')]
  }
  if (scope === 'member') {
    if (typeof input.memberId !== 'string' || input.memberId === '') {
      throw new TcError('tc/validation', 'scope=member 需要 memberId', { field: 'memberId' })
    }
    const base = join(dataDir, 'members', input.memberId)
    const legacy = join(base, 'learnings.jsonl')
    if (typeof input.projectKey === 'string' && input.projectKey !== '') {
      return [join(base, input.projectKey, 'memory.jsonl'), legacy]
    }
    const shards = await readdir(base, { withFileTypes: true }).catch(() => [])
    const files = shards
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(base, entry.name, 'memory.jsonl'))
    return [...files, legacy]
  }
  // project
  if (typeof input.projectKey !== 'string' || input.projectKey === '') {
    throw new TcError('tc/validation', 'scope=project 需要 projectKey', { field: 'projectKey' })
  }
  return [join(dataDir, 'projects', input.projectKey, 'learnings.jsonl')]
}

function toItem(dataDir, file, line, text) {
  let entry = null
  try {
    entry = JSON.parse(text)
  } catch {
    entry = null
  }
  const relPath = relative(dataDir, file).replace(/\\/g, '/')
  const preview = typeof entry?.text === 'string' ? entry.text : typeof entry?.summary === 'string' ? entry.summary : text
  return {
    id: makeMemoryId(relPath, line, text),
    at: entry?.at ?? null,
    kind: entry?.kind ?? entry?.type ?? 'note',
    text: preview,
    source: relPath,
    line,
    projectKey: entry?.projectKey ?? null,
    memberId: entry?.memberId ?? null,
  }
}

/** 列出记忆（跨目标文件合并，按 at 倒序）。 */
export async function listMemory(dataDir, { scope, projectKey = null, teamId = null, memberId = null, limit = 100 } = {}) {
  const files = await targetsFor(dataDir, scope, { projectKey, teamId, memberId })
  const max = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 1000) : 100
  const items = []
  for (const file of files) {
    const { lines } = await readRawLines(file).catch(() => ({ lines: [] }))
    lines.forEach((text, line) => {
      if (String(text).trim() === '') return
      items.push(toItem(dataDir, file, line, text))
    })
  }
  items.sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))
  return { scope, total: items.length, truncated: items.length > max, items: items.slice(0, max) }
}

/** 删除指定行（先备份 `.bak`，再原子重写；记录 memory-audit）。 */
export async function deleteMemory(dataDir, { scope, id } = {}) {
  const parsed = parseMemoryId(id)
  if (parsed === null) throw new TcError('tc/validation', 'id 非法', { field: 'id' })
  if (!MEMORY_SCOPES.includes(scope)) {
    throw new TcError('tc/validation', `scope 必须是 ${MEMORY_SCOPES.join('|')}`, { field: 'scope' })
  }
  const file = join(dataDir, ...parsed.relPath.split('/'))
  // 只允许删这三类路径下的 jsonl（防越权）
  const allowed = /^(teams\/[^/]+\/learnings\.jsonl|members\/[^/]+\/([^/]+\/memory\.jsonl|learnings\.jsonl)|projects\/[^/]+\/learnings\.jsonl)$/
  if (!allowed.test(parsed.relPath)) {
    throw new TcError('tc/validation', '只允许删除记忆文件（team/member/project 的 jsonl）', { relPath: parsed.relPath })
  }
  const { lines } = await readRawLines(file).catch(() => ({ lines: [] }))
  if (parsed.line >= lines.length) throw new TcError('tc/not-found', `记忆条目 ${id} 不存在（行号越界）`, { id })
  const target = lines[parsed.line]
  if (String(target).trim() === '' || sha8(target) !== parsed.hash) {
    throw new TcError('tc/not-found', `记忆条目 ${id} 不存在（内容已变化）`, { id })
  }
  await copyFile(file, `${file}.bak`)
  const kept = lines.filter((_, index) => index !== parsed.line)
  await ensureDir(dirname(file))
  await atomicWriteText(file, kept.length === 0 ? '' : `${kept.join('\n')}\n`)
  await appendJsonl(join(dataDir, 'memory-audit.jsonl'), {
    at: nowIso(),
    action: 'memory.delete',
    scope,
    id,
    file: parsed.relPath,
    line: parsed.line,
    preview: String(target).slice(0, 200),
  })
  return { deleted: true, id, file: parsed.relPath, line: parsed.line, backup: `${parsed.relPath}.bak`, remaining: kept.length }
}

/** 导出 Markdown。 */
export async function exportMemory(dataDir, { scope, projectKey = null, teamId = null, memberId = null, limit = 1000 } = {}) {
  const { items, total } = await listMemory(dataDir, { scope, projectKey, teamId, memberId, limit })
  const title = `# 记忆导出（${scope}${teamId ? ` · ${teamId}` : ''}${memberId ? ` · ${memberId}` : ''}${projectKey ? ` · ${projectKey}` : ''}）`
  const lines = [title, '', `- 条目数：${total}`, `- 导出时间：${nowIso()}`, '']
  for (const item of items) {
    lines.push(`## ${item.at ?? '(无时间)'} · ${item.kind}`)
    lines.push('')
    lines.push(String(item.text ?? ''))
    lines.push('')
    lines.push(`> 来源：\`${item.source}\` 第 ${item.line + 1} 行 · id \`${item.id}\``)
    lines.push('')
  }
  return { scope, filename: `team-console-memory-${scope}-${nowIso().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}.md`, contentType: 'text/markdown', total, content: lines.join('\n') }
}

/** 删除审计（只读，供 UI/qa 核对）。 */
export async function readMemoryAudit(dataDir, { limit = 50 } = {}) {
  const { lines } = await readRawLines(join(dataDir, 'memory-audit.jsonl')).catch(() => ({ lines: [] }))
  const items = lines
    .filter((line) => String(line).trim() !== '')
    .map((line) => {
      try {
        return JSON.parse(line)
      } catch {
        return null
      }
    })
    .filter(Boolean)
  return { total: items.length, items: items.slice(-limit) }
}
