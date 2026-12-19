/**
 * t172：项目成为主对象（`projects.create/list/get/setTeam`）。
 *
 * 产品结构调整：不再「每次单独拉起团队」，而是**建项目 → 团队接管**。
 *   - create：校验 rootPath（存在且是目录）与 teamId（存在且成员≥1），按 projectKeyOf 生成 key；
 *     同 rootPath 幂等返回已有项目（`existing:true`），不重复建 run；
 *   - autoLaunch（默认 true）：调用 `runs.launch({teamId, projectRoot})` 建 staged run，并记 `runId`；
 *   - list：项目 + 团队名/run 状态/活跃成员聚合（拿不到 → null，不编）；
 *   - get：项目详情 + 该 key 下 runs 摘要 + 团队摘要；
 *   - setTeam：换接管团队（团队必须存在；有活跃 run → `tc/conflict`，提示先停止）。
 */
import { join } from 'node:path'
import { readdir, stat } from 'node:fs/promises'
import { atomicWriteJson, readJsonFile, ensureDir } from './fsx.js'
import { projectKeyOf, normalizeProjectRoot, projectFile, PROJECTS_DIR } from './project.js'
import { readWorkflow, writeWorkflow, defaultWorkflow } from './workflow.js'
import { enrichProject } from './project-aggregate.js'
import { TcError } from './errors.js'
import { ACTIVE_RUN_STATES, isActiveRunState } from './run-states.js'

const nowIso = () => new Date().toISOString()
const ACTIVE_STATES = new Set(ACTIVE_RUN_STATES)

export function projectRecordFile(dataDir, projectKey) {
  return join(dataDir, PROJECTS_DIR, projectKey, 'project.json')
}

async function readProjects(dataDir) {
  const entries = await readdir(join(dataDir, PROJECTS_DIR), { withFileTypes: true }).catch(() => [])
  const projects = []
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    const result = await readJsonFile(projectRecordFile(dataDir, entry.name))
    if (!result.ok || result.value === null || typeof result.value !== 'object') continue
    projects.push({ ...result.value, projectKey: result.value.projectKey ?? entry.name })
  }
  return projects
}

async function requireTeam(store, teamId) {
  const id = String(teamId ?? '')
  if (id === '') throw new TcError('tc/validation', 'teamId 必填')
  let team
  try {
    team = (await store.get(id)).team
  } catch {
    throw new TcError('tc/not-found', `团队 ${id} 不存在`, { teamId: id })
  }
  if (!Array.isArray(team.members) || team.members.length === 0) {
    throw new TcError('tc/validation', `团队 ${id} 没有成员，不能接管项目`, { teamId: id })
  }
  return team
}

/** 校验 rootPath：存在且是目录（相对路径允许，但会存成给定字符串）。 */
export async function assertProjectRoot(rootPath) {
  const root = String(rootPath ?? '').trim()
  if (root === '') throw new TcError('tc/validation', 'rootPath 必填')
  const info = await stat(root).catch(() => null)
  if (info === null || !info.isDirectory()) {
    throw new TcError('tc/validation', `rootPath 不存在或不是目录：${root}`, { rootPath: root })
  }
  return root
}

/** 创建项目（幂等）并可选自动拉起团队。 */
export async function createProject({ store, runs, dataDir }, input = {}) {
  // 兼容前端旧参数名 root（qa/UI 早期调用）；新代码统一 rootPath
  const rootPath = await assertProjectRoot(input.rootPath ?? input.root)
  const team = await requireTeam(store, input.teamId)
  const normalized = normalizeProjectRoot(rootPath)
  const existing = (await readProjects(dataDir)).find(
    (project) => String(project.normalizedRoot ?? normalizeProjectRoot(project.rootPath ?? project.root ?? '')) === normalized,
  )
  if (existing !== undefined) {
    // 已存在：若有活跃 run → 幂等返回；若没有 → 用本次团队接管并补一条 staged run
    // （qa 复测：UI 对已存在目录建项目后一直 no-run/未选团队）
    const activeStates = ['staged', 'running', 'pausing', 'paused', 'resuming', 'partial']
    const autoLaunch = input.autoLaunch !== false
    // 状态以 runs 实况为准（项目记录里的 runState 可能过期）
    let activeRun = null
    if (runs !== null && runs !== undefined) {
      const locations = await runs.scanRuns({ projectKey: existing.projectKey }).catch(() => [])
      activeRun = (Array.isArray(locations) ? locations : [])
        .map(item => item.run)
        .find(run => run && activeStates.includes(run.state)) ?? null
    }
    if (activeRun === null && typeof existing.runId === 'string') {
      try {
        const current = await runs.get(existing.projectKey, existing.runId)
        if (current && activeStates.includes(current.state)) activeRun = current
      } catch { /* 记录里的 run 已不存在，按无活跃处理 */ }
    }
    if (activeRun !== null) {
      if (input.teamId !== undefined && input.teamId !== null && String(input.teamId) !== String(existing.teamId)) {
        throw new TcError('tc/conflict', `项目 ${existing.projectKey} 正由团队 ${existing.teamId} 接管（${activeRun.state}），先停止后再换团队`, {
          projectKey: existing.projectKey,
          activeTeamId: existing.teamId,
          runId: activeRun.id,
          state: activeRun.state,
        })
      }
      return { projectKey: existing.projectKey, project: { ...existing, runId: activeRun.id, runState: activeRun.state }, runId: activeRun.id, runState: activeRun.state, existing: true, reused: true }
    }
    if (autoLaunch && runs !== null && runs !== undefined) {
      const launched = await runs.launch({ teamId: team.id, projectRoot: rootPath })
      const updated = {
        ...existing,
        teamId: team.id,
        runId: launched.id,
        runState: launched.state,
        updatedAt: nowIso(),
        revision: Number(existing.revision ?? 1) + 1,
      }
      await atomicWriteJson(projectRecordFile(dataDir, existing.projectKey), updated)
      return { projectKey: existing.projectKey, project: updated, runId: launched.id, runState: launched.state, existing: true, adopted: true }
    }
    return { projectKey: existing.projectKey, project: existing, runId: existing.runId ?? null, runState: existing.runState ?? null, existing: true }
  }

  const projectKey = projectKeyOf(rootPath)
  const at = nowIso()
  const autoLaunch = input.autoLaunch !== false
  let runId = null
  let runState = null
  if (autoLaunch) {
    if (runs === null || runs === undefined) throw new TcError('tc/unsupported', '拉起链路未就绪，无法自动拉起团队')
    const launched = await runs.launch({
      teamId: team.id,
      projectRoot: rootPath,
      ...(input.displayName === undefined ? {} : { projectDisplayName: String(input.displayName) }),
    })
    runId = launched.id
    runState = launched.state
  }
  const project = {
    schemaVersion: 1,
    projectKey,
    displayName: String(input.displayName ?? rootPath.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? projectKey),
    rootPath,
    normalizedRoot: normalized,
    teamId: team.id,
    runId,
    runState,
    createdAt: at,
    updatedAt: at,
    revision: 1,
  }
  await ensureDir(join(dataDir, PROJECTS_DIR, projectKey))
  await atomicWriteJson(projectRecordFile(dataDir, projectKey), project)
  // t182：未提供 WORKFLOW 时生成默认（tracker=local、maxTurns=20、并发 min(8, 团队上限)）
  const existingWorkflow = await readWorkflow(dataDir, projectKey).catch(() => null)
  if (existingWorkflow === null) {
    await writeWorkflow(dataDir, projectKey, { ...defaultWorkflow(team.members.length), projectRoot: rootPath }).catch(() => null)
  }
  return { projectKey, project, runId, runState, existing: false }
}

/** 项目列表（聚合团队名 / run 状态 / 活跃成员；缺数据给 null）。 */
export async function listProjects({ store, runs, dataDir }) {
  const projects = await readProjects(dataDir)
  const out = []
  for (const project of projects) {
    let teamName = null
    let teamMembers = null
    try {
      const { team } = await store.get(project.teamId)
      teamName = team.displayName ?? null
      teamMembers = Array.isArray(team.members) ? team.members.length : null
    } catch {
      teamName = null
    }
    let runState = project.runState ?? null
    let activeMembers = 0
    if (runs !== null && runs !== undefined) {
      try {
        const run = await runs.get(project.projectKey, project.runId ?? '')
        runState = run.state
        activeMembers = (run.members ?? []).filter((member) => member.status === 'running').length
      } catch {
        runState = project.runId === null || project.runId === undefined ? null : runState
        activeMembers = 0
      }
    }
    out.push({
      projectKey: project.projectKey,
      displayName: project.displayName ?? project.projectKey,
      rootPath: project.rootPath ?? project.root ?? null,
      teamId: project.teamId ?? null,
      teamName,
      teamMembers,
      runId: project.runId ?? null,
      runState,
      activeMembers,
      updatedAt: project.updatedAt ?? null,
      // t190：列表徽章（tasksCount/blocked 同口径）
      tasksCount: null,
      blocked: null,
    })
  }
  // 一次 scanRuns 聚合列表徽章（不在循环里重复 scan）
  const locations = runs === null || runs === undefined ? [] : await runs.scanRuns({}).catch(() => [])
  for (const row of out) {
    const projectLocations = locations.filter((location) => location.projectKey === row.projectKey)
    const target = projectLocations.find((location) => location.run.id === row.runId) ?? projectLocations.sort((a, b) => String(b.run.createdAt ?? '').localeCompare(String(a.run.createdAt ?? '')))[0]
    row.tasksCount = Array.isArray(target?.run?.tasks) ? target.run.tasks.length : 0
    row.blocked = target?.run?.blocked ?? null
  }
  return out.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))
}

/** 项目详情（+ runs 摘要 + 团队摘要）。 */
export async function getProject({ store, runs, dataDir }, input = {}) {
  const projectKey = String(input.projectKey ?? '')
  if (projectKey === '') throw new TcError('tc/validation', 'projectKey 必填')
  const result = await readJsonFile(projectRecordFile(dataDir, projectKey))
  if (!result.ok || result.value === null || typeof result.value !== 'object') {
    throw new TcError('tc/not-found', `项目 ${projectKey} 不存在`, { projectKey })
  }
  const project = { ...result.value, projectKey }
  let team = null
  try {
    const { team: found } = await store.get(project.teamId)
    team = { id: found.id, displayName: found.displayName, members: Array.isArray(found.members) ? found.members : [], defaults: found.defaults ?? null }
  } catch {
    team = null
  }
  // t190：scanRuns 只做一次；聚合成员/任务/blocked/nextAction（单项目失败 → null + reasons）
  const locations = runs === null || runs === undefined ? [] : await runs.scanRuns({ projectKey }).catch(() => [])
  const aggregate = await enrichProject({ store, runs, dataDir }, project, locations, { withMembers: true }).catch((error) => ({
    reasons: [`聚合失败：${error?.message ?? error}`],
    runs: [],
    tasksCount: null,
    blocked: null,
    nextAction: 'none',
    members: null,
    sessionsCount: null,
    currentRunId: null,
  }))
  const runSummaries = aggregate.runs.map((row) => ({
    id: row.runId,
    runId: row.runId,
    projectKey: row.projectKey ?? projectKey,
    teamId: row.teamId ?? project.teamId ?? null,
    state: row.state,
    createdAt: row.createdAt ?? null,
    updatedAt: row.updatedAt ?? null,
    members: row.members ?? 0,
    activeMembers: row.activeMembers ?? 0,
    tasks: row.tasks ?? [],
    tasksCount: row.tasksCount ?? 0,
    blocked: row.blocked ?? null,
    teamSharedPrompt: row.teamSharedPrompt ?? null,
  }))
  // 项目记录里的 runState 可能过期：用最新 run 实况覆盖（不改盘，只在返回里纠正）
  const latest = runSummaries.slice().sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))[0]
  if (latest !== undefined) {
    project.runId = project.runId ?? latest.runId
    project.runState = latest.state
    // 历史项目可能没写 teamId：从最新 run 回填，避免 UI 显示"未选团队"
    if (project.teamId === null || project.teamId === undefined || project.teamId === '') {
      project.teamId = latest.teamId ?? null
      if (project.teamId !== null && team === null) {
        try {
          const { team: found } = await store.get(project.teamId)
          team = { id: found.id, displayName: found.displayName, members: Array.isArray(found.members) ? found.members : [], defaults: found.defaults ?? null }
        } catch { /* 仍为 null */ }
      }
    }
  }
  return {
    projectKey,
    project,
    team,
    runs: runSummaries.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''))),
    tasks: aggregate.tasks ?? [],
    tasksCount: aggregate.tasksCount ?? null,
    blocked: aggregate.blocked ?? null,
    teamSharedPrompt: aggregate.teamSharedPrompt ?? null,
    members: aggregate.members,
    sessionsCount: aggregate.sessionsCount,
    nextAction: aggregate.nextAction,
    currentRunId: aggregate.currentRunId,
    reasons: aggregate.reasons,
  }
}

/** 换接管团队（有活跃 run → tc/conflict）。 */
export async function setProjectTeam({ store, runs, dataDir }, input = {}) {
  const projectKey = String(input.projectKey ?? '')
  if (projectKey === '') throw new TcError('tc/validation', 'projectKey 必填')
  const result = await readJsonFile(projectRecordFile(dataDir, projectKey))
  if (!result.ok || result.value === null || typeof result.value !== 'object') {
    throw new TcError('tc/not-found', `项目 ${projectKey} 不存在`, { projectKey })
  }
  const team = await requireTeam(store, input.teamId)
  const project = { ...result.value, projectKey }
  if (runs !== null && runs !== undefined) {
    const locations = await runs.scanRuns({ projectKey }).catch(() => [])
    const active = locations.find((location) => isActiveRunState(location.run.state))
    if (active !== undefined) {
      throw new TcError('tc/conflict', `项目还有活跃运行（${active.run.id} · ${active.run.state}），请先 pause/stop 再换团队`, {
        projectKey,
        runId: active.run.id,
        state: active.run.state,
      })
    }
  }
  const updated = { ...project, teamId: team.id, updatedAt: nowIso(), revision: (Number.isInteger(project.revision) ? project.revision : 1) + 1 }
  await atomicWriteJson(projectRecordFile(dataDir, projectKey), updated)
  // 审计（换团队是项目级关键操作；失败不影响主流程）
  try {
    await store.appendAudit({
      teamId: team.id,
      entry: { action: 'project.setTeam', summary: `项目 ${projectKey} 改由团队 ${team.id} 接管（原 ${project.teamId ?? '无'}）` },
    })
  } catch {
    /* ignore */
  }
  return { projectKey, project: updated, teamId: team.id, teamName: team.displayName }
}
