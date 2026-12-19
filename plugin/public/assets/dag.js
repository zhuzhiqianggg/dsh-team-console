/* 团队控制台 · phase-1 原型 —— DAG 纯函数（拓扑分层 / 环检测 / 派生 6 态）
 *
 * 不触碰 DOM / localStorage；原型与将来 Host、单测共用。
 * 依据 06-monitor-spec §1.3 / §3.1：
 *  - 官方任务板只有 pending / in_progress / completed / deleted；
 *  - failed / cancelled 来自 nanmicoder / 我们的模拟；
 *  - blocked = pending 且依赖未完成（派生，不是官方状态）。
 */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});

  const STATE_META = {
    pending: { label: '待派发', rank: 2 },
    blocked: { label: '等待依赖', rank: 1 },
    running: { label: '执行中', rank: 0 },
    done: { label: '已完成', rank: 5 },
    failed: { label: '失败', rank: 3 },
    cancelled: { label: '已取消', rank: 4 }
  };
  const ALL_STATES = ['pending', 'blocked', 'running', 'done', 'failed', 'cancelled'];

  function liveTasks(tasks) {
    return (Array.isArray(tasks) ? tasks : []).filter(task => task && task.id && task.status !== 'deleted');
  }

  /**
   * 6 态派生视图。返回 { tasks, byId, states: Map<id,{state,blockedBy,ready,task}>, deletedCount }
   * 依赖缺失（例如前置是 deleted / 不存在）计为阻塞，不静默当完成。
   */
  function deriveTaskStates(tasks) {
    const list = liveTasks(tasks);
    const byId = new Map(list.map(task => [task.id, task]));
    const states = new Map();
    list.forEach(task => {
      let state = 'pending';
      let blockedBy = [];
      if (task.status === 'completed') state = 'done';
      else if (task.status === 'failed') state = 'failed';
      else if (task.status === 'cancelled') state = 'cancelled';
      else if (task.status === 'in_progress' || task.status === 'claimed') state = 'running';
      else {
        blockedBy = (task.dependencies || []).filter(depId => {
          const dep = byId.get(depId);
          return !dep || dep.status !== 'completed';
        });
        state = blockedBy.length ? 'blocked' : 'pending';
      }
      states.set(task.id, {
        taskId: task.id,
        state: state,
        blockedBy: blockedBy,
        ready: state === 'pending',
        task: task
      });
    });
    return {
      tasks: list,
      byId: byId,
      states: states,
      deletedCount: (Array.isArray(tasks) ? tasks.length : 0) - list.length
    };
  }

  /** Kahn 环检测；返回 {hasCycle, cycleIds}。缺失依赖不参与图边。 */
  function detectCycle(tasks) {
    const list = liveTasks(tasks);
    const byId = new Map(list.map(task => [task.id, task]));
    const indegree = new Map();
    const outgoing = new Map();
    list.forEach(task => {
      const deps = (task.dependencies || []).filter(id => byId.has(id));
      indegree.set(task.id, deps.length);
      deps.forEach(depId => {
        if (!outgoing.has(depId)) outgoing.set(depId, []);
        outgoing.get(depId).push(task.id);
      });
    });
    const queue = list.filter(task => indegree.get(task.id) === 0).map(task => task.id);
    const seen = new Set();
    while (queue.length) {
      const id = queue.shift();
      if (seen.has(id)) continue;
      seen.add(id);
      (outgoing.get(id) || []).forEach(next => {
        indegree.set(next, indegree.get(next) - 1);
        if (indegree.get(next) === 0) queue.push(next);
      });
    }
    const cycleIds = list.map(task => task.id).filter(id => !seen.has(id));
    return { hasCycle: cycleIds.length > 0, cycleIds: cycleIds };
  }

  function compareTasks(a, b, states) {
    const sa = states.get(a.id);
    const sb = states.get(b.id);
    const ra = sa ? STATE_META[sa.state].rank : 9;
    const rb = sb ? STATE_META[sb.state].rank : 9;
    if (ra !== rb) return ra - rb;
    const ta = a.startedAt ? Date.parse(a.startedAt) : Number.POSITIVE_INFINITY;
    const tb = b.startedAt ? Date.parse(b.startedAt) : Number.POSITIVE_INFINITY;
    if (ta !== tb) return ta - tb;
    return String(a.id).localeCompare(String(b.id));
  }

  /**
   * 拓扑分层（左→右）：layer = 0 或 1+max(layer(dep))；同层排序 = (stateRank, startedAt, id)。
   * 有环时 ok=false，调用方降级为列表，不尝试修复。
   */
  function layerTasks(tasks) {
    const derived = deriveTaskStates(tasks);
    const list = derived.tasks;
    if (!list.length) {
      return { ok: true, hasCycle: false, cycleIds: [], layers: [], layerById: new Map(), derived: derived };
    }
    const cycle = detectCycle(list);
    if (cycle.hasCycle) {
      return { ok: false, hasCycle: true, cycleIds: cycle.cycleIds, layers: [], layerById: new Map(), derived: derived };
    }
    const byId = derived.byId;
    const layerById = new Map();
    const pending = list.slice();
    const done = new Set();
    let guard = 0;
    while (pending.length && guard < list.length + 2) {
      guard += 1;
      for (let i = pending.length - 1; i >= 0; i -= 1) {
        const task = pending[i];
        const deps = (task.dependencies || []).filter(id => byId.has(id));
        if (deps.every(id => done.has(id))) {
          const layer = deps.length ? Math.max.apply(null, deps.map(id => layerById.get(id) || 0)) + 1 : 0;
          layerById.set(task.id, layer);
          done.add(task.id);
          pending.splice(i, 1);
        }
      }
    }
    const layers = [];
    derived.tasks.forEach(task => {
      const layer = layerById.get(task.id) || 0;
      (layers[layer] = layers[layer] || []).push(task);
    });
    layers.forEach(items => items.sort((a, b) => compareTasks(a, b, derived.states)));
    return {
      ok: true, hasCycle: false, cycleIds: [],
      layers: layers, layerById: layerById, derived: derived
    };
  }

  /** 依赖边：dependsOn 实线；state = 前置完成 ? satisfied : blocking。 */
  function edgesOf(tasks) {
    const derived = deriveTaskStates(tasks);
    const edges = [];
    derived.tasks.forEach(task => {
      (task.dependencies || []).forEach(depId => {
        const dep = derived.byId.get(depId);
        if (!dep) return;
        edges.push({
          from: depId,
          to: task.id,
          type: 'dependsOn',
          state: dep.status === 'completed' ? 'satisfied' : 'blocking'
        });
      });
    });
    return edges;
  }

  function isReady(task, states) {
    const view = states.get(task.id);
    return !!view && view.state === 'pending';
  }

  TC.dag = {
    STATE_META: STATE_META,
    ALL_STATES: ALL_STATES,
    deriveTaskStates: deriveTaskStates,
    layerTasks: layerTasks,
    edgesOf: edgesOf,
    detectCycle: detectCycle,
    isReady: isReady
  };
})();
