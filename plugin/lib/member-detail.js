/**
 * t124：`members.get({teamId, memberId})` 聚合成员详情（替代 t122 的 `runs.memberDetail`）。
 *
 * 一次返回成员页需要的全部数据，全部从现有文件聚合、**不新增存储、不编造**：
 *   - `member`：定义 + 契约值（model/tools/writeScopes/skills/fallbacks/limits/notes，来自 `lib/member-contract.js`）；
 *   - `role`：角色默认（provider/model/tools/skills/fallbacks/enabled），角色缺失 → `null`；
 *   - `memory`：团队 `learnings.jsonl` 与该成员 `members/<id>/learnings.jsonl` 的真实行数 + 审计条数；
 *   - `audit`：该团队最近 5 条审计（`store.readAudit`）；
 *   - `lastRun`：该团队最近一次 run 的 `{runId, projectKey, state, sessionId, updatedAt}`，没有 run → `null`。
 */
import { join } from 'node:path'
import { readdir } from 'node:fs/promises'
import { readRawLines } from './jsonl.js'
import { TcError } from './errors.js'
import { normalizeMember, loadRoleMap } from './member-contract.js'
import { getRole } from './roles-store.js'

async function countLines(path) {
  try {
    const { lines } = await readRawLines(path)
    return lines.filter((line) => String(line).trim() !== '').length
  } catch {
    return 0
  }
}

/**
 * @param {import('./store.js').TeamConsoleStore} store
 * @param {import('./launch.js').RunManager|null} runs
 * @param {{teamId: string, memberId: string}} input
 */
export async function memberDetail(store, runs, input = {}) {
  const teamId = String(input.teamId ?? '')
  const memberId = String(input.memberId ?? '')
  if (teamId === '') throw new TcError('tc/validation', 'teamId 必填')
  if (memberId === '') throw new TcError('tc/validation', 'memberId 必填')

  const { team } = await store.get(teamId)
  const member = (Array.isArray(team.members) ? team.members : []).find((item) => item.id === memberId)
  if (member === undefined) throw new TcError('tc/not-found', `成员 ${memberId} 不在团队 ${teamId}`, { teamId, memberId })

  const roleMap = await loadRoleMap(store.dataDir)
  const contract = normalizeMember(member, roleMap.get(member.roleId) ?? null)
  let role = null
  try {
    const raw = await getRole(store.dataDir, member.roleId)
    role = {
      id: raw.id,
      roleName: raw.roleName ?? raw.name ?? raw.id,
      displayName: raw.displayName ?? raw.id,
      enabled: raw.enabled === true,
      provider: raw.provider ?? null,
      model: raw.model ?? null,
      reasoningEffort: raw.reasoningEffort ?? null,
      tools: Array.isArray(raw.tools) ? raw.tools : [],
      skills: Array.isArray(raw.skills) ? raw.skills : [],
      fallbacks: Array.isArray(raw.fallbacks) ? raw.fallbacks : [],
      readOnly: raw.readOnly === true || raw.mirror?.readOnly === true,
    }
  } catch {
    role = null
  }

  const teamMemory = await countLines(join(store.dataDir, 'teams', teamId, 'learnings.jsonl'))
  // t124：成员记忆按项目分片 members/<mid>/<projectKey>/memory.jsonl（也兼容旧的 learnings.jsonl）
  let memberMemory = 0
  let memberMemoryShards = 0
  try {
    const shards = await readdir(join(store.dataDir, 'members', memberId), { withFileTypes: true })
    for (const shard of shards) {
      if (!shard.isDirectory()) continue
      memberMemoryShards += 1
      memberMemory += await countLines(join(store.dataDir, 'members', memberId, shard.name, 'memory.jsonl'))
    }
  } catch {
    memberMemoryShards = 0
  }
  memberMemory += await countLines(join(store.dataDir, 'members', memberId, 'learnings.jsonl'))

  let audit = []
  try {
    const result = await store.readAudit(teamId, { limit: 5, includeArchived: true })
    audit = (Array.isArray(result?.entries) ? result.entries : Array.isArray(result) ? result : [])
      // 只保留与该成员相关（relatedMemberId/memberId）与团队级 team.create 记录
      .filter((entry) => entry.relatedMemberId === undefined || entry.relatedMemberId === null || entry.relatedMemberId === memberId || entry.memberId === memberId)
      .slice(-5)
      .map((entry) => ({
      at: entry.at ?? null,
      actor: entry.actor ?? null,
      action: entry.action ?? null,
      summary: entry.summary ?? '',
    }))
  } catch {
    audit = []
  }

  let lastRun = null
  if (runs !== null && typeof runs.scanRuns === 'function') {
    try {
      const locations = await runs.scanRuns({})
      const own = locations.filter((item) => item.run?.teamId === teamId)
      own.sort((a, b) => String(b.run.createdAt ?? '').localeCompare(String(a.run.createdAt ?? '')))
      const latest = own[0] ?? null
      if (latest !== null) {
        const spec = (Array.isArray(latest.run.members) ? latest.run.members : []).find((item) => (item.memberId ?? item.id) === memberId)
        lastRun = {
          runId: latest.run.id,
          projectKey: latest.projectKey,
          state: latest.run.state ?? null,
          sessionId: spec?.sessionId ?? null,
          memberStatus: spec?.status ?? null,
          updatedAt: latest.run.updatedAt ?? latest.run.createdAt ?? null,
        }
      }
    } catch {
      lastRun = null
    }
  }

  return {
    teamId,
    teamDisplayName: team.displayName,
    member: {
      memberId: member.id,
      displayName: member.displayName,
      roleId: member.roleId,
      roleName: member.roleName ?? contract.roleName ?? null,
      enabled: member.enabled !== false,
      model: contract.model ?? null,
      tools: Array.isArray(contract.tools) ? contract.tools : [],
      writeScopes: Array.isArray(contract.writeScopes) ? contract.writeScopes : [],
      skills: Array.isArray(contract.skills) ? contract.skills : [],
      // t198：成员 profile（自带优先；旧成员由角色生成只读 profile）
      profile: contract.profile ?? null,
      fallbacks: Array.isArray(contract.fallbacks) ? contract.fallbacks : [],
      limits: contract.limits ?? null,
      notes: contract.notes ?? '',
      overrides: member.overrides ?? null,
      createdAt: member.createdAt ?? null,
      updatedAt: member.updatedAt ?? null,
    },
    role,
    memory: { project: teamMemory, member: memberMemory, memberShards: memberMemoryShards, audit: audit.length, available: true },
    audit,
    lastRun,
  }
}
