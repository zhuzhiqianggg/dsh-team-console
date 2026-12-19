/**
 * 项目目标与计划（Living Spec）：brief.json 存储、版本、摘要。
 * 目标：需求随开发变化时有唯一落点；成员下一轮自动拿到新版本摘要。
 */
import { join } from 'node:path'
import { atomicWriteJson, readJsonFile } from './fsx.js'
import { TcError } from './errors.js'

const nowIso = () => new Date().toISOString()

export function defaultBrief() {
  return {
    version: 1,
    updatedAt: nowIso(),
    goal: '',
    scope: { in: [], out: [] },
    requirements: [],
    design: [],
    constraints: [],
    acceptance: [],
    decisions: [],
    openQuestions: [],
    requiredRoles: [],
    docs: { goal: '', scope: '', requirements: '', design: '', constraints: '', acceptance: '', decisions: '' },
  }
}

const asArray = (value) => (Array.isArray(value) ? value : [])
const asText = (value, max = 4000) => String(value ?? '').trim().slice(0, max)

/** 归一化（兼容旧/缺字段）；不做语义去重。 */
export function normalizeBrief(input) {
  const base = defaultBrief()
  const source = input !== null && typeof input === 'object' ? input : {}
  return {
    version: Number.isInteger(source.version) && source.version > 0 ? source.version : base.version,
    updatedAt: source.updatedAt ?? base.updatedAt,
    goal: asText(source.goal, 2000),
    scope: {
      in: asArray(source.scope?.in).map((item) => asText(item, 500)).filter(Boolean),
      out: asArray(source.scope?.out).map((item) => asText(item, 500)).filter(Boolean),
    },
    requirements: asArray(source.requirements).map((item, index) => ({
      id: asText(item?.id ?? `R${index + 1}`, 32),
      text: asText(item?.text ?? item, 1000),
      priority: ['P0', 'P1', 'P2'].includes(item?.priority) ? item.priority : 'P1',
      status: ['todo', 'doing', 'done'].includes(item?.status) ? item.status : 'todo',
      source: item?.source === 'agent' ? 'agent' : 'user',
    })).filter((item) => item.text !== ''),
    design: asArray(source.design).map((item, index) => ({
      id: asText(item?.id ?? `D${index + 1}`, 32),
      title: asText(item?.title ?? '', 200),
      text: asText(item?.text ?? item, 2000),
    })).filter((item) => item.text !== '' || item.title !== ''),
    constraints: asArray(source.constraints).map((item) => asText(item, 500)).filter(Boolean),
    acceptance: asArray(source.acceptance).map((item) => asText(item, 500)).filter(Boolean),
    decisions: asArray(source.decisions).map((item) => ({
      at: item?.at ?? nowIso(),
      decision: asText(item?.decision ?? item, 1000),
      reason: asText(item?.reason ?? '', 1000),
    })).filter((item) => item.decision !== ''),
    openQuestions: asArray(source.openQuestions).map((item) => asText(item, 500)).filter(Boolean),
    requiredRoles: asArray(source.requiredRoles).map((item) => asText(item, 64)).filter(Boolean),
    docs: {
      goal: asText(source.docs?.goal, 20000),
      scope: asText(source.docs?.scope, 20000),
      requirements: asText(source.docs?.requirements, 40000),
      design: asText(source.docs?.design, 40000),
      constraints: asText(source.docs?.constraints, 20000),
      acceptance: asText(source.docs?.acceptance, 20000),
      decisions: asText(source.docs?.decisions, 40000),
    },
  }
}

export function briefFile(dataDir, projectKey) {
  return join(dataDir, 'projects', String(projectKey), 'brief.json')
}

export async function readBrief(dataDir, projectKey) {
  const result = await readJsonFile(briefFile(dataDir, projectKey))
  if (!result.ok || result.value === null || typeof result.value !== 'object') return defaultBrief()
  return normalizeBrief(result.value)
}

export async function writeBrief(dataDir, projectKey, input) {
  const next = normalizeBrief(input)
  next.version = (Number.isInteger(input?.version) && input.version > 0 ? input.version : 1) + 1
  next.updatedAt = nowIso()
  await atomicWriteJson(briefFile(dataDir, projectKey), next)
  return next
}

/** 追加需求/决策/问题/范围项（version+1）。 */
export async function appendBrief(dataDir, projectKey, { kind, text, priority = 'P1', reason = '', target = 'in' } = {}) {
  const content = String(text ?? '').trim()
  if (content === '') throw new TcError('tc/validation', 'text 必填', { field: 'text' })
  const brief = await readBrief(dataDir, projectKey)
  if (kind === 'requirement') {
    const id = `R${brief.requirements.length + 1}`
    brief.requirements.push({ id, text: content, priority, status: 'todo', source: 'user' })
  } else if (kind === 'decision') {
    brief.decisions.push({ at: nowIso(), decision: content, reason: String(reason ?? '') })
  } else if (kind === 'question') {
    brief.openQuestions.push(content)
  } else if (kind === 'design') {
    brief.design.push({ id: `D${brief.design.length + 1}`, title: '', text: content })
  } else if (kind === 'scope-in') {
    brief.scope.in.push(content)
  } else if (kind === 'scope-out') {
    brief.scope.out.push(content)
  } else {
    throw new TcError('tc/validation', 'kind 必须是 requirement|decision|question|design|scope-in|scope-out', { field: 'kind' })
  }
  return writeBrief(dataDir, projectKey, brief)
}

/** 注入模型上下文的摘要（≤ max 字）。 */
export function briefSummary(brief, max = 1600) {
  const b = normalizeBrief(brief)
  const hasContent = b.goal !== '' || b.requirements.length > 0 || b.design.length > 0 ||
    b.constraints.length > 0 || b.acceptance.length > 0 || b.openQuestions.length > 0 ||
    b.decisions.length > 0 || b.scope.in.length > 0 || b.scope.out.length > 0 ||
    Object.values(b.docs).some((text) => text !== '')
  if (!hasContent) return ''
  const lines = []
  lines.push(`【项目计划 v${b.version}】`)
  if (b.goal) lines.push(`目标：${b.goal}`)
  if (b.scope.in.length) lines.push(`范围（做）：${b.scope.in.join('；')}`)
  if (b.scope.out.length) lines.push(`范围（不做）：${b.scope.out.join('；')}`)
  if (b.requirements.length) {
    lines.push('需求：' + b.requirements.map((item) => `${item.id}[${item.priority}/${item.status}] ${item.text}`).join('；'))
  }
  if (b.design.length) lines.push('设计要点：' + b.design.map((item) => `${item.title ? item.title + '：' : ''}${item.text}`).join('；'))
  if (b.constraints.length) lines.push('约束：' + b.constraints.join('；'))
  if (b.acceptance.length) lines.push('验收：' + b.acceptance.join('；'))
  if (b.openQuestions.length) lines.push('待澄清：' + b.openQuestions.join('；'))
  const latest = b.decisions.slice(-3)
  if (latest.length) lines.push('最近决策：' + latest.map((item) => item.decision).join('；'))
  // 文档优先：结构化列表没写时，用 Markdown 文档摘要
  if (b.docs.goal) lines.push('目标文档：' + b.docs.goal.slice(0, 300))
  if (b.docs.requirements) lines.push('需求文档：' + b.docs.requirements.slice(0, 600))
  if (b.docs.design) lines.push('设计文档：' + b.docs.design.slice(0, 600))
  let text = lines.join('\n')
  if (text.length > max) text = text.slice(0, max) + '…'
  return text
}
