/**
 * Deterministic assembly of `client.js` from `ui/*.js`.
 *
 * Run: `node scripts/build-client.mjs` (write) or
 *      `node scripts/build-client.mjs --check` (compare only, exit 1 on drift).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const UI = join(ROOT, 'ui')
const CLIENT = join(ROOT, 'client.js')
const IDS = [
  './ui/format.js', './ui/dag.js', './ui/board.js', './ui/teams.js', './ui/panel.css.js',
  './ui/collab.js', './ui/roles.js', './ui/panel.js', './ui/assembly.js',
]

export function buildClient(root = ROOT) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const defs = IDS.map((id) => {
    const src = readFileSync(join(root, id), 'utf8')
    return `__define(${JSON.stringify(id)}, function(module, exports, require, React) {\n${src}\n});`
  }).join('\n\n')
  return `/**
 * @local/dsh-team-console — Client half (M2-g).
 * Generated from ui/*.js; do not edit by hand.
 * Run node scripts/build-client.mjs after changing ui/*.js.
 * Host bridge: /api/team-console/api.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-team-console',
  factory(require) {
    const React = require('react')
    const VERSION = '${pkg.version}'
    const __defs = new Map()
    const __define = (id, fn) => __defs.set(id, fn)
    const __normalize = (value) => {
      const parts = []
      for (const part of String(value).split('/')) {
        if (!part || part === '.') continue
        if (part === '..') parts.pop()
        else parts.push(part)
      }
      return './' + parts.join('/')
    }
    const __resolve = (id, parent) => {
      if (!id.startsWith('.')) return id
      const base = String(parent || './ui/panel.js')
      const dir = base.includes('/') ? base.slice(0, base.lastIndexOf('/')) : ''
      return __normalize(dir + '/' + id)
    }
    const __cache = new Map()
    const __require = (id, parent) => {
      const key = __resolve(id, parent)
      if (__cache.has(key)) return __cache.get(key).exports
      const fn = __defs.get(key)
      if (!fn) throw new Error('team-console ui: module not found ' + key)
      const module = { exports: {} }
      __cache.set(key, module)
      fn(module, module.exports, (next) => __require(next, key), React)
      return module.exports
    }
${defs}
    return __require('./ui/assembly.js', '.')(__require('./ui/panel.js', '.').Panel)
  },
})
`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check')
  const output = buildClient(ROOT)
  if (check) {
    const current = readFileSync(CLIENT, 'utf8')
    if (current !== output) {
      console.error('client.js is stale: run node scripts/build-client.mjs')
      process.exit(1)
    }
    console.log('client.js is up to date')
  } else {
    writeFileSync(CLIENT, output, 'utf8')
    console.log('wrote client.js', output.length, 'bytes')
  }
}
