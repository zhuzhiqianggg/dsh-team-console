import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defaultBrief, normalizeBrief, readBrief, writeBrief, appendBrief, briefSummary } from '../lib/project-brief.js'

test('t274: brief 默认结构 + 归一化', () => {
  const base = defaultBrief()
  assert.equal(base.version, 1)
  assert.deepEqual(base.requirements, [])
  const normalized = normalizeBrief({
    goal: ' 做一个东西 ',
    requirements: [{ text: '支持拖动', priority: 'P0' }, { text: '', priority: 'P9' }],
    scope: { in: ['桌面'], out: [] },
    requiredRoles: ['frontend-engineer'],
  })
  assert.equal(normalized.goal, '做一个东西')
  assert.equal(normalized.requirements.length, 1)
  assert.equal(normalized.requirements[0].priority, 'P0')
  assert.equal(normalized.requirements[0].status, 'todo')
  assert.equal(normalized.requiredRoles[0], 'frontend-engineer')
})

test('t274: brief 写入/追加/版本递增/摘要', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'tc-brief-'))
  try {
    const created = await writeBrief(dataDir, 'ws_test', { goal: '目标 A' })
    assert.equal(created.version, 2)
    const appended = await appendBrief(dataDir, 'ws_test', { kind: 'requirement', text: '需求 1', priority: 'P0' })
    assert.equal(appended.version, 3)
    assert.equal(appended.requirements.length, 1)
    const decision = await appendBrief(dataDir, 'ws_test', { kind: 'decision', text: '用 Canvas' })
    assert.equal(decision.version, 4)
    assert.equal(decision.decisions.length, 1)
    const read = await readBrief(dataDir, 'ws_test')
    assert.equal(read.requirements[0].text, '需求 1')
    const summary = briefSummary(read)
    assert.match(summary, /【项目计划 v4】/)
    assert.match(summary, /需求 1/)
    await assert.rejects(() => appendBrief(dataDir, 'ws_test', { kind: 'bogus', text: 'x' }), /kind/)
  } finally {
    rmSync(dataDir, { recursive: true, force: true })
  }
})
