/**
 * t154 + t156：入参兼容层（宽松归一）。
 *
 * 前端/脚本调用桥方法形式不一：对象、单字符串主键、位置参数、数组。
 * Host 在**桥入口**统一归一，业务服务只认标准对象，避免「合法参数却报必填」。
 *
 * 规则（**只归一，不校验**；校验顺序与错误码保持不变）：
 *   - `text | message | content` → 取第一个非空 string 写回 `text`；
 *   - 其余字段一律透传，不裁剪；
 *   - 位置参数按 POSITIONAL 表映射；对象参数合并（后者优先）。
 *
 * 边界：双形式仅为兼容历史调用，**新代码推荐单对象**。
 */
import { TcError } from './errors.js'

/** 单字符串入参时对应的主键。 */
export const STRING_KEYS = {
  'runs.sendMessage': 'runId',
  'runs.get': 'runId',
  'runs.stop': 'runId',
  'runs.pause': 'runId',
  'runs.resume': 'runId',
  'runs.delete': 'runId',
  'runs.events': 'runId',
  'runs.messages': 'runId',
  'runs.readMessages': 'runId',
  'runs.getGoal': 'runId',
  'runs.setGoal': 'runId',
  'runs.memberMessages': 'runId',
  'runs.approve': 'runId',
  'members.chat': 'memberId',
  'members.chatHistory': 'memberId',
  'members.session': 'memberId',
  'members.get': 'memberId',
  'members.remove': 'memberId',
  'memory.list': 'scope',
  'memory.delete': 'scope',
  'memory.export': 'scope',
  'roles.catalogItem': 'id',
  'roles.get': 'id',
  'roles.delete': 'id',
  'templates.get': 'id',
  'templates.remove': 'id',
  'approvals.answer': 'id',
  'approvals.reject': 'id',
  'inbox.ack': 'id',
}

/** 位置参数表（字段顺序）。 */
export const POSITIONAL = {
  'members.get': ['teamId', 'memberId'],
  'members.session': ['teamId', 'memberId'],
  'members.chatHistory': ['teamId', 'memberId'],
  'members.chat': ['teamId', 'memberId', 'text'],
  'members.setRole': ['teamId', 'memberId', 'roleId'],
  'runs.get': ['projectKey', 'runId'],
  'runs.sendMessage': ['runId', 'rest'],
  'runs.memberMessages': ['runId', 'memberId', 'rest'],
  'runs.setGoal': ['runId', 'goal'],
  'runs.getGoal': ['runId'],
  'runs.events': ['runId'],
  'memory.list': ['scope', 'rest'],
  'memory.delete': ['scope', 'id'],
  'memory.export': ['scope', 'rest'],
  'roles.get': ['id'],
  'roles.update': ['id', 'patch'],
  'roles.delete': ['id'],
  'roles.duplicate': ['id', 'patch'],
  'roles.install': ['roleIds'],
}

/** 需要 text 别名归一的方法。 */
export const TEXT_METHODS = new Set([
  'runs.sendMessage',
  'members.chat',
  'inbox.append',
  'approvals.answer',
  'approvals.reject',
  'templates.render',
  'memory.append',
])

/** 取第一个非空 string 别名。 */
export function pickText(value) {
  if (value === null || typeof value !== 'object') return null
  for (const key of ['text', 'message', 'content']) {
    const candidate = value[key]
    if (typeof candidate === 'string' && candidate.trim() !== '') return candidate
  }
  return null
}

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const isScalar = (value) => typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'

/**
 * 归一桥入参。
 * @param {string} method 桥方法名
 * @param {unknown} args 第一个入参（对象 / 字符串 / 数组）
 * @param {...unknown} rest 其余位置参数
 */
export function normalizeArgs(method, args, ...rest) {
  const fields = POSITIONAL[method] ?? null
  let out = {}
  let extras = rest

  // 数组形式：roleIds 类方法整组当第一个字段；其它按位置展开
  if (Array.isArray(args)) {
    if (fields?.[0] === 'roleIds') return finish(method, { roleIds: args })
    extras = [...args.slice(1), ...extras]
    args = args[0]
  }

  if (isPlainObject(args)) out = { ...args }
  else if (isScalar(args)) out = {}
  else if (args === null || args === undefined || args === '') out = {}
  else throw new TcError('tc/validation', `${method} 的入参必须是对象、字符串或数组`)

  // 纯对象形式：仅合并后续对象参数
  if (isPlainObject(args)) {
    for (const extra of extras) if (isPlainObject(extra)) out = { ...out, ...extra }
    return finish(method, out)
  }

  // 单个标量：优先按 STRING_KEYS 落主键（兼容 members.get('m1')）
  const values = [args, ...extras].filter((value) => value !== null && value !== undefined && value !== '')
  if (values.length === 1 && isScalar(values[0])) {
    const key = STRING_KEYS[method] ?? fields?.[0] ?? 'id'
    return finish(method, { [key]: values[0] })
  }

  // 位置形式：按表映射
  let index = 0
  for (const value of values) {
    if (value === null || value === undefined || value === '') continue
    if (isPlainObject(value)) {
      out = { ...out, ...value }
      continue
    }
    if (index === 0 && fields === null) {
      // 无位置表：第一个标量按 STRING_KEYS 落主键
      const key = STRING_KEYS[method] ?? 'id'
      out[key] = value
      index += 1
      continue
    }
    if (fields === null) continue
    const key = fields[index] ?? null
    index += 1
    if (key === null) continue
    if (key === 'rest') {
      // rest 位：标量落到 text（sendMessage 等）
      if (out.text === undefined) out.text = value
      continue
    }
    if (out[key] === undefined) out[key] = value
  }
  return finish(method, out)
}

function finish(method, value) {
  const out = { ...value }
  if (TEXT_METHODS.has(method)) {
    const text = pickText(out)
    if (text !== null) out.text = text
  }
  return out
}