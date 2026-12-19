/**
 * 会话日志消息契约（INC-20261216-2323）。
 *
 * 背景：`agent/inbox/spliced` 的 `data.inserted` 必须是**消息对象数组**：
 *   { role: 'user'|'assistant', id?: string, content: [{type:'text', text}], source?: {kind} }
 * 一旦把「content 块数组」「字符串」「undefined」塞进 inserted，整条会话日志
 * 在下次加载时会被判为 corrupt（一条坏事件 = 会话打不开）。
 *
 * 本模块只做两件事：把文本包成合法消息对象；对 inserted 做断言。
 * 团队控制台自身不写 session 日志（只通过 subagents API 投递），
 * 但仍保留该守卫，供任何未来直写路径与冒烟脚本复用。
 */

const MAX_TEXT = 200_000

/** 把纯文本包成一条合法消息对象。 */
export function toMessage(text, options = {}) {
  const role = options.role === 'assistant' ? 'assistant' : 'user'
  // 事故教训（INC-20261216-2323）：绝不能 String() 掉非字符串。
  // content 块数组若走到这里，旧实现会静默变成 "[object Object]"，断言永远不触发。
  if (text === undefined || text === null) throw new TypeError('toMessage: text 不能为空')
  if (typeof text !== 'string') {
    const got = Array.isArray(text) ? 'array（content 块数组不能直接当消息正文，请用消息对象包裹）' : typeof text
    throw new TypeError(`toMessage: text 必须是字符串，收到 ${got}`)
  }
  const body = text
  if (body === '') throw new TypeError('toMessage: text 不能为空')
  if (body.length > MAX_TEXT) throw new TypeError(`toMessage: text 过长（${body.length} > ${MAX_TEXT}）`)
  const message = {
    role,
    content: [{ type: 'text', text: body }],
  }
  if (typeof options.id === 'string' && options.id !== '') message.id = options.id
  message.source = options.source && typeof options.source === 'object' ? options.source : { kind: 'user' }
  return message
}

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

/** 断言 inserted 的每个元素都是"消息对象"。 */
export function assertInboxMessages(inserted, where = 'inbox splice') {
  if (!Array.isArray(inserted)) {
    throw new TypeError(`${where}: inserted 必须是数组，收到 ${typeof inserted}`)
  }
  inserted.forEach((message, index) => {
    if (!isPlainObject(message)) {
      const got = Array.isArray(message) ? 'array（疑似 content 块数组）' : typeof message
      throw new TypeError(`${where}: inserted[${index}] 必须是消息对象，收到 ${got}`)
    }
    if (typeof message.role !== 'string' || message.role === '') {
      throw new TypeError(`${where}: inserted[${index}].role 缺失`)
    }
    if (!Array.isArray(message.content)) {
      throw new TypeError(`${where}: inserted[${index}].content 必须是内容块数组`)
    }
    message.content.forEach((block, blockIndex) => {
      if (!isPlainObject(block) || typeof block.type !== 'string') {
        throw new TypeError(`${where}: inserted[${index}].content[${blockIndex}] 不是合法内容块`)
      }
    })
  })
}

/** 一次到位：文本 → 断言 → 返回可安全 splice 的数组。 */
export function inboxMessagesFromTexts(texts, options = {}) {
  const list = (Array.isArray(texts) ? texts : [texts]).map((text) => toMessage(text, options))
  assertInboxMessages(list)
  return list
}
