/**
 * t204：按角色分类内置 6 个现成团队（不是 43 个）。
 *
 * - 每分类 1 个团队：软件研发/一人公司/自媒体/量化炒股/运维/通用；
 * - 每角色 → 1 名成员（displayName=角色名，profile=角色快照，roleId 溯源）；
 * - 队长 = 该分类第一个角色；sharedPrompt = 分类描述；ext.builtin=true, category；
 * - 幂等：按 `builtin && category` 判重；删除后不重建（sidecar `teams/.builtin-seeded.json` + layout `builtinSeededAt`）。
 */
import { join } from 'node:path'
import { readLayout, writeLayout } from './layout.js'
import { loadBuiltinRoles } from './builtin-roles.js'
import { atomicWriteJson, readJsonFile } from './fsx.js'

export const BUILTIN_TEAM_CATEGORIES = [
  { id: 'software', name: '软件研发', description: '从需求到上线的软件研发团队：架构、前后端、测试、评审。' },
  { id: 'solo-company', name: '一人公司', description: '一人公司全栈运营：产品、营销、交付、财务与支持。' },
  { id: 'media', name: '自媒体', description: '自媒体内容生产：选题、脚本、拍摄、剪辑与合规。' },
  { id: 'quant', name: '量化炒股', description: '量化研究与交易执行：数据、因子、回测、风控；只做研究不代下单。' },
  { id: 'ops', name: '运维', description: '生产运维团队：稳定性、发布、监控、故障处理与成本。' },
  { id: 'general', name: '通用', description: '通用协作：会议纪要、研究、翻译与校对。' },
]

const seededFile = (dataDir) => join(dataDir, 'teams', '.builtin-seeded.json')

export function profileFromBuiltinRole(role) {
  return {
    prompt: role.prompt,
    model: role.provider || role.model ? { provider: role.provider ?? null, model: role.model ?? null, reasoningEffort: role.reasoningEffort ?? null, fast: role.fast === true } : null,
    tools: Array.isArray(role.tools) ? [...role.tools] : [],
    skills: Array.isArray(role.skills) ? [...role.skills] : [],
    persona: role.persona ?? null,
  }
}

/**
 * 幂等播种 6 个分类团队。
 * @returns {Promise<{seeded:object[], skipped:object[], flag:string|null}>}
 */
export async function seedBuiltinTeams({ store, builtinDir, logger = () => {} }) {
  const dataDir = store.dataDir
  const sidecar = await readJsonFile(seededFile(dataDir)).catch(() => ({ ok: false }))
  const layout = await readLayout(dataDir).catch(() => null)
  const seededAt =
    (sidecar.ok && typeof sidecar.value?.builtinSeededAt === 'string' ? sidecar.value.builtinSeededAt : null) ??
    (layout !== null && typeof layout.builtinSeededAt === 'string' ? layout.builtinSeededAt : null)
  if (seededAt !== null) {
    return { seeded: [], skipped: BUILTIN_TEAM_CATEGORIES.map((category) => ({ category: category.id, reason: '已播种（builtinSeededAt）' })), flag: seededAt }
  }
  const loaded = await loadBuiltinRoles(builtinDir, { logger })
  const byCategory = new Map()
  for (const role of loaded.roles.values()) {
    if (!byCategory.has(role.category)) byCategory.set(role.category, [])
    byCategory.get(role.category).push(role)
  }
  const existing = new Set()
  const { teams } = await store.list()
  for (const summary of teams) {
    try {
      const { team } = await store.get(summary.id)
      if (team?.ext?.builtin === true && typeof team.ext.category === 'string') existing.add(team.ext.category)
    } catch {
      /* ignore */
    }
  }
  const seeded = []
  const skipped = []
  for (const meta of BUILTIN_TEAM_CATEGORIES) {
    const roles = (byCategory.get(meta.id) ?? []).slice().sort((a, b) => String(a.displayName ?? a.id).localeCompare(String(b.displayName ?? b.id)))
    if (roles.length === 0) {
      skipped.push({ category: meta.id, reason: '该分类没有内置角色' })
      continue
    }
    if (existing.has(meta.id)) {
      skipped.push({ category: meta.id, reason: '已存在同分类内置团队' })
      continue
    }
    const members = roles.map((role) => ({
      displayName: role.displayName ?? role.name ?? role.id,
      roleId: role.id,
      roleName: role.roleName ?? role.id,
      enabled: true,
      profile: profileFromBuiltinRole(role),
    }))
    try {
      const created = await store.create({
        displayName: meta.name,
        description: meta.description,
        sharedPrompt: meta.description,
        sharedNotes: '',
        leaderId: null,
        members,
        ext: { builtin: true, category: meta.id },
      })
      const leaderId = created.team.members[0].id
      await store.update(created.team.id, { leaderId })
      seeded.push({ teamId: created.team.id, category: meta.id, members: created.team.members.length, leaderId })
    } catch (error) {
      skipped.push({ category: meta.id, reason: `创建失败：${error?.message ?? error}` })
      logger(`[team-console] 内置团队播种失败（${meta.id}）：${error?.message ?? error}`)
    }
  }
  let flag = null
  try {
    const current = (await readLayout(dataDir).catch(() => null)) ?? {}
    flag = new Date().toISOString()
    await writeLayout(dataDir, { ...current, builtinSeededAt: flag }).catch(() => null)
    await atomicWriteJson(seededFile(dataDir), { builtinSeededAt: flag })
  } catch (error) {
    logger(`[team-console] builtinSeededAt 写入失败：${error?.message ?? error}`)
  }
  return { seeded, skipped, flag }
}