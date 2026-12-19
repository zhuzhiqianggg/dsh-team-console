/**
 * t142：成员**常驻会话**（bot 名 = 会话名），任务会话独立。
 *
 * 存储（per team/member）：
 *   - `teams/<teamId>/members/<memberId>/home.json`  → `{sessionId, parentSessionId, createdAt, lastActiveAt, status, runs[]}`
 *   - `teams/<teamId>/members/<memberId>/chat.jsonl` → `{id, at, role:'user'|'member', text, runId?, taskId?, refs[]}`
 *
 * 原则：**上下文由会话保持，历史以 chat.jsonl 为准**（Host 读不到子会话 transcript，
 * 但用户与成员的主对话必须完整留存，供 UI 分页展示）。
 */
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { atomicWriteJson, readJsonFile, ensureDir } from './fsx.js'
import { readRawLines, appendJsonl, parseLines } from './jsonl.js'
import { TcError } from './errors.js'
import { getRole } from './roles-store.js'
import { readBrief, briefSummary } from './project-brief.js'

const nowIso = () => new Date().toISOString()
const newMessageId = () => `cm_${randomBytes(5).toString('hex')}`

/**
 * 成员常驻会话的 DSH agent name（INC-20261216-2323 关联修复）。
 *
 * DSH 的 agent name 不允许 `:`（`tc:t_x:m_y` → `INVALID_AGENT_NAME`），
 * 这里统一收敛为 `tc-<teamId>-<memberId>[-r<generation>]`：
 *   - 只保留 [a-z0-9-]，把 `_`/`.`/`:` 等替换为 `-`；
 *   - 合并连续 `-`、去首尾 `-`、截断到 64 字符（宿主上限）。
 */
export function memberSessionName(teamId, memberId, generation = 1) {
  const slug = (value) => String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  const base = `tc-${slug(teamId)}-${slug(memberId)}`
  const name = Number(generation) > 1 ? `${base}-r${Number(generation)}` : base
  return name.slice(0, 64)
}

export function memberDir(dataDir, teamId, memberId) {
  return join(dataDir, 'teams', String(teamId), 'members', String(memberId))
}

/**
 * 角色配置变更后标记成员会话"下次对话需注入新角色上下文"。
 * 不做删成员/重建成员——成员 id、项目上下文、chat.jsonl 都保留；
 * 下一轮 chatWithMember 会把最新角色提示词前置进本轮请求。
 */
export async function markRoleStale(dataDir, teamId, memberId) {
  const home = await readHome(dataDir, teamId, memberId)
  if (home === null) return
  await writeHome(dataDir, teamId, memberId, { ...home, roleStale: true })
}
export function homeFile(dataDir, teamId, memberId) {
  return join(memberDir(dataDir, teamId, memberId), 'home.json')
}
export function chatFile(dataDir, teamId, memberId) {
  return join(memberDir(dataDir, teamId, memberId), 'chat.jsonl')
}

/** 读 home（不存在 → null）。 */
export async function readHome(dataDir, teamId, memberId) {
  const result = await readJsonFile(homeFile(dataDir, teamId, memberId))
  return result.ok && result.value !== null && typeof result.value === 'object' ? result.value : null
}

/** 写 home（原子）。 */
export async function writeHome(dataDir, teamId, memberId, home) {
  await ensureDir(memberDir(dataDir, teamId, memberId))
  await atomicWriteJson(homeFile(dataDir, teamId, memberId), home)
  return home
}

/** 追加一条主对话消息。 */
export async function appendChat(dataDir, teamId, memberId, entry) {
  const message = {
    id: entry.id ?? newMessageId(),
    at: entry.at ?? nowIso(),
    role: entry.role === 'member' ? 'member' : 'user',
    text: String(entry.text ?? ''),
    ...(entry.runId === undefined ? {} : { runId: entry.runId }),
    ...(entry.taskId === undefined ? {} : { taskId: entry.taskId }),
    refs: Array.isArray(entry.refs) ? entry.refs : [],
  }
  await ensureDir(memberDir(dataDir, teamId, memberId))
  await appendJsonl(chatFile(dataDir, teamId, memberId), message)
  return message
}

/** 读全部主对话（按写入顺序）。 */
export async function readChat(dataDir, teamId, memberId) {
  const { lines } = await readRawLines(chatFile(dataDir, teamId, memberId)).catch(() => ({ lines: [] }))
  return parseLines(lines ?? []).values
}

/**
 * 分页读历史：`before` 是上一页返回的 `nextBefore`（消息 id）。
 * 返回 `{items, total, nextBefore}`，`items` 按时间**从新到旧**（UI 直接倒序渲染）。
 */
export async function chatHistory(dataDir, teamId, memberId, { limit = 20, before = null } = {}) {
  const messages = await readChat(dataDir, teamId, memberId)
  const max = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 200) : 20
  let end = messages.length
  if (typeof before === 'string' && before !== '') {
    const index = messages.findIndex((item) => item.id === before)
    end = index >= 0 ? index : 0
  }
  const start = Math.max(0, end - max)
  const items = messages.slice(start, end).reverse()
  return { items, total: messages.length, nextBefore: start > 0 && items.length > 0 ? items.at(-1).id : null }
}

/** 会话状态视图。 */
export async function memberSessionView(dataDir, teamId, memberId) {
  const home = await readHome(dataDir, teamId, memberId)
  if (home === null) {
    return { sessionId: null, status: 'none', lastActiveAt: null, canResume: false, reason: '成员还没有主会话（首次对话时创建）' }
  }
  const status = home.status === 'ended' ? 'ended' : 'active'
  return {
    sessionId: home.sessionId ?? null,
    parentSessionId: home.parentSessionId ?? null,
    status,
    lastActiveAt: home.lastActiveAt ?? null,
    canResume: status === 'active',
    ...(status === 'ended' ? { reason: '主会话已结束，下一次对话会自动重建（上下文重新开始）' } : {}),
    runs: Array.isArray(home.runs) ? home.runs : [],
  }
}

/**
 * 记录 run 关联（任务会话独立，只在 home.runs 里留痕；不结束主会话）。
 */
export async function linkRun(dataDir, teamId, memberId, { runId, projectKey = null } = {}) {
  if (typeof runId !== 'string' || runId === '') return null
  const home = (await readHome(dataDir, teamId, memberId)) ?? {
    sessionId: null,
    parentSessionId: null,
    createdAt: nowIso(),
    lastActiveAt: null,
    status: 'none',
    runs: [],
  }
  const runs = Array.isArray(home.runs) ? home.runs.filter((item) => item.runId !== runId) : []
  runs.push({ runId, projectKey, linkedAt: nowIso() })
  home.runs = runs.slice(-50)
  home.lastActiveAt = home.lastActiveAt ?? nowIso()
  await writeHome(dataDir, teamId, memberId, home)
  return home
}

/** 校验团队/成员存在，返回 { team, member }。 */
export async function requireTeamMember(store, teamId, memberId) {
  if (typeof teamId !== 'string' || teamId === '') throw new TcError('tc/validation', 'teamId 必填')
  if (typeof memberId !== 'string' || memberId === '') throw new TcError('tc/validation', 'memberId 必填')
  const { team } = await store.get(teamId)
  const member = (Array.isArray(team.members) ? team.members : []).find((item) => item.id === memberId)
  if (member === undefined) throw new TcError('tc/not-found', `成员 ${memberId} 不在团队 ${teamId}`, { teamId, memberId })
  return { team, member }
}
/**
 * t142：与成员的**主会话**对话（首次创建 / 之后续聊同一 sessionId）。
 *
 * @param {{store: object, host: object, dataDir: string}} deps
 * @param {{teamId: string, memberId: string, text: string, projectKey?: string, runId?: string, taskId?: string}} input
 * @returns {Promise<{sessionId: string, deliveredAt: string, created: boolean, reply: null}>}
 */
export async function chatWithMember(deps, input = {}, rest = null) {
  const { store, host, dataDir } = deps
  // t154：字符串入参视为 memberId，并与 rest 合并；text/message/content 三别名取第一个非空
  const normalized =
    typeof input === 'string'
      ? { memberId: input, ...(rest === null || typeof rest !== 'object' ? {} : rest) }
      : input ?? {}
  const alias = ['text', 'message', 'content']
    .map((key) => normalized[key])
    .find((value) => typeof value === 'string' && value.trim() !== '')
  const effective = { ...normalized, ...(alias === undefined ? {} : { text: alias }) }
  input = effective
  const { team, member } = await requireTeamMember(store, input.teamId, input.memberId)
  const teamId = team.id
  const memberId = member.id
  let text = String(input.text ?? '').trim()
  if (text === '') throw new TcError('tc/validation', 'text 必填')
  if (host === null || host === undefined) throw new TcError('tc/unsupported', '拉起链路未就绪，无法与成员对话')

  const now = nowIso()
  let home = await readHome(dataDir, teamId, memberId)
  if (home === null) {
    home = { sessionId: null, parentSessionId: null, createdAt: now, lastActiveAt: null, status: 'none', runs: [], generation: 0 }
  }

  let sessionId = typeof home.sessionId === 'string' && home.sessionId !== '' ? home.sessionId : null
  let created = false
  // 角色配置在成员创建后变更过：下一轮对话把最新角色提示词前置注入（不删成员、不换会话）
  if (home !== null && home.roleStale === true && home.status !== 'ended' && sessionId !== null) {
    let rolePrompt = ''
    try { rolePrompt = String((await getRole(dataDir, member.roleId))?.prompt ?? '') } catch { rolePrompt = '' }
    const persona = member.persona && typeof member.persona === 'object'
      ? ['沟通风格：' + (member.persona.tone ?? '—'), '风险偏好：' + (member.persona.risk ?? '—'), '验证：' + (member.persona.verification ?? '—')].join('；')
      : ''
    text = `【角色配置已更新：${member.roleId}】\n${rolePrompt.slice(0, 2000) || '（角色提示词读取失败，按角色 id 继续）'}${persona ? '\n' + persona : ''}\n\n---\n${text}`
    home = { ...home, roleStale: false }
  }
  // 项目计划（Living Spec）：版本落后时把最新摘要注入本轮，并在 home 记录已同步版本
  const projectKey = String(input.projectKey ?? '')
  if (projectKey !== '') {
    try {
      const brief = await readBrief(dataDir, projectKey)
      if (brief.version !== home.briefVersion) {
        text = `${briefSummary(brief)}\n\n---\n${text}`
        home = { ...home, briefVersion: brief.version }
      }
    } catch { /* 计划不可读就跳过注入 */ }
  }
  const ended = home.status === 'ended' || sessionId === null

  if (ended) {
    if (typeof host.startMemberSession !== 'function') throw new TcError('tc/unsupported', 'Host 不支持创建成员常驻会话')
    const generation = Number.isInteger(home.generation) ? home.generation + 1 : 1
    // INC-20261216-2323 关联修复：DSH 的 agent name 不允许 ":"，否则 startActivation 直接
    // 返回 INVALID_AGENT_NAME（成员聊天不可用）。统一用 tc-<team>-<member>[-rN]。
    const sessionKey = memberSessionName(teamId, memberId, generation)
    const started = await host.startMemberSession({
      teamId,
      memberId,
      sessionKey,
      label: sessionKey,
      title: `${member.displayName ?? memberId} · ${team.displayName ?? teamId}`,
      prompt: text,
      parent: home.parentSessionId ?? null,
    })
    sessionId = started.sessionId
    created = true
    home = {
      sessionId,
      parentSessionId: started.parentSessionId ?? home.parentSessionId ?? null,
      createdAt: now,
      lastActiveAt: now,
      status: 'active',
      runs: Array.isArray(home.runs) ? home.runs : [],
      generation,
    }
    // 会话落定（成员回合结束/出错）→ home.status='ended'，下次对话重建
    if (started.result !== undefined && typeof started.result.then === 'function') {
      started.result
        .then(async () => {
          const current = await readHome(dataDir, teamId, memberId)
          if (current !== null && current.sessionId === sessionId) await writeHome(dataDir, teamId, memberId, { ...current, status: 'ended', lastActiveAt: nowIso() })
        })
        .catch(async () => {
          const current = await readHome(dataDir, teamId, memberId)
          if (current !== null && current.sessionId === sessionId) await writeHome(dataDir, teamId, memberId, { ...current, status: 'ended', lastActiveAt: nowIso() })
        })
    }
  } else {
    if (typeof host.sendToSession !== 'function') throw new TcError('tc/unsupported', 'Host 不支持向会话续聊')
    await host.sendToSession(sessionId, text)
    home = { ...home, lastActiveAt: now, status: 'active' }
  }

  await writeHome(dataDir, teamId, memberId, home)
  const message = await appendChat(dataDir, teamId, memberId, {
    role: 'user',
    text,
    ...(input.runId === undefined ? {} : { runId: input.runId }),
    ...(input.taskId === undefined ? {} : { taskId: input.taskId }),
    refs: [{ kind: 'session', sessionId }],
  })
  return { sessionId, deliveredAt: message.at, created, reply: null }
}

/**
 * 主动重建成员主会话：结束当前 home（不动 chat.jsonl），generation 递增。
 * 下一次 `chatWithMember` 会以新的 `-r<n>` 名字创建会话。
 */
export async function rebuildMemberSession(dataDir, teamId, memberId) {
  const home = await readHome(dataDir, teamId, memberId)
  const generation = home !== null && Number.isInteger(home.generation) ? home.generation + 1 : 1
  const next = {
    sessionId: null,
    // t159 加固：保留旧 sessionId 供 UI 追溯（不影响重建逻辑）
    ...(home?.sessionId === undefined || home?.sessionId === null ? {} : { previousSessionId: home.sessionId }),
    parentSessionId: home?.parentSessionId ?? null,
    createdAt: home?.createdAt ?? nowIso(),
    lastActiveAt: nowIso(),
    status: 'ended',
    runs: Array.isArray(home?.runs) ? home.runs : [],
    generation,
    rebuiltAt: nowIso(),
    // 保留上一代会话，便于回看/审计（t158 复核建议）
    previousSessionId: home?.sessionId ?? null,
    previousSessionAt: home?.lastActiveAt ?? null,
  }
  await writeHome(dataDir, teamId, memberId, next)
  return { sessionId: null, generation, status: 'ended', nextName: memberSessionName(teamId, memberId, generation) }
}
