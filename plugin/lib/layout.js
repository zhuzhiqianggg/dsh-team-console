/**
 * `layout.json`：布局版本 + 迁移状态 + 事故账本。
 *
 * 与 02 §4.2 的 `manifest.json` 是同一张表；t26 起改用任务书里的名字 `layout.json`，
 * 旧名只读兼容：`layout.json` 缺失但 `manifest.json` 存在时读它判断版本，
 * **不自动迁移、不覆盖旧文件**。
 */
import { join } from 'node:path'
import { atomicWriteJson, readJsonFile } from './fsx.js'

export const LAYOUT_FILE = 'layout.json'
export const LEGACY_MANIFEST_FILE = 'manifest.json'
/** 本版本只写 layoutVersion 2；1 = 旧扁平布局（只读兼容）。 */
export const LAYOUT_VERSION = 2
export const SUPPORTED_LAYOUT_VERSIONS = [1, 2]
export const SCHEMA_VERSION = 2
/** incident 保留条数（FIFO）。 */
export const INCIDENT_LIMIT = 200

const nowIso = () => new Date().toISOString()

/**
 * 读布局描述。`layout.json` 优先，其次只读兼容 `manifest.json`。
 * @param {string} dataDir
 * @returns {Promise<{ exists: boolean, file: string | null, layout: object | null, parseError?: Error }>}
 */
export async function readLayout(dataDir) {
  const primary = join(dataDir, LAYOUT_FILE)
  const first = await readJsonFile(primary)
  if (first.ok) {
    return { exists: true, file: LAYOUT_FILE, layout: normalize(first.value) }
  }
  if (!first.missing) {
    return { exists: true, file: LAYOUT_FILE, layout: null, parseError: first.parseError }
  }
  const legacy = join(dataDir, LEGACY_MANIFEST_FILE)
  const second = await readJsonFile(legacy)
  if (second.ok) {
    return { exists: true, file: LEGACY_MANIFEST_FILE, layout: normalize(second.value) }
  }
  return { exists: false, file: null, layout: null }
}

/** 补齐缺省字段，保留未知顶层字段（02 §3 约定）。 */
export function normalize(raw) {
  const value = raw !== null && typeof raw === 'object' ? raw : {}
  return {
    ...value,
    schemaVersion: Number.isInteger(value.schemaVersion) ? value.schemaVersion : SCHEMA_VERSION,
    layoutVersion: Number.isInteger(value.layoutVersion) ? value.layoutVersion : LAYOUT_VERSION,
    producer: typeof value.producer === 'string' ? value.producer : 'team-console',
    createdAt: typeof value.createdAt === 'string' ? value.createdAt : nowIso(),
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : nowIso(),
    lastWriter: typeof value.lastWriter === 'string' ? value.lastWriter : 'host',
    migrations: Array.isArray(value.migrations) ? value.migrations : [],
    incidents: Array.isArray(value.incidents) ? value.incidents : [],
  }
}

/**
 * 启动自检用：没有就创建（写 layoutVersion 2），有就读取版本。
 * @param {string} dataDir
 * @param {{ producer: string }} options
 * @returns {Promise<{ layout: object, created: boolean, versionMismatch: boolean, message?: string }>}
 */
export async function ensureLayout(dataDir, options) {
  const { producer } = options
  const current = await readLayout(dataDir)

  if (!current.exists) {
    const layout = normalize({
      schemaVersion: SCHEMA_VERSION,
      layoutVersion: LAYOUT_VERSION,
      producer,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      lastWriter: 'host',
      migrations: [],
      incidents: [],
    })
    await atomicWriteJson(join(dataDir, LAYOUT_FILE), layout)
    return { layout, created: true, versionMismatch: false }
  }

  if (current.layout === null) {
    // layout.json 解析失败：交给上层隔离，这里只报告，不擅自重建。
    return {
      layout: null,
      created: false,
      versionMismatch: false,
      corrupt: true,
      message: `${LAYOUT_FILE} 无法解析：${current.parseError?.message ?? 'unknown'}`,
    }
  }

  const layout = current.layout
  const mismatch = !SUPPORTED_LAYOUT_VERSIONS.includes(layout.layoutVersion)
  return {
    layout,
    created: false,
    versionMismatch: mismatch,
    sourceFile: current.file,
    message: mismatch
      ? `layoutVersion=${layout.layoutVersion} 不在支持范围 [${SUPPORTED_LAYOUT_VERSIONS.join(', ')}]，已切只读；请人工迁移（不自动迁移）`
      : undefined,
  }
}

/**
 * 追加一条 incident（FIFO 200 条）。
 * @param {string} dataDir
 * @param {object} currentLayout 由调用方持有（串行写），避免并发读改写
 * @param {Record<string, unknown>} incident
 * @returns {Promise<object>} 新的 layout 对象
 */
export async function appendIncident(dataDir, currentLayout, incident) {
  const layout = normalize(currentLayout)
  layout.incidents = [...layout.incidents, { at: nowIso(), ...incident }].slice(-INCIDENT_LIMIT)
  layout.updatedAt = nowIso()
  return layout
}

/** 落盘 layout（调用方负责串行）。 */
export async function writeLayout(dataDir, layout) {
  const next = { ...normalize(layout), updatedAt: nowIso() }
  await atomicWriteJson(join(dataDir, LAYOUT_FILE), next)
  return next
}
