/**
 * t216：dispatch 查表 + build-public --check 行为。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { METHODS, UNKNOWN_METHOD, dispatch } from '../lib/dispatch.js'

test('dispatch：方法表覆盖常用桥方法；未知方法返回 UNKNOWN_METHOD', async () => {
  assert.ok(Object.keys(METHODS).length >= 100, `handler 数=${Object.keys(METHODS).length}`)
  for (const method of ['health', 'teams.list', 'runs.launch', 'projects.get', 'members.chat', 'roles.skills.catalog', 'console.attention']) {
    assert.equal(typeof METHODS[method], 'function', `${method} 应有 handler`)
  }
  const service = {
    health: () => ({ ok: true }),
  }
  assert.deepEqual(await dispatch(service, 'health', {}), { ok: true })
  assert.equal(await dispatch(service, 'no.such.method', {}), UNKNOWN_METHOD)
})

test('dispatch：参数透传与异常透传（不吞错误）', async () => {
  const calls = []
  const service = {
    teams: {
      get: async (teamId) => {
        calls.push(teamId)
        return { id: teamId }
      },
    },
  }
  const result = await dispatch(service, 'teams.get', { teamId: 't_12345678' })
  assert.deepEqual(result, { id: 't_12345678' })
  assert.deepEqual(calls, ['t_12345678'])

  const throwing = { health: () => { throw Object.assign(new Error('boom'), { code: 'tc/internal' }) } }
  await assert.rejects(() => dispatch(throwing, 'health', {}), (error) => error.code === 'tc/internal')
})