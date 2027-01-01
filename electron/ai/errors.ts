import type { AiErrorCode, AiErrorInfo } from '../../src/shared/ai'

/** 主进程内部错误：携带可安全展示给 renderer 的结构化错误信息 */
export class AiAppError extends Error {
  readonly info: AiErrorInfo

  constructor(code: AiErrorCode, message: string, status?: number) {
    super(message)
    this.name = 'AiAppError'
    this.info = status === undefined ? { code, message } : { code, message, status }
  }
}

/** 把任意异常转换为结构化 AiErrorInfo（不泄漏堆栈或密钥） */
export function toAiErrorInfo(error: unknown): AiErrorInfo {
  if (error instanceof AiAppError) return error.info
  if (error instanceof Error) {
    if (error.message === 'invalid_token') return { code: 'auth', message: 'API Key 无效' }
    return { code: 'internal', message: error.message || 'AI 内部错误' }
  }
  return { code: 'internal', message: 'AI 内部错误' }
}
