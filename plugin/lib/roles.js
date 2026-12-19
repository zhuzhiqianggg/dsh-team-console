/**
 * 角色只读镜像：`$DSH_HOME/agent-roles/roles.json` → `data/team-console/roles/`。
 *
 * M2-c 的定位是**只读镜像**，不是迁移真源：
 *   - 源文件只读（本模块从不写 `agent-roles/` 下任何东西）；
 *   - `roles.json` 仍是唯一真源，`@delthin/dsh-agent-roles` 继续负责 `spawn_role`；
 *   - 镜像文件带 `mirror.readOnly = true`，将来切真源要单独评审（见 docs/DETAIL.md）。
 *
 * 幂等：内容签名（12 个镜像字段的规范 JSON）与 `promptSha256` 都没变 → `skip`，
 * 不写文件、不 bump revision；变了才写新 revision，并把旧版本追加到
 * `roles/<roleId>.history.jsonl`（旧 revision + 旧 prompt + 旧 sha + 时间 + 来源 sha）。
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { TcError } from './errors.js'
import { ensureDir, atomicWriteJson, readJsonFile } from './fsx.js'
import { appendJsonl } from './jsonl.js'

export const ROLES_DIR = 'roles'
export const ROLES_INDEX_FILE = 'index.json'
export const ROLE_SCHEMA_VERSION = 1
export const ROLE_SOURCE_ID = 'agent-roles'
/** 镜像字段顺序固定，签名才稳定。 */
export const MIRRORED_FIELDS = [
  'name',
  'displayName',
  'description',
  'prompt',
  'provider',
  'model',
  'reasoningEffort',
  'fast',
  'fallbacks',
  'tools',
  'skills',
  'enabled',
]

const ROLE_ID_RE = /^[a-z][a-z0-9-]{0,63}$/
const DESCRIPTION_MAX = 4000
const PROMPT_MAX = 100_000

const nowIso = () => new Date().toISOString()

/** UTF-8 sha256（十六进制小写）。 */
export function sha256(text) {
  return createHash('sha256').update(String(text), 'utf8').digest('hex')
}

/** 12 个镜像字段的规范化签名（用于幂等比较，不受 revision/时间影响）。 */
export function contentSignature(role) {
  return JSON.stringify(MIRRORED_FIELDS.map((field) => [field, role?.[field] ?? null]))
}

function assertRoleSourceField(condition, message, details) {
  if (!condition) throw new TcError('tc/validation', message, details)
}

/** 单个角色校验（源结构 + 02 §3.3 约束）。 */
export function validateSourceRole(raw, index) {
  assertRoleSourceField(raw !== null && typeof raw === 'object', `roles[${index}] 不是对象`)
  const id = typeof raw.id === 'string' ? raw.id : ''
  assertRoleSourceField(ROLE_ID_RE.test(id), `roles[${index}].id 非法：${JSON.stringify(raw.id)}`)
  const name = typeof raw.name === 'string' && raw.name !== '' ? raw.name : id
  assertRoleSourceField(ROLE_ID_RE.test(name), `${id}.name 非法：${JSON.stringify(raw.name)}`)
  assertRoleSourceField(
    typeof raw.displayName === 'string' && raw.displayName.trim() !== '',
    `${id}.displayName 必填`,
  )
  const description = typeof raw.description === 'string' ? raw.description : ''
  assertRoleSourceField(description.length <= DESCRIPTION_MAX, `${id}.description 超长（>${DESCRIPTION_MAX}）`)
  const prompt = typeof raw.prompt === 'string' ? raw.prompt : ''
  assertRoleSourceField(prompt.trim() !== '', `${id}.prompt 必填`)
  assertRoleSourceField(prompt.length <= PROMPT_MAX, `${id}.prompt 超长（>${PROMPT_MAX}）`)
  assertRoleSourceField(
    typeof raw.provider === 'string' && raw.provider !== '',
    `${id}.provider 必填（模型路由无法猜测）`,
  )
  assertRoleSourceField(typeof raw.model === 'string' && raw.model !== '', `${id}.model 必填`)
  return {
    id,
    name,
    displayName: raw.displayName.trim(),
    description,
    prompt,
    provider: raw.provider,
    model: raw.model,
    reasoningEffort: raw.reasoningEffort ?? null,
    fast: raw.fast === true,
    fallbacks: Array.isArray(raw.fallbacks) ? raw.fallbacks : [],
    tools: Array.isArray(raw.tools) ? [...new Set(raw.tools)] : [],
    skills: Array.isArray(raw.skills) ? [...new Set(raw.skills)] : [],
    enabled: raw.enabled === true,
  }
}

/**
 * 读源 `roles.json`（只读）。失败原样保留错误信息。
 * @param {string} sourcePath
 */
export async function readRolesSource(sourcePath) {
  let raw
  try {
    raw = await readFile(sourcePath, 'utf8')
  } catch (error) {
    throw new TcError('tc/validation', `读取 roles.json 失败：${error?.message ?? error}`, {
      sourcePath,
      code: error?.code,
    })
  }
  const sourceSha256 = sha256(raw)
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw new TcError('tc/validation', `roles.json 解析失败：${error?.message ?? error}`, { sourcePath })
  }
  assertRoleSourceField(parsed !== null && typeof parsed === 'object', 'roles.json 顶层必须是对象')
  assertRoleSourceField(Array.isArray(parsed.roles), 'roles.json 缺少 roles 数组')
  assertRoleSourceField(
    Number.isInteger(parsed.revision) && parsed.revision >= 1,
    `roles.json.revision 应为 ≥1 的整数，实际 ${JSON.stringify(parsed.revision)}`,
  )
  const roles = parsed.roles.map((role, index) => validateSourceRole(role, index))
  const ids = new Set()
  for (const role of roles) {
    assertRoleSourceField(!ids.has(role.id), `roles.json 角色 id 重复：${role.id}`)
    ids.add(role.id)
  }
  return {
    path: sourcePath,
    version: parsed.version ?? null,
    revision: parsed.revision,
    sha256: sourceSha256,
    roles,
  }
}

/** 目标路径。 */
export const roleFile = (dataDir, roleId) => join(dataDir, ROLES_DIR, `${roleId}.json`)
export const roleHistoryFile = (dataDir, roleId) => join(dataDir, ROLES_DIR, `${roleId}.history.jsonl`)
export const rolesIndexFile = (dataDir) => join(dataDir, ROLES_DIR, ROLES_INDEX_FILE)

/**
 * 计算镜像计划（只读，不写盘）。
 * @param {object} source readRolesSource 的返回值
 * @param {{ dataDir: string }} options
 */
export async function planMirror(source, options) {
  const { dataDir } = options
  const rows = []
  for (const role of source.roles) {
    const existingResult = await readJsonFile(roleFile(dataDir, role.id))
    const promptSha256 = sha256(role.prompt)
    if (!existingResult.ok) {
      rows.push({
        roleId: role.id,
        displayName: role.displayName,
        action: 'add',
        fromRevision: null,
        toRevision: 1,
        sourcePromptSha256: promptSha256,
        storePromptSha256: null,
        bytes: Buffer.byteLength(role.prompt, 'utf8'),
        reason: existingResult.missing ? '目标不存在' : '目标文件损坏（将重写）',
      })
      continue
    }
    const existing = existingResult.value
    const sameSignature = contentSignature(existing) === contentSignature(role)
    const samePrompt = typeof existing.prompt === 'string' && existing.prompt === role.prompt
    const sameSha = existing.promptSha256 === promptSha256
    if (sameSignature && samePrompt && sameSha) {
      rows.push({
        roleId: role.id,
        displayName: role.displayName,
        action: 'skip',
        fromRevision: Number.isInteger(existing.revision) ? existing.revision : 1,
        toRevision: Number.isInteger(existing.revision) ? existing.revision : 1,
        sourcePromptSha256: promptSha256,
        storePromptSha256: existing.promptSha256 ?? null,
        bytes: Buffer.byteLength(role.prompt, 'utf8'),
        reason: '内容未变',
      })
      continue
    }
    const fromRevision = Number.isInteger(existing.revision) ? existing.revision : 1
    const changed = []
    if (!samePrompt) changed.push('prompt')
    const previousSha = typeof existing.promptSha256 === 'string' ? existing.promptSha256 : sha256(existing.prompt ?? '')
    rows.push({
      roleId: role.id,
      displayName: role.displayName,
      action: 'update',
      fromRevision,
      toRevision: fromRevision + 1,
      sourcePromptSha256: promptSha256,
      storePromptSha256: previousSha,
      bytes: Buffer.byteLength(role.prompt, 'utf8'),
      reason:
        changed.length > 0
          ? `${changed.join('/')} 变更（旧 sha ${previousSha.slice(0, 12)}）`
          : '镜像字段变更（prompt 未变）',
      previous: {
        revision: fromRevision,
        prompt: typeof existing.prompt === 'string' ? existing.prompt : '',
        promptSha256: previousSha,
        displayName: existing.displayName ?? null,
      },
    })
  }
  return {
    source,
    dataDir,
    rows,
    summary: {
      add: rows.filter((row) => row.action === 'add').length,
      update: rows.filter((row) => row.action === 'update').length,
      skip: rows.filter((row) => row.action === 'skip').length,
      total: rows.length,
    },
  }
}

/** 由源角色构造镜像文件内容。 */
export function buildRoleFile(role, context) {
  const { source, now, previous } = context
  const promptSha256 = sha256(role.prompt)
  const revision = previous && Number.isInteger(previous.revision) ? previous.revision + 1 : 1
  return {
    schemaVersion: ROLE_SCHEMA_VERSION,
    id: role.id,
    name: role.name,
    roleName: role.name,
    displayName: role.displayName,
    description: role.description,
    prompt: role.prompt,
    promptSha256,
    provider: role.provider,
    model: role.model,
    reasoningEffort: role.reasoningEffort,
    fast: role.fast,
    fallbacks: role.fallbacks,
    tools: role.tools,
    skills: role.skills,
    enabled: role.enabled,
    revision,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
    legacy: {
      source: ROLE_SOURCE_ID,
      sourcePath: source.path,
      sourceRevision: source.revision,
      sourceSha256: source.sha256,
      migratedAt: now,
      tools: role.tools,
    },
    mirror: {
      readOnly: true,
      source: ROLE_SOURCE_ID,
      sourceRevision: source.revision,
      sourceSha256: source.sha256,
      syncedAt: now,
    },
  }
}

/**
 * 落盘（调用方必须已经过 dry-run 确认）。
 * @param {Awaited<ReturnType<typeof planMirror>>} plan
 * @param {{ now?: string }} [options]
 */
export async function applyMirror(plan, options = {}) {
  const now = options.now ?? nowIso()
  const rolesDir = join(plan.dataDir, ROLES_DIR)
  await ensureDir(rolesDir)

  const written = []
  const skipped = []
  const historyEntries = []

  for (const row of plan.rows) {
    if (row.action === 'skip') {
      skipped.push(row.roleId)
      continue
    }
    const sourceRole = plan.source.roles.find((role) => role.id === row.roleId)
    const previous =
      row.action === 'update'
        ? { ...row.previous, createdAt: (await readJsonFile(roleFile(plan.dataDir, row.roleId))).value?.createdAt }
        : undefined
    const file = buildRoleFile(sourceRole, { source: plan.source, now, previous })
    if (row.action === 'update') {
      const history = {
        at: now,
        roleId: row.roleId,
        fromRevision: row.fromRevision,
        toRevision: row.toRevision,
        previousPrompt: row.previous?.prompt ?? '',
        previousPromptSha256: row.previous?.promptSha256 ?? null,
        previousDisplayName: row.previous?.displayName ?? null,
        source: ROLE_SOURCE_ID,
        sourceRevision: plan.source.revision,
        sourceSha256: plan.source.sha256,
      }
      await appendJsonl(roleHistoryFile(plan.dataDir, row.roleId), history)
      historyEntries.push({ roleId: row.roleId, fromRevision: row.fromRevision, toRevision: row.toRevision })
    }
    await atomicWriteJson(roleFile(plan.dataDir, row.roleId), file)
    written.push({ roleId: row.roleId, action: row.action, revision: file.revision, promptSha256: file.promptSha256 })
  }

  const index = await writeRolesIndex(plan, { now, written, skipped })

  return {
    written,
    skipped,
    historyEntries,
    indexRevision: index.revision,
    appliedAt: now,
  }
}

/** 写 `roles/index.json`（只有镜像自己写这个索引；revision 单调递增）。 */
async function writeRolesIndex(plan, context) {
  const { now, written, skipped } = context
  const existing = await readJsonFile(rolesIndexFile(plan.dataDir))
  const currentRevision = existing.ok && Number.isInteger(existing.value?.revision) ? existing.value.revision : 0
  const entries = []
  for (const role of plan.source.roles) {
    const file = await readJsonFile(roleFile(plan.dataDir, role.id))
    if (!file.ok) continue
    const value = file.value
    entries.push({
      id: value.id,
      roleName: value.roleName ?? value.name,
      displayName: value.displayName,
      enabled: value.enabled === true,
      revision: value.revision,
      promptSha256: value.promptSha256,
      updatedAt: value.updatedAt,
    })
  }
  const changed = written.length > 0 || !existing.ok
  const index = {
    schemaVersion: 1,
    revision: changed ? currentRevision + 1 : currentRevision,
    updatedAt: changed ? now : (existing.value?.updatedAt ?? now),
    source: {
      id: ROLE_SOURCE_ID,
      path: plan.source.path,
      revision: plan.source.revision,
      sha256: plan.source.sha256,
      readOnly: true,
    },
    counts: {
      total: entries.length,
      enabled: entries.filter((entry) => entry.enabled).length,
      synced: written.length,
      skipped: skipped.length,
    },
    roles: entries,
  }
  if (changed) await atomicWriteJson(rolesIndexFile(plan.dataDir), index)
  return index
}

/** 人类可读的计划摘要（CLI 与测试共用）。 */
export function formatPlan(plan) {
  const lines = []
  const shaOf = (value) => (typeof value === 'string' ? value.slice(0, 12) : '—')
  lines.push(`源        : ${plan.source.path}（revision ${plan.source.revision}，sha256 ${shaOf(plan.source.sha256)}，${plan.source.roles.length} 个角色）`)
  lines.push(`目标      : ${join(plan.dataDir, ROLES_DIR)}`)
  lines.push('')
  lines.push('角色                 动作     版本      源 prompt sha   库 prompt sha   说明')
  for (const row of plan.rows) {
    const version = row.action === 'skip' ? String(row.toRevision) : `${row.fromRevision ?? '—'}→${row.toRevision}`
    lines.push(
      [
        row.roleId.padEnd(20),
        row.action.padEnd(7),
        version.padEnd(8),
        shaOf(row.sourcePromptSha256).padEnd(14),
        shaOf(row.storePromptSha256).padEnd(14),
        row.reason,
      ].join(' '),
    )
  }
  lines.push('')
  lines.push(
    `合计：新增 ${plan.summary.add} / 更新 ${plan.summary.update} / 跳过 ${plan.summary.skip}（共 ${plan.summary.total}）`,
  )
  return lines.join('\n')
}
