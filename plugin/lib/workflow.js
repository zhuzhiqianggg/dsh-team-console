/**
 * t182：WORKFLOW 契约（项目级 `WORKFLOW.md`，YAML frontmatter + 正文）。
 *
 * 结构（frontmatter，缩进 2 空格）：
 *   tracker:
 *     kind: local|github
 *   workspace:
 *     root: <相对/绝对路径，必须在项目 rootPath 内>
 *   hooks:
 *     after_create: <shell 命令，可选>
 *   agent:
 *     maxConcurrentAgents: 1..8
 *     maxTurns: 1..200
 *   codex / permissions: 可选自由字段
 * 正文 = 项目 prompt（原样保存）。
 *
 * 未知字段一律拒绝（避免静默拼写错误）；`workspace.root` 用 realpath 校验必须在项目根内。
 */
import { join } from 'node:path'
import { readFile, stat, realpath, mkdir } from 'node:fs/promises'
import { writeFile, rename } from 'node:fs/promises'
import { TcError } from './errors.js'

const KNOWN_TOP = new Set(['tracker', 'workspace', 'hooks', 'agent', 'codex', 'permissions'])

export function workflowFile(dataDir, projectKey) {
  return join(dataDir, 'projects', String(projectKey), 'WORKFLOW.md')
}

/** 极简 YAML frontmatter 解析（支持 2 空格嵌套一层 + 标量）。 */
export function parseWorkflow(text) {
  const source = String(text ?? '')
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
  if (match === null) return { ok: false, reason: '缺少 frontmatter（--- … ---）' }
  const lines = match[1].split(/\r?\n/)
  const data = {}
  let current = null
  for (const raw of lines) {
    if (raw.trim() === '' || raw.trim().startsWith('#')) continue
    const indent = raw.match(/^\s*/)[0].length
    const line = raw.trim()
    const colon = line.indexOf(':')
    if (colon <= 0) return { ok: false, reason: `无法解析：${line}` }
    const key = line.slice(0, colon).trim()
    const value = line.slice(colon + 1).trim()
    if (indent === 0) {
      if (value === '') {
        data[key] = {}
        current = key
      } else {
        data[key] = value
        current = null
      }
      continue
    }
    if (current === null || typeof data[current] !== 'object') return { ok: false, reason: `缩进错误：${line}` }
    data[current][key] = value
  }
  return { ok: true, data, body: match[2] ?? '' }
}

function toNumber(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

/** 校验并归一 WORKFLOW；`projectRoot`（可选）用于 workspace.root 越界检查。 */
export async function normalizeWorkflow(data, { projectRoot = null, teamLimit = 8 } = {}) {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new TcError('tc/validation', 'WORKFLOW frontmatter 必须是对象')
  for (const key of Object.keys(data)) if (!KNOWN_TOP.has(key)) throw new TcError('tc/validation', `WORKFLOW 未知字段：${key}`, { field: key })
  const tracker = data.tracker ?? {}
  if (tracker.kind !== undefined && !['local', 'github'].includes(String(tracker.kind))) {
    throw new TcError('tc/validation', 'tracker.kind 必须是 local|github', { field: 'tracker.kind' })
  }
  const agent = data.agent ?? {}
  const maxTurns = toNumber(agent.maxTurns, 20)
  if (!Number.isInteger(maxTurns) || maxTurns < 1 || maxTurns > 200) throw new TcError('tc/validation', 'agent.maxTurns 必须是 1–200', { field: 'agent.maxTurns' })
  const maxConcurrentAgents = Math.min(8, Math.max(1, Math.floor(toNumber(agent.maxConcurrentAgents, Math.min(8, teamLimit)))))
  const workspace = data.workspace ?? {}
  let root = workspace.root === undefined || workspace.root === '' ? null : String(workspace.root)
  if (root !== null && projectRoot !== null) {
    const rootPath = await realpath(projectRoot).catch(() => null)
    const absolute = root.startsWith('/') || /^[A-Za-z]:[\\\\/]/.test(root)
    const candidate = await realpath(absolute ? root : join(projectRoot, root)).catch(() => null)
    if (rootPath === null || candidate === null) throw new TcError('tc/validation', `workspace.root 不存在：${root}`, { field: 'workspace.root' })
    if (candidate !== rootPath && !candidate.startsWith(`${rootPath}\\`) && !candidate.startsWith(`${rootPath}/`)) {
      throw new TcError('tc/validation', 'workspace.root 必须位于项目 rootPath 内', { field: 'workspace.root' })
    }
    root = candidate
  }
  return {
    tracker: { kind: tracker.kind === 'github' ? 'github' : 'local' },
    workspace: { root },
    hooks: { after_create: data.hooks?.after_create === undefined ? null : String(data.hooks.after_create) },
    agent: { maxConcurrentAgents, maxTurns },
    codex: data.codex ?? null,
    permissions: data.permissions ?? null,
  }
}

/** 默认 WORKFLOW（projects.create 未提供时生成）。 */
export function defaultWorkflow(teamLimit = 8) {
  return {
    tracker: { kind: 'local' },
    workspace: { root: null },
    hooks: { after_create: null },
    agent: { maxConcurrentAgents: Math.min(8, teamLimit), maxTurns: 20 },
    codex: null,
    permissions: null,
  }
}

export function formatWorkflow(workflow, body = '') {
  return [
    '---',
    'tracker:',
    `  kind: ${workflow.tracker.kind}`,
    'workspace:',
    `  root: ${workflow.workspace.root ?? ''}`,
    'hooks:',
    `  after_create: ${workflow.hooks.after_create ?? ''}`,
    'agent:',
    `  maxConcurrentAgents: ${workflow.agent.maxConcurrentAgents}`,
    `  maxTurns: ${workflow.agent.maxTurns}`,
    '---',
    '',
    body,
  ].join('\n')
}

/** 读 WORKFLOW（不存在 → null）。 */
export async function readWorkflow(dataDir, projectKey) {
  const result = await readFile(workflowFile(dataDir, projectKey), 'utf8').catch(() => null)
  if (result === null) return null
  const parsed = parseWorkflow(result)
  if (!parsed.ok) throw new TcError('tc/validation', `WORKFLOW 解析失败：${parsed.reason}`, { projectKey })
  const normalized = await normalizeWorkflow(parsed.data, { projectRoot: null })
  return { ...normalized, body: parsed.body, raw: result }
}

/** 写 WORKFLOW（校验 + 原子写）。 */
export async function writeWorkflow(dataDir, projectKey, input = {}) {
  // 未知顶层字段拒绝（拼写错误不静默）
  const allowed = new Set([...KNOWN_TOP, 'projectKey', 'body', 'projectRoot', 'teamLimit'])
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw new TcError('tc/validation', `WORKFLOW 未知字段：${key}`, { field: key })
  }
  const projectRoot = input.projectRoot ?? null
  const normalized = await normalizeWorkflow(
    { tracker: input.tracker, workspace: input.workspace, hooks: input.hooks, agent: input.agent, ...(input.codex === undefined ? {} : { codex: input.codex }), ...(input.permissions === undefined ? {} : { permissions: input.permissions }) },
    { projectRoot, teamLimit: input.teamLimit ?? 8 },
  )
  const body = String(input.body ?? '')
  const text = formatWorkflow(normalized, body)
  await mkdir(join(dataDir, 'projects', String(projectKey)), { recursive: true })
  const target = workflowFile(dataDir, projectKey)
  const tmp = `${target}.tmp`
  await writeFile(tmp, text, 'utf8')
  await rename(tmp, target)
  return { ...normalized, body, path: workflowFile(dataDir, projectKey) }
}
