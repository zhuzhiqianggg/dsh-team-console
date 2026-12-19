/**
 * t198：成员 profile（自带能力配置）——角色降级为模板。
 *
 * profile：`{prompt, model|null, tools[], skills[], persona|null}`
 *   - prompt 必填（非空字符串）；
 *   - model：`{provider, model, reasoningEffort, fast}` 或 null；
 *   - tools：字符串数组；
 *   - skills：技能 id 数组，必须 ⊆ skills catalog（沿用 t176/t178 规则）；
 *   - persona：`{tone,risk,autonomy,verification,collaboration,identity,outputFormat}` 或 null（枚举校验沿用 roles-store）。
 *
 * 旧成员无 profile → 读取时用角色生成**只读** profile（`fromRole:true`，不写盘）。
 */
import { TcError } from './errors.js'
import { normalizePersona } from './roles-store.js'
import { catalogSkills } from './skills.js'

const MODEL_KEYS = ['provider', 'model', 'reasoningEffort', 'fast']

/** 校验并归一 profile。 */
export async function normalizeProfile(dataDir, input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new TcError('tc/validation', 'profile 必须是对象', { field: 'profile' })
  }
  const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : ''
  if (prompt === '') throw new TcError('tc/validation', 'profile.prompt 必填', { field: 'profile.prompt' })
  let model = null
  if (input.model !== undefined && input.model !== null) {
    if (typeof input.model !== 'object' || Array.isArray(input.model)) throw new TcError('tc/validation', 'profile.model 必须是对象或 null', { field: 'profile.model' })
    model = {}
    for (const key of MODEL_KEYS) {
      if (input.model[key] === undefined) continue
      if (key === 'fast') model.fast = input.model.fast === true
      else model[key] = input.model[key] === null ? null : String(input.model[key])
    }
  }
  // 兼容两种历史写法：字符串数组，或成员编辑器的 {allow, deny}
  const rawTools = Array.isArray(input.tools)
    ? input.tools
    : (input.tools !== null && typeof input.tools === 'object' && Array.isArray(input.tools.allow) ? input.tools.allow : [])
  const tools = [...new Set(rawTools.map((tool) => String(tool).trim()).filter(Boolean))]
  const skills = Array.isArray(input.skills) ? [...new Set(input.skills.map((skill) => String(skill).trim()).filter(Boolean))] : []
  if (skills.length > 0) {
    const { items } = await catalogSkills(dataDir)
    const known = new Set(items.map((item) => item.id))
    const unknown = skills.filter((skill) => !known.has(skill))
    if (unknown.length > 0) throw new TcError('tc/validation', `profile.skills 含未知技能：${unknown.join(', ')}`, { field: 'profile.skills', unknown })
  }
  let persona = null
  if (input.persona !== undefined && input.persona !== null) persona = normalizePersona(input.persona)
  return { prompt, model, tools, skills, persona }
}

/** 从角色生成只读 profile（不落盘）。 */
export function profileFromRole(role) {
  if (role === null || typeof role !== 'object') return null
  return {
    prompt: typeof role.prompt === 'string' ? role.prompt : '',
    model: role.provider || role.model ? { provider: role.provider ?? null, model: role.model ?? null, reasoningEffort: role.reasoningEffort ?? null } : null,
    tools: Array.isArray(role.tools) ? [...role.tools] : [],
    skills: Array.isArray(role.skills) ? [...role.skills] : [],
    persona: role.persona ?? null,
    fromRole: true,
  }
}

/**
 * 成员有效 profile：成员自带优先，否则由角色生成（只读）。
 * @returns {Promise<object|null>}
 */
export async function effectiveProfile(member, role) {
  if (member?.profile !== null && member?.profile !== undefined && typeof member.profile === 'object') {
    return { ...member.profile, fromRole: false }
  }
  return profileFromRole(role)
}
