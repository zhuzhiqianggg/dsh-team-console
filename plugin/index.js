/**
 * @local/dsh-team-console — Host 半。
 *
 * M2-a 骨架 · M2-b 持久化层 · M2-c 角色只读镜像 · M2-d 真拉起。
 *
 * 服务 `teamConsole`：
 *   console.{snapshot,rebuildIndex} · teams.{list,get,create,update,archive}
 *   members.{upsert,remove} · audit.{append,read}
 *   roles.mirrorPreview/mirrorApply（M2-c 脚本同源）
 *   runs.{launch,approve,pause,resume,stop,get,list,readEvents,readMessages}（M2-d）
 *
 * 依赖（inject）：subagents / agents / agentTeams —— 拉起链路必需。
 * 只用 `node:` 内置模块（`link:` 试装下 profile 的 `@deepseek-ai/*` 解析不到）。
 */
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from './lib/store.js'
import { RunManager, TEAM_TOOLS, waitForLiveParent } from './lib/launch.js'
import { createAgentHost } from './lib/agent-host.js'
import { planMirror, applyMirror, readRolesSource, formatPlan } from './lib/roles.js'
import {
  listRoles,
  getRole,
  createRole,
  updateRole,
  deleteRole,
  duplicateRole,
  bindRole,
} from './lib/roles-store.js'
import { exportData, importData, clearSample, dataStats } from './lib/data-io.js'
import { applyDraft } from './lib/builder.js'
import { withMemberContracts } from './lib/member-contract.js'
import { setMemberRole } from './lib/member-role.js'
import { listTemplates, saveTemplate, applyTemplate, deleteTemplate } from './lib/templates.js'
import { exportCsv } from './lib/csv.js'
import { contextSummary } from './lib/context.js'
import { memberDetail } from './lib/member-detail.js'
import { upsertMemberWithRules } from './lib/member-write.js'
import { healthLights } from './lib/health-lights.js'
import { chatWithMember, chatHistory, memberSessionView, linkRun, readHome, rebuildMemberSession, markRoleStale } from './lib/member-chat.js'
import { duplicateTeam, renameMember, setMemberEnabled, memberSummary, createTeamFromTemplate, createTeamFromRole, listTeamTemplates } from './lib/team-ops.js'
import { seedBuiltinTeams } from './lib/team-seed.js'
import { loadBuiltinRoles, catalogView, installBuiltinRoles } from './lib/builtin-roles.js'
import { askQuestion } from './lib/ask.js'
import { agentsLive, agentsSummary } from './lib/agents-live.js'
import { normalizeArgs } from './lib/args-normalize.js'
import { getPricingConfig, setPricingConfig, auditPricingChange } from './lib/pricing.js'
import { createProject, listProjects, getProject, setProjectTeam } from './lib/project-lifecycle.js'
import { readBrief, writeBrief, appendBrief, briefSummary } from './lib/project-brief.js'
import { readWorkflow, writeWorkflow, defaultWorkflow } from './lib/workflow.js'
import { consoleAttention } from './lib/attention.js'
import { normalizeProfile, profileFromRole, effectiveProfile } from './lib/member-profile.js'
import { prepareWorktrees, collectProof, gcWorktrees } from './lib/worktree.js'
import { catalogSkills, importSkill, deleteSkill, assertKnownSkills } from './lib/skills.js'
import { aggregateUsage, usageTimeseries } from './lib/usage-ledger.js'
import { listMemory, deleteMemory, exportMemory, readMemoryAudit } from './lib/memory.js'
import { appendInbox, listInbox, ackInbox, markAllInbox, inboxEntryFromEvent } from './lib/inbox.js'
import { listApprovals, answerApproval, rejectApproval } from './lib/approvals.js'
import { usageSummary, getBudget, setBudget } from './lib/usage.js'
import { taskGate } from './lib/gates.js'
import { appendBootLog } from './lib/selftest-log.js'
import { TcError } from './lib/errors.js'
import { snapshotEvidence } from './lib/selftest-evidence.js'
import { uiRoute } from './lib/ui-static.js'
import { fileURLToPath } from 'node:url'
import {
  projectKeyOf,
  ensureProject,
  crossProjectView,
  teamRunCounts,
  readRunsIndex,
  listProjectKeys,
} from './lib/project.js'
import { LAYOUT_VERSION } from './lib/layout.js'
import { ensureDir, atomicWriteJson, readJsonFile } from './lib/fsx.js'

/** Loader 行 id，与 cordis.patch.yml 的 id 保持一致。 */
export const name = 'team-console'

/** 拉起链路需要的三个服务；缺任何一个就退化为「只读控制台」。 */
export const inject = ['subagents', 'agents', 'agentTeams', 'tools']

const PACKAGE_VERSION = '0.10.41'

/**
 * 浏览器桥的**完整**路径（t65）。DSH 0.3 的 connection exact-Fetch 路由只经 /api 前缀派发，
 * 且 register 会用 ndpointFromPath('/api', path) 校验：path 必须自带 /api 前缀，否则注册直接抛
 * 「invalid exact Fetch route」。静态 WebServer 只服务 GET → 旧路径 POST 得到 405、面板空页。
 */
export const API_ROUTE_PATH = '/api/team-console/api'

/** `dshPath('data','team-console')` 的后半段。 */
const DEFAULT_SEGMENTS = ['data', 'team-console']

/** 测试与本地演示用：环境变量覆盖（优先于默认，低于 config）。 */
export const DATA_DIR_ENV = 'TEAM_CONSOLE_DATA_DIR'

/** M2-c：默认角色源（只读）。 */
const ROLES_SOURCE_RELATIVE = ['agent-roles', 'roles.json']

function expandHome(input) {
  if (input === '~') return homedir()
  if (input.startsWith('~/') || input.startsWith('~\\')) return join(homedir(), input.slice(2))
  return input
}

function dshHome() {
  const env = process.env.DSH_HOME
  if (typeof env === 'string' && env.trim() !== '') return env.trim()
  return join(homedir(), '.dsh')
}

/**
 * 解析 dataDir：config > 环境变量 > `$DSH_HOME/data/team-console`。
 * @param {unknown} configured
 * @param {Record<string, string | undefined>} [env]
 * @returns {string}
 */
export function resolveDataDir(configured, env = process.env) {
  if (typeof configured === 'string' && configured.trim() !== '') return expandHome(configured.trim())
  const fromEnv = env[DATA_DIR_ENV]
  if (typeof fromEnv === 'string' && fromEnv.trim() !== '') return expandHome(fromEnv.trim())
  const home =
    typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== ''
      ? env.DSH_HOME.trim()
      : join(homedir(), '.dsh')
  return join(home, ...DEFAULT_SEGMENTS)
}

/** 只读探测（健康检查用）。 */
function dirExists(path) {
  try {
    return existsSync(path)
  } catch {
    return false
  }
}

/**
 * 构造服务对象（测试可直接用）。
 * @param {TeamConsoleStore} store
 * @param {{ defaultDataDir: string, runsFor: () => RunManager | null, rolesSource: string, selfTest?: string | null }} meta
 */
export function createService(store, meta) {
  const requireRuns = () => {
    const runs = meta.runsFor()
    if (runs === null) {
      throw new Error('拉起链路未就绪：subagents/agents/agentTeams 服务不可用')
    }
    return runs
  }
  return {
    health: Object.assign(
      () => ({ ...store.health(), defaultDataDir: meta.defaultDataDir, exists: dirExists(store.dataDir) }),
      {
        // S4-G14：健康灯（取不到 ok:null + reason，不假绿）
        lights: () =>
          healthLights({
            snapshot: () => store.snapshot(),
            health: async () => ({ ...store.health(), version: store.version ?? PACKAGE_VERSION }),
            listRuns: async () => {
              const runs = meta.runsFor()
              if (runs === null) return []
              const locations = await runs.scanRuns({})
              return locations.map((item) => item.run)
            },
            schedulerStatus: () => {
              const runs = meta.runsFor()
              return runs !== null && typeof runs.schedulerStatus === "function" ? runs.schedulerStatus(null) : null
            },
          }),
      },
    ),
    defaultDataDir() {
      return meta.defaultDataDir
    },
    console: {
      snapshot: () => store.snapshot(),
      // t187：聚合「需要你处理」的决策（只读、不编造）
      attention: () => consoleAttention({ store, runs: meta.runsFor(), dataDir: store.dataDir }),
      rebuildIndex: () => store.rebuildIndex(),
      /** t159：轻量计数（首页状态条/总览用）。 */
      teamCount: async () => {
        const snapshot = await store.snapshot()
        const counts = snapshot?.counts ?? {}
        return {
          teams: counts.teams ?? 0,
          members: counts.members ?? 0,
          roles: counts.roles ?? 0,
          runs: counts.runs ?? counts.runProjects ?? 0,
          projects: counts.projects ?? 0,
          archived: counts.archived ?? 0,
        }
      },
    },
    teams: {
      // t99：成员契约——model 恒为对象（未覆盖回填角色模型，source: member|role|unset），
      // tools/writeScopes/skills 恒为数组。
      list: async () => {
        const result = await store.list()
        // t200：列表需要完整成员（memberCount/leaderName），逐团队取全量定义
        const fullTeams = await Promise.all(
          result.teams.map(async (summary) => {
            try {
              return (await store.get(summary.id)).team
            } catch {
              return summary
            }
          }),
        )
        const teams = await Promise.all(fullTeams.map((team) => withMemberContracts(store.dataDir, team)))
        // t200：列表补 memberCount/leaderName/projectCount（scanRuns 一次）
        const locations = meta.runsFor() === null ? [] : await meta.runsFor().scanRuns({}).catch(() => [])
        const projectByTeam = new Map()
        for (const location of locations) {
          const teamId = location.run?.teamId
          if (typeof teamId !== 'string') continue
          if (!projectByTeam.has(teamId)) projectByTeam.set(teamId, new Set())
          projectByTeam.get(teamId).add(location.projectKey)
        }
        const rows = teams.map((team) => {
          const leaderId = team.leaderId ?? team.members?.[0]?.id ?? null
          const leader = (team.members ?? []).find((member) => member.id === leaderId) ?? null
          return {
            ...team,
            leaderId,
            sharedPrompt: team.sharedPrompt ?? '',
            sharedNotes: team.sharedNotes ?? '',
            memberCount: (team.members ?? []).length,
            leaderName: leader?.displayName ?? null,
            projectCount: projectByTeam.get(team.id)?.size ?? 0,
            sharedPromptLength: String(team.sharedPrompt ?? '').length,
            // t204：内置团队标记（供 UI 分组）
            builtin: team.ext?.builtin === true,
            category: team.ext?.category ?? null,
          }
        })
        return { ...result, teams: rows }
      },
      get: async (teamId) => {
        const result = await store.get(teamId)
        const team = await withMemberContracts(store.dataDir, result.team)
        const leaderId = team.leaderId ?? team.members?.[0]?.id ?? null
        return {
          ...result,
          team: {
            ...team,
            leaderId,
            sharedPrompt: team.sharedPrompt ?? '',
            sharedNotes: team.sharedNotes ?? '',
            memberCount: (team.members ?? []).length,
            leaderName: (team.members ?? []).find((member) => member.id === leaderId)?.displayName ?? null,
            sharedPromptLength: String(team.sharedPrompt ?? '').length,
          },
        }
      },
      // t200：支持 fromTemplate 复制（成员 profile/共享上下文/leader 一并复制）
      create: (input) => {
        if (input?.fromRole !== undefined) {
          const builtinDir = meta.builtinRolesDir ?? fileURLToPath(new URL('./builtin/roles/', import.meta.url))
          return createTeamFromRole(store, { roleId: input.fromRole, displayName: input.displayName, projectKey: input.projectKey, builtinDir })
        }
        return input?.fromTemplate === undefined ? store.create(input) : createTeamFromTemplate(store, input)
      },
      seedBuiltin: async () => {
        const builtinDir = meta.builtinRolesDir ?? fileURLToPath(new URL('./builtin/roles/', import.meta.url))
        return seedBuiltinTeams({ store, builtinDir, logger: meta.logger ?? (() => {}) })
      },
      templates: async () => {
        const builtinDir = meta.builtinRolesDir ?? fileURLToPath(new URL('./builtin/roles/', import.meta.url))
        return listTeamTemplates({ dataDir: store.dataDir, builtinDir })
      },
      update: (teamId, patch, options) => store.update(teamId, patch, options),
      archive: (teamId, options) => store.archive(teamId, options),
      /** t51：物理删除（只允许已归档团队；未归档抛 tc/not-archived）。 */
      remove: (teamId, options) => store.remove(teamId, options),
      /** t159：复制团队（成员 id 重生成，ext.copiedFrom 溯源）。 */
      duplicate: (input) => duplicateTeam(store, input ?? {}),
      /** t159：取消归档。 */
      unarchive: (teamId, options) => store.unarchive(teamId, options),
    },
    projects: {
      // t172：项目成为主对象（create 自动拉起团队；list/get 聚合；setTeam 换团队）
      create: (input) => createProject({ store, runs: meta.runsFor(), dataDir: store.dataDir }, input ?? {}),
      // t182：项目 WORKFLOW 契约（读写 WORKFLOW.md；create 时自动生成默认）
      workflow: {
        get: async (input) => {
          const projectKey = String(input?.projectKey ?? '')
          const workflow = await readWorkflow(store.dataDir, projectKey)
          return workflow ?? { ...defaultWorkflow(8), body: '', exists: false }
        },
        set: async (input) => {
          const projectKey = String(input?.projectKey ?? '')
          const project = (await getProject({ store, runs: meta.runsFor(), dataDir: store.dataDir }, { projectKey })).project
          return writeWorkflow(store.dataDir, projectKey, {
            ...input,
            projectRoot: input.projectRoot ?? project.rootPath ?? project.root ?? project.normalizedRoot ?? null,
          })
        },
      },
      list: () => listProjects({ store, runs: meta.runsFor(), dataDir: store.dataDir }),
      // 项目目标与计划（Living Spec）：读/整体保存/追加（version 自增）
      brief: {
        get: async (input) => {
          const projectKey = String(input?.projectKey ?? '')
          if (projectKey === '') throw new Error('projectKey 必填')
          return readBrief(store.dataDir, projectKey)
        },
        set: async (input) => {
          const projectKey = String(input?.projectKey ?? '')
          if (projectKey === '') throw new Error('projectKey 必填')
          return writeBrief(store.dataDir, projectKey, input?.brief ?? input ?? {})
        },
        append: async (input) => {
          const projectKey = String(input?.projectKey ?? '')
          if (projectKey === '') throw new Error('projectKey 必填')
          return appendBrief(store.dataDir, projectKey, input ?? {})
        },
        summary: async (input) => briefSummary(await readBrief(store.dataDir, String(input?.projectKey ?? '')), Number(input?.max ?? 1600)),
      },
      // t194：projects.get 顺手合并官方任务板投影（读不到就标 source=snapshot + reason，不伪造）
      get: async (input) => {
        const result = await getProject({ store, runs: meta.runsFor(), dataDir: store.dataDir }, input ?? {})
        try {
          const host = meta.runsFor()?.host ?? null
          const board = host && typeof host.boardTasks === 'function' ? await host.boardTasks() : null
          if (Array.isArray(board)) {
            const byId = new Map(board.map((task) => [String(task.id), task]))
            const merge = (task) => {
              // 优先用发起运行时绑定的 boardTaskId；没有绑定才退回 id 同名匹配
              const hit = byId.get(String(task.boardTaskId ?? task.id))
              return hit === undefined
                ? { ...task, source: 'snapshot' }
                : { ...task, title: task.title ?? hit.subject ?? null, state: hit.status ?? task.state, source: 'board' }
            }
            for (const run of result.runs ?? []) run.tasks = (run.tasks ?? []).map(merge)
            result.tasks = (result.tasks ?? []).map(merge)
            const allBoard = (result.tasks ?? []).length > 0 && (result.tasks ?? []).every((task) => task.source === 'board')
            result.tasksSource = allBoard ? 'board' : ((result.tasks ?? []).some((task) => task.source === 'board') ? 'mixed' : 'snapshot')
          } else {
            result.tasksSource = 'snapshot'
            // 没有 Host 句柄（测试/无插件环境）不算失败，不污染 reasons
            if (host !== null && host !== undefined) result.tasksProjectionReason = '任务板投影不可读：无 Host 任务板句柄'
          }
        } catch (error) {
          result.tasksSource = 'snapshot'
          result.tasksProjectionReason = `任务板投影不可读：${error?.message ?? error}`
        }
        return result
      },
      setTeam: (input) => setProjectTeam({ store, runs: meta.runsFor(), dataDir: store.dataDir }, input ?? {}),
      crossProject: () => crossProjectView(store.dataDir),
      teamCounts: (teamId) => teamRunCounts(store.dataDir, teamId),
    },
    // t174：会话页 = 正在进行中的项目（项目 × 团队 × active run），不是"每个 run 一条"
    sessions: {
      list: async () => {
        const projects = await listProjects({ store, runs: meta.runsFor(), dataDir: store.dataDir })
        const rows = []
        for (const project of projects) {
          if (meta.runsFor() === null) break
          const runs = await meta.runsFor().list(project.projectKey).catch(() => [])
          const active = (Array.isArray(runs) ? runs : []).find((run) => run.state === 'staged' || run.state === 'running' || run.state === 'paused')
          if (active === undefined) continue
          rows.push({
            projectKey: project.projectKey,
            projectName: project.displayName,
            teamId: project.teamId,
            teamName: project.teamName,
            runId: active.id,
            runState: active.state,
            activeMembers: (active.members || []).filter((member) => member.status === 'running').length,
            totalMembers: (active.members || []).length,
            lastActivityAt: active.updatedAt ?? active.createdAt ?? null,
          })
        }
        return rows
      },
    },
    // t142/G-tree：项目树（项目 → 团队 → 成员常驻会话状态）；拿不到就归 unassigned，不编
    agents: {
      // t150：实时状态（catalog 优先，推断必须标注 activitySource）
      live: (input) => agentsLive({ store, runs: meta.runsFor(), host: meta.runsFor()?.host ?? null, dataDir: store.dataDir }, input ?? {}),
      summary: (input) => agentsSummary({ store, runs: meta.runsFor(), host: meta.runsFor()?.host ?? null, dataDir: store.dataDir }, input ?? {}),
    },
    tree: {
      list: async () => {
        const { readdir } = await import('node:fs/promises')
        // 项目清单来自 projects/ 目录（不是 runs/ 目录——run 可能还没建）
        const keys = await readdir(join(store.dataDir, 'projects'), { withFileTypes: true }).catch(() => [])
        const projects = []
        for (const entry of keys) {
          if (!entry.isDirectory()) continue
          const projectKey = entry.name
          const file = await readJsonFile(join(store.dataDir, 'projects', projectKey, 'project.json')).catch(() => ({ ok: false }))
          projects.push({
            projectKey,
            projectRoot: file.ok ? (file.value?.projectRoot ?? file.value?.root ?? null) : null,
            teams: [],
          })
        }
        const { teams } = await store.list()
        const runs = meta.runsFor() !== null ? await meta.runsFor().scanRuns({}).catch(() => []) : []
        const teamProjects = new Map()
        for (const location of runs) {
          const teamId = location.run?.teamId
          if (typeof teamId !== 'string') continue
          if (!teamProjects.has(teamId)) teamProjects.set(teamId, new Set())
          teamProjects.get(teamId).add(location.projectKey)
        }
        const unassigned = { projectKey: null, projectRoot: null, teams: [] }
        for (const summary of teams) {
          let full
          try {
            full = (await store.get(summary.id)).team
          } catch {
            continue
          }
          // 归属提示：团队 ext.projectHint（可写）优先，其次读层补的 defaults.projectHint
          const hint = full.ext?.projectHint ?? full.defaults?.projectHint ?? null
          const assigned =
            projects.find((project) => project.projectRoot !== null && hint !== null && String(hint).startsWith(String(project.projectRoot))) ??
            (teamProjects.get(full.id)?.size === 1 ? projects.find((project) => teamProjects.get(full.id).has(project.projectKey)) : undefined)
          const members = []
          for (const member of Array.isArray(full.members) ? full.members : []) {
            const view = await memberSessionView(store.dataDir, full.id, member.id)
            members.push({
              memberId: member.id,
              displayName: member.displayName,
              roleName: member.roleName ?? member.roleId ?? null,
              sessionStatus: view.status,
              sessionId: view.sessionId,
              lastActiveAt: view.lastActiveAt,
              unread: 0,
            })
          }
          const node = { teamId: full.id, name: full.displayName, projectHint: hint, members }
          ;(assigned ?? unassigned).teams.length
            ? (assigned ?? unassigned).teams.push(node)
            : (assigned ?? unassigned).teams.push(node)
        }
        return { projects, unassigned }
      },
    },
    members: {
      // t142：成员**常驻主会话**（bot 名=会话名；任务会话独立）
      chat: (input) => chatWithMember({ store, host: meta.runsFor()?.host ?? null, dataDir: store.dataDir }, input ?? {}),
      chatHistory: (input) => chatHistory(store.dataDir, String(input?.teamId ?? ''), String(input?.memberId ?? ''), { limit: input?.limit, before: input?.before ?? null }),
      session: (input) => memberSessionView(store.dataDir, String(input?.teamId ?? ''), String(input?.memberId ?? '')),
      // t124：成员聚合详情（成员定义 + 角色默认 + 记忆/审计 + 最近 run session）
      get: (input) => memberDetail(store, meta.runsFor(), input ?? {}),
      // t115/G5：换角色（更新 roleId/roleName + 重新解析 tools/skills；不触碰 run.json 的历史快照）
      setRole: (input) => setMemberRole(store, input ?? {}),
      upsert: async (input) => {
        // t198：成员 profile（能力自带）；仅传 roleId 时在创建时快照角色为 profile
        const next = { ...(input ?? {}) }
        const member = next.member !== null && typeof next.member === 'object' ? { ...next.member } : null
        if (member !== null) {
          let existing = null
          try {
            const { team } = await store.get(String(next.teamId ?? ''))
            existing = (team.members ?? []).find((item) => item.id === member.id) ?? null
          } catch {
            existing = null
          }
          if (member.profile !== null && member.profile !== undefined) {
            member.profile = await normalizeProfile(store.dataDir, member.profile)
          } else if (existing?.profile !== undefined && existing?.profile !== null) {
            member.profile = existing.profile
          } else if (typeof member.roleId === 'string' && member.roleId !== '') {
            const role = await getRole(store.dataDir, member.roleId).catch(() => null)
            const snapshot = role === null ? null : profileFromRole(role)
            if (snapshot !== null) member.profile = { ...snapshot, fromRole: undefined, roleId: member.roleId }
          }
          next.member = member
        }
        // t124：先做跨表规则（skills ⊆ 角色），再走 store 的 CAS+审计
        const result = await upsertMemberWithRules(store, next)
        const team = await withMemberContracts(store.dataDir, { members: [result.member] })
        return { ...result, member: team.members[0] }
      },
      remove: (input) => store.removeMember(input),
      /** t159：成员列表（含契约字段，供树/列表/编辑器列表用）。 */
      list: async (input) => {
        const { team } = await store.get(String(input?.teamId ?? ''))
        const enriched = await withMemberContracts(store.dataDir, team)
        return { teamId: team.id, members: enriched.members }
      },
      /** t159：改名（只改 displayName）。 */
      rename: (input) => renameMember(store, input ?? {}),
      /** t159：启用/停用。 */
      setEnabled: (input) => setMemberEnabled(store, input ?? {}),
      /** t159：成员计数（active/disabled/byRole）。 */
      summary: (input) => memberSummary(store, input ?? {}),
      /** t159：主动重建成员主会话（generation+1，下次 chat 以 -r<n> 重建）。 */
      rebuildSession: async (input) => {
        const teamId = String(input?.teamId ?? '')
        const memberId = String(input?.memberId ?? '')
        const { team } = await store.get(teamId)
        const exists = (Array.isArray(team.members) ? team.members : []).some((member) => member.id === memberId)
        if (!exists) throw new TcError('tc/not-found', `成员 ${memberId} 不在团队 ${teamId}`, { teamId, memberId })
        return rebuildMemberSession(store.dataDir, teamId, memberId)
      },
    },
    audit: {
      // 兼容：UI 用扁平 `{teamId, action, summary}`，store 需要 `{teamId, entry:{action, summary}}`
      append: (input) => {
        const value = input ?? {}
        if (value.entry !== undefined && value.entry !== null) return store.appendAudit(value)
        const { teamId, action, summary, actor, ...rest } = value
        return store.appendAudit({
          teamId,
          ...(value.expectedRevision === undefined ? {} : { expectedRevision: value.expectedRevision }),
          ...(actor === undefined ? {} : { actor }),
          entry: { ...rest, ...(action === undefined ? {} : { action }), ...(summary === undefined ? {} : { summary }) },
        })
      },
      read: (teamId, options) => store.readAudit(teamId, options),
      /** t159：最近 N 条审计（尾部），供成员/团队详情展示。 */
      recent: async (input) => {
        const teamId = String(input?.teamId ?? '')
        const limit = Number.isInteger(input?.limit) && input.limit > 0 ? Math.min(input.limit, 200) : 20
        const result = await store.readAudit(teamId, { limit })
        return result
      },
    },
    roles: {
      // t145：内置角色目录（plugin/builtin/roles/**）；catalog 只读，install 复制为用户角色
      catalog: async () => {
        const builtinDir = meta.builtinRolesDir ?? fileURLToPath(new URL('./builtin/roles/', import.meta.url))
        const skillsCatalog = await catalogSkills(store.dataDir).catch(() => ({ items: [] }))
        const loaded = await loadBuiltinRoles(builtinDir, { logger: meta.logger ?? (() => {}), knownSkills: skillsCatalog.items.map((item) => item.id) })
        const installedIds = new Set()
        const dir = join(store.dataDir, 'roles')
        const files = await (await import('node:fs/promises')).readdir(dir).catch(() => [])
        for (const file of files) if (file.endsWith('.json')) installedIds.add(file.slice(0, -5))
        return catalogView(loaded, installedIds)
      },
      catalogItem: async (input) => {
        const builtinDir = meta.builtinRolesDir ?? fileURLToPath(new URL('./builtin/roles/', import.meta.url))
        const skillsCatalog = await catalogSkills(store.dataDir).catch(() => ({ items: [] }))
        const loaded = await loadBuiltinRoles(builtinDir, { logger: meta.logger ?? (() => {}), knownSkills: skillsCatalog.items.map((item) => item.id) })
        const role = loaded.roles.get(String(input?.id ?? ''))
        if (role === undefined) throw new TcError('tc/not-found', `内置角色 ${String(input?.id ?? '')} 不存在`, { id: input?.id ?? null })
        return role
      },
      install: async (input) => {
        const builtinDir = meta.builtinRolesDir ?? fileURLToPath(new URL('./builtin/roles/', import.meta.url))
        return installBuiltinRoles({ builtinDir, dataDir: store.dataDir, roleIds: input?.roleIds ?? [], logger: meta.logger ?? (() => {}) })
      },
      /** 只读镜像预览（不写盘）。 */
      mirrorPreview: async () => {
        const source = await readRolesSource(meta.rolesSource)
        const plan = await planMirror(source, { dataDir: store.dataDir })
        return { summary: plan.summary, text: formatPlan(plan) }
      },
      /** 落盘（人工确认后调用；`roles.json` 始终只读）。 */
      mirrorApply: async () => {
        const source = await readRolesSource(meta.rolesSource)
        const plan = await planMirror(source, { dataDir: store.dataDir })
        const result = await applyMirror(plan)
        return { written: result.written, skipped: result.skipped, indexRevision: result.indexRevision }
      },
      // t51：角色 CRUD —— 只写 store 的 roles/<id>.json，绝不写 agent-roles/roles.json
      list: () => listRoles(store.dataDir),
      get: (roleId) => getRole(store.dataDir, roleId),
      // t176：skills 必须存在于 catalog（DSH 内置或自定义）
      create: async (input) => {
        if (Array.isArray(input?.skills) && input.skills.length > 0) await assertKnownSkills(store.dataDir, input.skills.map(String))
        return createRole(store.dataDir, input)
      },
      update: async (roleId, patch) => {
        if (Array.isArray(patch?.skills) && patch.skills.length > 0) await assertKnownSkills(store.dataDir, patch.skills.map(String))
        return updateRole(store.dataDir, roleId, patch)
      },
      delete: (roleId) => deleteRole(store, roleId),
      duplicate: (roleId) => duplicateRole(store.dataDir, roleId),
      bind: (input) => bindRole(store, input),
      // t176：DSH skills 目录（只读扫描）+ 自定义技能导入/删除
      skills: {
        catalog: () => catalogSkills(store.dataDir),
        import: (input) => importSkill(store.dataDir, input ?? {}),
        delete: (input) => deleteSkill(store.dataDir, input?.id ?? input?.skillId),
      },
    },
    // S4-G7：写范围调度状态（排队/活跃；自动启动的完整生命周期接入待下一轮，见 03 §44）
    scheduler: {
      status: (input) => {
        const runs = meta.runsFor()
        if (runs === null || typeof runs.schedulerStatus !== 'function') {
          return { mode: 'unavailable', active: [], queued: [], counts: { active: 0, queued: 0 }, reason: '拉起链路未就绪，调度器不可用' }
        }
        return runs.schedulerStatus(input?.projectKey ?? null)
      },
    },

    // S4-G12：记忆治理（team/member/project 的 jsonl；删除留 memory-audit）
    memory: {
      list: (input) => listMemory(store.dataDir, input ?? {}),
      delete: (input) => deleteMemory(store.dataDir, input ?? {}),
      export: (input) => exportMemory(store.dataDir, input ?? {}),
      audit: (input) => readMemoryAudit(store.dataDir, input ?? {}),
    },
    // t115/G8：团队模板库（/templates/<id>.json）
    templates: {
      list: () => listTemplates(store.dataDir),
      save: (input) => saveTemplate(store, input ?? {}),
      apply: (input) => applyTemplate(store, input ?? {}),
      delete: (input) => deleteTemplate(store.dataDir, input ?? {}),
    },
    // t115/G13：上下文可视化（推导 + unknown）
    context: {
      summary: (input) => contextSummary(store.dataDir, input ?? {}),
    },
    // t104/G1：收件箱（runs/<k>/<runId>/inbox.json，最多 500 条）
    inbox: {
      list: (input) => listInbox(store.dataDir, input ?? {}),
      ack: (input) => ackInbox(store.dataDir, input ?? {}),
      markAll: (input) => markAllInbox(store.dataDir, input ?? {}),
    },
    // t104/G2：审批/提问卡（接得到才返回，接不到 unsupported:true + 原因）
    approvals: {
      // t171：桥入口（复用 lib/ask.js 的成员提问逻辑；无 runId 时挂到团队最近一次 run）
      ask: (input) => askQuestion({ store, runs: meta.runsFor(), dataDir: store.dataDir }, input ?? {}),
      list: async (input) => {
        const options = input ?? {}
        return listApprovals(
          {
            dataDir: store.dataDir,
            scanRuns: (filter) => requireRuns().scanRuns(filter ?? {}),
            readMessages: (projectKey, runId) => requireRuns().readMessages(projectKey, runId),
            appendMessage: (projectKey, runId, entry) => requireRuns().appendMessage(projectKey, runId, entry),
            boardPending:
              meta.runsFor() !== null && typeof meta.runsFor().host?.boardTasks === 'function'
                ? async (runId) => {
                    const tasks = await meta.runsFor().host.boardTasks(runId)
                    return (Array.isArray(tasks) ? tasks : []).filter((task) => task?.status !== 'completed')
                  }
                : null,
          },
          options,
        )
      },
      answer: async (input) =>
        answerApproval(
          {
            dataDir: store.dataDir,
            scanRuns: (filter) => requireRuns().scanRuns(filter ?? {}),
            readMessages: (projectKey, runId) => requireRuns().readMessages(projectKey, runId),
            appendMessage: (projectKey, runId, entry) => requireRuns().appendMessage(projectKey, runId, entry),
          },
          input ?? {},
        ),
      reject: async (input) =>
        rejectApproval(
          {
            dataDir: store.dataDir,
            scanRuns: (filter) => requireRuns().scanRuns(filter ?? {}),
            readMessages: (projectKey, runId) => requireRuns().readMessages(projectKey, runId),
            appendMessage: (projectKey, runId, entry) => requireRuns().appendMessage(projectKey, runId, entry),
          },
          input ?? {},
        ),
    },
    // t104/G3：用量（derived）与预算（超限只告警）
    usage: {
      summary: async (input) => {
        const options = input ?? {}
        // t147/T1：带 groupBy 时读账本聚合（day|bot|task|model）；不带时保持原有「按 run 推导」
        if (options.groupBy !== undefined) {
          return aggregateUsage(store.dataDir, {
            from: options.from ?? null,
            to: options.to ?? null,
            groupBy: options.groupBy,
            runId: options.runId ?? null,
            projectKey: options.projectKey ?? null,
          })
        }
        const locations = meta.runsFor() !== null ? await requireRuns().scanRuns(options) : []
        return usageSummary(store.dataDir, { runs: locations, readMessages: (projectKey, runId) => requireRuns().readMessages(projectKey, runId) }, options)
      },
      // t147/T1：按天时序（图表用）
      timeseries: (input) => usageTimeseries(store.dataDir, { from: input?.from ?? null, to: input?.to ?? null }),
    },
    budget: {
      get: () => getBudget(store.dataDir),
      set: (input) => setBudget(store.dataDir, input ?? {}),
    },
    // t104/G4：质量闸执行面（拿不到任务板 → unknown，不猜）
    tasks: {
      gate: async (input) => {
        const options = input ?? {}
        return taskGate(
          {
            ...(meta.runsFor() !== null && typeof meta.runsFor().host?.boardTasks === 'function'
              ? { boardTasks: (runId) => meta.runsFor().host.boardTasks(runId) }
              : {}),
          },
          options,
        )
      },
    },
    builder: {
      /** t53：对话式建团队——先校验后写，任一成员非法整体不落库。 */
      apply: (input) => applyDraft(store, input?.draft ?? input),
    },
    data: {
      // t88：聚合计数（原型 views-data / views-teams 会调；口径与 console.snapshot 同源）
      stats: () => dataStats(store),
      // t169：单价配置（元/百万 token；未配置 → configured:false，成本保持 N/A）
      pricing: {
        get: () => getPricingConfig(store.dataDir),
        set: async (input) => {
          const config = await setPricingConfig(store.dataDir, input ?? {})
          const audit = await auditPricingChange(store, { updatedAt: config.updatedAt, count: Object.keys(config.models).length, actor: input?.actor ?? null })
          return { ...(await getPricingConfig(store.dataDir)), audited: audit.audited }
        },
      },
      // t115/G10：CSV 导出（表头固定、ISO 时间、空数据也给表头）
      exportCsv: (input) => exportCsv(store.dataDir, input ?? {}),
      // t51：数据面（导出/导入/清空示例）
      export: () => exportData(store),
      import: (input) => importData(store, input),
      clearSample: () => clearSample(store),
    },
    runs: {
      launch: (input) => requireRuns().launch(input),
      reconcileTasks: (input) => requireRuns().reconcileTasks(input ?? {}),
      /** t193：一次 scanRuns 返回所有项目的 run（替代前端逐项目 runs.list）。 */
      listAll: async () => {
        const runs = requireRuns()
        const locations = await runs.scanRuns({})
        return locations.map((location) => ({
          ...location.run,
          projectKey: location.run.projectKey ?? location.projectKey,
          projectRoot: location.run.projectRoot ?? location.path ?? null,
        })).sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))
      },
      approve: (projectKey, runId, options) => requireRuns().approve(projectKey, runId, options),
      pause: (projectKey, runId) => requireRuns().pause(projectKey, runId),
      resume: (projectKey, runId) => requireRuns().resume(projectKey, runId),
      stop: (projectKey, runId) => requireRuns().stop(projectKey, runId),
      delete: (projectKey, runId) => requireRuns().delete(projectKey, runId),
      /** t53：真实投递（队长/成员/@all），失败把错误原文写进 messages.jsonl。 */
      sendMessage: (input) => requireRuns().sendMessage(input),
      /** t120：单个成员会话历史（只读 team-console 记录；恒 partial + 原因，不编造转录）。 */
      memberMessages: (input) => requireRuns().memberMessages(input ?? {}),
      /** S4-G6：运行 Goal 与验收项（逐条勾选）。 */
      setGoal: (input) => requireRuns().setGoal(input ?? {}),
      getGoal: (input) => requireRuns().getGoal(input ?? {}),
      get: (projectKey, runId) => requireRuns().get(projectKey, runId),
      list: (projectKey) => requireRuns().list(projectKey),
      readEvents: (projectKey, runId) => requireRuns().readEvents(projectKey, runId),
      readMessages: (projectKey, runId) => requireRuns().readMessages(projectKey, runId),
      /** t159：看板/协作一次拿全（run + 事件 + 消息），不新增存储。 */
      // t182：blocked 持久化 + proof + worktree GC
      block: async (input) => {
        const runs = requireRuns()
        const run = await runs.get(input?.projectKey ?? '', String(input?.runId ?? ''))
        const blocked = { reason: String(input?.reason ?? '需要人工输入'), at: new Date().toISOString(), taskId: input?.taskId ?? null }
        const updated = await runs.setBlocked(run.projectKey, run.id, blocked)
        return { runId: run.id, state: updated.state, blocked: updated.blocked }
      },
      resolveBlock: async (input) => {
        const runs = requireRuns()
        const run = await runs.get(input?.projectKey ?? '', String(input?.runId ?? ''))
        let updated = await runs.setBlocked(run.projectKey, run.id, null)
        // setBlocked(null) 只清字段，不会把 paused 恢复成 running；blocked 解除即视为恢复
        if (updated.state === 'paused') {
          try { updated = await runs.resume(run.projectKey, run.id) } catch { /* resume 失败保留 paused，由 UI 显示 */ }
        }
        return { runId: run.id, state: updated.state, blocked: null }
      },
      proof: async (input) => {
        const runs = requireRuns()
        const run = await runs.get(input?.projectKey ?? '', String(input?.runId ?? ''))
        const projectKey = run.projectKey
        const runDir = join(store.dataDir, 'runs', projectKey, run.id)
        const workspacePath = input?.workspacePath ?? join(runDir, 'wt', String(input?.taskId ?? ''))
        return collectProof({ runDir, taskId: String(input?.taskId ?? ''), workspacePath, evidenceFiles: Array.isArray(input?.evidenceFiles) ? input.evidenceFiles : [] })
      },
      gc: async (input) => {
        const runs = requireRuns()
        const run = await runs.get(input?.projectKey ?? '', String(input?.runId ?? ''))
        const projectKey = run.projectKey
        const project = await getProject({ store, runs, dataDir: store.dataDir }, { projectKey })
        const runDir = join(store.dataDir, 'runs', projectKey, run.id)
        return gcWorktrees({ rootPath: project.project.rootPath ?? project.project.root ?? null, runDir, runId: run.id, logger: meta.logger ?? (() => {}) })
      },
      /**
       * t182：blocked 超时 / maxTurns 超限巡检 → 自动 pause + incident（不假装 running）。
       * @param {{timeoutMs?: number, nowMs?: number}} input
       */
      blockedSweep: async (input = {}) => {
        const runs = requireRuns()
        const timeoutMs = Number.isFinite(input.timeoutMs) ? input.timeoutMs : 30 * 60 * 1000
        const nowMs = Number.isFinite(input.nowMs) ? input.nowMs : Date.now()
        const locations = await runs.scanRuns({})
        const affected = []
        for (const location of locations) {
          const run = location.run
          if (run.state !== 'paused' && run.state !== 'running') continue
          const blockedAt = run.blocked?.at ? Date.parse(run.blocked.at) : null
          let action = null
          if (blockedAt !== null && nowMs - blockedAt > timeoutMs) action = 'blocked-timeout'
          if (action === null) {
            const messages = await runs.readMessages(location.projectKey, run.id).catch(() => [])
            const userTurns = messages.filter((message) => message.kind === 'user-message').length
            const maxTurns = Number.isFinite(input.maxTurns) ? input.maxTurns : 200
            if (userTurns > maxTurns) action = 'max-turns'
          }
          if (action === null) continue
          if (run.state === 'running') await runs.pause(location.projectKey, run.id).catch(() => null)
          await runs.setBlocked(location.projectKey, run.id, {
            reason: action === 'blocked-timeout' ? `blocked 超过 ${Math.round(timeoutMs / 60000)} 分钟未处理` : '超过 maxTurns 上限',
            at: new Date(nowMs).toISOString(),
            taskId: run.blocked?.taskId ?? null,
          }).catch(() => null)
          await runs.appendMessage(location.projectKey, run.id, { from: 'host', kind: 'incident', content: action }).catch(() => null)
          affected.push({ runId: run.id, projectKey: location.projectKey, action })
        }
        return { affected, timeoutMs, checkedAt: new Date(nowMs).toISOString() }
      },
      snapshot: async (input) => {
        const runs = requireRuns()
        const wanted = String(input?.runId ?? '')
        const locations = await runs.scanRuns(input?.projectKey === undefined ? {} : { projectKey: input.projectKey })
        const hit = wanted === '' ? locations[0] : locations.find((item) => item.run?.id === wanted)
        if (hit === undefined) throw new TcError('tc/not-found', wanted === '' ? '当前没有运行' : `运行 ${wanted} 不存在`, { runId: wanted })
        const projectKey = hit.projectKey ?? hit.run?.projectKey ?? null
        const run = await runs.get(projectKey, hit.run.id)
        const events = await runs.readEvents(projectKey, run.id).catch(() => [])
        const messages = await runs.readMessages(projectKey, run.id).catch(() => [])
        // 看板/协作期望一次拿全：members/tasks/metrics 直接来自 run 快照，缺失给空值不编造
        return {
          run,
          members: Array.isArray(run.members) ? run.members : [],
          tasks: Array.isArray(run.tasks) ? run.tasks : [],
          metrics: run.metrics ?? null,
          events,
          messages,
        }
      },
      /** t159：事件时间线（回放/时间轴用）。 */
      timeline: async (input) => {
        const runs = requireRuns()
        // 透传 projectKey：跨项目同名 runId 不能靠位置猜（t158 复核发现）
        const locations = await runs.scanRuns(input?.projectKey === undefined ? {} : { projectKey: input.projectKey })
        const wanted = String(input?.runId ?? '')
        const hit = wanted === '' ? locations[0] : locations.find((item) => item.run?.id === wanted)
        if (hit === undefined) throw new TcError('tc/not-found', `运行 ${wanted} 不存在`, { runId: wanted })
        const projectKey = hit.projectKey ?? hit.run?.projectKey ?? null
        return { runId: hit.run.id, items: await runs.readEvents(projectKey, hit.run.id).catch(() => []) }
      },
      /** t159：重投最近一次失败的 user 消息（写新消息记录，不改旧记录）。 */
      retryMessage: async (input) => {
        const runs = requireRuns()
        const messageId = String(input?.messageId ?? '')
        if (messageId === '') throw new TcError('tc/validation', 'messageId 必填')
        const locations = await runs.scanRuns({})
        const wanted = String(input?.runId ?? '')
        const hit = wanted === '' ? locations[0] : locations.find((item) => item.run?.id === wanted)
        if (hit === undefined) throw new TcError('tc/not-found', `运行 ${wanted} 不存在`, { runId: wanted })
        const projectKey = hit.projectKey ?? hit.run?.projectKey ?? null
        const messages = await runs.readMessages(projectKey, hit.run.id).catch(() => [])
        const source = messages.find((item) => item.id === messageId)
        if (source === undefined) throw new TcError('tc/not-found', `消息 ${messageId} 不存在`, { runId: hit.run.id, messageId })
        if (source.deliveryState !== 'failed') throw new TcError('tc/validation', '只有投递失败的消息可以重投', { messageId, deliveryState: source.deliveryState ?? null })
        return runs.sendMessage({ projectKey, runId: hit.run.id, to: source.to ?? '', text: source.text ?? '' })
      },
      /** t159：兼容别名（旧 UI 用 runs.abort）。 */
      abort: (projectKey, runId) => requireRuns().stop(projectKey, runId),
    },
  }
}

/**
 * M2-d 验收自检（默认关闭，config.selfTest = 'launch-2' 才跑）：
 * 建 2 人团队 → launch(staged) → approve(真起两个 subagent) → 官方板派 1 个任务 →
 * pause → resume（只唤醒有未收尾任务的成员）→ 记录证据 → stop。
 * 结果写 `$TC/selftest/last-run.json` 与 `.log`，供评审复现。
 */
async function runSelfTest({ store, runs, host, logger }) {
  const steps = []
  const record = { at: new Date().toISOString(), ok: false, steps, runId: null }
  const log = (line) => logger(`[team-console:selftest] ${line}`)
  try {
    const teamName = `M2-d 演示组 ${new Date().toISOString().slice(11, 19)}`
    const team = await store.create({
      displayName: teamName,
      description: 'M2-d 真拉起自检（可删）',
      goal: '验证 2 人最小拉起链路',
      members: [
        { displayName: 'architect', roleId: 'architect' },
        { displayName: 'qa-engineer', roleId: 'qa-engineer' },
      ],
      ext: { selfTest: true, demo: true },
    })
    steps.push({ step: 'team.create', ok: true, teamId: team.team.id, members: team.team.members.length })
    log(`团队 ${team.team.id} 已建（2 成员）`)

    const staged = await runs.launch({ teamId: team.team.id, projectKey: 'selftest', actor: 'selftest' })
    record.runId = staged.id
    steps.push({ step: 'runs.launch', ok: true, runId: staged.id, state: staged.state })
    if (staged.state !== 'staged' || staged.members.some((member) => member.sessionId !== null)) {
      throw new Error('launch 产生了会话或状态不是 staged（违反第二道闸）')
    }
    log(`Run ${staged.id} staged（无会话）`)

    // t39：先在官方板上建 1 条任务，让成员首轮 team_task_list 能查到（0 条也算链路通，但 1 条更能证明）
    const boardParent = host.pickParent()
    let seededTask = null
    try {
      seededTask = await host.createTaskOnly(boardParent, {
        subject: '自检任务：认领并回报',
        description: 'M2-d 自检用：用 team_task_list 查到本任务，再决定是否 claim。只回一句话。',
      })
      steps.push({ step: 'agentTeams.createTask(seed)', ok: true, taskId: seededTask.id })
      log(`官方板已种入任务 ${seededTask.id}`)
    } catch (error) {
      steps.push({ step: 'agentTeams.createTask(seed)', ok: false, error: `${error?.message ?? error}` })
    }

    const approveStarted = Date.now()
    const running = await runs.approve('selftest', staged.id)
    const approveMs = Date.now() - approveStarted
    steps.push({
      step: 'runs.approve',
      ok: running.state === 'running',
      state: running.state,
      approveMs,
      sessions: running.members.map((member) => ({
        memberId: member.memberId,
        roleId: member.roleId,
        sessionId: member.sessionId,
        messageId: member.messageId,
        model: member.model,
      })),
    })
    if (running.state !== 'running') throw new Error(`approve 后状态为 ${running.state}`)
    log(`Run running：${running.members.map((member) => `${member.roleId}=${member.sessionId}`).join(' , ')}`)

    // 等成员首轮结果落进 messages（最多 25s，不阻塞自检结论）
    // t37：先等成员产出，再做暂停/恢复（否则会在首轮前被中断，拿不到文本）
    const deadline = Date.now() + 60_000
    let messages = []
    while (Date.now() < deadline) {
      messages = await runs.readMessages('selftest', staged.id)
      const results = messages.filter((entry) => entry.kind === 'result')
      if (results.length >= running.members.length) break
      await new Promise((resolve) => setTimeout(resolve, 1000))
    }

    // 官方任务板：给 architect 派一个任务（resume 用它判断「未收尾」）
    const arch = running.members.find((member) => member.roleId === 'architect')
    const parent = host.pickParent()
    let task = null
    if (arch?.sessionId) {
      try {
        try {
          task = await host.claimTask(parent, {
            taskId: seededTask.id,
            expectedRevision: seededTask.revision,
            ownerSessionId: arch.sessionId,
          })
        } catch (claimError) {
          // t43：成员可能已自己认领（revision 变了）→ 读最新视图；谁认领都算链路通。
          if (!/stale team task/.test(String(claimError?.message ?? ''))) throw claimError
          const current = host.getTask(parent, seededTask.id)
          task = { ...current, claimFixed: false, claimedByMember: true }
        }
        steps.push({ step: 'agentTeams.createTask+claim', ok: true, taskId: task.id, owner: task.ownerId })
        log(`官方任务板任务 ${task.id} 已派给 architect`)
      } catch (error) {
        steps.push({ step: 'agentTeams.createTask+claim', ok: false, error: `${error?.message ?? error}` })
        log(`任务板派单失败（不影响拉起结论）：${error?.message ?? error}`)
      }
    }

    const paused = await runs.pause('selftest', staged.id)
    // t70：留证——pause 落盘后的 run.json 原样快照（与 stopped 快照同一文件，便于对照）
    snapshotEvidence(join(store.dataDir, 'selftest'), runs.runFile('selftest', staged.id), staged.id + '-paused.json')
    steps.push({ step: 'runs.pause', ok: paused.state === 'paused', state: paused.state })
    log(`Run paused；成员状态 ${paused.members.map((member) => `${member.roleId}:${member.status}`).join(' , ')}`)

    const resumed = await runs.resume('selftest', staged.id)
    steps.push({
      step: 'runs.resume',
      ok: resumed.state === 'running',
      state: resumed.state,
      woken: resumed.members.filter((member) => member.status === 'running').map((member) => member.roleId),
      idle: resumed.members.filter((member) => member.status !== 'running').map((member) => member.roleId),
    })
    log(`Run resumed；被唤醒 ${resumed.members.filter((m) => m.status === 'running').length} 人`)


    steps.push({
      step: 'member.messages',
      ok: messages.filter((entry) => entry.kind === 'result').length > 0,
      messageCount: messages.length,
      results: messages
        .filter((entry) => entry.kind === 'result')
        .map((entry) => ({
          memberId: entry.from,
          sessionId: entry.sessionId ?? null,
          stopReason: entry.stopReason ?? null,
          chars: String(entry.content ?? '').length,
          preview: String(entry.content ?? '').slice(0, 200),
        })),
    })
    log(`成员消息 ${messages.length} 条（result ${messages.filter((e) => e.kind === 'result').length} 条）`)

    const stopped = await runs.stop('selftest', staged.id)
    snapshotEvidence(join(store.dataDir, 'selftest'), runs.runFile('selftest', staged.id), staged.id + '-stopped.json')
    steps.push({ step: 'runs.stop', ok: stopped.state === 'stopped', state: stopped.state })
    record.ok = steps.every((step) => step.ok !== false)
    record.state = stopped.state
    log(`Run stopped；自检 ${record.ok ? '通过' : '有失败步骤'}`)
  } catch (error) {
    record.error = { message: error?.message ?? String(error), code: error?.code ?? null, stack: error?.stack ?? null }
    steps.push({ step: 'selftest', ok: false, error: `${error?.message ?? error}`, code: error?.code ?? null })
    log(`自检失败：${error?.message ?? error}`)
    if (record.runId) {
      try {
        await runs.stop('selftest', record.runId)
      } catch {
        /* 已失败 */
      }
    }
  }
  const dir = join(store.dataDir, 'selftest')
  await ensureDir(dir)
  await atomicWriteJson(join(dir, 'last-run.json'), record)
  return record
}

/** SubagentResult → 纯文本。 */
const resultText = (result) =>
  (result?.output ?? [])
    .filter((block) => block?.type === 'text')
    .map((block) => block.text)
    .join('\n')

/**
 * t34 诊断：同一 provider/模型下，用 4 个变体二分定位「成员首轮 refusal」。
 *   v0 空白（不加任何注入）· v1 只加 systemPrompt.section · v2 只加 tools.restrict · v3 当前完整注入
 * 结果写 `$TC/selftest/diag.json`（每个变体的 sessionId / stopReason / 输出前 200 字）。
 */
async function runDiagnostics({ store, runs, host, logger }) {
  const roleResult = await readJsonFile(join(store.dataDir, 'roles', 'architect.json'))
  const role = roleResult.ok ? roleResult.value : { tools: ['read'], prompt: '你是架构师。' }
  const parent = host.pickParent()
  const provider = host.pickProvider()
  const parentPreset = parent?.session?.header?.agentPreset ?? null
  const prompt = '只回复两个字符：OK。不要调用任何工具。'
  const variants = [
    { id: 'v0-blank', install: null },
    {
      id: 'v1-section',
      install: (childCtx) => {
        childCtx.systemPrompt.section({ name: 'tc-diag/role', order: 40, text: `【角色】\n${role.prompt}` })
        childCtx.systemPrompt.section({ name: 'tc-diag/project', order: 46, text: '【运行上下文】诊断用。' })
      },
    },
    {
      id: 'v2-restrict',
      install: (childCtx) => {
        childCtx.tools.restrict({ allow: [...(role.tools ?? ['read']), ...TEAM_TOOLS], deny: ['reassign_task'] })
      },
    },
    { id: 'v3-full', install: role.install ?? null },
    // t34 追加：同一空白请求，只补 agentPreset（父会话的 preset / 显式 standard）
    { id: 'v4-preset-parent', install: null, agentPreset: parentPreset },
    { id: 'v5-preset-standard', install: null, agentPreset: 'standard' },
  ]
  const results = []
  for (const variant of variants) {
    const startedAt = Date.now()
    try {
      const spawned = await host.spawnMember({
        provider,
        label: `tc-diag:${variant.id}`,
        prompt,
        parent,
        signal: new AbortController().signal,
        install: variant.install ?? (() => {}),
      })
      const outcome = await Promise.race([
        spawned.result.then((result) => ({ result })),
        new Promise((resolve) => setTimeout(() => resolve({ timeout: true }), 40_000)),
      ])
      const text = outcome.timeout ? '' : resultText(outcome.result)
      results.push({
        variant: variant.id,
        agentPreset: variant.agentPreset ?? null,
        sessionId: spawned.childId,
        messageId: spawned.messageId ?? null,
        timeout: outcome.timeout === true,
        stopReason: outcome.timeout ? null : (outcome.result?.stopReason ?? null),
        chars: text.length,
        preview: text.slice(0, 200),
        ms: Date.now() - startedAt,
      })
      logger(`[team-console:diag] ${variant.id} stop=${results.at(-1).stopReason} chars=${text.length}`)
    } catch (error) {
      results.push({
        variant: variant.id,
        error: error?.message ?? String(error),
        code: error?.code ?? null,
        ms: Date.now() - startedAt,
      })
      logger(`[team-console:diag] ${variant.id} 失败：${error?.message ?? error}`)
    }
  }
  const record = { at: new Date().toISOString(), provider, parentSessionId: parent.id, parentPreset, prompt, results }
  const dir = join(store.dataDir, 'selftest')
  await ensureDir(dir)
  await atomicWriteJson(join(dir, 'diag.json'), record)
  return record
}

/**
 * 回合内 Host 工具（t35 / 路径①）：
 *   team_console_launch  —— 只建 staged Run（第二道闸的第一道）
 *   team_console_approve —— 真正 startActivation（第二道闸的第二道）
 *   team_console_status  —— 读 Run 状态与成员概要
 * 关键点：这些工具由 agent 在**回合内**调用，执行时 `exec.agent` 就是 initiator，
 * 因此激活天然带回合上下文（t34 的 block 正是因为插件在回合外发起）。
 */
function registerTools(ctx, deps) {
  const { store, runsFor, logger } = deps
  const requireRuns = () => {
    const runs = runsFor()
    if (runs === null) throw new Error('拉起链路未就绪：subagents/agents/agentTeams 不可用')
    return runs
  }
  const text = (value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }]

  /** 等到成员产出第一条 result（最多 25s），供工具返回值里直接带证据。 */
  async function collectOutputs(projectKey, runId, timeoutMs = 25_000) {
    const runs = requireRuns()
    const deadline = Date.now() + timeoutMs
    let messages = []
    while (Date.now() < deadline) {
      messages = await runs.readMessages(projectKey, runId)
      if (messages.some((entry) => entry.kind === 'result')) break
      await new Promise((resolve) => setTimeout(resolve, 1000))
    }
    return messages
      .filter((entry) => entry.kind === 'result')
      .map((entry) => ({
        memberId: entry.from,
        sessionId: entry.sessionId ?? null,
        chars: String(entry.content ?? '').length,
        preview: String(entry.content ?? '').slice(0, 200),
        stopReason: entry.stopReason ?? null,
      }))
  }

  ctx.effect(() =>
    ctx.tools.register({
      name: 'team_console_launch',
      description:
        '在当前会话（队长会话）里发起一次「团队控制台」运行：按团队编制创建 staged Run，不激活任何成员。'
        + '仅当用户明确要求「拉起团队 / 让某成员开始干活 / 起一个运行」时使用；纯查询不要用。'
        + '调用后必须再用 team_console_approve 确认激活（第二道闸）。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['teamId'],
        properties: {
          teamId: { type: 'string', required: true, description: '团队 id（t_xxxxxxxx）' },
          projectRoot: { type: 'string', description: '项目根目录（绝对路径）；用于派生 projectKey 与项目注册' },
          goal: { type: 'string', description: '本次运行的目标/首轮指令（可选，会写进 Run 记录）' },
        },
      },
      output: {
        schema: {
          type: 'object',
          required: true,
          additionalProperties: false,
          properties: {
            runId: { type: 'string', required: true },
            projectKey: { type: 'string', required: true },
            state: { type: 'string', required: true },
            members: {
              type: 'array',
              required: true,
              items: {
                type: 'object',
                required: true,
                additionalProperties: false,
                properties: {
                  name: { type: 'string', required: true },
                  roleId: { type: 'string', required: true },
                  sessionId: { type: 'string' },
                  state: { type: 'string', required: true },
                },
              },
            },
            next: { type: 'string', required: true },
          },
        },
        render: (_args, value) => text(value),
      },
      async execute(args, exec) {
        const runs = requireRuns()
        const run = await runs.launch({
          teamId: args.teamId,
          ...(args.projectRoot ? { projectRoot: args.projectRoot } : {}),
          ...(args.goal ? { goal: args.goal } : {}),
          actor: exec?.agent?.id ?? 'tool',
        })
        logger(`[team-console] team_console_launch → run ${run.id} (staged)`)
        return {
          runId: run.id,
          projectKey: run.projectKey,
          state: run.state,
          members: run.members.map((member) => ({
            name: member.displayName,
            roleId: member.roleId,
            state: member.status,
          })),
          next: `确认后调用 team_console_approve({ runId: "${run.id}", projectKey: "${run.projectKey}" }) 才会真正激活成员`,
        }
      },
    }),
  )

  ctx.effect(() =>
    ctx.tools.register({
      name: 'team_console_approve',
      description:
        '批准一个 staged 的团队控制台 Run 并真正拉起成员（在队长会话的回合内执行，第二道闸）。'
        + '只在用户确认「批准 / 开始 / 拉起」之后调用；返回每个成员的 sessionId 与首个输出摘要。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['runId'],
        properties: {
          runId: { type: 'string', required: true, description: 'team_console_launch 返回的 runId' },
          projectKey: { type: 'string', description: '项目键（launch 已返回；省略则用当前项目根推导）' },
          projectRoot: { type: 'string', description: '项目根目录（用于推导 projectKey）' },
        },
      },
      output: {
        schema: {
          type: 'object',
          required: true,
          additionalProperties: false,
          properties: {
            runId: { type: 'string', required: true },
            state: { type: 'string', required: true },
            parentSessionId: { type: 'string' },
            members: {
              type: 'array',
              required: true,
              items: {
                type: 'object',
                required: true,
                additionalProperties: false,
                properties: {
                  name: { type: 'string', required: true },
                  roleId: { type: 'string', required: true },
                  sessionId: { type: 'string' },
                  state: { type: 'string', required: true },
                },
              },
            },
            outputs: {
              type: 'array',
              required: true,
              items: {
                type: 'object',
                required: true,
                additionalProperties: false,
                properties: {
                  memberId: { type: 'string' },
                  sessionId: { type: 'string' },
                  chars: { type: 'integer', required: true },
                  preview: { type: 'string', required: true },
                  stopReason: { type: 'string' },
                },
              },
            },
          },
        },
        render: (args, value) =>
          text({
            runId: value.runId,
            state: value.state,
            members: value.members,
            outputs: value.outputs,
          }),
      },
      async execute(args, exec) {
        const runs = requireRuns()
        const projectKey =
          args.projectKey ??
          (args.projectRoot ? projectKeyOf(args.projectRoot) : undefined)
        if (projectKey === undefined) throw new Error('需要 projectKey 或 projectRoot')
        const run = await runs.approve(projectKey, args.runId, { agent: exec?.agent ?? null })
        // t38：approve 不阻塞——立即返回，成员结果用 team_console_status 轮询。
        const outputs = []
        logger(`[team-console] team_console_approve → run ${run.id} ${run.state}，输出 ${outputs.length} 条`)
        return {
          runId: run.id,
          state: run.state,
          ...(run.parentSessionId ? { parentSessionId: run.parentSessionId } : {}),
          members: run.members.map((member) => ({
            name: member.displayName,
            roleId: member.roleId,
            ...(member.sessionId ? { sessionId: member.sessionId } : {}),
            state: member.status,
          })),
          outputs,
        }
      },
    }),
  )

  ctx.effect(() =>
    ctx.tools.register({
      name: 'team_console_status',
      description: '读取一个团队控制台 Run 的状态、成员 sessionId 与最近输出（只读）。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['runId'],
        properties: {
          runId: { type: 'string', required: true },
          projectKey: { type: 'string', required: true, description: '项目键（launch 返回值）' },
        },
      },
      output: {
        schema: { type: 'object', required: true, additionalProperties: true },
        render: (_args, value) => text(value),
      },
      async execute(args) {
        const runs = requireRuns()
        const run = await runs.get(args.projectKey, args.runId)
        const messages = await runs.readMessages(args.projectKey, args.runId)
        return {
          runId: run.id,
          state: run.state,
          members: run.members.map((member) => ({
            name: member.displayName,
            roleId: member.roleId,
            sessionId: member.sessionId ?? null,
            state: member.status,
          })),
          results: messages.filter((entry) => entry.kind === 'result').map((entry) => ({
            sessionId: entry.sessionId,
            chars: String(entry.content ?? '').length,
            preview: String(entry.content ?? '').slice(0, 200),
            stopReason: entry.stopReason ?? null,
          })),
        }
      },
    }),
    // t147/T2：成员主动向用户提问（写 messages.jsonl + inbox，等待 approvals.answer）
    tools.register({
      name: 'team_console_ask',
      description: '向用户提问并等待回答（写入运行消息与收件箱；用户回答后你会收到回复）。用于需要人工决策的阻塞点。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['teamId', 'memberId', 'question', 'runId'],
        properties: {
          teamId: { type: 'string', required: true },
          memberId: { type: 'string', required: true },
          runId: { type: 'string', required: true },
          projectKey: { type: 'string', description: '项目键（可省略，Host 会按 runId 定位）' },
          question: { type: 'string', required: true, description: '要问用户的问题' },
          options: { type: 'array', items: { type: 'string' }, description: '可选项（最多 10 个）' },
        },
      },
      output: {
        schema: { type: 'object', required: true, additionalProperties: true },
        render: (_args, value) => text(value),
      },
      async execute(args) {
        const runs = requireRuns()
        const result = await askQuestion(
          { store, runs, dataDir: store.dataDir },
          {
            teamId: String(args.teamId ?? ''),
            memberId: String(args.memberId ?? ''),
            runId: String(args.runId ?? ''),
            question: String(args.question ?? ''),
            ...(args.projectKey === undefined ? {} : { projectKey: String(args.projectKey) }),
            ...(Array.isArray(args.options) ? { options: args.options } : {}),
          },
        )
        return { questionId: result.questionId, inboxId: result.inboxId, status: 'asked', runId: result.runId }
      },
    }),
  )
}

/**
 * Host 半入口。
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{ dataDir?: string, lockStaleMs?: number, selfTest?: string, rolesSource?: string } | undefined} config
 */
export function apply(ctx, config) {
  const defaultDataDir = resolveDataDir('')
  const dataDir = resolveDataDir(config?.dataDir)
  const rolesSource =
    typeof config?.rolesSource === 'string' && config.rolesSource !== ''
      ? expandHome(config.rolesSource)
      : join(dshHome(), ...ROLES_SOURCE_RELATIVE)
  const logger = (line) => {
    try {
      ctx.logger?.info?.(line)
    } catch {
      /* 日志不可用不影响主流程 */
    }
  }

  const store = new TeamConsoleStore({
    dataDir,
    version: PACKAGE_VERSION,
    producer: `team-console/${PACKAGE_VERSION}`,
    lockStaleMs: Number.isInteger(config?.lockStaleMs) ? config.lockStaleMs : undefined,
    logger: (event) => logger(`[team-console] ${JSON.stringify(event)}`),
  })
  store.ready = store.init().catch(() => {})

  /** @type {RunManager | null} */
  let runs = null
  let host = null
  try {
    host = createAgentHost(ctx, { logger })
    runs = new RunManager({
      store,
      host,
      logger,
      // t104/G1：事件 → 收件箱（只订阅白名单类型；失败不影响主流程）
      onEvent: async (run, type, detail) => {
        const entry = inboxEntryFromEvent(run, type, detail)
        if (entry !== null) await appendInbox(store.dataDir, entry)
      },
    })
  } catch (error) {
    logger(`拉起链路不可用（退化为只读控制台）：${error?.message ?? error}`)
  }

  // t78：静态 UI（prototype → plugin/public）。面板 iframe 原样复用同一套页面样式，
  // auth 与 DSH 静态前端一致（anonymous：同源页面资源不发 Bearer 头也能加载）；
  // 数据仍走 /api/team-console/api（由 Connection 认证栅栏保护）。
  try {
    const publicDir = fileURLToPath(new URL('./public/', import.meta.url))
    if (typeof ctx.inject === 'function') {
      ctx.inject(['webServer'], (scope) => {
        scope.effect(() => scope.webServer.register(uiRoute(publicDir)))
      })
    }
  } catch (error) {
    logger(`静态 UI 路由注册失败：${error?.message ?? error}`)
  }

  const service = createService(store, {
    logger,
    defaultDataDir,
    rolesSource,
    runsFor: () => runs,
    selfTest: config?.selfTest ?? null,
  })
  ctx.effect(() => ctx.provide('teamConsole', service), '@local/dsh-team-console: service')
  // t204：启动时播种内置团队（幂等；失败只记日志，不阻塞）
  // 测试环境（node --test 设置 NODE_TEST_CONTEXT）不自动播种，避免与临时目录清理竞态
  if (typeof store.ready?.then === 'function' && process.env.NODE_TEST_CONTEXT === undefined) {
    store.ready
      .then(() => seedBuiltinTeams({ store, builtinDir: fileURLToPath(new URL("./builtin/roles/", import.meta.url)), logger }))
      .then((result) => logger(`[team-console] 内置团队播种：seeded=${result.seeded.length} skipped=${result.skipped.length}`))
      .catch((error) => logger(`[team-console] 内置团队播种失败：${error?.message ?? error}`))
  }

  // Client 半读取只读控制台的唯一桥：同一包内的 JSON POST 路由，
  // 不复制业务逻辑，只把现有 teamConsole Service 方法原样暴露给浏览器。
  // 路由注册属于 Host 资源，卸载时由 effect 释放；未加载 connection 的环境跳过。
  ctx.inject(['connection'], (scope) => {
    scope.effect(
      () =>
        scope.connection.fetch.register({
          path: API_ROUTE_PATH,
          methods: ['POST'],
          requestBody: 'buffered',
          fetch: async (request) => {
            let body = null
            try {
              body = await request.json()
            } catch {
              return new Response(JSON.stringify({ ok: false, error: { code: 'tc/validation', message: '请求体必须是 JSON' } }), {
                status: 400,
                headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
              })
            }
            const method = typeof body?.method === 'string' ? body.method : ''
            const args = normalizeArgs(method, body?.args, ...(Array.isArray(body?.argsRest) ? body.argsRest : []))
            try {
              let result
              switch (method) {
                case 'health':
                  result = service.health()
                  break
                case 'health.lights':
                  result = await service.health.lights()
                  break
                case 'scheduler.status':
                  result = service.scheduler.status(args)
                  break
                case 'console.attention':
                  result = await service.console.attention()
                  break
                case 'console.snapshot':
                  result = await service.console.snapshot()
                  break
                case 'teams.list':
                  result = await service.teams.list()
                  break
                case 'teams.get':
                  result = await service.teams.get(String(args.teamId ?? ''))
                  break
                case 'teams.create':
                  result = await service.teams.create(args.input ?? args)
                  break
                case 'teams.update':
                  result = await service.teams.update(String(args.teamId ?? ''), args.patch ?? {}, { expectedRevision: args.expectedRevision })
                  break
                case 'teams.archive':
                  result = await service.teams.archive(String(args.teamId ?? ''), { expectedRevision: args.expectedRevision })
                  break
                case 'members.upsert':
                  result = await service.members.upsert(args)
                  break
                case 'members.remove':
                  result = await service.members.remove(args)
                  break
                case 'audit.read':
                  result = await service.audit.read(String(args.teamId ?? ''), { limit: args.limit, includeArchived: true })
                  break
                case 'roles.mirrorPreview':
                  result = await service.roles.mirrorPreview()
                  break
                // t51：角色 CRUD（只写 store；镜像角色编辑会生成用户副本）
                case 'roles.list':
                  result = await service.roles.list()
                  break
                case 'roles.get':
                  result = await service.roles.get(String(args.roleId ?? ''))
                  break
                case 'roles.create':
                  result = await service.roles.create(args.input ?? args)
                  break
                case 'roles.update':
                  // 兼容两种载荷：{roleId,patch} 或摊平字段（{roleId,skills,...}）
                  result = await service.roles.update(String(args.roleId ?? ''), args.patch ?? args)
                  break
                case 'roles.delete':
                  result = await service.roles.delete(String(args.roleId ?? ''))
                  break
                case 'roles.duplicate':
                  result = await service.roles.duplicate(String(args.roleId ?? ''))
                  break
                case 'roles.bind':
                  result = await service.roles.bind(args)
                  break
                // t51：数据面
                // t104：P0 后端（收件箱 / 审批卡 / 用量预算 / 质量闸）
                // t115：S3 后端（成员换角色 / 模板库 / CSV / 上下文）
                case 'roles.skills.catalog':
                  result = await service.roles.skills.catalog()
                  break
                case 'roles.skills.import':
                  result = await service.roles.skills.import(args)
                  break
                case 'roles.skills.delete':
                  result = await service.roles.skills.delete(args)
                  break
                case 'roles.catalog':
                  result = await service.roles.catalog()
                  break
                case 'roles.catalogItem':
                  result = await service.roles.catalogItem({ id: String(args.id ?? '') })
                  break
                case 'roles.install':
                  result = await service.roles.install({ roleIds: Array.isArray(args.roleIds) ? args.roleIds : [] })
                  break
                case 'members.chat':
                  result = await service.members.chat(args)
                  break
                case 'members.chatHistory':
                  result = await service.members.chatHistory(args)
                  break
                case 'members.session':
                  result = await service.members.session(args)
                  break
                case 'agents.live':
                  result = await service.agents.live(args)
                  break
                case 'agents.summary':
                  result = await service.agents.summary(args)
                  break
                case 'tree.list':
                  result = await service.tree.list()
                  break
                case 'members.get':
                  result = await service.members.get({ teamId: String(args.teamId ?? ''), memberId: String(args.memberId ?? '') })
                  break
                case 'members.setRole':
                  result = await service.members.setRole(args)
                  break
                case 'templates.list':
                  result = await service.templates.list()
                  break
                case 'templates.save':
                  result = await service.templates.save(args)
                  break
                case 'templates.apply':
                  result = await service.templates.apply(args)
                  break
                case 'templates.delete':
                  result = await service.templates.delete({ id: String(args.id ?? args.templateId ?? '') })
                  break
                case 'data.exportCsv':
                  result = await service.data.exportCsv(args)
                  break
                case 'context.summary':
                  result = await service.context.summary(args)
                  break
                case 'inbox.list':
                  result = await service.inbox.list(args)
                  break
                case 'inbox.ack':
                  result = await service.inbox.ack({ id: String(args.id ?? '') })
                  break
                case 'inbox.markAll':
                  result = await service.inbox.markAll(args)
                  break
                case 'approvals.list':
                  result = await service.approvals.list(args)
                  break
                case 'approvals.ask':
                  result = await service.approvals.ask(args)
                  break
                case 'approvals.answer':
                  result = await service.approvals.answer({ id: String(args.id ?? ''), answer: String(args.answer ?? '') })
                  break
                case 'approvals.reject':
                  result = await service.approvals.reject({ id: String(args.id ?? ''), reason: String(args.reason ?? '') })
                  break
                case 'usage.summary':
                  result = await service.usage.summary(args)
                  break
                case 'usage.timeseries':
                  result = await service.usage.timeseries(args)
                  break
                case 'budget.get':
                  result = await service.budget.get()
                  break
                case 'budget.set':
                  result = await service.budget.set(args)
                  break
                case 'tasks.gate':
                  result = await service.tasks.gate(args)
                  break
                case 'data.pricing':
                  // 兼容：无参/仅查询 → get；带 models/pricing → set
                  result = args !== null && typeof args === 'object' && (args.models !== undefined || args.pricing !== undefined)
                    ? await service.data.pricing.set(args)
                    : await service.data.pricing.get()
                  break
                case 'data.pricing.get':
                  result = await service.data.pricing.get()
                  break
                case 'data.pricing.set':
                  result = await service.data.pricing.set(args)
                  break
                case 'data.stats':
                  result = await service.data.stats()
                  break
                case 'data.export':
                  result = await service.data.export()
                  break
                case 'data.import':
                  result = await service.data.import({ payload: args.payload, mode: args.mode })
                  break
                case 'data.clearSample':
                  result = await service.data.clearSample()
                  break
                case 'teams.remove':
                  result = await service.teams.remove(String(args.teamId ?? ''), { expectedRevision: args.expectedRevision })
                  break
                case 'teams.seedBuiltin':
                  result = await service.teams.seedBuiltin()
                  break
                case 'teams.templates':
                  result = await service.teams.templates()
                  break
                case 'teams.duplicate':
                  result = await service.teams.duplicate({ teamId: String(args.teamId ?? ''), ...(args.newName === undefined ? {} : { newName: String(args.newName) }) })
                  break
                case 'teams.unarchive':
                  result = await service.teams.unarchive(String(args.teamId ?? ''), { expectedRevision: args.expectedRevision })
                  break
                case 'teams.appendAudit':
                  // 兼容旧 UI：本质是 audit.append
                  result = await service.audit.append(args)
                  break
                case 'console.teamCount':
                  result = await service.console.teamCount()
                  break
                case 'members.list':
                  result = await service.members.list({ teamId: String(args.teamId ?? '') })
                  break
                case 'members.rename':
                  result = await service.members.rename({ teamId: String(args.teamId ?? ''), memberId: String(args.memberId ?? ''), displayName: String(args.displayName ?? args.name ?? '') })
                  break
                case 'members.setEnabled':
                  result = await service.members.setEnabled({ teamId: String(args.teamId ?? ''), memberId: String(args.memberId ?? ''), enabled: args.enabled !== false })
                  break
                case 'members.summary':
                  result = await service.members.summary({ teamId: String(args.teamId ?? '') })
                  break
                case 'members.rebuildSession':
                  result = await service.members.rebuildSession({ teamId: String(args.teamId ?? ''), memberId: String(args.memberId ?? '') })
                  break
                case 'audit.recent':
                  result = await service.audit.recent({ teamId: String(args.teamId ?? ''), limit: args.limit })
                  break
                case 'projects.create':
                  result = await service.projects.create(args)
                  break
                case 'projects.get':
                  result = await service.projects.get(args)
                  break
                case 'projects.setTeam':
                  result = await service.projects.setTeam(args)
                  break
                case 'projects.workflow.get':
                  result = await service.projects.workflow.get(args)
                  break
                case 'projects.brief.get':
                  result = await service.projects.brief.get(args)
                  break
                case 'projects.brief.set':
                  result = await service.projects.brief.set(args)
                  break
                case 'projects.brief.append':
                  result = await service.projects.brief.append(args)
                  break
                case 'projects.brief.summary':
                  result = await service.projects.brief.summary(args)
                  break
                case 'projects.workflow.set':
                  // 兼容两种载荷：{projectKey, workflow:{...}} 与 {projectKey, tracker,...}
                  result = await service.projects.workflow.set(args.workflow === undefined
                    ? args
                    : { projectKey: args.projectKey, ...args.workflow })
                  break
                case 'runs.block':
                  result = await service.runs.block(args)
                  break
                case 'runs.resolveBlock':
                  result = await service.runs.resolveBlock(args)
                  break
                case 'runs.proof':
                  result = await service.runs.proof(args)
                  break
                case 'runs.reconcileTasks':
                  result = await service.runs.reconcileTasks(args)
                  break
                case 'runs.gc':
                  result = await service.runs.gc(args)
                  break
                case 'projects.list':
                  result = await service.projects.list()
                  break
                case 'sessions.list':
                  result = await service.sessions.list()
                  break
                case 'runs.list':
                  result = await service.runs.list(String(args.projectKey ?? ''))
                  break
                case 'runs.listAll':
                  result = await service.runs.listAll()
                  break
                case 'runs.get':
                  result = await service.runs.get(String(args.projectKey ?? ''), String(args.runId ?? ''))
                  break
                case 'runs.snapshot':
                  result = await service.runs.snapshot(args)
                  break
                case 'runs.timeline':
                  result = await service.runs.timeline({ runId: String(args.runId ?? ''), ...(args.projectKey === undefined ? {} : { projectKey: String(args.projectKey) }) })
                  break
                case 'runs.retryMessage':
                  result = await service.runs.retryMessage({ runId: String(args.runId ?? ''), messageId: String(args.messageId ?? '') })
                  break
                case 'runs.abort':
                  result = await service.runs.abort(String(args.projectKey ?? ''), String(args.runId ?? ''))
                  break
                case 'runs.delete':
                  result = await service.runs.delete(String(args.projectKey ?? ''), String(args.runId ?? ''))
                  break
                case 'runs.launch':
                  result = await service.runs.launch(args.input ?? args)
                  break
                case 'runs.approve':
                  result = await service.runs.approve(String(args.projectKey ?? ''), String(args.runId ?? ''))
                  break
                case 'runs.pause':
                  result = await service.runs.pause(String(args.projectKey ?? ''), String(args.runId ?? ''))
                  break
                case 'runs.resume':
                  result = await service.runs.resume(String(args.projectKey ?? ''), String(args.runId ?? ''))
                  break
                case 'runs.stop':
                  result = await service.runs.stop(String(args.projectKey ?? ''), String(args.runId ?? ''))
                  break
                case 'runs.messages':
                  result = await service.runs.readMessages(String(args.projectKey ?? ''), String(args.runId ?? ''))
                  break
                case 'runs.events':
                  result = await service.runs.readEvents(String(args.projectKey ?? ''), String(args.runId ?? ''))
                  break
                case 'runs.setGoal':
                  result = await service.runs.setGoal({ runId: String(args.runId ?? ''), ...(args.projectKey === undefined ? {} : { projectKey: String(args.projectKey) }), goal: args.goal ?? {} })
                  break
                case 'runs.getGoal':
                  result = await service.runs.getGoal({ runId: String(args.runId ?? ''), ...(args.projectKey === undefined ? {} : { projectKey: String(args.projectKey) }) })
                  break
                case 'memory.list':
                  result = await service.memory.list(args)
                  break
                case 'memory.delete':
                  result = await service.memory.delete({ scope: String(args.scope ?? ''), id: String(args.id ?? '') })
                  break
                case 'memory.export':
                  result = await service.memory.export(args)
                  break
                case 'memory.audit':
                  result = await service.memory.audit(args)
                  break
                case 'runs.memberMessages':
                  result = await service.runs.memberMessages({
                    runId: String(args.runId ?? ''),
                    memberId: String(args.memberId ?? ''),
                    ...(args.projectKey === undefined ? {} : { projectKey: String(args.projectKey) }),
                    ...(args.limit === undefined ? {} : { limit: Number(args.limit) }),
                  })
                  break
                case 'runs.sendMessage':
                  result = await service.runs.sendMessage({
                    runId: String(args.runId ?? ''),
                    projectKey: String(args.projectKey ?? ''),
                    text: String(args.text ?? ''),
                    ...(args.to === undefined ? {} : { to: String(args.to) }),
                  })
                  break
                case 'builder.apply':
                  result = await service.builder.apply({ draft: args.draft ?? args })
                  break
                default:
                  return new Response(JSON.stringify({ ok: false, error: { code: 'tc/validation', message: `未知只读方法：${method}` } }), {
                    status: 400,
                    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
                  })
              }
              return new Response(JSON.stringify({ ok: true, result }), {
                headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
              })
            } catch (error) {
              return new Response(
                JSON.stringify({
                  ok: false,
                  error: {
                    code: typeof error?.code === 'string' ? error.code : 'tc/internal',
                    message: error?.message ?? String(error),
                    details: error?.details ?? null,
                  },
                }),
                { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } },
              )
            }
          },
        }),
      'team-console: read-only client bridge',
    )
  })
  // 回合内工具（t35）：launch/approve/status —— 由 agent 在其回合里调用
  try {
    registerTools(ctx, { store, runsFor: () => runs, logger })
  } catch (error) {
    logger(`[team-console] 工具注册失败：${error?.message ?? error}`)
  }
  ctx.effect(
    () => () => {
      void store.close()
    },
    '@local/dsh-team-console: release-lock',
  )

  // 验收自检：默认关闭。两种触发方式（都只在激活时读一次）：
  //   1) config.selfTest = 'launch-2'
  //   2) 放置标记文件 $TC/selftest/request.json（内容 {"mode":"launch-2"}；跑完删除）
  // 这样评审/复现不需要改 profile 配置。
  const markerFile = join(dataDir, 'selftest', 'request.json')
  const markerMode = (() => {
    try {
      if (!existsSync(markerFile)) return null
      const raw = JSON.parse(readFileSync(markerFile, 'utf8'))
      return typeof raw?.mode === 'string' ? raw.mode : 'launch-2'
    } catch {
      return null
    }
  })()
  const markerWanted = markerMode !== null
  const selfTestMode = markerMode ?? (config?.selfTest === 'launch-2' ? 'launch-2' : null)
  appendBootLog(join(dataDir, 'selftest'), 'apply: mode=' + String(selfTestMode) + ' runs=' + (runs !== null) + ' host=' + (host !== null) + ' passed=' + existsSync(join(dataDir, 'selftest', '.passed')))
  if (selfTestMode !== null && runs !== null && host !== null) {
    void (async () => {
      await store.ready
      // t50：自检一次性化。`.passed` = 已成功，`.failed` = 已失败 3 次；两者存在都不再自动跑，
      // 避免每次启动都拉起成员、往官方任务板堆任务。
      const selftestDir = join(dataDir, 'selftest')
      const passedFile = join(selftestDir, '.passed')
      const failedFile = join(selftestDir, '.failed')
      const attemptsFile = join(selftestDir, 'attempts.json')
      const bootLog = (line) => appendBootLog(selftestDir, line)
      bootLog('activation: mode=' + selfTestMode + ' marker=' + markerWanted + ' passed=' + existsSync(passedFile) + ' failed=' + existsSync(failedFile))
      const consumeMarker = async () => {
        if (!markerWanted) return
        try {
          const { rm } = await import('node:fs/promises')
          await rm(markerFile, { force: true })
        } catch {
          /* 标记删除失败不影响结论 */
        }
      }
      if (existsSync(passedFile) || existsSync(failedFile)) {
        const flag = existsSync(passedFile) ? '.passed' : '.failed'
        logger(`[team-console:selftest] 已有 ${flag} 标记：一次性自检已完成，跳过本次启动自检`)
        await consumeMarker()
        return
      }
      // t43：启动期还没有任何根会话 → 挂起等待首个会话出现（最多 60 分钟，每 5 s 探一次），
      // 期间标记文件保持 armed；等到后才跑自检并消费标记。
      const parent = await waitForLiveParent(host, { timeoutMs: 60 * 60 * 1000, intervalMs: 5000 })
      if (parent === null) {
        logger('[team-console:selftest] 等待 60 分钟仍无活跃根会话：自检保持 armed，下次激活再试')
        return
      }
      logger(`[team-console:selftest] 检测到活跃父会话 ${parent.id}，开始自检`)
      try {
        const record =
          selfTestMode === 'diag-1'
            ? await runDiagnostics({ store, runs, host, logger })
            : await runSelfTest({ store, runs, host, logger })
        if (selfTestMode === 'launch-2') {
          const at = new Date().toISOString()
          if (record?.ok === true) {
            await ensureDir(selftestDir)
            await atomicWriteJson(passedFile, { at, runId: record.runId ?? null, note: 'M2-d 自检通过（一次性）' })
          } else {
            let attempts = 0
            try {
              const prev = await readJsonFile(attemptsFile)
              attempts = prev.ok && Number.isInteger(prev.value?.count) ? prev.value.count : 0
            } catch {
              attempts = 0
            }
            const count = attempts + 1
            await ensureDir(selftestDir)
            await atomicWriteJson(attemptsFile, { count, lastAt: at, lastRunId: record?.runId ?? null })
            if (count >= 3) {
              await atomicWriteJson(failedFile, {
                at,
                attempts: count,
                error: record?.error?.message ?? '自检连续失败 3 次',
                note: '自检已停用；排查后删除 .failed 才会再次自动运行',
              })
            }
          }
        }
      } catch (error) {
        logger(`[team-console:selftest] 自检异常退出：${error?.message ?? error}`)
      } finally {
        await consumeMarker()
      }
    })()
  }
}

export { LAYOUT_VERSION, PACKAGE_VERSION, runSelfTest }
