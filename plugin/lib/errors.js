/**
 * 统一错误形状：所有写路径抛出 TcError，调用方按 `code` 分支，
 * `status` 只给出 HTTP 语义（UI 侧据此提示，不依赖具体数字）。
 */
export class TcError extends Error {
  /**
   * @param {string} code 形如 `tc/conflict`
   * @param {string} message 面向用户的中文说明
   * @param {Record<string, unknown>} [details] 附加字段（currentRevision 等）
   */
  constructor(code, message, details = {}) {
    super(message)
    this.name = 'TcError'
    this.code = code
    this.status = details.status ?? STATUS_BY_CODE[code] ?? 500
    this.details = { ...details }
    if (this.details.status !== undefined) delete this.details.status
  }

  toJSON() {
    return { code: this.code, status: this.status, message: this.message, details: this.details }
  }
}

/** 错误码 → HTTP 语义（UI 只读 code，数字仅作兼容）。 */
const STATUS_BY_CODE = {
  'tc/validation': 400,
  'tc/not-found': 404,
  'tc/conflict': 409,
  'tc/read-only': 409,
  'tc/layout-version': 409,
  'tc/lock-busy': 409,
  'tc/corrupt': 422,
  'tc/too-large': 413,
  'tc/audit-archive-failed': 500,
  'tc/internal': 500,
}

export const isTcError = (error) => error instanceof TcError
