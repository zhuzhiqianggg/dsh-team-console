/**
 * TeamConsoleStore —— 持久化层（M2-b）。
 *
 * 目录（$DSH_HOME/data/team-console/）：
 *   layout.json                         布局版本 / 迁移状态 / incidents
 *   index.json                          团队索引（revision CAS，可重建）
 *   teams/<teamId>/team.json            团队定义（revision CAS）
 *   teams/<teamId>/audit.jsonl          审计（append-only，200 条窗口）
 *   teams/<teamId>/audit.1.jsonl        轮转归档（只追加，永不删除）
 *   teams/<teamId>/learnings.jsonl      团队 learnings（append-only）
 *   roles/<roleId>.json                 角色定义（M2-c 接服务，本层只建目录）
 *   projects/<projectKey>/              项目状态（M2-c）
 *   members/<memberId>/<projectKey>/    成员×项目状态（M2-c）
 *   runs/<projectKey>/                  运行记录（M2-c）
 *   quarantine/<ts>-<路径>.json         坏文件隔离区
 *   owner.json                          单写者锁（pid + 心跳）
 *
 * 并发协议：
 *   - 进程内：per-team 串行队列 + 全局索引队列（写穿透缓存 + CAS）；
 *   - 跨调用：写请求带 `expectedRevision`，不匹配 → `tc/conflict`（409）；
 *   - 跨进程：`owner.json` 独占锁，抢不到 → 只读模式（写抛 `tc/read-only`）。
 */
import { readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { TcError } from './errors.js'
import {
  ensureDir,
  ensureFile,
  atomicWriteJson,
  atomicWriteText,
  readJsonFile,
  readTextIfExists,
  listTmpFiles,
} from './fsx.js'
import { acquireLock, touchLock, releaseLock } from './lock.js'
import { withTeamDefaults } from './team-defaults.js'
import { ensureLayout, appendIncident, writeLayout, LAYOUT_VERSION } from './layout.js'
import { quarantineFile, QUARANTINE_DIR } from './quarantine.js'
import { appendJsonl, readRawLines, parseLines, rollWindow } from './jsonl.js'
import {
  newTeamId,
  newMemberId,
  newAuditId,
  validateTeamDraft,
  validateTeamPatch,
  validateMember,
} from './validate.js'

export const TEAMS_DIR = 'teams'
export const ROLES_DIR = 'roles'
export const PROJECTS_DIR = 'projects'
export const MEMBERS_DIR = 'members'
export const RUNS_DIR = 'runs'
export const INDEX_FILE = 'index.json'
export const AUDIT_FILE = 'audit.jsonl'
export const AUDIT_ARCHIVE_FILE = 'audit.1.jsonl'
export const LEARNINGS_FILE = 'learnings.jsonl'
export const SCHEMA_VERSION = 2
/** 审计活跃窗口（02 §4.5 / 11 §2.5）。 */
export const AUDIT_WINDOW = 200
const INDEX_SCHEMA_VERSION = 1
const INDEX_RETRIES = 5
const TEAM_SCHEMA_VERSION = 2

const nowIso = () => new Date().toISOString()

/** 团队摘要（索引里的行）。 */
export function summarizeTeam(team) {
  return {
    id: team.id,
    displayName: team.displayName,
    description: team.description ?? '',
    archived: team.archived === true,
    memberCount: Array.isArray(team.members) ? team.members.length : 0,
    revision: team.revision,
    createdAt: team.createdAt,
    updatedAt: team.updatedAt,
  }
}

const upsertSummary = (list, summary) => [summary, ...list.filter((item) => item.id !== summary.id)]

/** 统计子目录数（不存在返回 0）。 */
async function countDirs(dir) {
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    return entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.')).length
  } catch {
    return 0
  }
}

/** 统计 `.json` 文件数。 */
async function countJsonFiles(dir) {
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    return entries.filter((entry) => entry.isFile() && entry.name.endsWith('.json')).length
  } catch {
    return 0
  }
}

export class TeamConsoleStore {
  /**
   * @param {{ dataDir: string, version?: string, producer?: string, lockStaleMs?: number, ownerId?: string, logger?: (event: object) => void }} options
   */
  constructor(options = {}) {
    if (typeof options.dataDir !== 'string' || options.dataDir.trim() === '') {
      throw new TcError('tc/validation', 'dataDir 必填（应为 $DSH_HOME/data/team-console）')
    }
    this.dataDir = options.dataDir
    this.version = options.version ?? '0.0.0'
    this.producer = options.producer ?? `team-console/${this.version}`
    this.lockStaleMs = options.lockStaleMs ?? 30_000
    this.ownerId = options.ownerId ?? randomUUID()
    this.logger = options.logger ?? (() => {})

    this.layout = null
    this.readOnly = false
    this.readOnlyReason = null
    this.warnings = []
    this.incidents = []
    this.initError = null
    this.tmpLeftovers = []

    this._lockHeld = false
    this._teamQueues = new Map()
    this._indexQueue = Promise.resolve()
    this._layoutQueue = Promise.resolve()
    this._rebuilding = null
    this.ready = null
  }

  // ───────────────────────────── 启动 ─────────────────────────────

  /**
   * 启动自检：建目录 → 读/建 layout.json → 抢写锁 → 校验版本 → 索引可用 → 报告临时文件。
   * 不抛「可预期」的问题（锁占用 / 版本不符 / layout 损坏），一律降级为只读 + warning。
   */
  async init() {
    try {
      await ensureDir(this.dataDir)
      for (const dir of [TEAMS_DIR, ROLES_DIR, PROJECTS_DIR, MEMBERS_DIR, RUNS_DIR, QUARANTINE_DIR]) {
        await ensureDir(this.#path(dir))
      }

      // 1) 先抢写锁：后续所有写（含隔离坏文件、写 incidents）都以持锁为前提。
      const lock = await acquireLock(this.dataDir, {
        ownerId: this.ownerId,
        staleMs: this.lockStaleMs,
        meta: { producer: this.producer },
      })
      if (lock.acquired) {
        this._lockHeld = true
      } else {
        this.readOnly = true
        this.readOnlyReason = 'lock-busy'
        this.warnings.push(
          `写锁被其他进程占用（pid=${lock.holder?.pid ?? '?'}，beatAt=${lock.holder?.beatAt ?? '?'}）→ 只读模式`,
        )
        await this.#recordIncident({
          kind: 'read-only',
          reason: 'lock-busy',
          holderPid: lock.holder?.pid ?? null,
          holderBeatAt: lock.holder?.beatAt ?? null,
        })
      }

      // 2) layout.json：缺失则建 v2；损坏则隔离后重建；版本不符则只读（不自动迁移）。
      const layoutResult = await ensureLayout(this.dataDir, { producer: this.producer })
      if (layoutResult.corrupt) {
        await this.#quarantine('layout.json', new Error(layoutResult.message))
        const recreated = await ensureLayout(this.dataDir, { producer: this.producer })
        this.layout = recreated.layout
        this.warnings.push(`${layoutResult.message}（已隔离并重建 layoutVersion ${LAYOUT_VERSION}）`)
      } else {
        this.layout = layoutResult.layout
      }

      // 3) 版本自检：只接受 layoutVersion 2（1 为旧扁平布局，仅读兼容）。
      if (this.layout && this.layout.layoutVersion !== LAYOUT_VERSION) {
        this.readOnly = true
        this.readOnlyReason = 'layout-version'
        const message = `layoutVersion=${this.layout.layoutVersion} 与当前版本 ${LAYOUT_VERSION} 不匹配；已拒绝写入，请人工迁移（本层不自动迁移）`
        this.warnings.push(message)
        await this.#recordIncident({
          kind: 'layout-version',
          layoutVersion: this.layout.layoutVersion,
          expected: LAYOUT_VERSION,
          detail: message,
        })
      }

      // 4) 索引可用；5) 报告上次崩溃留下的临时文件。
      await this.#ensureIndex()

      this.tmpLeftovers = await listTmpFiles(this.dataDir)
      if (this.tmpLeftovers.length > 0) {
        this.warnings.push(
          `发现 ${this.tmpLeftovers.length} 个临时文件（上次写入中断留下的半成品），已忽略：${this.tmpLeftovers
            .slice(0, 3)
            .map((file) => file.replace(this.dataDir, ''))
            .join(', ')}`,
        )
      }
    } catch (error) {
      this.initError = error instanceof Error ? error : new Error(String(error))
      throw this.initError
    }
  }

  /** 等待 init 完成（由 index.js 在 apply 时启动）。 */
  async whenReady() {
    if (this.ready) await this.ready.catch(() => {})
    if (this.initError) throw new TcError('tc/internal', `持久化层初始化失败：${this.initError.message}`)
  }

  /** 自检结果。 */
  health() {
    return {
      ok: this.initError === null,
      version: this.version,
      dataDir: this.dataDir,
      layoutVersion: this.layout?.layoutVersion ?? null,
      readOnly: this.readOnly,
      readOnlyReason: this.readOnlyReason,
      warnings: this.warnings.slice(-10),
      initError: this.initError?.message ?? null,
    }
  }

  /** 释放写锁（插件卸载时调用）。 */
  async close() {
    if (!this._lockHeld) return { released: false }
    this._lockHeld = false
    const released = await releaseLock(this.dataDir, this.ownerId)
    return { released }
  }

  // ───────────────────────────── 读 ─────────────────────────────

  /** 控制台快照（列表页首屏只需要这一份）。 */
  async snapshot() {
    await this.whenReady()
    const index = (await this.#readIndex()) ?? (await this.rebuildIndex())
    // 用带 defaults/builtin 的列表（索引摘要本身不含这些读取层字段）
    const teams = (await this.list()).teams
    return {
      dataDir: this.dataDir,
      layoutVersion: this.layout?.layoutVersion ?? null,
      schemaVersion: SCHEMA_VERSION,
      readOnly: this.readOnly,
      readOnlyReason: this.readOnlyReason,
      indexRevision: index.revision,
      counts: {
        teams: teams.length,
        archived: teams.filter((team) => team.archived).length,
        members: teams.reduce((sum, team) => sum + (team.memberCount ?? 0), 0),
        roles: await countJsonFiles(this.#path(ROLES_DIR)),
        projects: await countDirs(this.#path(PROJECTS_DIR)),
        runProjects: await countDirs(this.#path(RUNS_DIR)),
      },
      teams,
      incidents: (this.layout?.incidents ?? []).slice(-5),
      warnings: this.warnings.slice(-20),
    }
  }

  /** 团队列表（索引；目录与索引条数不一致时自动重建）。 */
  async list() {
    await this.whenReady()
    let index = await this.#readIndex()
    if (index === null) {
      index = await this.rebuildIndex()
    } else {
      const dirCount = await countDirs(this.#path(TEAMS_DIR))
      if (dirCount !== index.teams.length && !this.readOnly) index = await this.rebuildIndex()
    }
    // t88：索引摘要没有 defaults，原型列表/表格会读 `team.defaults.maxMembers` → 逐条从 team.json 补齐
    // （只读、不写盘；条数很少，读放大可接受）。
    const teams = await Promise.all(
      index.teams.map(async (summary) => {
        const result = await readJsonFile(this.#path(TEAMS_DIR, summary.id, 'team.json'))
        const defaults = result.ok ? withTeamDefaults(result.value).defaults : withTeamDefaults({}).defaults
        const ext = result.ok && result.value.ext !== null && typeof result.value.ext === 'object' ? result.value.ext : null
        // t204：内置团队标识（UI 展示「内置」徽章、按分类分组）
        return {
          ...summary,
          defaults,
          ...(ext?.builtin === true ? { builtin: true, category: ext.category ?? null } : {}),
        }
      }),
    )
    return { indexRevision: index.revision, teams }
  }

  /** 单个团队（含 members 全量）。 */
  async get(teamId) {
    await this.whenReady()
    const team = await this.#readTeamRequired(teamId)
    // t88：旧 team.json 可能没有 defaults（原型会直接读 team.defaults.maxMembers）→ 读取层补齐，不写盘。
    return { team: withTeamDefaults(team), revision: team.revision }
  }

  // ───────────────────────────── 写：团队 ─────────────────────────────

  /**
   * 新建团队。
   * @param {object} input displayName/description/goal/tags/members/ext，可选 id（测试与导入用）
   */
  async create(input = {}) {
    await this.#beginWrite()
    const draft = validateTeamDraft(input)
    const id = input.id === undefined ? newTeamId() : String(input.id)
    if (!/^t_[0-9a-f]{8}$/.test(id)) {
      throw new TcError('tc/validation', `团队 id 非法：${id}（应为 t_xxxxxxxx）`)
    }

    return this.#serial(id, async () => {
      const existing = await readJsonFile(this.#teamFile(id))
      if (existing.ok) throw new TcError('tc/validation', `团队 ${id} 已存在`, { teamId: id })

      const at = nowIso()
      const team = {
        schemaVersion: TEAM_SCHEMA_VERSION,
        id,
        displayName: draft.displayName,
        description: draft.description,
        goal: draft.goal,
        tags: draft.tags,
        // t200：团队公共配置
        leaderId: draft.leaderId ?? draft.members?.[0]?.id ?? null,
        sharedPrompt: draft.sharedPrompt ?? '',
        sharedNotes: draft.sharedNotes ?? '',
        members: draft.members,
        archived: false,
        createdAt: at,
        updatedAt: at,
        revision: 1,
        auditSummary: { count: 0, lastId: null, lastAt: null, window: AUDIT_WINDOW },
        ...(draft.ext === undefined ? {} : { ext: draft.ext }),
      }

      await ensureDir(this.#teamDir(id))
      await atomicWriteJson(this.#teamFile(id), team)
      await ensureFile(this.#auditFile(id))
      await ensureFile(this.#learningsFile(id))
      await ensureDir(this.#path(MEMBERS_DIR))
      for (const member of team.members) {
        await ensureDir(this.#path(MEMBERS_DIR, member.id))
      }

      const audit = await this.#appendAudit(id, {
        id: newAuditId(),
        at,
        actor: input.actor ?? 'host',
        action: 'team.create',
        summary: `创建团队「${team.displayName}」（成员 ${team.members.length}）`,
      })
      team.auditSummary = {
        count: audit.lines,
        lastId: audit.id,
        lastAt: at,
        window: AUDIT_WINDOW,
      }
      await atomicWriteJson(this.#teamFile(id), team)

      const index = await this.#updateIndex((next) => {
        next.teams = upsertSummary(next.teams, summarizeTeam(team))
        return true
      })

      return { team, revision: team.revision, indexRevision: index.revision, audit }
    })
  }

  /**
   * 更新团队定义（displayName/description/goal/tags/ext）。
   * @param {string} teamId
   * @param {object} patch
   * @param {{ expectedRevision?: number, actor?: string }} [options]
   */
  async update(teamId, patch, options = {}) {
    await this.#beginWrite()
    const clean = validateTeamPatch(patch, { partial: true })
    return this.#mutateTeam(
      teamId,
      options.expectedRevision,
      (team) => {
        // t200：leader 必须是本团队成员（更新时同样校验）
        if (clean.leaderId !== undefined && clean.leaderId !== null && !(team.members ?? []).some((member) => member.id === clean.leaderId)) {
          throw new TcError('tc/validation', `leaderId 不在团队成员中：${clean.leaderId}`, { field: 'leaderId' })
        }
        Object.assign(team, clean)
      },
      {
        action: 'team.update',
        actor: options.actor,
        summary: clean.displayName ? `更新团队并改名「${clean.displayName}」` : '更新团队定义',
      },
    )
  }

  /** 归档团队（幂等：已归档直接返回）。 */
  async archive(teamId, options = {}) {
    await this.#beginWrite()
    return this.#serial(teamId, async () => {
      const team = await this.#readTeamRequired(teamId)
      this.#assertRevision(team.revision, options.expectedRevision, `团队 ${teamId}`)
      if (team.archived === true) {
        return { team, revision: team.revision, archived: true, changed: false }
      }
      return this.#mutateTeamUnlocked(team, (draft) => {
        draft.archived = true
      }, {
        action: 'team.archive',
        actor: options.actor,
        summary: '归档团队',
      }).then((result) => ({ ...result, archived: true, changed: true }))
    })
  }

  /** 取消归档（t159）：archived=false；未归档则幂等返回 changed:false。 */
  async unarchive(teamId, options = {}) {
    await this.#beginWrite()
    return this.#serial(teamId, async () => {
      const team = await this.#readTeamRequired(teamId)
      this.#assertRevision(team.revision, options.expectedRevision, `团队 ${teamId}`)
      if (team.archived !== true) {
        return { team, revision: team.revision, archived: false, changed: false }
      }
      return this.#mutateTeamUnlocked(team, (draft) => {
        draft.archived = false
      }, {
        action: 'team.unarchive',
        actor: options.actor,
        summary: '取消归档团队',
      }).then((result) => ({ ...result, archived: false, changed: true }))
    })
  }

  /**
   * 物理删除团队（t51）：**只允许已归档团队**。
   * 顺序：CAS 断言 → 写审计（team.remove）→ 记 incident（团队目录会被删，incident 是持久凭证）→
   * 删目录 → 清索引条目。未归档返回 `tc/not-archived`。
   * @param {string} teamId
   * @param {{ expectedRevision?: number, actor?: string }} [options]
   */
  async remove(teamId, options = {}) {
    await this.#beginWrite()
    const id = String(teamId ?? '')
    return this.#serial(id, async () => {
      const team = await this.#readTeamRequired(id)
      if (team.archived !== true) {
        throw new TcError('tc/not-archived', `团队 ${id} 未归档，不能物理删除；先调用 teams.archive`, {
          teamId: id,
          revision: team.revision,
        })
      }
      this.#assertRevision(team.revision, options.expectedRevision, `团队 ${id}`)
      const at = nowIso()
      await this.#appendAudit(id, {
        id: newAuditId(),
        at,
        actor: options.actor ?? 'ui',
        action: 'team.remove',
        summary: `物理删除已归档团队「${team.displayName}」（revision ${team.revision}）`,
      })
      // t55：删除前把审计归档到 store 的 archive/ 下——删目录会连 audit.jsonl 一起删掉，
      // 审计不可丢；归档失败则中止删除（宁可删不掉，不可丢审计）。
      const auditArchive = await this.#archiveTeamAudit(id)
      await this.#recordIncident({
        kind: 'team-removed',
        teamId: id,
        displayName: team.displayName,
        revision: team.revision,
        ...(auditArchive !== null ? { auditArchive } : {}),
      })
      await rm(this.#teamDir(id), { recursive: true, force: true })
      const index = await this.#updateIndex((next) => {
        const before = next.teams.length
        next.teams = next.teams.filter((item) => item.id !== id)
        return next.teams.length !== before
      })
      return { removed: true, teamId: id, revision: team.revision, indexRevision: index.revision }
    })
  }

  /**
   * t55：把团队审计复制到 `archive/teams/<teamId>/`（活跃文件 + 轮转归档）。
   * 返回相对 store 根的路径（无审计文件时返回 null）；任何一步失败抛 `tc/audit-archive-failed`，
   * 调用方据此中止删除。
   * @param {string} teamId
   * @returns {Promise<string | null>}
   */
  async #archiveTeamAudit(teamId) {
    const sources = [
      { file: this.#auditFile(teamId), name: AUDIT_FILE },
      { file: this.#auditArchive(teamId), name: AUDIT_ARCHIVE_FILE },
    ]
    const targetDir = this.#path('archive', 'teams', teamId)
    let archived = null
    try {
      for (const source of sources) {
        const text = await readTextIfExists(source.file)
        if (text === null) continue
        await ensureDir(targetDir)
        await atomicWriteText(join(targetDir, source.name), text)
        if (source.name === AUDIT_FILE) archived = `archive/teams/${teamId}/${AUDIT_FILE}`
      }
    } catch (error) {
      throw new TcError('tc/audit-archive-failed', `团队 ${teamId} 审计归档失败，已中止删除：${error?.message ?? error}`, {
        teamId,
        targetDir: `archive/teams/${teamId}`,
        code: error?.code ?? null,
      })
    }
    return archived
  }

  // ───────────────────────────── 写：成员 ─────────────────────────────

  /**
   * 新增或替换成员（团队内唯一 id + 唯一显示名）。
   * @param {{ teamId: string, member: object, expectedRevision?: number, actor?: string, projectKey?: string }} input
   */
  async upsertMember(input = {}) {
    await this.#beginWrite()
    const teamId = input.teamId
    const member = validateMember(input.member)

    const result = await this.#serial(teamId, async () => {
      const team = await this.#readTeamRequired(teamId)
      this.#assertRevision(team.revision, input.expectedRevision, `团队 ${teamId}`)
      const duplicate = team.members.find(
        (item) => item.id !== member.id && item.displayName.toLowerCase() === member.displayName.toLowerCase(),
      )
      if (duplicate) {
        throw new TcError('tc/validation', `成员名「${member.displayName}」已存在`, { teamId, memberId: duplicate.id })
      }
      return this.#mutateTeamUnlocked(team, (draft) => {
        const index = draft.members.findIndex((item) => item.id === member.id)
        if (index >= 0) draft.members[index] = member
        else draft.members.push(member)
      }, {
        action: 'member.upsert',
        actor: input.actor,
        summary: `保存成员「${member.displayName}」（${member.roleId}）`,
      })
    })

    await ensureDir(this.#path(MEMBERS_DIR, member.id))
    if (typeof input.projectKey === 'string' && input.projectKey !== '') {
      const projectDir = this.#path(MEMBERS_DIR, member.id, sanitizeKey(input.projectKey))
      await ensureDir(projectDir)
      await atomicWriteJson(join(projectDir, 'member.json'), {
        schemaVersion: 1,
        memberId: member.id,
        projectKey: input.projectKey,
        displayName: member.displayName,
        roleId: member.roleId,
        updatedAt: nowIso(),
      })
    }

    return { ...result, member }
  }

  /** 移除成员（团队内的编制行；`members/<id>/` 目录与历史保留）。 */
  async removeMember(input = {}) {
    await this.#beginWrite()
    const teamId = input.teamId
    const memberId = String(input.memberId ?? '')
    return this.#serial(teamId, async () => {
      const team = await this.#readTeamRequired(teamId)
      this.#assertRevision(team.revision, input.expectedRevision, `团队 ${teamId}`)
      const member = team.members.find((item) => item.id === memberId)
      if (!member) throw new TcError('tc/not-found', `成员 ${memberId} 不在团队 ${teamId} 中`, { teamId, memberId })
      return this.#mutateTeamUnlocked(team, (draft) => {
        draft.members = draft.members.filter((item) => item.id !== memberId)
      }, {
        action: 'member.remove',
        actor: input.actor,
        summary: `移除成员「${member.displayName}」`,
      })
    })
  }

  // ───────────────────────────── 写：审计 ─────────────────────────────

  /**
   * 追加一条审计（只追加；超过 200 条把最旧的整体移入 audit.1.jsonl）。
   * 注意：`auditSummary` 存在 team.json 里，因此本方法会 bump revision。
   * @param {{ teamId: string, entry?: object, actor?: string, expectedRevision?: number }} input
   */
  async appendAudit(input = {}) {
    await this.#beginWrite()
    const teamId = input.teamId
    const raw = input.entry !== undefined && input.entry !== null ? input.entry : {}
    if (typeof raw !== 'object' || Array.isArray(raw)) {
      throw new TcError('tc/validation', 'audit entry 必须是对象')
    }
    const action = typeof raw.action === 'string' && raw.action !== '' ? raw.action : 'audit.append'
    const summary = typeof raw.summary === 'string' ? raw.summary.slice(0, 200) : ''
    return this.#serial(teamId, async () => {
      const team = await this.#readTeamRequired(teamId)
      this.#assertRevision(team.revision, input.expectedRevision, `团队 ${teamId}`)
      return this.#mutateTeamUnlocked(team, () => {}, {
        action,
        actor: input.actor ?? raw.actor,
        summary,
        extra: { ...raw, action, summary },
      })
    })
  }

  /** 读审计（活跃 + 归档尾部），按 at 升序。 */
  async readAudit(teamId, options = {}) {
    await this.whenReady()
    const limit = Number.isInteger(options.limit) ? options.limit : AUDIT_WINDOW
    const active = await readRawLines(this.#auditFile(teamId))
    const archived = options.includeArchived === false ? { lines: [] } : await readRawLines(this.#auditArchive(teamId))
    const parsed = parseLines([...archived.lines, ...active.lines])
    const entries = parsed.values.filter((value) => value !== null && typeof value === 'object')
    return {
      entries: entries.slice(-limit),
      total: entries.length,
      badLines: parsed.bad.length,
      archivedLines: archived.lines.length,
    }
  }

  // ───────────────────────────── 索引维护 ─────────────────────────────

  /** 从 `teams/<teamId>/team.json` 重建索引（文件为准：补缺、剔孤儿）。 */
  async rebuildIndex() {
    if (this._rebuilding) return this._rebuilding
    const run = (async () => {
      const summaries = []
      let entries = []
      try {
        entries = await readdir(this.#path(TEAMS_DIR), { withFileTypes: true })
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error
      }
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue
        const team = await this.#readTeam(entry.name)
        if (team) summaries.push(summarizeTeam(team))
      }
      summaries.sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt)))
      const previous = (await this.#readIndex()) ?? { revision: 0 }
      const next = {
        schemaVersion: INDEX_SCHEMA_VERSION,
        revision: (Number.isInteger(previous.revision) ? previous.revision : 0) + 1,
        updatedAt: nowIso(),
        teams: summaries,
      }
      if (this._lockHeld && !this.readOnly) await atomicWriteJson(this.#indexPath(), next)
      return next
    })()
    this._rebuilding = run
    try {
      return await run
    } finally {
      this._rebuilding = null
    }
  }

  // ───────────────────────────── 内部 ─────────────────────────────

  #path(...parts) {
    return join(this.dataDir, ...parts)
  }

  #teamDir(teamId) {
    return this.#path(TEAMS_DIR, sanitizeKey(teamId))
  }

  #teamFile(teamId) {
    return join(this.#teamDir(teamId), 'team.json')
  }

  #auditFile(teamId) {
    return join(this.#teamDir(teamId), AUDIT_FILE)
  }

  #auditArchive(teamId) {
    return join(this.#teamDir(teamId), AUDIT_ARCHIVE_FILE)
  }

  #learningsFile(teamId) {
    return join(this.#teamDir(teamId), LEARNINGS_FILE)
  }

  #indexPath() {
    return this.#path(INDEX_FILE)
  }

  /** 写路径前置：等初始化、校验只读、刷新锁心跳。 */
  async #beginWrite() {
    await this.whenReady()
    if (this.readOnly || !this._lockHeld) {
      const code = this.readOnlyReason === 'layout-version' ? 'tc/layout-version' : 'tc/read-only'
      throw new TcError(code, `当前为只读模式（${this.readOnlyReason ?? 'no-lock'}），写操作被拒绝`, {
        readOnlyReason: this.readOnlyReason,
      })
    }
    await touchLock(this.dataDir, this.ownerId).catch(() => {})
  }

  /** per-team 串行队列（同一团队的文件写入不并发）。 */
  #serial(key, fn) {
    const previous = this._teamQueues.get(key) ?? Promise.resolve()
    const run = previous.then(fn, fn)
    const tail = run.catch(() => {})
    this._teamQueues.set(key, tail)
    void tail.finally(() => {
      if (this._teamQueues.get(key) === tail) this._teamQueues.delete(key)
    })
    return run
  }

  /** CAS 断言：expectedRevision 缺失 = 不做乐观并发控制。 */
  #assertRevision(current, expected, label) {
    if (expected === undefined || expected === null) return
    if (!Number.isInteger(expected)) {
      throw new TcError('tc/validation', 'expectedRevision 必须是整数')
    }
    if (expected !== current) {
      throw new TcError('tc/conflict', `${label} 已被其他页面修改（当前 revision=${current}），请刷新后重试`, {
        currentRevision: current,
        expectedRevision: expected,
      })
    }
  }

  /**
   * 团队变更的统一入口：审计先追加 → 定义一次写入（revision+1）→ 索引写穿透。
   * 调用方必须已在 per-team 队列内、且已做 CAS 断言。
   */
  async #mutateTeamUnlocked(team, mutate, options = {}) {
    const at = nowIso()
    const draft = structuredClone(team)
    mutate(draft)

    const auditEntry = await this.#appendAudit(team.id, {
      id: newAuditId(),
      at,
      actor: options.actor ?? 'host',
      action: options.action ?? 'team.update',
      summary: options.summary ?? '',
      ...(options.extra ?? {}),
    })

    draft.revision = (Number.isInteger(team.revision) ? team.revision : 1) + 1
    draft.updatedAt = at
    draft.auditSummary = {
      count: auditEntry.lines,
      lastId: auditEntry.id,
      lastAt: at,
      window: AUDIT_WINDOW,
    }
    await atomicWriteJson(this.#teamFile(team.id), draft)

    const index = await this.#updateIndex((next) => {
      next.teams = upsertSummary(next.teams, summarizeTeam(draft))
      return true
    })

    return {
      team: draft,
      revision: draft.revision,
      indexRevision: index.revision,
      audit: auditEntry,
    }
  }

  /** 读-改-写（在 per-team 队列内）。 */
  async #mutateTeam(teamId, expectedRevision, mutate, options = {}) {
    return this.#serial(teamId, async () => {
      const team = await this.#readTeamRequired(teamId)
      this.#assertRevision(team.revision, expectedRevision, `团队 ${teamId}`)
      return this.#mutateTeamUnlocked(team, mutate, options)
    })
  }

  /** 追加审计行并做 200 条窗口轮转。 */
  async #appendAudit(teamId, entry) {
    const file = this.#auditFile(teamId)
    await ensureFile(file)
    await appendJsonl(file, entry)
    const rolled = await rollWindow(file, { window: AUDIT_WINDOW, archiveFile: this.#auditArchive(teamId) })
    return { id: entry.id, lines: rolled.lines, rolled: rolled.rolled, archivedTo: rolled.archivedTo ?? null }
  }

  /** 索引写穿透：全局队列 + revision CAS（外部写者改动则重读重试）。 */
  async #updateIndex(mutator) {
    if (this.readOnly || !this._lockHeld) {
      throw new TcError('tc/read-only', '当前为只读模式，索引不可写', { readOnlyReason: this.readOnlyReason })
    }
    const run = async () => {
      for (let attempt = 0; attempt < INDEX_RETRIES; attempt += 1) {
        const index = (await this.#readIndex()) ?? {
          schemaVersion: INDEX_SCHEMA_VERSION,
          revision: 0,
          updatedAt: nowIso(),
          teams: [],
        }
        const next = {
          ...index,
          revision: index.revision,
          teams: index.teams.map((team) => ({ ...team })),
        }
        const changed = mutator(next)
        if (changed === false) return index
        const check = await this.#readIndex()
        if (check !== null && check.revision !== index.revision) continue
        const written = {
          schemaVersion: INDEX_SCHEMA_VERSION,
          revision: index.revision + 1,
          updatedAt: nowIso(),
          teams: next.teams,
        }
        await atomicWriteJson(this.#indexPath(), written)
        return written
      }
      throw new TcError('tc/conflict', `索引 revision 持续变化（重试 ${INDEX_RETRIES} 次），写入放弃`, {
        attempts: INDEX_RETRIES,
      })
    }
    const queued = this._indexQueue.then(run, run)
    this._indexQueue = queued.catch(() => {})
    return queued
  }

  /** 读索引（缺失/损坏返回 null，由调用方决定重建）。 */
  async #readIndex() {
    const result = await readJsonFile(this.#indexPath())
    if (!result.ok) return null
    const value = result.value
    if (value === null || typeof value !== 'object' || !Array.isArray(value.teams)) return null
    return {
      schemaVersion: Number.isInteger(value.schemaVersion) ? value.schemaVersion : INDEX_SCHEMA_VERSION,
      revision: Number.isInteger(value.revision) ? value.revision : 0,
      updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : nowIso(),
      teams: value.teams.filter((team) => team !== null && typeof team === 'object' && typeof team.id === 'string'),
    }
  }

  /** 索引可用性：损坏 → 隔离后重建；缺失 → 不写（索引是派生缓存，首次写穿透自然生成）。 */
  async #ensureIndex() {
    if ((await this.#readIndex()) !== null) return
    const raw = await readJsonFile(this.#indexPath())
    if (!raw.ok && !raw.missing && this._lockHeld && !this.readOnly) {
      await this.#quarantine(INDEX_FILE, raw.parseError)
      await this.rebuildIndex()
      return
    }
    // 缺失：保持「revision == 索引变更次数」在空库上也成立，
    // 首次 #updateIndex 会写 revision 1（而不是启动时就占掉 1）。
  }

  /** 读团队并做形状校验；坏文件隔离后返回 null。 */
  async #readTeam(teamId) {
    const relative = `${TEAMS_DIR}/${sanitizeKey(teamId)}/team.json`
    const result = await readJsonFile(this.#teamFile(teamId))
    if (!result.ok) {
      if (result.missing) return null
      await this.#quarantine(relative, result.parseError)
      return null
    }
    const team = result.value
    const shapeOk =
      team !== null &&
      typeof team === 'object' &&
      typeof team.id === 'string' &&
      typeof team.displayName === 'string' &&
      Array.isArray(team.members)
    if (!shapeOk) {
      await this.#quarantine(relative, new Error('team.json 形状不符（缺 id/displayName/members）'))
      return null
    }
    return {
      ...team,
      archived: team.archived === true,
      tags: Array.isArray(team.tags) ? team.tags : [],
      revision: Number.isInteger(team.revision) ? team.revision : 1,
      createdAt: typeof team.createdAt === 'string' ? team.createdAt : nowIso(),
      updatedAt: typeof team.updatedAt === 'string' ? team.updatedAt : nowIso(),
    }
  }

  /** 读团队（不存在/已隔离 → tc/not-found）。 */
  async #readTeamRequired(teamId) {
    const id = String(teamId ?? '')
    if (id === '') throw new TcError('tc/validation', 'teamId 必填')
    const team = await this.#readTeam(id)
    if (team === null) throw new TcError('tc/not-found', `团队 ${id} 不存在或已损坏（见 quarantine/）`, { teamId: id })
    return team
  }

  /** 隔离坏文件 + 记 incident（只读模式下只记内存/警告，不动文件）。 */
  async #quarantine(relativePath, error) {
    const detail = error instanceof Error ? error.message : String(error)
    if (!this._lockHeld || this.readOnly) {
      this.warnings.push(`只读模式：跳过隔离 ${relativePath}（${detail}）`)
      this.incidents.push({ at: nowIso(), kind: 'corrupt-json', file: relativePath, detail, skipped: true })
      return { moved: false, relativeTo: null }
    }
    const absolute = this.#path(...relativePath.split('/'))
    const moved = await quarantineFile(this.dataDir, absolute, relativePath)
    this.warnings.push(`坏文件已隔离：${relativePath} → ${moved.relativeTo ?? '?'}`)
    await this.#recordIncident({
      kind: 'corrupt-json',
      file: relativePath,
      detail,
      quarantinedTo: moved.relativeTo ?? null,
    })
    return moved
  }

  /** incident 落盘（串行；只读时只保留在内存与 warnings）。 */
  async #recordIncident(incident) {
    const record = { at: nowIso(), ...incident }
    this.incidents.push(record)
    this.logger(record)
    if (!this._lockHeld || this.layout === null) return record
    const run = async () => {
      this.layout = await appendIncident(this.dataDir, this.layout, record)
      await writeLayout(this.dataDir, this.layout)
    }
    const queued = this._layoutQueue.then(run, run)
    this._layoutQueue = queued.catch(() => {})
    try {
      await queued
    } catch (error) {
      this.warnings.push(`incident 落盘失败：${error instanceof Error ? error.message : String(error)}`)
    }
    return record
  }
}

/** 目录段只允许安全字符（teamId 有正则保护，这里再兜一层）。 */
function sanitizeKey(key) {
  const text = String(key ?? '')
  if (/^[A-Za-z0-9._-]+$/.test(text) && text !== '.' && text !== '..') return text
  throw new TcError('tc/validation', `非法目录名：${text}`)
}
