/**
 * t212（Batch1）：Run 活跃状态集合（唯一来源）。
 *
 * 只合并**完全相同**的子集：staged / running / paused。
 * pausing/resuming/partial 等超集语义留给 Batch2，不在本轮统一的范围内。
 */
export const ACTIVE_RUN_STATES = Object.freeze(['staged', 'running', 'paused'])

const ACTIVE_SET = new Set(ACTIVE_RUN_STATES)

/** run.state 是否属于「活跃」子集。 */
export function isActiveRunState(state) {
  return ACTIVE_SET.has(String(state ?? ''))
}