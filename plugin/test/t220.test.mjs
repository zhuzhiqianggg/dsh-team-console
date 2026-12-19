/**
 * t220：registerTools 抽取后，工具清单/描述/schema 不变。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerTools } from '../lib/tools/register.js'

test('registerTools：4 个成员工具，名称与 required 参数保持不变', () => {
  const registered = []
  const ctx = { tools: { register: (definition) => registered.push(definition) }, effect: (fn) => { fn(); return () => {} } }
  registerTools(ctx, { store: {}, runsFor: () => null, logger: () => {} })
  assert.deepEqual(registered.map((tool) => tool.name).sort(), [
    'team_console_approve',
    'team_console_ask',
    'team_console_launch',
    'team_console_status',
  ])
  const byName = new Map(registered.map((tool) => [tool.name, tool]))
  const launch = byName.get('team_console_launch')
  assert.match(launch.description, /staged Run/)
  assert.match(launch.description, /team_console_approve/)
  assert.deepEqual(launch.parameters.required, ['teamId'])
  const approve = byName.get('team_console_approve')
  assert.deepEqual(approve.parameters.required, ['runId'])
  const status = byName.get('team_console_status')
  assert.deepEqual(status.parameters.required, ['runId'])
  const ask = byName.get('team_console_ask')
  assert.deepEqual(ask.parameters.required, ['teamId', 'memberId', 'question', 'runId'])
})

test('registerTools：未就绪时执行报原错误文案（不静默成功）', async () => {
  const registered = []
  const ctx = { tools: { register: (definition) => registered.push(definition) }, effect: (fn) => { fn(); return () => {} } }
  registerTools(ctx, { store: {}, runsFor: () => null, logger: () => {} })
  const status = registered.find((tool) => tool.name === 'team_console_status')
  await assert.rejects(() => status.execute({ runId: 'r_x', projectKey: 'p' }), /拉起链路未就绪/)
})