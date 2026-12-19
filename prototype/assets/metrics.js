/* 团队控制台 · phase-1 原型 —— 指标派生纯函数（Token 四桶 / 缓存命中 / 任务与成员汇总）
 *
 * 依据 06-monitor-spec §2：
 *  - Token 四桶真源：uncachedInputTokens / outputTokens / cacheReadTokens / cacheWriteTokens；
 *    input = uncachedInput + cacheRead + cacheWrite；total = input + output。
 *  - 缓存命中率无宿主字段，自算 cacheRead / (cacheRead + uncachedInput)，标 derived；
 *    分母为 0 / 缺桶 → 不可用（—）。
 *  - 未知成员不补 0：显示 `≥` + covered/total 徽章，partial=true。
 *  - tasks.total=0 → pct=null（UI 显示 —，不画 0%）。
 *  - 任务状态为 6 态派生视图（见 dag.js），不是官方任务板状态。
 */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});

  const BUCKET_KEYS = ['uncachedInputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'];

  function isNum(v) {
    return typeof v === 'number' && Number.isFinite(v) && v >= 0;
  }

  function normalizeBuckets(tokens) {
    if (!tokens || typeof tokens !== 'object') return null;
    const out = {};
    let any = false;
    for (let i = 0; i < BUCKET_KEYS.length; i += 1) {
      const key = BUCKET_KEYS[i];
      const value = tokens[key];
      if (isNum(value)) { out[key] = value; any = true; }
      else out[key] = null;
    }
    if (!any) return null;
    out.source = tokens.source === 'sample' ? 'sample' : 'host';
    out.updatedAt = tokens.updatedAt || null;
    return out;
  }

  /**
   * 汇总成员 Token。只有四桶齐全的成员计入 covered；其余计入 unknown（不补 0）。
   * 返回 { input, output, total, cacheRead, cacheWrite, uncachedInput, covered, unknown, totalMembers, partial, source }
   */
  function aggregateTokens(members) {
    const list = Array.isArray(members) ? members : [];
    const covered = [];
    let unknown = 0;
    list.forEach(member => {
      const buckets = normalizeBuckets(member && member.tokens);
      if (buckets && BUCKET_KEYS.every(key => buckets[key] != null)) covered.push(buckets);
      else unknown += 1;
    });
    const sum = key => covered.reduce((n, b) => n + b[key], 0);
    const has = covered.length > 0;
    const uncachedInput = has ? sum('uncachedInputTokens') : null;
    const cacheRead = has ? sum('cacheReadTokens') : null;
    const cacheWrite = has ? sum('cacheWriteTokens') : null;
    const output = has ? sum('outputTokens') : null;
    const input = has ? uncachedInput + cacheRead + cacheWrite : null;
    const total = input != null && output != null ? input + output : null;
    return {
      input: input,
      output: output,
      total: total,
      cacheRead: cacheRead,
      cacheWrite: cacheWrite,
      uncachedInput: uncachedInput,
      covered: covered.length,
      unknown: unknown,
      totalMembers: list.length,
      partial: unknown > 0,
      source: covered.some(b => b.source === 'sample') ? 'sample' : 'host'
    };
  }

  /** 缓存命中率：无原生字段，自算并标 derived；不可用时给原因。 */
  function deriveCache(tokens) {
    if (!tokens || tokens.cacheRead == null || tokens.uncachedInput == null) {
      return { hitRate: null, available: false, formula: 'cacheRead/(cacheRead+uncachedInput)', reason: '缺少 cacheRead / uncachedInput 桶（宿主未提供）' };
    }
    const denominator = tokens.cacheRead + tokens.uncachedInput;
    if (denominator === 0) {
      return { hitRate: null, available: false, formula: 'cacheRead/(cacheRead+uncachedInput)', reason: '没有输入 token，分母为 0' };
    }
    return {
      hitRate: tokens.cacheRead / denominator,
      available: true,
      formula: 'cacheRead/(cacheRead+uncachedInput)',
      source: 'derived',
      partial: !!tokens.partial,
      reason: tokens.partial ? '按已知成员自算；未知成员未计入' : '自算，非宿主字段'
    };
  }

  function taskSummary(tasks) {
    const derived = TC.dag.deriveTaskStates(tasks);
    const counts = { pending: 0, blocked: 0, running: 0, done: 0, failed: 0, cancelled: 0 };
    derived.states.forEach(view => { counts[view.state] += 1; });
    const total = derived.tasks.length;
    const done = counts.done;
    return {
      total: total,
      done: done,
      pct: total > 0 ? Math.round((done / total) * 100) : null,
      byState: counts,
      deletedCount: derived.deletedCount
    };
  }

  function memberSummary(members) {
    const list = Array.isArray(members) ? members : [];
    let known = 0;
    let running = 0;
    let unknown = 0;
    list.forEach(member => {
      const activity = member && member.activity;
      if (activity === 'running') { known += 1; running += 1; }
      else if (activity === 'inactive') { known += 1; }
      else unknown += 1;
    });
    return {
      running: known > 0 ? running : null,
      total: list.length,
      known: known,
      unknown: unknown,
      partial: unknown > 0,
      available: known > 0
    };
  }

  function deriveMetrics(run, members) {
    const memberList = Array.isArray(members) ? members : ((run && run.members) || []);
    const tokens = aggregateTokens(memberList);
    return {
      asOf: new Date().toISOString(),
      tasks: taskSummary((run && run.tasks) || []),
      members: memberSummary(memberList),
      tokens: tokens,
      cache: deriveCache(tokens),
      source: tokens.source
    };
  }

  function trimFixed(value) {
    return String(value).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
  }

  /** 三档格式：<1k 原样，<1M 用 k，≥1M 用 M；保留 2 位以内。 */
  function formatTokens(value) {
    if (!isNum(value)) return '—';
    if (value < 1000) return String(Math.round(value));
    if (value < 1000000) return trimFixed((value / 1000).toFixed(2)) + 'k';
    return trimFixed((value / 1000000).toFixed(2)) + 'M';
  }

  function formatPercent(value) {
    if (!isNum(value)) return '—';
    return Math.round(value * 100) + '%';
  }

  function tokenText(tokens) {
    if (!tokens || tokens.total == null) return '—';
    return (tokens.partial ? '≥ ' : '') + formatTokens(tokens.total);
  }

  function coveredBadge(tokens) {
    if (!tokens || !tokens.partial) return null;
    return tokens.covered + '/' + tokens.totalMembers;
  }

  TC.metrics = {
    BUCKET_KEYS: BUCKET_KEYS,
    normalizeBuckets: normalizeBuckets,
    aggregateTokens: aggregateTokens,
    deriveCache: deriveCache,
    taskSummary: taskSummary,
    memberSummary: memberSummary,
    deriveMetrics: deriveMetrics,
    formatTokens: formatTokens,
    formatPercent: formatPercent,
    tokenText: tokenText,
    coveredBadge: coveredBadge
  };
})();
