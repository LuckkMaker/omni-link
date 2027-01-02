import type { AiToolCall, AiToolRisk } from '../../src/shared/ai'
import { isOpenCodeGoBaseUrl } from '../../src/shared/ai-providers'
import { AiAppError } from './errors'

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export interface ProviderMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  toolCalls?: AiToolCall[]
  toolCallId?: string
  name?: string
}

export interface ProviderToolDefinition {
  name: string
  description: string
  risk: AiToolRisk
  inputSchema: Record<string, unknown>
}

export interface ProviderChatRequest {
  baseUrl: string
  apiKey: string
  model: string
  /** 会话 id；OpenCode Go 用它作为稳定的 x-opencode-session 请求头 */
  sessionId?: string
  messages: ProviderMessage[]
  tools?: ProviderToolDefinition[]
  signal?: AbortSignal
  fetchImpl?: FetchLike
  timeoutMs?: number
  onText?: (delta: string) => void
}

export interface ProviderChatResult {
  content: string
  toolCalls: AiToolCall[]
  finishReason: string | null
}

const DEFAULT_TIMEOUT_MS = 120000
const CLIENT_USER_AGENT = 'omni-link-ai/1.0'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '')
}

export function buildApiUrl(baseUrl: string, path: string): string {
  const normalized = normalizeBaseUrl(baseUrl)
  return `${normalized}${path.startsWith('/') ? path : `/${path}`}`
}

interface AbortContext {
  controller: AbortController
  didTimeout: () => boolean
  cleanup: () => void
}

function createAbortContext(externalSignal: AbortSignal | undefined, timeoutMs: number): AbortContext {
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const onExternalAbort = (): void => controller.abort()
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort()
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true })
  }
  return {
    controller,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer)
      externalSignal?.removeEventListener('abort', onExternalAbort)
    },
  }
}

function mapRequestError(
  error: unknown,
  context: AbortContext,
  externalSignal: AbortSignal | undefined
): AiAppError {
  if (error instanceof AiAppError) return error
  if (context.didTimeout()) return new AiAppError('timeout', 'provider 请求超时')
  if (externalSignal?.aborted) return new AiAppError('cancelled', '已停止生成')
  const message = error instanceof Error ? error.message : String(error)
  return new AiAppError('network', `无法连接 provider：${message}`)
}

async function readHttpError(response: Response): Promise<AiAppError> {
  let detail = ''
  try {
    const text = (await response.text()).slice(0, 4000)
    if (text) {
      try {
        const parsed: unknown = JSON.parse(text)
        if (isRecord(parsed)) {
          const error = parsed.error
          if (typeof error === 'string') detail = error
          else if (isRecord(error) && typeof error.message === 'string') detail = error.message
          else if (typeof parsed.message === 'string') detail = parsed.message
        }
      } catch {
        detail = text
      }
    }
  } catch {
    // 读取响应失败时仍按状态码报错
  }
  detail = detail.trim().slice(0, 500)
  const suffix = detail ? `：${detail}` : ''
  if (response.status === 401 || response.status === 403) {
    return new AiAppError('auth', `API Key 无效或无权限（HTTP ${response.status}）${suffix}`, response.status)
  }
  if (response.status === 429) {
    return new AiAppError('rate_limit', `provider 限流或额度不足（HTTP 429）${suffix}`, response.status)
  }
  return new AiAppError('provider', `provider 返回错误（HTTP ${response.status}）${suffix}`, response.status)
}

export function toOpenAiMessages(messages: ProviderMessage[]): Array<Record<string, unknown>> {
  return messages.map((message) => {
    if (message.role === 'assistant' && message.toolCalls?.length) {
      return {
        role: 'assistant',
        content: message.content || null,
        tool_calls: message.toolCalls.map((call) => ({
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: call.arguments },
        })),
      }
    }
    if (message.role === 'tool') {
      return {
        role: 'tool',
        tool_call_id: message.toolCallId ?? '',
        content: message.content,
      }
    }
    return { role: message.role, content: message.content }
  })
}

function applyToolCallDelta(
  toolAcc: Map<number, { id: string; name: string; arguments: string }>,
  rawCalls: unknown[]
): void {
  for (const raw of rawCalls) {
    if (!isRecord(raw)) continue
    const index = typeof raw.index === 'number' && Number.isFinite(raw.index) ? raw.index : 0
    const current = toolAcc.get(index) ?? { id: '', name: '', arguments: '' }
    if (typeof raw.id === 'string' && raw.id) current.id = raw.id
    const fn = raw.function
    if (isRecord(fn)) {
      if (typeof fn.name === 'string' && fn.name) current.name += fn.name
      if (typeof fn.arguments === 'string') current.arguments += fn.arguments
    }
    toolAcc.set(index, current)
  }
}

export async function streamChatCompletion(request: ProviderChatRequest): Promise<ProviderChatResult> {
  const fetchImpl = request.fetchImpl ?? fetch
  const context = createAbortContext(request.signal, request.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  try {
    const body: Record<string, unknown> = {
      model: request.model,
      messages: toOpenAiMessages(request.messages),
      stream: true,
    }
    if (request.tools?.length) {
      body.tools = request.tools.map((tool) => ({
        type: 'function',
        function: {
          name: tool.name,
          description: tool.description,
          parameters: tool.inputSchema,
        },
      }))
    }
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'text/event-stream',
      authorization: `Bearer ${request.apiKey}`,
      'user-agent': CLIENT_USER_AGENT,
    }
    if (request.sessionId && isOpenCodeGoBaseUrl(request.baseUrl)) {
      headers['x-opencode-session'] = request.sessionId
    }
    const response = await fetchImpl(buildApiUrl(request.baseUrl, '/chat/completions'), {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: context.controller.signal,
    })
    if (!response.ok) throw await readHttpError(response)
    if (!response.body) throw new AiAppError('protocol', 'provider 响应没有可读数据流')

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let lineBuffer = ''
    let content = ''
    let finishReason: string | null = null
    let done = false
    const toolAcc = new Map<number, { id: string; name: string; arguments: string }>()

    const handleLine = (rawLine: string): void => {
      const line = rawLine.replace(/\r$/, '')
      if (!line || line.startsWith(':')) return
      if (!line.startsWith('data:')) return
      const data = line.slice(5).trim()
      if (!data) return
      if (data === '[DONE]') {
        done = true
        return
      }
      let parsed: unknown
      try {
        parsed = JSON.parse(data)
      } catch {
        throw new AiAppError('protocol', 'provider 返回了无法解析的流数据')
      }
      if (!isRecord(parsed)) return
      if (isRecord(parsed.error)) {
        const message = typeof parsed.error.message === 'string' ? parsed.error.message : 'provider 流式错误'
        throw new AiAppError('provider', message)
      }
      const choices = parsed.choices
      if (!Array.isArray(choices) || choices.length === 0) return
      const choice = choices[0]
      if (!isRecord(choice)) return
      if (typeof choice.finish_reason === 'string') finishReason = choice.finish_reason
      const delta = choice.delta
      if (!isRecord(delta)) return
      if (typeof delta.content === 'string' && delta.content) {
        content += delta.content
        request.onText?.(delta.content)
      }
      if (Array.isArray(delta.tool_calls)) {
        applyToolCallDelta(toolAcc, delta.tool_calls)
      }
    }

    while (!done) {
      const chunk = await reader.read()
      if (chunk.done) break
      lineBuffer += decoder.decode(chunk.value, { stream: true })
      let newlineIndex = lineBuffer.indexOf('\n')
      while (newlineIndex >= 0 && !done) {
        const line = lineBuffer.slice(0, newlineIndex)
        lineBuffer = lineBuffer.slice(newlineIndex + 1)
        handleLine(line)
        newlineIndex = lineBuffer.indexOf('\n')
      }
    }
    lineBuffer += decoder.decode()
    if (!done && lineBuffer.trim()) handleLine(lineBuffer)

    const toolCalls: AiToolCall[] = Array.from(toolAcc.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([index, call]) => ({
        id: call.id || `call_${index}`,
        name: call.name,
        arguments: call.arguments,
      }))
      .filter((call) => call.name.length > 0)

    return { content, toolCalls, finishReason }
  } catch (error) {
    throw mapRequestError(error, context, request.signal)
  } finally {
    context.cleanup()
  }
}

export async function listProviderModels(options: {
  baseUrl: string
  apiKey: string
  fetchImpl?: FetchLike
  timeoutMs?: number
}): Promise<string[]> {
  const fetchImpl = options.fetchImpl ?? fetch
  const context = createAbortContext(undefined, options.timeoutMs ?? 30000)
  try {
    const response = await fetchImpl(buildApiUrl(options.baseUrl, '/models'), {
      method: 'GET',
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${options.apiKey}`,
        'user-agent': CLIENT_USER_AGENT,
      },
      signal: context.controller.signal,
    })
    if (!response.ok) throw await readHttpError(response)
    let parsed: unknown
    try {
      parsed = await response.json()
    } catch {
      throw new AiAppError('protocol', 'provider 模型列表无法解析')
    }
    if (!isRecord(parsed) || !Array.isArray(parsed.data)) {
      throw new AiAppError('protocol', 'provider 模型列表格式无效')
    }
    const ids = parsed.data
      // OpenCode Go 的 /models 同时返回 embedding / decision 模型；这些不能用于对话
      .filter((item) => !isRecord(item) || item.type === undefined || item.type === 'chat')
      .map((item) => (isRecord(item) && typeof item.id === 'string' ? item.id.trim() : ''))
      .filter((id) => id.length > 0)
    return Array.from(new Set(ids)).sort((a, b) => a.localeCompare(b))
  } catch (error) {
    throw mapRequestError(error, context, undefined)
  } finally {
    context.cleanup()
  }
}
