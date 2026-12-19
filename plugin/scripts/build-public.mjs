#!/usr/bin/env node
/**
 * t216：单一前端源 —— prototype → plugin/public 构建脚本。
 *
 * 动作：
 *   - 将 `prototype/assets/**` 与 `prototype/index.html` 镜像到 `plugin/public/`（先删旧 assets，再整目录复制）；
 *   - `--check`：只比对（逐文件字节 + sha256 + 文件集），不写盘；不一致退出码 1。
 *
 * 用法：
 *   node scripts/build-public.mjs [--check] [--quiet]
 */
import { cp, rm, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compareAssetDirs } from './check-public-assets.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const pluginRoot = join(here, '..')
const prototypeRoot = join(pluginRoot, '..', 'prototype')
const publicRoot = join(pluginRoot, 'public')

const argOf = (name, fallback) => {
  const index = process.argv.indexOf(name)
  return index >= 0 && process.argv[index + 1] !== undefined ? process.argv[index + 1] : fallback
}

const check = process.argv.includes('--check')
const quiet = process.argv.includes('--quiet')
const prototypeDir = argOf('--prototype', prototypeRoot)
const publicDir = argOf('--public', publicRoot)

const sha256 = async (path) => createHash('sha256').update(await readFile(path)).digest('hex')

async function indexMatches() {
  try {
    const [a, b] = await Promise.all([stat(join(prototypeDir, 'index.html')), stat(join(publicDir, 'index.html'))])
    if (a.size !== b.size) return { ok: false, reason: 'size' }
    const [ha, hb] = await Promise.all([sha256(join(prototypeDir, 'index.html')), sha256(join(publicDir, 'index.html'))])
    return { ok: ha === hb, reason: ha === hb ? null : 'sha256' }
  } catch {
    return { ok: false, reason: 'missing' }
  }
}

if (check) {
  const assets = await compareAssetDirs(join(prototypeDir, 'assets'), join(publicDir, 'assets'))
  const index = await indexMatches()
  const ok = assets.ok && index.ok
  if (!quiet) {
    console.log(`assets: compared=${assets.compared} mismatched=${assets.mismatches.length} missing=${assets.missingInPublic.length} extra=${assets.extraInPublic.length}`)
    console.log(`index.html: ${index.ok ? 'same' : `differs (${index.reason})`}`)
    for (const item of assets.mismatches.slice(0, 20)) console.log(`  DIFF ${item.file} (${item.kind})`)
    for (const file of assets.missingInPublic.slice(0, 20)) console.log(`  MISSING in public: ${file}`)
    for (const file of assets.extraInPublic.slice(0, 20)) console.log(`  EXTRA in public: ${file}`)
  }
  console.log(ok ? 'VERIFIED: public == prototype' : 'STALE: public != prototype（运行 node scripts/build-public.mjs 重建）')
  process.exit(ok ? 0 : 1)
}

await rm(join(publicDir, 'assets'), { recursive: true, force: true })
await cp(join(prototypeDir, 'assets'), join(publicDir, 'assets'), { recursive: true })
await cp(join(prototypeDir, 'index.html'), join(publicDir, 'index.html'))
if (!quiet) console.log(`built: ${publicDir} <- ${prototypeDir}`)