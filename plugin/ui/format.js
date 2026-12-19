/* Shared formatting for the read-only team console (plain CommonJS module). */
'use strict'

function fmtTime(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function relTime(value) {
  if (!value) return '—'
  const then = new Date(value).getTime()
  if (Number.isNaN(then)) return '—'
  const diff = Date.now() - then
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return Math.floor(diff / 60_000) + ' 分钟前'
  if (diff < 86_400_000) return Math.floor(diff / 3_600_000) + ' 小时前'
  return Math.floor(diff / 86_400_000) + ' 天前'
}

function fmtNum(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  if (Math.abs(value) >= 1000) {
    const k = value / 1000
    return (Math.abs(k) >= 100 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')) + 'k'
  }
  return String(Math.round(value))
}

function truncate(value, max) {
  const text = String(value ?? '')
  return text.length > max ? text.slice(0, max - 1) + '…' : text
}

const TASK_STATES = {
  done: '已完成', running: '执行中', blocked: '等待依赖', pending: '待派发',
  failed: '失败', cancelled: '已取消', deleted: '已删除', in_progress: '执行中',
  completed: '已完成', claimed: '已认领',
}

function stateLabel(state) {
  return TASK_STATES[state] ?? state ?? '—'
}

function stateTone(state) {
  if (state === 'completed' || state === 'done') return 'ok'
  if (state === 'in_progress' || state === 'running' || state === 'claimed') return 'accent'
  if (state === 'pending' || state === 'staged') return 'idle'
  if (state === 'failed') return 'danger'
  if (state === 'cancelled' || state === 'deleted') return 'muted'
  if (state === 'blocked') return 'warn'
  return 'muted'
}

function initial(name) {
  const text = String(name ?? '').trim()
  if (!text) return '?'
  return Array.from(text)[0].toUpperCase()
}

function modelName(model) {
  if (!model) return '跟随角色'
  if (typeof model === 'string') return model
  return model.model || model.provider || '—'
}

module.exports = { fmtTime, relTime, fmtNum, truncate, stateLabel, stateTone, initial, modelName }
