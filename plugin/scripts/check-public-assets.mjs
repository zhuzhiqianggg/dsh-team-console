#!/usr/bin/env node
/**
 * t212：public 与 prototype 静态资源一致性守卫。
 *
 * 对比 `prototype/assets` 与 `plugin/public/assets`：文件集、字节数、sha256 必须完全一致；
 * 默认也对比 `index.html`。不一致 → 退出码 1（CI/verify 用）。
 *
 * 用法：
 *   node scripts/check-public-assets.mjs [--prototype <dir>] [--public <dir>] [--quiet]
 */
import { createHash } from 'node:crypto'
import { readFile, readdir, stat } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(here, '..')

const argOf = (name, fallback) => {
  const index = process.argv.indexOf(name)
  return index >= 0 && process.argv[index + 1] !== undefined ? process.argv[index + 1] : fallback
}

async function walk(dir, base = dir) {
  const files = []
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...(await walk(path, base)))
    else if (entry.isFile()) files.push(relative(base, path).replace(/\\/g, '/'))
  }
  return files
}

const sha256 = async (path) => createHash('sha256').update(await readFile(path)).digest('hex')

/**
 * 对比两个目录（只比普通文件：文件集/字节/sha256）。
 * @returns {Promise<{ok:boolean, mismatches:object[], missingInPublic:string[], extraInPublic:string[], compared:number}>}
 */
export async function compareAssetDirs(prototypeDir, publicDir) {
  const protoFiles = (await walk(prototypeDir)).sort()
  const publicFiles = (await walk(publicDir)).sort()
  const protoSet = new Set(protoFiles)
  const publicSet = new Set(publicFiles)
  const missingInPublic = protoFiles.filter((file) => !publicSet.has(file))
  const extraInPublic = publicFiles.filter((file) => !protoSet.has(file))
  const mismatches = []
  let compared = 0
  for (const file of protoFiles) {
    if (!publicSet.has(file)) continue
    compared += 1
    const [a, b] = await Promise.all([stat(join(prototypeDir, file)), stat(join(publicDir, file))])
    if (a.size !== b.size) {
      mismatches.push({ file, kind: 'size', prototypeBytes: a.size, publicBytes: b.size })
      continue
    }
    const [ha, hb] = await Promise.all([sha256(join(prototypeDir, file)), sha256(join(publicDir, file))])
    if (ha !== hb) mismatches.push({ file, kind: 'sha256', prototypeSha256: ha, publicSha256: hb })
  }
  return { ok: missingInPublic.length === 0 && extraInPublic.length === 0 && mismatches.length === 0, mismatches, missingInPublic, extraInPublic, compared }
}

/** 入口（CLI）。 */
export async function main() {
  const prototypeRoot = argOf('--prototype', join(repoRoot, '..', 'prototype', 'assets'))
  const publicRoot = argOf('--public', join(repoRoot, 'public', 'assets'))
  const prototypeIndex = argOf('--prototype-index', join(repoRoot, '..', 'prototype', 'index.html'))
  const publicIndex = argOf('--public-index', join(repoRoot, 'public', 'index.html'))
  const quiet = process.argv.includes('--quiet')
  const result = await compareAssetDirs(prototypeRoot, publicRoot)
  // index.html 单独按字节+sha256 比较（不属于 assets 目录）
  try {
    const [a, b] = await Promise.all([stat(prototypeIndex), stat(publicIndex)])
    const [ha, hb] = await Promise.all([sha256(prototypeIndex), sha256(publicIndex)])
    if (a.size !== b.size || ha !== hb) result.mismatches.push({ file: 'index.html', kind: ha !== hb ? 'sha256' : 'size' })
  } catch {
    result.mismatches.push({ file: 'index.html', kind: 'missing' })
  }
  result.ok = result.ok && result.mismatches.length === 0
  if (!quiet) {
    console.log(`compared=${result.compared} mismatched=${result.mismatches.length} missing=${result.missingInPublic.length} extra=${result.extraInPublic.length}`)
    for (const item of result.mismatches.slice(0, 20)) console.log(`  DIFF ${item.file} (${item.kind})`)
    for (const file of result.missingInPublic.slice(0, 20)) console.log(`  MISSING in public: ${file}`)
    for (const file of result.extraInPublic.slice(0, 20)) console.log(`  EXTRA in public: ${file}`)
  }
  return result.ok ? 0 : 1
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  const code = await main()
  process.exit(code)
}
