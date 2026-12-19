/**
 * 测试公共件：每个用例一个独立的临时 dataDir（绝不碰真实 $DSH_HOME）。
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TeamConsoleStore } from '../lib/store.js'

/**
 * 建一个临时 store 并等初始化完成。
 * @param {{ lockStaleMs?: number, ownerId?: string }} [options]
 */
export async function makeStore(options = {}) {
  const root = await mkdtemp(join(tmpdir(), 'tc-store-'))
  const dataDir = join(root, 'team-console')
  const store = new TeamConsoleStore({
    dataDir,
    version: '0.2.0-test',
    ownerId: options.ownerId ?? undefined,
    lockStaleMs: options.lockStaleMs ?? 30_000,
  })
  await store.init()
  return {
    store,
    dataDir,
    root,
    async cleanup() {
      await store.close().catch(() => {})
      await rm(root, { recursive: true, force: true })
    },
  }
}

/** 造一个合法团队入参。 */
export function teamInput(index = 0) {
  return {
    displayName: `Team ${index}`,
    description: `test team ${index}`,
    goal: 'ship it',
    tags: ['test'],
    members: [
      { displayName: `arch-${index}`, roleId: 'architect' },
      { displayName: `be-${index}`, roleId: 'backend-engineer' },
    ],
  }
}
