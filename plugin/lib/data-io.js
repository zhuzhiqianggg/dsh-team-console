/**
 * 数据面（t51）：导出 / 导入 / 清空示例团队。
 *
 * 设计约束（沿用既有 store）：
 *   - **不新增业务概念**：导出就是 teams + roles + projects 摘要；导入就是把这些写回 store。
 *   - **导入失败整体回滚**：先把所有目标文件的新内容算好 → 备份将被覆盖的旧字节 →
 *     逐个原子写（tmp+rename）→ 任一失败则恢复备份、删除本次新建文件，再抛出原始错误。
 *   - **镜像角色只读**：导入时跳过 `mirror.readOnly === true` 的角色（否则下次镜像同步就被覆盖，
 *     且违反「agent-roles 是唯一真源」）。
 *   - **示例标记**：清空只删 `team.ext.sample === true` 的团队（先归档再物理删）。
 */
import { join } from 'node:path'
import { TcError } from './errors.js'
import { atomicWriteJson, readJsonFile, ensureDir, removeIfExists } from './fsx.js'
import { sha256 } from './roles.js'
import { listRoles } from './roles-store.js'
import { crossProjectView } from './project.js'

export const DATA_SCHEMA_VERSION = 1
const TEAM_ID_RE = /^t_[0-9a-f]{8}$/
const ROLE_ID_RE = /^[a-z][a-z0-9-]{0,63}$/

const nowIso = () => new Date().toISOString()

/** 参与校验和的内容（顺序固定，保证同数据同 sha）。 */
export function checksumOf({ teams, roles }) {
  const canonical = JSON.stringify({
    teams: [...(teams ?? [])].sort((a, b) => String(a.id).localeCompare(String(b.id))),
    roles: [...(roles ?? [])].sort((a, b) => String(a.id).localeCompare(String(b.id))),
  })
  return sha256(canonical)
}

/** 读全部团队定义（含 members）。 */
async function readAllTeams(dataDir) {
  const { readdir } = await import('node:fs/promises')
  const dir = join(dataDir, 'teams')
  let names = []
  try {
    names = (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name)
  } catch {
    return []
  }
  const teams = []
  for (const id of names.sort()) {
    const result = await readJsonFile(join(dir, id, 'team.json'))
    if (result.ok && result.value) teams.push(result.value)
  }
  return teams
}

/** 读全部角色原文。 */
async function readAllRoles(dataDir) {
  const { roles } = await listRoles(dataDir)
  const full = []
  for (const summary of roles) {
    const result = await readJsonFile(join(dataDir, 'roles', `${summary.id}.json`))
    if (result.ok && result.value) full.push(result.value)
  }
  return full
}

/** 导出（只读）。 */
export async function exportData(store) {
  const teams = await readAllTeams(store.dataDir)
  const roles = await readAllRoles(store.dataDir)
  const projects = await crossProjectView(store.dataDir)
  const payload = {
    schemaVersion: DATA_SCHEMA_VERSION,
    layoutVersion: 2,
    producer: `team-console/${store.version ?? 'unknown'}`,
    exportedAt: nowIso(),
    sha256: checksumOf({ teams, roles }),
    counts: { teams: teams.length, roles: roles.length, projects: projects.totals.projects },
    teams,
    roles,
    projects,
  }
  return payload
}

/** 校验导入载荷（不写盘）。返回规范化后的 {teams, roles}。 */
export function validateImportPayload(payload, { verifyChecksum = true } = {}) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new TcError('tc/validation', '导入载荷必须是对象')
  }
  if (payload.schemaVersion !== DATA_SCHEMA_VERSION) {
    throw new TcError('tc/validation', `导入载荷版本不支持：${JSON.stringify(payload.schemaVersion)}（需要 ${DATA_SCHEMA_VERSION}）`)
  }
  if (!Array.isArray(payload.teams) || !Array.isArray(payload.roles)) {
    throw new TcError('tc/validation', '导入载荷缺少 teams/roles 数组')
  }
  if (verifyChecksum && typeof payload.sha256 === 'string' && payload.sha256 !== '') {
    const actual = checksumOf({ teams: payload.teams, roles: payload.roles })
    if (actual !== payload.sha256) {
      throw new TcError('tc/validation', `导入载荷校验和不匹配（期望 ${payload.sha256.slice(0, 12)}…，实际 ${actual.slice(0, 12)}…）`)
    }
  }
  const teams = []
  const seenTeams = new Set()
  for (const [index, raw] of payload.teams.entries()) {
    if (raw === null || typeof raw !== 'object') throw new TcError('tc/validation', `teams[${index}] 不是对象`)
    if (!TEAM_ID_RE.test(String(raw.id ?? ''))) throw new TcError('tc/validation', `teams[${index}].id 非法：${JSON.stringify(raw.id)}`)
    if (typeof raw.displayName !== 'string' || raw.displayName.trim() === '') {
      throw new TcError('tc/validation', `teams[${index}].displayName 必填`)
    }
    if (!Array.isArray(raw.members)) throw new TcError('tc/validation', `teams[${index}].members 必须是数组`)
    if (seenTeams.has(raw.id)) throw new TcError('tc/validation', `teams 里 id 重复：${raw.id}`)
    seenTeams.add(raw.id)
    teams.push(raw)
  }
  const roles = []
  const seenRoles = new Set()
  for (const [index, raw] of payload.roles.entries()) {
    if (raw === null || typeof raw !== 'object') throw new TcError('tc/validation', `roles[${index}] 不是对象`)
    if (!ROLE_ID_RE.test(String(raw.id ?? ''))) throw new TcError('tc/validation', `roles[${index}].id 非法：${JSON.stringify(raw.id)}`)
    if (typeof raw.displayName !== 'string' || raw.displayName.trim() === '') {
      throw new TcError('tc/validation', `roles[${index}].displayName 必填`)
    }
    if (typeof raw.prompt !== 'string' || raw.prompt.trim() === '') {
      throw new TcError('tc/validation', `roles[${index}].prompt 必填`)
    }
    if (seenRoles.has(raw.id)) throw new TcError('tc/validation', `roles 里 id 重复：${raw.id}`)
    seenRoles.add(raw.id)
    roles.push(raw)
  }
  return { teams, roles }
}

/**
 * 导入：`mode: 'merge'`（已存在 → 跳过）或 `'overwrite'`（已存在 → 覆盖，revision+1）。
 * 失败整体回滚（恢复被覆盖文件的旧字节 + 删除本次新建文件）。
 */
export async function importData(store, input = {}) {
  try {
    return await importDataInner(store, input)
  } catch (error) {
    if (error instanceof TcError) throw error
    throw new TcError('tc/import-failed', `导入失败：${error?.message ?? error}`, { code: error?.code ?? null })
  }
}

async function importDataInner(store, input = {}) {
  const mode = input.mode === 'overwrite' ? 'overwrite' : 'merge'
  const payload = input.payload
  const { teams, roles } = validateImportPayload(payload)
  const dataDir = store.dataDir

  /** 写计划：{ path, value, existed, label } */
  const plan = []
  const summary = { mode, teams: { added: 0, updated: 0, skipped: 0 }, roles: { added: 0, updated: 0, skipped: 0 }, skippedRoles: [] }

  for (const team of teams) {
    const path = join(dataDir, 'teams', team.id, 'team.json')
    const existing = await readJsonFile(path)
    if (existing.ok && mode === 'merge') {
      summary.teams.skipped += 1
      continue
    }
    const value = existing.ok
      ? {
          ...existing.value,
          ...team,
          createdAt: existing.value.createdAt ?? team.createdAt ?? nowIso(),
          updatedAt: nowIso(),
          revision: (Number.isInteger(existing.value.revision) ? existing.value.revision : 1) + 1,
        }
      : { ...team, createdAt: team.createdAt ?? nowIso(), updatedAt: nowIso(), revision: 1 }
    plan.push({ path, value, existed: existing.ok, label: `team ${team.id}` })
    if (existing.ok) summary.teams.updated += 1
    else summary.teams.added += 1
  }

  for (const role of roles) {
    const path = join(dataDir, 'roles', `${role.id}.json`)
    const existing = await readJsonFile(path)
    if (existing.ok && (existing.value?.mirror?.readOnly === true || existing.value?.legacy?.source === 'agent-roles')) {
      // 镜像角色：永远跳过（真源在 agent-roles/roles.json）
      summary.roles.skipped += 1
      summary.skippedRoles.push(role.id)
      continue
    }
    if (existing.ok && mode === 'merge') {
      summary.roles.skipped += 1
      continue
    }
    const value = existing.ok
      ? { ...existing.value, ...role, updatedAt: nowIso(), revision: (Number.isInteger(existing.value.revision) ? existing.value.revision : 1) + 1 }
      : { ...role, source: role.source ?? 'user', revision: 1, createdAt: role.createdAt ?? nowIso(), updatedAt: nowIso() }
    plan.push({ path, value, existed: existing.ok, label: `role ${role.id}` })
    if (existing.ok) summary.roles.updated += 1
    else summary.roles.added += 1
  }

  const backups = new Map()
  for (const item of plan) {
    if (!item.existed) continue
    const text = await readJsonFile(item.path)
    if (text.ok) backups.set(item.path, text.raw)
  }

  const written = []
  try {
    for (const item of plan) {
      await ensureDir(join(item.path, '..'))
      await atomicWriteJson(item.path, item.value)
      written.push(item)
    }
  } catch (error) {
    // 回滚：先恢复被覆盖的旧字节，再删除本次新建的文件。
    const rollbackErrors = []
    for (const item of written.reverse()) {
      try {
        if (item.existed) {
          const previous = backups.get(item.path)
          if (typeof previous === 'string') {
            const { atomicWriteText } = await import('./fsx.js')
            await atomicWriteText(item.path, previous)
          }
        } else {
          await removeIfExists(item.path)
          await removeIfExists(join(item.path, '..'))
        }
      } catch (rollbackError) {
        rollbackErrors.push(`${item.label}: ${rollbackError?.message ?? rollbackError}`)
      }
    }
    throw new TcError('tc/import-failed', `导入失败已回滚：${error?.message ?? error}`, {
      rollbackErrors,
      summary,
    })
  }

  try {
    await store.rebuildIndex()
  } catch {
    /* 索引重建失败不影响数据本身；下次 list() 会自愈 */
  }
  return { ...summary, written: written.map((item) => item.label), sha256: checksumOf({ teams, roles }) }
}

/** 清空示例团队（只认 `team.ext.sample === true`）。 */
export async function clearSample(store) {
  const teams = await readAllTeams(store.dataDir)
  const samples = teams.filter((team) => team?.ext?.sample === true)
  const removed = []
  for (const team of samples) {
    let current = team
    if (current.archived !== true) {
      const archived = await store.archive(team.id, { expectedRevision: current.revision, actor: 'ui' })
      current = archived.team
    }
    await store.remove(team.id, { expectedRevision: current.revision, actor: 'ui' })
    removed.push(team.id)
  }
  return { removed, count: removed.length }
}

/**
 * t88：数据面聚合计数（`data.stats`）。原型 `views-data.js` / `views-teams.js` 会调用。
 *
 * 口径：**不造假**，全部来自 store 实扫；`teams/archived/members/roles/projects` 与
 * `console.snapshot().counts` 同源（同一份 snapshot），`runs` 是 `runs/<projectKey>/<runId>/run.json` 的实计数，
 * `lastUpdatedAt` 取 index / layout / 各 team.json 的 `updatedAt` 最大值。
 *
 * @param {import('./store.js').TeamConsoleStore} store
 * @returns {Promise<{teams:number, archived:number, members:number, roles:number, runs:number, projects:number, lastUpdatedAt:string|null}>}
 */
export async function dataStats(store) {
  // 顺序要紧：store.list() 可能在索引与目录不一致时重建索引（例如手工放入的团队），
  // 先 list 再 snapshot，两个口径才一致（否则 stats.teams 会与 snapshot.counts.teams 差 1）。
  const { teams } = await store.list()
  const snapshot = await store.snapshot()
  const counts = snapshot.counts ?? {}
  const runs = await countRuns(store.dataDir)
  const stamps = []
  const index = await readJsonFile(join(store.dataDir, 'index.json'))
  if (index.ok && typeof index.value?.updatedAt === 'string') stamps.push(index.value.updatedAt)
  const layout = await readJsonFile(join(store.dataDir, 'layout.json'))
  if (layout.ok && typeof layout.value?.updatedAt === 'string') stamps.push(layout.value.updatedAt)
  for (const team of teams) {
    if (typeof team.updatedAt === 'string') stamps.push(team.updatedAt)
  }
  stamps.sort()
  return {
    teams: Number(counts.teams ?? teams.length),
    archived: Number(counts.archived ?? 0),
    members: Number(counts.members ?? 0),
    roles: Number(counts.roles ?? 0),
    runs,
    projects: Number(counts.projects ?? 0),
    lastUpdatedAt: stamps.length > 0 ? stamps[stamps.length - 1] : null,
  }
}

/** 实扫 `runs/<projectKey>/<runId>/run.json` 的条数。 */
async function countRuns(dataDir) {
  const { readdir } = await import('node:fs/promises')
  let total = 0
  const roots = await readdir(join(dataDir, 'runs'), { withFileTypes: true }).catch(() => [])
  for (const project of roots) {
    if (!project.isDirectory() || project.name.startsWith('.')) continue
    const runs = await readdir(join(dataDir, 'runs', project.name), { withFileTypes: true }).catch(() => [])
    for (const run of runs) {
      if (!run.isDirectory() || run.name.startsWith('.')) continue
      const result = await readJsonFile(join(dataDir, 'runs', project.name, run.name, 'run.json'))
      if (result.ok) total += 1
    }
  }
  return total
}