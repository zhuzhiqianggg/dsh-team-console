/**
 * G8 团队模板库（t115）：`$TC/templates/<id>.json`。
 *
 * 模板是**团队定义快照**：displayName/description/goal/tags/defaults/members（角色与覆盖、写范围），
 * **不含运行态**（runs/audit/incidents 一律不进模板）。
 *
 * `templates.apply` 用模板创建新团队，走 `store.create`（校验 + 审计），并在团队 `ext.templateId` 留溯源。
 */
import { join } from 'node:path'
import { readdir, rm } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { TcError } from './errors.js'
import { readJsonFile, atomicWriteJson, ensureDir } from './fsx.js'

const TEMPLATES_DIR = 'templates'
const newTemplateId = () => `tpl_${randomBytes(4).toString('hex')}`
const nowIso = () => new Date().toISOString()

const templatesDir = (dataDir) => join(dataDir, TEMPLATES_DIR)
const templateFile = (dataDir, id) => join(templatesDir(dataDir), `${id}.json`)
const TEMPLATE_ID_RE = /^tpl_[0-9a-f]{8}$/

/** 只保留定义字段，剔除运行态。 */
export function teamToTemplate(team) {
  return {
    displayName: team.displayName,
    description: team.description ?? '',
    goal: team.goal ?? '',
    tags: Array.isArray(team.tags) ? team.tags : [],
    defaults: team.defaults ?? null,
    members: (Array.isArray(team.members) ? team.members : []).map((member) => ({
      displayName: member.displayName,
      roleId: member.roleId,
      roleName: member.roleName ?? null,
      enabled: member.enabled !== false,
      overrides: member.overrides ?? null,
      ext: member.ext ?? null,
    })),
  }
}

export async function listTemplates(dataDir) {
  let names = []
  try {
    names = (await readdir(templatesDir(dataDir))).filter((name) => name.endsWith('.json'))
  } catch {
    return { total: 0, templates: [] }
  }
  const templates = []
  for (const name of names.sort()) {
    const result = await readJsonFile(join(templatesDir(dataDir), name))
    if (!result.ok || result.value === null || typeof result.value !== 'object') continue
    const template = result.value
    templates.push({
      id: template.id,
      name: template.name,
      description: template.description ?? '',
      sourceTeamId: template.sourceTeamId ?? null,
      memberCount: Array.isArray(template.team?.members) ? template.team.members.length : 0,
      createdAt: template.createdAt ?? null,
      updatedAt: template.updatedAt ?? null,
    })
  }
  return { total: templates.length, templates }
}

/** 保存模板（同一团队可存多份，名字不唯一，id 唯一）。 */
export async function saveTemplate(store, { name, teamId, description = '' } = {}) {
  const templateName = String(name ?? '').trim()
  if (templateName === '') throw new TcError('tc/validation', '模板名必填')
  if (templateName.length > 64) throw new TcError('tc/validation', '模板名超长（>64）')
  if (typeof teamId !== 'string' || teamId === '') throw new TcError('tc/validation', 'teamId 必填')
  const { team } = await store.get(teamId)
  const id = newTemplateId()
  const at = nowIso()
  const template = {
    schemaVersion: 1,
    id,
    name: templateName,
    description: String(description ?? ''),
    sourceTeamId: team.id,
    createdAt: at,
    updatedAt: at,
    team: teamToTemplate(team),
  }
  await ensureDir(templatesDir(store.dataDir))
  await atomicWriteJson(templateFile(store.dataDir, id), template)
  return { id, name: template.name, sourceTeamId: team.id, memberCount: template.team.members.length, createdAt: at }
}

/** 应用模板：创建新团队（走 store.create 的校验与审计）。 */
export async function applyTemplate(store, { templateId, teamName } = {}) {
  const id = String(templateId ?? '')
  if (!TEMPLATE_ID_RE.test(id)) throw new TcError('tc/validation', 'templateId 格式不合法（tpl_xxxxxxxx）')
  const result = await readJsonFile(templateFile(store.dataDir, id))
  if (!result.ok) throw new TcError('tc/not-found', `模板 ${id} 不存在`, { templateId: id })
  const template = result.value
  const displayName = String(teamName ?? '').trim() || `${template.team?.displayName ?? template.name}（模板）`
  const members = (Array.isArray(template.team?.members) ? template.team.members : []).map((member) => ({
    displayName: member.displayName,
    roleId: member.roleId,
    ...(member.roleName ? { roleName: member.roleName } : {}),
    enabled: member.enabled !== false,
    ...(member.overrides !== null && typeof member.overrides === 'object' ? { overrides: member.overrides } : {}),
    ...(member.ext !== null && typeof member.ext === 'object' ? { ext: member.ext } : {}),
  }))
  if (members.length === 0) throw new TcError('tc/validation', '模板没有成员，不能应用')
  const created = await store.create({
    displayName,
    description: template.team?.description ?? '',
    goal: template.team?.goal ?? '',
    tags: [...(Array.isArray(template.team?.tags) ? template.team.tags : []), 'from-template'],
    ...(template.team?.defaults !== null && typeof template.team?.defaults === 'object' ? { defaults: template.team.defaults } : {}),
    members,
    ext: { templateId: id, templateName: template.name },
  })
  return { teamId: created.team.id, displayName: created.team.displayName, memberCount: created.team.members.length, revision: created.revision, templateId: id }
}

export async function deleteTemplate(dataDir, { id } = {}) {
  const templateId = String(id ?? '')
  if (!TEMPLATE_ID_RE.test(templateId)) throw new TcError('tc/validation', 'id 格式不合法（tpl_xxxxxxxx）')
  const result = await readJsonFile(templateFile(dataDir, templateId))
  if (!result.ok) throw new TcError('tc/not-found', `模板 ${templateId} 不存在`, { id: templateId })
  await rm(templateFile(dataDir, templateId), { force: true })
  return { id: templateId, deleted: true }
}
