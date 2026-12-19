/**
 * G10 CSV 导出（t115）：`data.exportCsv({kind, projectKey?})` → `{filename, contentType:'text/csv', content}`。
 *
 * 约定：
 *   - 表头固定（见下表），数字不带千分位，时间一律 ISO（缺失留空）；
 *   - 空数据也返回表头（Excel 打开不报错）；
 *   - 字段按 RFC4180 转义（含逗号/引号/换行 → 双引号包裹 + 引号转义）；UTF-8 BOM 便于 Excel 识别中文。
 */
import { join } from 'node:path'
import { readdir } from 'node:fs/promises'
import { readJsonFile } from './fsx.js'
import { readRawLines, parseLines } from './jsonl.js'
import { TcError } from './errors.js'

const BOM = '\ufeff'

export const CSV_HEADERS = {
  teams: ['id', 'displayName', 'archived', 'memberCount', 'revision', 'createdAt', 'updatedAt', 'description'],
  members: ['teamId', 'teamDisplayName', 'memberId', 'displayName', 'roleId', 'roleName', 'enabled', 'modelProvider', 'model', 'modelSource', 'writeScopes'],
  runs: ['projectKey', 'runId', 'teamId', 'teamDisplayName', 'state', 'revision', 'createdAt', 'approvedAt', 'pausedAt', 'resumedAt', 'stoppedAt'],
  audit: ['teamId', 'at', 'actor', 'action', 'summary', 'auditId'],
}

/** RFC4180 转义。 */
export function csvCell(value) {
  if (value === null || value === undefined) return ''
  const text = typeof value === 'string' ? value : String(value)
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`
  return text
}

/** 组装 CSV（含 BOM）。 */
export function toCsv(headers, rows) {
  const lines = [headers.map(csvCell).join(',')]
  for (const row of rows) lines.push(headers.map((key) => csvCell(row[key])).join(','))
  return `${BOM}${lines.join('\r\n')}\r\n`
}

/** 读所有团队（含 members）——CSV/context 共用。 */
export async function readAllTeams(dataDir) {
  const { readdir } = await import('node:fs/promises')
  const entries = await readdir(join(dataDir, 'teams'), { withFileTypes: true }).catch(() => [])
  const teams = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const result = await readJsonFile(join(dataDir, 'teams', entry.name, 'team.json'))
    if (result.ok && result.value !== null && typeof result.value === 'object') teams.push(result.value)
  }
  return teams
}

/** 读所有 run 位置（不解析业务，只读 run.json）。 */
export async function readAllRuns(dataDir, projectKey = null) {
  const { readdir } = await import('node:fs/promises')
  const projects = projectKey !== null && projectKey !== ''
    ? [projectKey]
    : (await readdir(join(dataDir, 'runs'), { withFileTypes: true }).catch(() => []))
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
  const runs = []
  for (const key of projects) {
    const entries = await readdir(join(dataDir, 'runs', key), { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const result = await readJsonFile(join(dataDir, 'runs', key, entry.name, 'run.json'))
      if (result.ok && result.value !== null && typeof result.value === 'object') {
        runs.push({ projectKey: key, run: result.value })
      }
    }
  }
  return runs
}

async function readAuditRows(dataDir) {
  const teams = await readAllTeams(dataDir)
  const rows = []
  for (const team of teams) {
    for (const file of ['audit.jsonl', 'audit.1.jsonl']) {
      const path = join(dataDir, 'teams', team.id, file)
      const result = await readRawLines(path).catch(() => ({ lines: [] }))
      for (const entry of parseLines(result.lines ?? []).values) {
        rows.push({
          teamId: team.id,
          at: entry.at ?? '',
          actor: entry.actor ?? '',
          action: entry.action ?? '',
          summary: entry.summary ?? '',
          auditId: entry.id ?? '',
        })
      }
    }
  }
  return rows
}

/**
 * 导出 CSV。
 * @param {string} dataDir
 * @param {{kind: string, projectKey?: string|null}} input
 */
export async function exportCsv(dataDir, { kind, projectKey = null } = {}) {
  const headers = CSV_HEADERS[kind]
  if (headers === undefined) {
    throw new TcError('tc/validation', `kind 必须是 ${Object.keys(CSV_HEADERS).join('|')}`, { kind })
  }
  let rows = []
  if (kind === 'teams') {
    const teams = await readAllTeams(dataDir)
    rows = teams
      .sort((a, b) => String(a.id).localeCompare(String(b.id)))
      .map((team) => ({
        id: team.id,
        displayName: team.displayName,
        archived: team.archived === true,
        memberCount: Array.isArray(team.members) ? team.members.length : 0,
        revision: team.revision ?? '',
        createdAt: team.createdAt ?? '',
        updatedAt: team.updatedAt ?? '',
        description: team.description ?? '',
      }))
  } else if (kind === 'members') {
    const teams = await readAllTeams(dataDir)
    for (const team of teams.sort((a, b) => String(a.id).localeCompare(String(b.id)))) {
      const roleTools = new Map()
      for (const member of Array.isArray(team.members) ? team.members : []) {
        const overrides = member.overrides !== null && typeof member.overrides === 'object' ? member.overrides : {}
        const model = overrides.model ?? {}
        rows.push({
          teamId: team.id,
          teamDisplayName: team.displayName,
          memberId: member.id,
          displayName: member.displayName,
          roleId: member.roleId ?? '',
          roleName: member.roleName ?? '',
          enabled: member.enabled !== false,
          modelProvider: model.provider ?? '',
          model: model.model ?? '',
          modelSource: overrides.model ? 'member' : 'role',
          writeScopes: Array.isArray(member.ext?.writeScopes) ? member.ext.writeScopes.join(' | ') : Array.isArray(overrides.writeScopes) ? overrides.writeScopes.join(' | ') : '',
        })
      }
    }
  } else if (kind === 'runs') {
    const runs = await readAllRuns(dataDir, projectKey)
    rows = runs
      .sort((a, b) => String(b.run.id).localeCompare(String(a.run.id)))
      .map(({ projectKey: key, run }) => ({
        projectKey: key,
        runId: run.id,
        teamId: run.teamId ?? '',
        teamDisplayName: run.teamDisplayName ?? '',
        state: run.state ?? '',
        revision: run.revision ?? '',
        createdAt: run.createdAt ?? '',
        approvedAt: run.approvedAt ?? '',
        pausedAt: run.pausedAt ?? '',
        resumedAt: run.resumedAt ?? '',
        stoppedAt: run.stoppedAt ?? '',
      }))
  } else {
    rows = await readAuditRows(dataDir)
  }

  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
  const scope = kind === 'runs' && projectKey ? `-${projectKey}` : ''
  return {
    filename: `team-console-${kind}${scope}-${stamp}.csv`,
    contentType: 'text/csv',
    rowCount: rows.length,
    content: toCsv(headers, rows),
  }
}
