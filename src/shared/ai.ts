/**
 * AI 侧栏共享类型：主进程、preload 与 renderer 共用。
 *
 * 安全边界：API key 明文永远不进入本文件定义的 renderer 状态；
 * renderer 只读取 `AiCredentialStatus`（已配置/掩码/存储方式）。
 */

export type AiRole = 'user' | 'assistant' | 'tool'

export type AiMessageStatus = 'streaming' | 'done' | 'cancelled' | 'failed'

export type AiToolRisk = 'read' | 'destructive'

export type AiToolCallStatus =
  | 'pending'
  | 'running'
  | 'awaiting_approval'
  | 'success'
  | 'denied'
  | 'error'

/** 模型请求的工具调用（assistant 消息携带） */
export interface AiToolCall {
  id: string
  name: string
  /** 原始 JSON 字符串（参数由宿主校验，不信任模型） */
  arguments: string
}

export interface AiMessage {
  id: string
  role: AiRole
  content: string
  createdAt: number
  status: AiMessageStatus
  /** assistant 失败时的可读原因 */
  error?: string
  /** assistant 消息：模型请求的工具调用 */
  toolCalls?: AiToolCall[]
  /** tool 消息：对应的工具调用 id / 工具名 / 执行状态 / 风险级别 */
  toolCallId?: string
  toolName?: string
  /** tool 消息：规范化后的工具参数 JSON（用于展示/审计追溯） */
  toolArguments?: string
  toolStatus?: AiToolCallStatus
  risk?: AiToolRisk
}

export interface AiSession {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messages: AiMessage[]
}

export interface AiProviderSettings {
  baseUrl: string
  model: string
}

export type AiCredentialStorage = 'encrypted' | 'memory' | 'none' | 'unavailable'

export interface AiCredentialStatus {
  configured: boolean
  /** 固定掩码，不回显密钥任何真实字符 */
  masked: string | null
  storage: AiCredentialStorage
}

export interface AiSettingsSnapshot {
  settings: AiProviderSettings
  credential: AiCredentialStatus
}

export type AiSettingsSaveResult =
  | { ok: true; snapshot: AiSettingsSnapshot }
  | { ok: false; error: AiErrorInfo }

export type AiErrorCode =
  | 'not_configured'
  | 'invalid_settings'
  | 'invalid_request'
  | 'auth'
  | 'rate_limit'
  | 'network'
  | 'timeout'
  | 'cancelled'
  | 'protocol'
  | 'provider'
  | 'busy'
  | 'not_found'
  | 'tool_failed'
  | 'denied'
  | 'internal'

export interface AiErrorInfo {
  code: AiErrorCode
  message: string
  status?: number
}

export type AiRunStatus =
  | 'streaming'
  | 'waiting_tool'
  | 'awaiting_approval'
  | 'done'
  | 'cancelled'
  | 'failed'

export interface AiToolConfirmationRequest {
  requestId: string
  runId: string
  sessionId: string
  toolName: string
  title: string
  risk: AiToolRisk
  /** 已解析的参数（宿主展示用；不是模型原文直接信任） */
  arguments: Record<string, unknown>
  summary: string
  expiresAt: number
}

export type AiConfirmResolution = 'approved' | 'denied' | 'expired' | 'cancelled' | 'unavailable'

export type AiEvent =
  | { type: 'session'; session: AiSession }
  | { type: 'delta'; runId: string; sessionId: string; messageId: string; delta: string }
  | { type: 'run'; runId: string; sessionId: string; status: AiRunStatus; error?: AiErrorInfo }
  | { type: 'confirm-request'; request: AiToolConfirmationRequest }
  | { type: 'confirm-resolved'; requestId: string; resolution: AiConfirmResolution }

export interface AiSendMessageRequest {
  sessionId: string | null
  text: string
}

export interface AiRetryRequest {
  sessionId: string
}

export type AiSendMessageResult =
  | { ok: true; runId: string; sessionId: string }
  | { ok: false; error: AiErrorInfo }

export type AiListModelsResult =
  | { ok: true; models: string[] }
  | { ok: false; error: AiErrorInfo }

export interface AiConfirmationResponse {
  requestId: string
  approved: boolean
}

/** preload 暴露给 renderer 的 AI API（window.electron.ai） */
export interface AiAPI {
  getSettings: () => Promise<AiSettingsSnapshot>
  saveSettings: (settings: AiProviderSettings) => Promise<AiSettingsSaveResult>
  setApiKey: (apiKey: string) => Promise<AiCredentialStatus>
  clearApiKey: () => Promise<AiCredentialStatus>
  listModels: () => Promise<AiListModelsResult>
  getSessions: () => Promise<AiSession[]>
  deleteSession: (sessionId: string) => Promise<boolean>
  sendMessage: (request: AiSendMessageRequest) => Promise<AiSendMessageResult>
  retry: (request: AiRetryRequest) => Promise<AiSendMessageResult>
  cancelRun: (runId: string) => Promise<boolean>
  respondConfirmation: (response: AiConfirmationResponse) => Promise<boolean>
  onEvent: (callback: (event: AiEvent) => void) => () => void
}

export const AI_DEFAULT_BASE_URL = 'https://api.openai.com/v1'

/** MVP 会话上限：超出后丢弃最久未更新的会话 */
export const AI_MAX_SESSIONS = 50

/** 单条用户消息最大字符数 */
export const AI_MAX_MESSAGE_CHARS = 32000

/** 发送给 provider 的上下文上限（不含 system） */
export const AI_CONTEXT_MAX_MESSAGES = 40
export const AI_CONTEXT_MAX_CHARS = 24000

/** 破坏性工具确认请求的默认过期时间 */
export const AI_CONFIRM_TIMEOUT_MS = 60000

/** 破坏性工具确认票据的默认有效期 */
export const AI_CONFIRM_TICKET_TTL_MS = 60000
