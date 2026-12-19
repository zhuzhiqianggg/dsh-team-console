/* Pure DAG derivation for the read-only board. Copied from prototype/assets/dag.js. */
'use strict'

const STATE_ORDER = ['running', 'blocked', 'pending', 'failed', 'cancelled', 'done']
const STATE_RANK = Object.fromEntries(STATE_ORDER.map((state, index) => [state, index]))

function normalizeTask(task) {
  return {
    id: String(task.id ?? task.taskId ?? ''),
    title: String(task.title ?? task.subject ?? task.id ?? ''),
    status: String(task.status ?? 'pending'),
    dependencies: Array.isArray(task.dependencies) ? task.dependencies.map(String) : [],
    assignee: task.assignee ?? task.assigneeMemberId ?? null,
    attempt: task.attempt ?? 1,
  }
}

function deriveTaskStates(tasks) {
  const list = (Array.isArray(tasks) ? tasks : []).map(normalizeTask)
  const byId = new Map(list.map((task) => [task.id, task]))
  const completed = new Set(list.filter((task) => task.status === 'completed' || task.status === 'done').map((task) => task.id))
  const states = new Map()
  for (const task of list) {
    let state = task.status === 'in_progress' ? 'running' : task.status
    if (state === 'completed') state = 'done'
    if (state === 'claimed') state = 'running'
    if (state === 'pending' && task.dependencies.some((dep) => !completed.has(dep))) state = 'blocked'
    if (!STATE_RANK[state]) state = 'pending'
    states.set(task.id, { state, blockedBy: task.dependencies.filter((dep) => !completed.has(dep)) })
  }
  return { tasks: list, byId, states, completed }
}

function detectCycle(tasks) {
  const list = (Array.isArray(tasks) ? tasks : []).map(normalizeTask)
  const indegree = new Map(list.map((task) => [task.id, 0]))
  const outgoing = new Map(list.map((task) => [task.id, []]))
  for (const task of list) {
    for (const dep of task.dependencies) {
      if (!indegree.has(dep)) continue
      indegree.set(task.id, indegree.get(task.id) + 1)
      outgoing.get(dep).push(task.id)
    }
  }
  const queue = [...indegree.entries()].filter(([, n]) => n === 0).map(([id]) => id)
  let seen = 0
  while (queue.length) {
    const id = queue.shift()
    seen += 1
    for (const next of outgoing.get(id) ?? []) {
      indegree.set(next, indegree.get(next) - 1)
      if (indegree.get(next) === 0) queue.push(next)
    }
  }
  return seen !== list.length
}

function layerTasks(tasks) {
  const list = (Array.isArray(tasks) ? tasks : []).map(normalizeTask)
  if (detectCycle(list)) return { ok: false, reason: 'cycle', layers: [], tasks: list }
  const byId = new Map(list.map((task) => [task.id, task]))
  const remaining = new Set(list.map((task) => task.id))
  const layers = []
  while (remaining.size) {
    const ready = [...remaining].filter((id) => (byId.get(id).dependencies ?? []).every((dep) => !remaining.has(dep)))
    if (!ready.length) return { ok: false, reason: 'cycle', layers: [], tasks: list }
    ready.sort((a, b) => a.localeCompare(b))
    layers.push(ready.map((id) => byId.get(id)))
    ready.forEach((id) => remaining.delete(id))
  }
  return { ok: true, layers, tasks: list }
}

function edgesOf(tasks) {
  const list = (Array.isArray(tasks) ? tasks : []).map(normalizeTask)
  const derived = deriveTaskStates(list)
  const edges = []
  for (const task of list) {
    for (const dep of task.dependencies) {
      if (!derived.byId.has(dep)) continue
      edges.push({ from: dep, to: task.id, state: derived.states.get(dep).state === 'done' ? 'satisfied' : 'blocking' })
    }
  }
  return edges
}

module.exports = { STATE_ORDER, STATE_RANK, normalizeTask, deriveTaskStates, detectCycle, layerTasks, edgesOf }
