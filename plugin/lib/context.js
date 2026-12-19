/**
 * G13 上下文可视化数据（t115）：`context.summary({teamId, projectKey})`。
 *
 * **只从现有 store/事件推导，取不到就标 unknown，不编造**：
 *   - `projectRoot` / `projectHint`：来自 `projects/<key>/project.json` 与团队 `defaults.projectHint`；
 *   - `injectedSections`：真正的 systemPrompt 注入在运行中的子代理 ctx 里，Host 读不到 →
 *     默认 `unknown:true`（`reason` 说明）。能从 run.json 的 `members[].roleSnapshot` 推出来的
 *     角色提示词段落，会以 `derived:true` 列出（chars 由 prompt 长度计）；
 *   - `memory`：团队 `learnings.jsonl` 与各成员 `members/<id>/learnings.jsonl` 的行数（真实计数）；
 *   - `leaks`：扫描团队成员角色提示词里是否出现绝对路径/项目键（启发式，标注 heuristic）。
 */
import { join } from 'node:path'
import { readdir } from 'node:fs/promises'
import { readJsonFile } from './fsx.js'
import { readRawLines } from './jsonl.js'
import { TcError } from './errors.js'
import { getRole } from './roles-store.js'
import { readAllRuns } from './csv.js'

const LEAK_PATTERNS = [
  { re: /[A-Za-z]:[\\/][^\s，。；;]+/, label: 'Windows 绝对路径' },
  { re: /\/(Users|home|mnt|opt|srv|var)\/[^\s，。；;]+/, label: 'POSIX 绝对路径' },
  { re: /\bws1_[0-9a-f]{12}\b/, label: 'projectKey' },
]

async function countLines(path) {
  try {
    const { lines } = await readRawLines(path)
    return lines.filter((line) => String(line).trim() !== '').length
  } catch {
    return 0
  }
}

async function teamMemberIds(dataDir) {
  const result = await readdir(join(dataDir, 'members'), { withFileTypes: true }).catch(() => [])
  return result.filter((entry) => entry.isDirectory()).map((entry) => entry.name)
}

/**
 * @param {string} dataDir
 * @param {{teamId: string, projectKey?: string|null}} input
 */
export async function contextSummary(dataDir, { teamId, projectKey = null } = {}) {
  const teamIdText = String(teamId ?? '')
  if (teamIdText === '') throw new TcError('tc/validation', 'teamId 必填')
  const teamResult = await readJsonFile(join(dataDir, 'teams', teamIdText, 'team.json'))
  if (!teamResult.ok) throw new TcError('tc/not-found', `团队 ${teamIdText} 不存在`, { teamId: teamIdText })
  const team = teamResult.value

  // 项目根（给定 projectKey 时读 projects/<key>/project.json）
  let projectRoot = null
  let projectKnown = false
  if (typeof projectKey === 'string' && projectKey !== '') {
    const projectFile = await readJsonFile(join(dataDir, 'projects', projectKey, 'project.json'))
    if (projectFile.ok) {
      projectRoot = projectFile.value?.projectRoot ?? projectFile.value?.root ?? null
      projectKnown = true
    }
  }
  const projectHint = team.defaults?.projectHint ?? null

  // 注入段落：从该团队最近的 run 的 roleSnapshot 推导（不伪造顺序/字符数）
  const runs = (await readAllRuns(dataDir)).filter(({ run }) => run.teamId === teamIdText)
  const sections = []
  let sectionsUnknown = true
  let sectionsReason = 'Host 读不到运行中 systemPrompt 的注入段落（在子代理 ctx 内），只能从历史 run 的 roleSnapshot 推导'
  for (const { run } of runs.slice(-3)) {
    for (const member of Array.isArray(run.members) ? run.members : []) {
      const snapshot = member.roleSnapshot ?? null
      if (snapshot === null) continue
      sectionsUnknown = false
      const prompt = typeof snapshot.prompt === 'string' ? snapshot.prompt : ''
      sections.push({
        name: `team-console/${run.id}/${member.id}/role`,
        order: null,
        chars: prompt.length,
        preview: prompt.slice(0, 120),
        derived: true,
        runId: run.id,
        memberId: member.id ?? null,
      })
    }
  }

  // 记忆：团队 + 各成员 learnings 行数（真实计数，无则 0）
  const projectMemory = await countLines(join(dataDir, 'teams', teamIdText, 'learnings.jsonl'))
  let memberMemory = 0
  for (const memberId of await teamMemberIds(dataDir)) {
    memberMemory += await countLines(join(dataDir, 'members', memberId, 'learnings.jsonl'))
  }

  // 泄漏：扫团队各成员角色的提示词
  const leaks = []
  for (const member of Array.isArray(team.members) ? team.members : []) {
    let role = null
    try {
      role = await getRole(dataDir, member.roleId)
    } catch {
      continue
    }
    const prompt = typeof role.prompt === 'string' ? role.prompt : ''
    for (const pattern of LEAK_PATTERNS) {
      const match = prompt.match(pattern.re)
      if (match) leaks.push({ memberId: member.id, roleId: member.roleId, kind: pattern.label, snippet: match[0].slice(0, 80), heuristic: true })
    }
  }

  return {
    teamId: teamIdText,
    projectKey,
    projectRoot,
    projectKnown,
    projectHint,
    injectedSections: sections,
    injectedSectionsUnknown: sectionsUnknown,
    reason: sectionsUnknown ? sectionsReason : 'derived from run.members[].roleSnapshot',
    memory: { project: projectMemory, member: memberMemory },
    leaks,
    unknown: {
      injectedOrders: true,
      projectRoot: !projectKnown && projectKey === null ? true : !projectKnown,
    },
  }
}
