/**
 * t176：DSH 技能目录 + 自定义技能（只读扫描 + 导入/删除）。
 *
 * 事实：DSH 技能位于 `$DSH_HOME/skills/<id>/SKILL.md`，YAML frontmatter 含 `name/description/whenToUse`。
 * 自定义技能存 `$TC/skills/<id>/SKILL.md`（source:'custom'，可导入/删除；DSH 内置只读 → `tc/forbidden`）。
 */
import { readdir, readFile, mkdir, copyFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { TcError } from './errors.js'

export const dshHome = () => process.env.DSH_HOME && process.env.DSH_HOME !== '' ? process.env.DSH_HOME : join(homedir(), '.dsh')
export const dshSkillsDir = () => join(dshHome(), 'skills')
export const customSkillsDir = (dataDir) => join(dataDir, 'skills')

const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/

/** 解析 SKILL.md 的简单 YAML frontmatter（key: value；忽略 body）。 */
export function parseFrontmatter(text) {
  const source = String(text ?? '')
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (match === null) return { ok: false, reason: '缺少 frontmatter（--- … ---）', data: {} }
  const data = {}
  for (const raw of match[1].split(/\r?\n/)) {
    const line = raw.trim()
    if (line === '' || line.startsWith('#')) continue
    const index = line.indexOf(':')
    if (index <= 0) continue
    const key = line.slice(0, index).trim()
    let value = line.slice(index + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1)
    data[key] = value
  }
  return { ok: true, data }
}

function toEntry({ id, data, source, path }) {
  return {
    id,
    name: data.name ?? id,
    displayName: data.displayName ?? data.name ?? id,
    description: data.description ?? '',
    whenToUse: data.whenToUse ?? '',
    source,
    path,
  }
}

/** 扫描一个技能根目录（`<dir>/<id>/SKILL.md`）。 */
async function scanSkills(directory, source) {
  const entries = []
  const invalid = []
  const dirs = await readdir(directory, { withFileTypes: true }).catch(() => [])
  for (const dir of dirs) {
    if (!dir.isDirectory() || dir.name.startsWith('.')) continue
    const file = join(directory, dir.name, 'SKILL.md')
    const info = await stat(file).catch(() => null)
    if (info === null || !info.isFile()) {
      invalid.push({ id: dir.name, source, reason: '缺少 SKILL.md' })
      continue
    }
    const parsed = parseFrontmatter(await readFile(file, 'utf8').catch(() => ''))
    if (!parsed.ok) {
      invalid.push({ id: dir.name, source, reason: parsed.reason })
      continue
    }
    const id = String(parsed.data.name ?? dir.name).trim()
    if (!ID_RE.test(id)) {
      invalid.push({ id: dir.name, source, reason: `技能 id 非法：${id}` })
      continue
    }
    entries.push(toEntry({ id, data: parsed.data, source, path: file }))
  }
  return { entries, invalid }
}

/**
 * t178：扫描插件自带技能（profiles/<profile>/node_modules/<pkg>/skills/...）。
 * 只扫一层包目录与 scoped `@scope/pkg`，并兼容双层 `skills/skills/<id>`（dsh-memory）。
 */
async function scanPluginSkills() {
  const entries = []
  const invalid = []
  const profilesDir = join(dshHome(), 'profiles')
  const profiles = await readdir(profilesDir, { withFileTypes: true }).catch(() => [])
  const packages = []
  for (const profile of profiles) {
    if (!profile.isDirectory() || profile.name.startsWith('.')) continue
    const nodeModules = join(profilesDir, profile.name, 'node_modules')
    const modules = await readdir(nodeModules, { withFileTypes: true }).catch(() => [])
    for (const module of modules) {
      if (!module.isDirectory() || module.name.startsWith('.')) continue
      if (module.name.startsWith('@')) {
        const scoped = await readdir(join(nodeModules, module.name), { withFileTypes: true }).catch(() => [])
        for (const pkg of scoped) {
          if (pkg.isDirectory()) packages.push(join(nodeModules, module.name, pkg.name))
        }
        continue
      }
      packages.push(join(nodeModules, module.name))
    }
  }
  for (const packageDir of packages) {
    const roots = [join(packageDir, 'skills'), join(packageDir, 'skills', 'skills')]
    for (const root of roots) {
      const scanned = await scanSkills(root, 'plugin').catch(() => ({ entries: [], invalid: [] }))
      entries.push(...scanned.entries)
      invalid.push(...scanned.invalid)
    }
  }
  return { entries, invalid }
}

/** 技能目录（DSH 内置 + 插件自带 + 自定义）；优先级 custom > plugin > dsh。 */
export async function catalogSkills(dataDir) {
  const dsh = await scanSkills(dshSkillsDir(), 'dsh')
  const plugin = await scanPluginSkills()
  const custom = await scanSkills(customSkillsDir(dataDir), 'custom')
  const priority = { custom: 3, plugin: 2, dsh: 1 }
  const winners = new Map()
  for (const entry of [...dsh.entries, ...plugin.entries, ...custom.entries]) {
    const current = winners.get(entry.id)
    if (current === undefined || priority[entry.source] > priority[current.source]) {
      const shadowed = current === undefined ? [] : [...(current.shadowed ?? []), { source: current.source, path: current.path }]
      winners.set(entry.id, { ...entry, ...(shadowed.length === 0 ? {} : { shadowed }) })
    } else {
      current.shadowed = [...(current.shadowed ?? []), { source: entry.source, path: entry.path }]
    }
  }
  const order = { dsh: 0, plugin: 1, custom: 2 }
  const items = [...winners.values()].sort((a, b) =>
    a.source === b.source ? a.id.localeCompare(b.id) : order[a.source] - order[b.source],
  )
  return {
    items,
    invalid: [...dsh.invalid, ...plugin.invalid, ...custom.invalid],
    sources: { dsh: dsh.entries.length, plugin: plugin.entries.length, custom: custom.entries.length },
    unsupported: false,
  }
}

/** 校验角色引用的技能 id 是否都在 catalog 中。 */
export async function assertKnownSkills(dataDir, skills) {
  const { items } = await catalogSkills(dataDir)
  const known = new Set(items.map((item) => item.id))
  const unknown = skills.filter((id) => !known.has(id))
  if (unknown.length > 0) {
    throw new TcError('tc/validation', `未知技能：${unknown.join(', ')}（先用 roles.skills.catalog 查看，或 roles.skills.import 导入）`, { field: 'skills', unknown })
  }
}

/** 导入 SKILL.md（文件或含它的目录）为自定义技能；冲突加 -2/-3。 */
export async function importSkill(dataDir, input = {}) {
  const rawPath = String(input.path ?? '').trim()
  if (rawPath === '') throw new TcError('tc/validation', 'path 必填')
  const info = await stat(rawPath).catch(() => null)
  if (info === null) throw new TcError('tc/validation', `路径不存在：${rawPath}`, { path: rawPath })
  const file = info.isDirectory() ? join(rawPath, 'SKILL.md') : rawPath
  const fileInfo = await stat(file).catch(() => null)
  if (fileInfo === null || !fileInfo.isFile()) throw new TcError('tc/validation', `不是有效的 SKILL.md：${file}`, { path: rawPath })
  const text = await readFile(file, 'utf8')
  const parsed = parseFrontmatter(text)
  if (!parsed.ok) throw new TcError('tc/validation', parsed.reason, { path: rawPath })
  const fallbackId = rawPath.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? 'skill'
  let id = String(parsed.data.name ?? fallbackId).trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '')
  if (id === '') id = 'skill'
  const root = customSkillsDir(dataDir)
  await mkdir(root, { recursive: true })
  const exists = async (candidate) => (await stat(join(root, candidate)).catch(() => null)) !== null
  if (await exists(id)) {
    let suffix = 2
    while (await exists(`${id}-${suffix}`)) suffix += 1
    id = `${id}-${suffix}`
  }
  await mkdir(join(root, id), { recursive: true })
  await copyFile(file, join(root, id, 'SKILL.md'))
  return { ...toEntry({ id, data: parsed.data, source: 'custom', path: join(root, id, 'SKILL.md') }), imported: true }
}

/** 删除自定义技能（DSH 内置只读）。 */
export async function deleteSkill(dataDir, id) {
  const skillId = String(id ?? '').trim()
  if (!ID_RE.test(skillId)) throw new TcError('tc/validation', `技能 id 非法：${skillId}`)
  const custom = await stat(join(customSkillsDir(dataDir), skillId)).catch(() => null)
  if (custom === null) {
    const dsh = await stat(join(dshSkillsDir(), skillId)).catch(() => null)
    if (dsh !== null) throw new TcError('tc/forbidden', `技能 ${skillId} 是 DSH 内置（只读），不能删除`, { id: skillId })
    throw new TcError('tc/not-found', `技能 ${skillId} 不存在`, { id: skillId })
  }
  await rm(join(customSkillsDir(dataDir), skillId), { recursive: true, force: true })
  return { id: skillId, deleted: true }
}

/** 技能描述映射（下发 prompt 用）。 */
export async function skillDescriptions(dataDir) {
  const { items } = await catalogSkills(dataDir)
  return new Map(items.map((item) => [item.id, item.description || item.id]))
}
