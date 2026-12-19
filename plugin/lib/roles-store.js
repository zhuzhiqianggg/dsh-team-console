/**
 * 角色 CRUD（t51）：只写 store 的 `roles/<id>.json`，**绝不写** `agent-roles/roles.json`。
 *
 * 两类角色：
 *   - **镜像角色**（M2-c 产出）：文件里 `mirror.readOnly === true`，来自 `agent-roles/roles.json`，
 *     下一次镜像会覆盖它 → 不允许原地改/删；编辑时自动复制成 `source:'user'` 的副本（不改镜像本体）。
 *   - **用户角色**：`source:'user'`，可自由改/删；`copiedFrom` 记录来源（镜像 id 或另一用户角色）。
 *
 * 校验复用 lib/validate.js 的文本规则；审计走 store 的团队审计（bind 改成员时由 store 写）。
 */
import { randomBytes } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { TcError } from './errors.js'
import { atomicWriteJson, readJsonFile, removeIfExists } from './fsx.js'
import { sha256 } from './roles.js'
import { validateRoleId, validateText } from './validate.js'

export const ROLES_DIR = 'roles'
const ROLE_ID_RE = /^[a-z][a-z0-9-]{0,63}$/
const NAME_MAX = 64
const DESC_MAX = 4000
const PROMPT_MAX = 100_000
const TOOLS_MAX = 64

const nowIso = () => new Date().toISOString()

export const roleFile = (dataDir, id) => join(dataDir, ROLES_DIR, `${id}.json`)
export const roleHistoryFile = (dataDir, id) => join(dataDir, ROLES_DIR, `${id}.history.jsonl`)

const isMirror = (role) => role?.mirror?.readOnly === true || role?.legacy?.source === 'agent-roles'

/** 由 id 派生一个未占用的新 id（`<base>-copy`、`<base>-copy2`…）。 */
async function freeId(dataDir, base) {
  const root = String(base).replace(/[^a-z0-9-]/g, '').slice(0, 56) || 'role'
  for (let index = 0; index < 100; index += 1) {
    const candidate = index === 0 ? `${root}-copy` : `${root}-copy${index + 1}`
    const existing = await readJsonFile(roleFile(dataDir, candidate))
    if (!existing.ok) return candidate
  }
  return `${root}-${randomBytes(3).toString('hex')}`
}

/** 列出 store 里全部角色（镜像 + 用户），按 id 排序。 */
export async function listRoles(dataDir) {
  let names = []
  try {
    names = (await readdir(join(dataDir, ROLES_DIR))).filter((name) => name.endsWith('.json') && name !== 'index.json')
  } catch {
    return { total: 0, roles: [] }
  }
  const roles = []
  for (const name of names.sort()) {
    const result = await readJsonFile(join(dataDir, ROLES_DIR, name))
    if (!result.ok || result.value === null || typeof result.value !== 'object') continue
    const role = result.value
    roles.push({
      id: role.id,
      roleName: role.roleName ?? role.name ?? role.id,
      displayName: role.displayName ?? role.id,
      description: role.description ?? '',
      enabled: role.enabled === true,
      revision: Number.isInteger(role.revision) ? role.revision : 1,
      source: isMirror(role) ? 'agent-roles' : (role.source ?? 'user'),
      readOnly: isMirror(role),
      tools: Array.isArray(role.tools) ? role.tools : [],
      skills: Array.isArray(role.skills) ? role.skills : [],
      fallbacks: Array.isArray(role.fallbacks) ? role.fallbacks : [],
      provider: role.provider ?? null,
      model: role.model ?? null,
      reasoningEffort: role.reasoningEffort ?? null,
      promptSha256: role.promptSha256 ?? null,
      // t179：列表也返回 persona（缺省补默认）
      persona: normalizePersona(role.persona),
      updatedAt: role.updatedAt ?? null,
    })
  }
  return { total: roles.length, roles }
}

/** 读一个角色（原文，含 prompt）。 */
export async function getRole(dataDir, id) {
  const roleId = validateRoleId(id)
  const result = await readJsonFile(roleFile(dataDir, roleId))
  if (!result.ok) throw new TcError('tc/not-found', `角色 ${roleId} 不存在`, { roleId })
  const role = result.value
  // t96：契约——tools/skills/fallbacks 恒为数组（前端可直接 .length，不必防御）。
  return withRoleArrays({ ...role, source: isMirror(role) ? 'agent-roles' : (role.source ?? 'user'), readOnly: isMirror(role) })
}

/**
 * 角色数组字段规范化（t96）：缺失/null 补 []，已有数组原样保留。
 * @param {object} role
 */
export function withRoleArrays(role) {
  if (role === null || typeof role !== 'object') return role
  const asArray = (value) => (Array.isArray(value) ? value : [])
  return {
    ...role,
    tools: asArray(role.tools),
    skills: asArray(role.skills),
    fallbacks: asArray(role.fallbacks),
    // t176：旧角色补默认值
    memory: role.memory === 'off' ? 'off' : 'project',
    maxTurns: Number.isInteger(role.maxTurns) ? role.maxTurns : null,
    fallbackModels: asArray(role.fallbackModels),
    // t179：旧角色补 persona 默认
    persona: normalizePersona(role.persona),
  }
}

/** 字段规范化（创建/编辑共用）。 */
function normalizeRoleInput(input, { partial = false, current = null } = {}) {
  const pick = (key) => (input?.[key] !== undefined ? input[key] : current?.[key])
  const displayName = validateText(pick('displayName'), '角色显示名', NAME_MAX, { required: !partial })
  const description = validateText(pick('description'), '角色描述', DESC_MAX)
  const prompt = validateText(pick('prompt'), '角色提示词', PROMPT_MAX, { required: !partial })
  const provider = validateText(pick('provider'), 'provider', 64, { required: !partial })
  const model = validateText(pick('model'), 'model', 128, { required: !partial })
  const reasoningEffort = pick('reasoningEffort')
  const tools = pick('tools')
  const skills = pick('skills')
  if (tools !== undefined && tools !== null && !Array.isArray(tools)) {
    throw new TcError('tc/validation', 'tools 必须是字符串数组')
  }
  if (skills !== undefined && skills !== null && !Array.isArray(skills)) {
    throw new TcError('tc/validation', 'skills 必须是字符串数组')
  }
  return {
    displayName,
    description,
    prompt,
    provider,
    model,
    reasoningEffort: reasoningEffort === undefined || reasoningEffort === null ? null : String(reasoningEffort),
    tools: [...new Set((tools ?? []).map((tool) => String(tool).trim()).filter(Boolean))].slice(0, TOOLS_MAX),
    skills: [...new Set((skills ?? []).map((skill) => String(skill).trim()).filter(Boolean))].slice(0, TOOLS_MAX),
    // t176：完整 agent 配置（旧角色读取时补默认，不迁移文件）
    memory: pick('memory') === 'off' ? 'off' : 'project',
    maxTurns: (() => {
      const value = pick('maxTurns')
      if (value === undefined || value === null || value === '') return null
      const turns = Number(value)
      if (!Number.isInteger(turns) || turns < 1 || turns > 200) {
        throw new TcError('tc/validation', 'maxTurns 必须是 1–200 的整数或 null', { field: 'maxTurns' })
      }
      return turns
    })(),
    fallbackModels: [...new Set(((pick('fallbackModels') ?? [])).map((model) => String(model).trim()).filter(Boolean))].slice(0, 20),
    // t179：人格属性（缺省按通用默认；内置角色由 enrich 脚本按分类特化）
    persona: normalizePersona(pick('persona')),
    enabled: pick('enabled') === true,
  }
}

/** t179：persona 枚举与默认。 */
export const PERSONA_ENUMS = {
  tone: ['严谨', '直接', '温和', '简洁'],
  risk: ['保守', '平衡', '激进'],
  autonomy: ['低', '中', '高'],
  verification: ['强', '中', '弱'],
  collaboration: ['独立', '协作', '主导'],
}

export const PERSONA_DEFAULTS = {
  identity: '',
  tone: '严谨',
  risk: '平衡',
  autonomy: '中',
  verification: '中',
  collaboration: '协作',
  outputFormat: '',
}

/** 归一 persona（宽松：未知/缺省字段回落默认；枚举值非法 → tc/validation）。 */
export function normalizePersona(input, current = null) {
  const source = input !== null && typeof input === 'object' && !Array.isArray(input) ? input : {}
  const base = current !== null && typeof current === 'object' && !Array.isArray(current) ? current : {}
  const out = {}
  for (const [key, allowed] of Object.entries(PERSONA_ENUMS)) {
    const value = source[key] !== undefined ? source[key] : base[key]
    if (value === undefined || value === null || value === '') {
      out[key] = PERSONA_DEFAULTS[key]
      continue
    }
    if (!allowed.includes(String(value))) {
      throw new TcError('tc/validation', `persona.${key} 必须是 ${allowed.join('|')}`, { field: `persona.${key}` })
    }
    out[key] = String(value)
  }
  for (const key of ['identity', 'outputFormat']) {
    const value = source[key] !== undefined ? source[key] : base[key]
    out[key] = value === undefined || value === null ? PERSONA_DEFAULTS[key] : String(value).slice(0, 200)
  }
  return out
}

/** 新建用户角色。 */
export async function createRole(dataDir, input = {}) {
  const roleId = input.id === undefined ? `role-${randomBytes(3).toString('hex')}` : String(input.id)
  if (!ROLE_ID_RE.test(roleId)) throw new TcError('tc/validation', `角色 id 非法：${roleId}`)
  const existing = await readJsonFile(roleFile(dataDir, roleId))
  if (existing.ok) throw new TcError('tc/validation', `角色 ${roleId} 已存在`, { roleId })
  const fields = normalizeRoleInput(input)
  const at = nowIso()
  const role = {
    schemaVersion: 1,
    id: roleId,
    name: roleId,
    roleName: roleId,
    ...fields,
    promptSha256: sha256(fields.prompt),
    source: 'user',
    revision: 1,
    createdAt: at,
    updatedAt: at,
  }
  await atomicWriteJson(roleFile(dataDir, roleId), role)
  return { role: withRoleArrays(role), created: true }
}

/**
 * 编辑角色：
 *   - 用户角色 → 原地改，revision+1；
 *   - 镜像角色 → **复制**成用户角色（新 id）再改，镜像本体不动。
 */
export async function updateRole(dataDir, id, patch = {}) {
  const current = await getRole(dataDir, id)
  if (current.readOnly) {
    const copyId = await freeId(dataDir, id)
    const fields = normalizeRoleInput(patch, { partial: true, current })
    const at = nowIso()
    const role = {
      schemaVersion: 1,
      id: copyId,
      name: copyId,
      roleName: copyId,
      ...fields,
      promptSha256: sha256(fields.prompt),
      source: 'user',
      copiedFrom: id,
      revision: 1,
      createdAt: at,
      updatedAt: at,
    }
    await atomicWriteJson(roleFile(dataDir, copyId), role)
    return { role: withRoleArrays(role), copiedFrom: id, copied: true }
  }
  const fields = normalizeRoleInput(patch, { partial: true, current })
  const role = {
    ...current,
    ...fields,
    promptSha256: sha256(fields.prompt),
    source: 'user',
    revision: (Number.isInteger(current.revision) ? current.revision : 1) + 1,
    updatedAt: nowIso(),
  }
  await atomicWriteJson(roleFile(dataDir, id), role)
  return { role: withRoleArrays(role), copied: false }
}

/** 收集所有引用该角色的成员（跨团队）。 */
export async function roleReferences(store, roleId) {
  const { teams } = await store.list()
  const refs = []
  for (const summary of teams) {
    const result = await readJsonFile(join(store.dataDir, 'teams', summary.id, 'team.json'))
    if (!result.ok) continue
    for (const member of result.value.members ?? []) {
      if (member.roleId === roleId) {
        refs.push({ teamId: summary.id, teamDisplayName: summary.displayName, memberId: member.id, memberName: member.displayName })
      }
    }
  }
  return refs
}

/** 删除角色：镜像拒绝；被成员引用拒绝（返回引用列表）。 */
export async function deleteRole(store, id) {
  const role = await getRole(store.dataDir, id)
  if (role.readOnly) {
    throw new TcError('tc/role-read-only', `角色 ${id} 是只读镜像（来自 agent-roles/roles.json），请先复制成用户角色再改`, { roleId: id })
  }
  const refs = await roleReferences(store, id)
  if (refs.length > 0) {
    throw new TcError('tc/role-in-use', `角色 ${id} 仍被 ${refs.length} 个成员引用，先改绑再删`, { roleId: id, members: refs })
  }
  await removeIfExists(roleFile(store.dataDir, id))
  return { removed: true, roleId: id }
}

/** 复制角色（新 id，source:'user'）。 */
export async function duplicateRole(dataDir, id) {
  const source = await getRole(dataDir, id)
  const copyId = await freeId(dataDir, id)
  const at = nowIso()
  const role = {
    ...source,
    id: copyId,
    name: copyId,
    roleName: copyId,
    source: 'user',
    copiedFrom: id,
    revision: 1,
    createdAt: at,
    updatedAt: at,
    mirror: { readOnly: false, copiedFrom: id },
  }
  await atomicWriteJson(roleFile(dataDir, copyId), role)
  return { role: withRoleArrays(role), copiedFrom: id }
}

/** 给成员换角色（连带更新 roleName）；团队级 revision CAS。 */
export async function bindRole(store, input = {}) {
  const teamId = String(input.teamId ?? '')
  const memberId = String(input.memberId ?? '')
  const roleId = validateRoleId(input.roleId)
  if (teamId === '' || memberId === '') throw new TcError('tc/validation', 'teamId 与 memberId 必填')
  const role = await getRole(store.dataDir, roleId)
  const teamResult = await store.get(teamId)
  const member = (teamResult.team.members ?? []).find((item) => item.id === memberId)
  if (!member) throw new TcError('tc/not-found', `成员 ${memberId} 不在团队 ${teamId}`, { teamId, memberId })
  const updated = await store.upsertMember({
    teamId,
    member: { ...member, roleId, roleName: role.roleName ?? role.name ?? roleId },
    expectedRevision: input.expectedRevision ?? teamResult.revision,
    actor: input.actor ?? 'ui',
  })
  return { teamId, memberId, roleId, revision: updated.revision, team: updated.team }
}
