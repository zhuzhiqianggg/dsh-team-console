#!/usr/bin/env node
/**
 * t179：为 43 个内置角色补齐 persona 与 skills（幂等；`--dry-run` 只看变更）。
 *
 * - persona：按分类默认 + 角色 id 特化（reviewer/architect/frontend/quant 等）；
 * - skills：只对 `skills: []` 的角色补 2–5 个**真实存在**的技能 id（DSH + 插件 catalog）；
 * - 保留已有 skills（非空数组不动）；输出变更摘要；JSON 保持 2 空格缩进（UTF-8，无 BOM）。
 *
 * 用法：
 *   node scripts/enrich-builtin-roles.mjs [--dir <builtin/roles>] [--dry-run]
 */
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { catalogSkills } from '../lib/skills.js'

const here = dirname(fileURLToPath(import.meta.url))
const argOf = (name, fallback = null) => {
  const index = process.argv.indexOf(name)
  return index >= 0 && process.argv[index + 1] !== undefined ? process.argv[index + 1] : fallback
}
const dryRun = process.argv.includes('--dry-run')
const builtinDir = argOf('--dir', join(here, '..', 'builtin', 'roles'))

const PERSONA_BY_CATEGORY = {
  software: { tone: '严谨', risk: '平衡', autonomy: '中', verification: '强', collaboration: '协作' },
  'solo-company': { tone: '直接', risk: '平衡', autonomy: '高', verification: '中', collaboration: '独立' },
  media: { tone: '温和', risk: '平衡', autonomy: '中', verification: '中', collaboration: '协作' },
  quant: { tone: '严谨', risk: '保守', autonomy: '中', verification: '强', collaboration: '协作' },
  ops: { tone: '直接', risk: '保守', autonomy: '中', verification: '强', collaboration: '协作' },
  general: { tone: '温和', risk: '平衡', autonomy: '中', verification: '中', collaboration: '协作' },
}

const PERSONA_OVERRIDES = [
  { match: /review|qa|test/, patch: { verification: '强', risk: '保守' } },
  { match: /architect/, patch: { autonomy: '高', verification: '强' } },
  { match: /frontend|ui|design/, patch: { verification: '中' } },
  { match: /trader|execut|order/, patch: { risk: '保守', autonomy: '低', verification: '强' } },
  { match: /research/, patch: { autonomy: '高' } },
  { match: /writer|copy|script|blog/, patch: { tone: '温和' } },
  { match: /ops|sre|cloud|devops/, patch: { risk: '保守', verification: '强' } },
]

const SKILL_RULES = [
  { match: /backend|api|server|db|data-engineer|数据库/, skills: ['db-ops', 'server-triage', 'container-k8s-ops'] },
  { match: /frontend|ui|web|design|页面/, skills: ['frontend-design', 'modern-web-guidance', 'dashboard-ux', 'enhance-prompt'] },
  { match: /architect|架构/, skills: ['archify', 'change-plan', 'design-md'] },
  { match: /review|qa|test|质量/, skills: ['change-plan', 'ops-report'] },
  { match: /data|analyst|bi|数据/, skills: ['db-ops', 'ops-report'] },
  { match: /ops|sre|cloud|devops|运维/, skills: ['container-k8s-ops', 'server-triage', 'ops-report'] },
  { match: /quant|backtest|trader|交易|策略/, skills: ['quant-a-share', 'quant-platform-features'] },
  { match: /media|copy|script|视频|文案|自媒体/, skills: ['enhance-prompt', 'dashboard-ux'] },
  { match: /general|meeting|translate|通用|翻译/, skills: ['change-plan', 'ops-report'] },
]

function personaFor(role) {
  const base = PERSONA_BY_CATEGORY[role.category] ?? PERSONA_BY_CATEGORY.general
  const persona = { ...base, identity: '', outputFormat: '' }
  for (const rule of PERSONA_OVERRIDES) if (rule.match.test(role.id)) Object.assign(persona, rule.patch)
  return persona
}

function skillsFor(role, knownIds) {
  const proposals = []
  for (const rule of SKILL_RULES) {
    if (!rule.match.test(role.id)) continue
    for (const skill of rule.skills) if (knownIds.has(skill) && !proposals.includes(skill)) proposals.push(skill)
    if (proposals.length >= 2) break
  }
  if (proposals.length < 2) {
    for (const fallback of ['change-plan', 'ops-report']) {
      if (knownIds.has(fallback) && !proposals.includes(fallback)) proposals.push(fallback)
      if (proposals.length >= 2) break
    }
  }
  return proposals.slice(0, 5)
}

async function* walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === '.invalid') continue
      yield* walk(path)
    } else if (entry.name.endsWith('.json')) {
      yield path
    }
  }
}

const catalog = await catalogSkills(join(here, '..', '..', '_no_custom_skills_'))
const knownIds = new Set(catalog.items.map((item) => item.id))
const summary = { roles: 0, personaAdded: 0, personaUpdated: 0, skillsFilled: 0, skillsAdded: 0, changed: [], dryRun }

for await (const file of walk(builtinDir)) {
  const role = JSON.parse(await readFile(file, 'utf8'))
  summary.roles += 1
  const nextPersona = { ...personaFor(role), ...(role.persona ?? {}) }
  const before = JSON.stringify(role.persona ?? null)
  const after = JSON.stringify(nextPersona)
  if (role.persona === undefined) summary.personaAdded += 1
  else if (before !== after) summary.personaUpdated += 1

  let nextSkills = Array.isArray(role.skills) ? role.skills : []
  if (nextSkills.length === 0) {
    nextSkills = skillsFor(role, knownIds)
    if (nextSkills.length > 0) {
      summary.skillsFilled += 1
      summary.skillsAdded += nextSkills.length
    }
  }
  const changed = before !== after || JSON.stringify(nextSkills) !== JSON.stringify(role.skills ?? [])
  if (!changed) continue
  summary.changed.push({ file: file.replace(`${builtinDir}/`, '').replace(`${builtinDir}\\`, ''), skills: nextSkills, persona: after !== before })
  if (dryRun) continue
  const updated = { ...role, persona: nextPersona, skills: nextSkills, updatedAt: new Date().toISOString() }
  await writeFile(file, `${JSON.stringify(updated, null, 2)}\n`, 'utf8')
}

console.log(JSON.stringify(summary, null, 2))