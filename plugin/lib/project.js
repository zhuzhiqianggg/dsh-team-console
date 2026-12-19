/**
 * 多项目分区（M2-e）：键、目录、每项目运行索引、团队级计数、跨项目只读聚合。
 *
 * 硬约束（11 §2）：
 *   - `projectKey = 'ws1_' + sha256(归一化路径).slice(0,12)`，与 02 的 workspaceKey 同口径；
 *   - `runs/<projectKey>/index.json` 是**该项目唯一的运行索引**，CAS 只作用于本文件，
 *     两个项目并发写互不覆盖（进程内按 projectKey 串行 + 文件 revision 校验）；
 *   - 团队级只放**计数**（项目数 / 运行数 / active / lastRunAt）；token、耗时、任务数
 *     **不跨项目求和**；跨项目视图只做计数聚合并标 `derived: true`；
 *   - `projects/<k>/{project.json,context.json}`、`members/<memberId>/<k>/memory.jsonl`。
 */
import { createHash } from 'node:crypto'
import { cp, readdir, rename, rm, stat } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import { TcError } from './errors.js'
import { isActiveRunState } from './run-states.js'
import { ensureDir, atomicWriteJson, readJsonFile, readTextIfExists } from './fsx.js'

export const PROJECT_KEY_PREFIX = 'ws1_'
export const RUNS_INDEX_FILE = 'index.json'
export const PROJECTS_DIR = 'projects'
export const RUNS_DIR = 'runs'
export const MEMBERS_DIR = 'members'
const INDEX_RETRIES = 6

const nowIso = () => new Date().toISOString()

/**
 * 归一化项目路径：绝对化 → 分隔符统一 `/` → 去尾斜杠 → Windows/一般场景小写。
 * 只做字符串处理，不解析符号链接（跨机器复现以「同一个人同一路径写法」为准）。
 * @param {string} root
 * @returns {string}
 */
export function normalizeProjectRoot(root) {
  if (typeof root !== 'string' || root.trim() === '') {
    throw new TcError('tc/validation', 'projectRoot 必填')
  }
  const trimmed = root.trim()
  const absolute = isAbsolute(trimmed) ? resolve(trimmed) : resolve(process.cwd(), trimmed)
  const unified = absolute.replace(/\\/g, '/').replace(/\/+$/, '')
  return process.platform === 'win32' || /^[A-Za-z]:\//.test(unified) ? unified.toLowerCase() : unified
}

/**
 * 由路径派生 projectKey：`ws1_` + sha256(归一化路径) 前 12 位。
 * @param {string} root
 * @returns {string}
 */
export function projectKeyOf(root) {
  const normalized = normalizeProjectRoot(root)
  const digest = createHash('sha256').update(normalized, 'utf8').digest('hex').slice(0, 12)
  return `${PROJECT_KEY_PREFIX}${digest}`
}

/** 校验 projectKey 形状（接受 ws1_… 或测试用短键）。 */
export function assertProjectKey(key) {
  if (typeof key !== 'string' || !/^[A-Za-z0-9._-]+$/.test(key) || key === '.' || key === '..') {
    throw new TcError('tc/validation', `projectKey 非法：${String(key)}`)
  }
  return key
}

export const runsIndexPath = (dataDir, projectKey) =>
  join(dataDir, RUNS_DIR, assertProjectKey(projectKey), RUNS_INDEX_FILE)
export const projectFile = (dataDir, projectKey) =>
  join(dataDir, PROJECTS_DIR, assertProjectKey(projectKey), 'project.json')
export const projectContextFile = (dataDir, projectKey) =>
  join(dataDir, PROJECTS_DIR, assertProjectKey(projectKey), 'context.json')

/**
 * 删除墓碑：`runs/_deleted/<projectKey>/<runId>.json`。
 *
 * 为什么需要它（INC-20261219-1723）：`deleteRunDir` 归档并摘索引之后，**仍在活跃的会话**
 * 只要再写一次 run.json，`ensureDir + atomicWriteJson` 就会把整个 run 目录复活，
 * 于是出现 `index.json: runs=[]`、`run.json: state=running`、`project.json: runState=staged`
 * 三方打架的僵尸运行。墓碑是「这个 run 已被删除」的唯一权威标记：
 *   - 位置与归档目录同级（`runs/_deleted/<k>/`），run 目录扫描与 `scanRuns` 都看不到它；
 *   - 幂等覆盖写，重复删除只刷新时间与归档位置；
 *   - 写入路径先读墓碑，命中即拒绝写盘，目录不会再被复活。
 */
export const deletedDirPath = (dataDir, projectKey) =>
  join(dataDir, RUNS_DIR, '_deleted', assertProjectKey(projectKey))

export const tombstonePath = (dataDir, projectKey, runId) =>
  join(deletedDirPath(dataDir, projectKey), `${assertProjectKey(runId)}.json`)

/**
 * 读墓碑（不抛错：项目键缺失/文件不存在都当作「未删除」）。
 * @returns {Promise<{ok: boolean, value: null|{runId:string, projectKey:string, deletedAt:string, archivedTo:string|null}}>}
 */
export async function readTombstone(dataDir, projectKey, runId) {
  const key = typeof projectKey === 'string' ? projectKey.trim() : ''
  if (key === '' || typeof runId !== 'string' || runId.trim() === '') return { ok: false, value: null }
  try {
    return await readJsonFile(tombstonePath(dataDir, key, runId))
  } catch {
    return { ok: false, value: null }
  }
}

/** 幂等写墓碑（重复删除只刷新 deletedAt/archivedTo）。 */
export async function writeTombstone(dataDir, projectKey, runId, detail = {}) {
  const key = assertProjectKey(projectKey)
  assertProjectKey(runId)
  await ensureDir(deletedDirPath(dataDir, key))
  const value = { schemaVersion: 1, projectKey: key, runId, deletedAt: nowIso(), archivedTo: null, ...detail }
  await atomicWriteJson(tombstonePath(dataDir, key, runId), value)
  return value
}

/**
 * 注册项目（幂等）：写 `projects/<k>/project.json` 与只读快照 `context.json`。
 * context.json 只放「来源摘要」，项目事实仍在项目仓里。
 */
export async function ensureProject(dataDir, input) {
  const key = assertProjectKey(input.projectKey)
  const root = typeof input.projectRoot === 'string' && input.projectRoot !== '' ? input.projectRoot : null
  await ensureDir(join(dataDir, PROJECTS_DIR, key))
  const existing = await readJsonFile(projectFile(dataDir, key))
  const at = nowIso()
  const project = existing.ok
    ? {
        ...existing.value,
        ...(root ? { root, normalizedRoot: normalizeProjectRoot(root) } : {}),
        ...(input.displayName ? { displayName: input.displayName } : {}),
        lastSeenAt: at,
        updatedAt: at,
        revision: (Number.isInteger(existing.value.revision) ? existing.value.revision : 1) + (root || input.displayName ? 1 : 0),
      }
    : {
        schemaVersion: 1,
        projectKey: key,
        root,
        normalizedRoot: root ? normalizeProjectRoot(root) : null,
        displayName: input.displayName ?? (root ? root.replace(/[\\/]+$/, '').split(/[\\/]/).pop() : key),
        state: 'active',
        createdAt: at,
        updatedAt: at,
        lastSeenAt: at,
        revision: 1,
      }
  if (!existing.ok || project.revision !== existing.value.revision) {
    await atomicWriteJson(projectFile(dataDir, key), project)
  }
  const context = {
    schemaVersion: 1,
    projectKey: key,
    derived: true,
    root: project.root,
    note: '项目上下文/规则/决策的真源在项目仓 docs/team-memory/**；本文件只是索引快照，Host 只读。',
    updatedAt: at,
  }
  await atomicWriteJson(projectContextFile(dataDir, key), context)
  return project
}

/**
 * 同步项目记录上的运行指针（`runId` / `runState`）。
 *
 * 背景：`project.json` 过去只在 `ensureProject` 里写一次，`runState` 会永远停在创建时的
 * `staged`，与 `run.json`/`index.json` 对不上（现场 ws1_11975c5cd2de 即如此）。
 * 现在所有状态迁移（#syncIndex）与删除都走这里，值没变则不写盘（避免无谓 bump）。
 *
 * @param {string} dataDir
 * @param {string} projectKey
 * @param {{runId?: string|null, runState?: string|null}} patch
 * @returns {Promise<{ok: boolean, changed?: boolean, project?: object, reason?: string}>}
 */
export async function updateProjectRunState(dataDir, projectKey, patch = {}) {
  const key = assertProjectKey(projectKey)
  const file = projectFile(dataDir, key)
  const existing = await readJsonFile(file)
  if (!existing.ok) return { ok: false, reason: 'project-not-registered' }
  const current = existing.value
  const nextRunId = 'runId' in patch ? (patch.runId ?? null) : (current.runId ?? null)
  const nextRunState = 'runState' in patch ? (patch.runState ?? null) : (current.runState ?? null)
  if (nextRunId === (current.runId ?? null) && nextRunState === (current.runState ?? null)) {
    return { ok: true, changed: false, project: current }
  }
  const at = nowIso()
  const project = {
    ...current,
    runId: nextRunId,
    runState: nextRunState,
    updatedAt: at,
    revision: (Number.isInteger(current.revision) ? current.revision : 1) + 1,
  }
  await atomicWriteJson(file, project)
  return { ok: true, changed: true, project }
}

/** 扫描 runs/<k>/<runId>/run.json（索引缺失时的自愈读：只读，不写盘）。 */
export async function scanRuns(dataDir, projectKey) {
  const key = assertProjectKey(projectKey)
  let dirs = []
  try {
    dirs = (await readdir(join(dataDir, RUNS_DIR, key), { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
  } catch {
    return []
  }
  const runs = []
  for (const runId of dirs) {
    const result = await readJsonFile(join(dataDir, RUNS_DIR, key, runId, 'run.json'))
    if (!result.ok) continue
    runs.push(runIndexEntry(result.value))
  }
  return runs
}

/** 读某项目的运行索引（缺失 → 扫描 run 目录，revision 0；修复由下一次状态迁移写穿透完成）。 */
export async function readRunsIndex(dataDir, projectKey) {
  const result = await readJsonFile(runsIndexPath(dataDir, projectKey))
  if (!result.ok) {
    return { schemaVersion: 1, revision: 0, updatedAt: nowIso(), projectKey, scanned: true, runs: await scanRuns(dataDir, projectKey) }
  }
  const value = result.value
  return {
    schemaVersion: 1,
    revision: Number.isInteger(value.revision) ? value.revision : 0,
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : nowIso(),
    projectKey,
    runs: Array.isArray(value.runs) ? value.runs : [],
  }
}

/** 进程内按 projectKey 串行（跨项目并发互不阻塞）。 */
const indexQueues = new Map()

/**
 * 只更新**本项目**的运行索引：读 → mutate → 「写前重读校验 revision」→ 原子写。
 * 冲突（别的进程改过）→ 重读重试，最多 6 次。
 * @param {string} dataDir
 * @param {string} projectKey
 * @param {(index: {revision:number, runs:object[]}) => boolean} mutate 返回 false 表示无变化
 */
export async function updateRunsIndex(dataDir, projectKey, mutate) {
  const key = assertProjectKey(projectKey)
  const run = async () => {
    for (let attempt = 0; attempt < INDEX_RETRIES; attempt += 1) {
      const index = await readRunsIndex(dataDir, key)
      const before = index.revision
      const draft = { ...index, runs: index.runs.map((entry) => ({ ...entry })) }
      const changed = mutate(draft)
      // 索引文件缺失（scanned）时必须落盘：扫描读会把刚写的 run 也算进来，不能据此判「无变化」。
      if (changed === false && index.scanned !== true) return index
      const check = await readRunsIndex(dataDir, key)
      if (check.revision !== before) continue
      const next = {
        schemaVersion: 1,
        revision: before + 1,
        updatedAt: nowIso(),
        projectKey: key,
        runs: draft.runs,
      }
      await ensureDir(join(dataDir, RUNS_DIR, key))
      await atomicWriteJson(runsIndexPath(dataDir, key), next)
      return next
    }
    throw new TcError('tc/conflict', `runs/${key}/index.json 的 revision 持续变化，写入放弃`, {
      projectKey: key,
    })
  }
  const previous = indexQueues.get(key) ?? Promise.resolve()
  const queued = previous.then(run, run)
  indexQueues.set(
    key,
    queued.catch(() => {}),
  )
  return queued
}

/** 索引条目（只放计数类字段，绝不放 token/耗时）。 */
export const runIndexEntry = (run) => ({
  id: run.id,
  teamId: run.teamId,
  state: run.state,
  createdAt: run.createdAt,
  updatedAt: run.updatedAt,
  startedAt: run.approvedAt ?? null,
  stoppedAt: run.stoppedAt ?? null,
  memberCount: Array.isArray(run.members) ? run.members.length : 0,
})

/** 幂等写入/刷新一条运行索引（新增或按 id 覆盖）。 */
export async function upsertRunIndex(dataDir, run) {
  return updateRunsIndex(dataDir, run.projectKey, (index) => {
    const entry = runIndexEntry(run)
    const at = index.runs.findIndex((item) => item.id === run.id)
    if (at >= 0 && JSON.stringify(index.runs[at]) === JSON.stringify(entry)) return false
    if (at >= 0) index.runs[at] = entry
    else index.runs.unshift(entry)
    return true
  })
}

/** 从索引移除（删 run 时用；索引缺失也不报错）。 */
export async function removeRunIndex(dataDir, projectKey, runId) {
  return updateRunsIndex(dataDir, projectKey, (index) => {
    const next = index.runs.filter((item) => item.id !== runId)
    if (next.length === index.runs.length) return false
    index.runs = next
    return true
  })
}

/** 列出 `runs/` 下的项目键（不读文件内容）。 */
export async function listProjectKeys(dataDir) {
  try {
    const entries = await readdir(join(dataDir, RUNS_DIR), { withFileTypes: true })
    // `_deleted` 是归档/墓碑区，不是项目；下划线开头的目录一律不参与项目枚举。
    return entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && !entry.name.startsWith('_'))
      .map((entry) => entry.name)
  } catch {
    return []
  }
}

/**
 * 团队级计数（只计数，不跨项目求和明细）。
 * @returns {Promise<Record<string, {projects:number, runs:number, active:number, lastRunAt:string|null}>>}
 */
export async function teamRunCounts(dataDir) {
  const byTeam = {}
  for (const key of await listProjectKeys(dataDir)) {
    const index = await readRunsIndex(dataDir, key)
    const teamsInProject = new Set()
    for (const entry of index.runs) {
      const teamId = entry.teamId ?? 'unknown'
      teamsInProject.add(teamId)
      const slot = (byTeam[teamId] ??= { projects: 0, runs: 0, active: 0, lastRunAt: null })
      slot.runs += 1
      if (entry.state === 'running' || entry.state === 'paused' || entry.state === 'staged') slot.active += 1
      if (typeof entry.updatedAt === 'string' && (slot.lastRunAt === null || entry.updatedAt > slot.lastRunAt)) {
        slot.lastRunAt = entry.updatedAt
      }
    }
    for (const teamId of teamsInProject) byTeam[teamId].projects += 1
  }
  return byTeam
}

/**
 * 跨项目只读聚合（显式 `derived: true`）：只给计数，绝不给 token/耗时/任务数总和。
 */
export async function crossProjectView(dataDir) {
  const projects = []
  let totalRuns = 0
  let activeRuns = 0
  for (const key of await listProjectKeys(dataDir)) {
    const index = await readRunsIndex(dataDir, key)
    const active = index.runs.filter((entry) => isActiveRunState(entry.state)).length
    totalRuns += index.runs.length
    activeRuns += active
    projects.push({
      projectKey: key,
      runs: index.runs.length,
      active,
      revision: index.revision,
      lastRunAt:
        index.runs.reduce((latest, entry) => (entry.updatedAt > latest ? entry.updatedAt : latest), '') || null,
    })
  }
  projects.sort((left, right) => String(right.lastRunAt ?? '').localeCompare(String(left.lastRunAt ?? '')))
  return {
    derived: true,
    note: '跨项目视图只做计数聚合；用量与耗时明细按项目隔离，不求和。',
    generatedAt: nowIso(),
    totals: { projects: projects.length, runs: totalRuns, active: activeRuns },
    projects,
  }
}

/**
 * 删除一个运行：**先归档再摘索引**（INC 教训：删除不可丢审计）。
 *
 * 归档目录：`runs/_deleted/<projectKey>/<runId>-<yyyyMMddHHmmss>/`
 * - 同盘 rename（快、原子）；跨盘失败则 copy + rm 兜底；
 * - 归档失败直接抛错，**不删索引**（宁可留一条可重试的幽灵，也不静默丢数据）；
 * - 成功后摘索引，索引不会指向已删目录。
 */
export async function deleteRunDir(dataDir, projectKey, runId) {
  const key = assertProjectKey(projectKey)
  assertProjectKey(runId)
  const source = join(dataDir, RUNS_DIR, key, runId)
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
  const archiveDir = join(dataDir, RUNS_DIR, '_deleted', key)
  const target = join(archiveDir, `${runId}-${stamp}`)
  // 幂等：目录已不在（重复删除）→ 只清索引，不当作错误
  let exists = true
  try {
    await stat(source)
  } catch {
    exists = false
  }
  if (exists) {
    await ensureDir(archiveDir)
    try {
      await rename(source, target)
    } catch (error) {
      // 跨卷/占用等情况：复制一份归档，再删原目录；复制失败则整体失败，不动索引
      await cp(source, target, { recursive: true, errorOnExist: false, force: true })
      await rm(source, { recursive: true, force: true })
    }
  }
  // 墓碑必须在**摘索引之前**落盘：宁可留一条可重试的幽灵，也不能让迟到写入复活目录。
  // （写墓碑失败直接抛错，索引保持原样，下一次删除可重试。）
  const archivedTo = exists ? join('runs', '_deleted', key, `${runId}-${stamp}`) : null
  await writeTombstone(dataDir, key, runId, { archivedTo })
  await removeRunIndex(dataDir, key, runId)
  return { projectKey: key, runId, deleted: true, archivedTo }
}

/** 成员×项目记忆文件（append-only；不存在返回 null）。 */
export const memberMemoryFile = (dataDir, memberId, projectKey) =>
  join(dataDir, MEMBERS_DIR, assertProjectKey(memberId), assertProjectKey(projectKey), 'memory.jsonl')

/** 读成员×项目记忆原始文本（不做解析，交给上层）。 */
export async function readMemberMemory(dataDir, memberId, projectKey) {
  return readTextIfExists(memberMemoryFile(dataDir, memberId, projectKey))
}
