/**
 * S4-G14：健康灯聚合（t134）。
 *
 * 五盏灯：data / scheduler / members / bridge / clock。
 * 原则：**取不到就 `ok:null` + `reason`，绝不当绿灯**。
 *
 *   - data：最近一次 run 的时间（`latestDate`）与滞后天数（`lagDays`）；无 run → ok:null；
 *     阈值 7 天（超阈值 → ok:false + reason）。
 *   - scheduler：队列里是否有人排队（`queued` 为 0 → ok:true）；无调度器信息 → ok:null。
 *   - members：活跃成员数 / 编制总数（来自 runs + snapshot）；total 为 0 → ok:null（没编制不算健康）。
 *   - bridge：桥与 Host 版本（`health.version`）；版本存在 → ok:true。
 *   - clock：Host 没有第二个时钟源，**无法测量跨机偏差** → ok:null + reason，`skewMs:null`（不假绿）。
 */
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * @param {object} deps
 * @param {() => Promise<object>} deps.snapshot console.snapshot()
 * @param {() => Promise<object>} deps.health health()
 * @param {(key?: string) => Promise<Array<object>>} [deps.listRuns] （projectKey?）→ run 列表
 * @param {() => object|null} [deps.schedulerStatus] scheduler.status()
 * @param {number} [deps.nowMs]
 * @param {number} [deps.lagWarnDays]
 */
export async function healthLights(deps, { nowMs = Date.now(), lagWarnDays = 7 } = {}) {
  const lights = { data: null, scheduler: null, members: null, bridge: null, clock: null }

  // data
  try {
    const runs = typeof deps.listRuns === 'function' ? await deps.listRuns() : null
    const dates = (Array.isArray(runs) ? runs : [])
      .map((run) => run?.createdAt ?? run?.updatedAt ?? null)
      .filter((value) => typeof value === 'string' && !Number.isNaN(Date.parse(value)))
      .sort()
    if (dates.length === 0) {
      lights.data = { ok: null, latestDate: null, lagDays: null, reason: '没有任何运行记录，无法判断数据新鲜度' }
    } else {
      const latestDate = dates.at(-1)
      const lagDays = Math.max(0, Math.floor((nowMs - Date.parse(latestDate)) / DAY_MS))
      lights.data = lagDays > lagWarnDays
        ? { ok: false, latestDate, lagDays, reason: `最近一次运行距今 ${lagDays} 天（阈值 ${lagWarnDays} 天）` }
        : { ok: true, latestDate, lagDays }
    }
  } catch (error) {
    lights.data = { ok: null, latestDate: null, lagDays: null, reason: `无法读取运行列表：${error?.message ?? error}` }
  }

  // scheduler
  try {
    const status = typeof deps.schedulerStatus === 'function' ? deps.schedulerStatus() : null
    if (status === null || typeof status !== 'object') {
      lights.scheduler = { ok: null, lastRunAt: null, reason: '调度器未接入（无 runs 能力）' }
    } else {
      const queued = Number(status.counts?.queued ?? 0)
      const active = Number(status.counts?.active ?? 0)
      lights.scheduler = {
        ok: queued === 0,
        lastRunAt: typeof deps.listRuns === 'function' ? (await deps.listRuns())?.[0]?.createdAt ?? null : null,
        active,
        queued,
        ...(queued > 0 ? { reason: `${queued} 个成员在排队等待写范围` } : {}),
      }
    }
  } catch (error) {
    lights.scheduler = { ok: null, lastRunAt: null, reason: `调度器状态不可读：${error?.message ?? error}` }
  }

  // members
  try {
    const snapshot = await deps.snapshot()
    const total = Number(snapshot?.counts?.members ?? 0)
    const runs = typeof deps.listRuns === 'function' ? await deps.listRuns() : []
    const activeRuns = (Array.isArray(runs) ? runs : []).filter((run) => run?.state === 'running')
    const active = activeRuns.reduce((sum, run) => sum + (Array.isArray(run.members) ? run.members.filter((member) => member.status === 'running').length : 0), 0)
    lights.members = total === 0
      ? { ok: null, active, total, reason: '编制里没有任何成员' }
      : { ok: active <= total, active, total }
  } catch (error) {
    lights.members = { ok: null, active: null, total: null, reason: `无法读取编制/运行：${error?.message ?? error}` }
  }

  // bridge
  try {
    const health = await deps.health()
    const version = health?.version ?? null
    lights.bridge = version === null
      ? { ok: null, version: null, reason: 'health.version 不可读' }
      : { ok: true, version }
  } catch (error) {
    lights.bridge = { ok: null, version: null, reason: `health 不可读：${error?.message ?? error}` }
  }

  // clock（诚实地不可测）
  lights.clock = { ok: null, skewMs: null, reason: 'Host 没有第二个时钟源，无法测量跨机时钟偏差（不假绿）' }

  const values = Object.values(lights).map((light) => light?.ok)
  return {
    checkedAt: new Date(nowMs).toISOString(),
    overall: values.some((value) => value === false) ? 'warn' : values.every((value) => value === true) ? 'ok' : 'unknown',
    lights,
  }
}
