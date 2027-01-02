import { randomUUID } from 'node:crypto'
import {
  AI_CONFIRM_TIMEOUT_MS,
  AI_CONTEXT_MAX_CHARS,
  AI_CONTEXT_MAX_MESSAGES,
  AI_MAX_MESSAGE_CHARS,
  type AiConfirmResolution,
  type AiConfirmationResponse,
  type AiErrorInfo,
  type AiEvent,
  type AiListModelsResult,
  type AiMessage,
  type AiProviderSettings,
  type AiRetryRequest,
  type AiSendMessageRequest,
  type AiSendMessageResult,
  type AiSession,
  type AiSettingsSnapshot,
  type AiToolCall,
  type AiToolConfirmationRequest,
  type AiToolRisk,
} from '../../src/shared/ai'
import type { AgentToolDefinition, AgentToolkit } from './agent-tools'
import type { AiAuditDecision, AiAuditRecord, AiAuditSink } from './audit'
import type { CredentialVaultLike } from './credential-vault'
import { AiAppError, toAiErrorInfo } from './errors'
import {
  listProviderModels,
  streamChatCompletion,
  type FetchLike,
  type ProviderMessage,
  type ProviderToolDefinition,
} from './provider'
import type { SessionStore } from './session-store'
import type { SettingsStoreLike } from './settings-store'

export interface AiRuntimeDeps {
  settingsStore: SettingsStoreLike
  credentialVault: CredentialVaultLike
  sessionStore: SessionStore
  emit: (event: AiEvent) => void
  fetchImpl?: FetchLike
  now?: () => number
  createId?: () => string
  /** Agent 工具桥（内部 Agent 经 MCP Client 调用）；未提供时仅普通对话 */
  tools?: AgentToolkit
  audit?: AiAuditSink
  /** 测试可用更短的确认超时；默认 AI_CONFIRM_TIMEOUT_MS */
  confirmationTimeoutMs?: number
  /** 确认 UI 是否可用；返回 false 时破坏性工具直接拒绝且不执行 */
  isUiAvailable?: () => boolean
}

interface ActiveRun {
  runId: string
  sessionId: string
  assistantMessageId: string
  controller: AbortController
}

interface PendingConfirmation {
  request: AiToolConfirmationRequest
  resolve: (resolution: AiConfirmResolution) => void
  timer: ReturnType<typeof setTimeout> | null
  settled: boolean
}

const BASE_SYSTEM_PROMPT =
  '你是 OMNI Link 的嵌入式开发助手。请使用用户的语言，给出简洁、可执行的回答；不确定的内容要明确说明。'

const TOOL_SYSTEM_PROMPT =
  `${BASE_SYSTEM_PROMPT}\n` +
  '你可以通过宿主提供的工具读取后端状态、探针/通道列表，或在用户确认后复位目标设备。' +
  '只能使用已提供的工具，并使用准确的工具名与参数；没有工具结果时不要声称已经执行过任何操作。' +
  '破坏性操作必须经用户确认；当工具返回 approval_required、denied、cancelled 或参数错误时，不得声称操作成功。'

const MAX_AGENT_STEPS = 8
const MAX_TOOL_RESULT_CHARS = 16000

export function cloneSession(session: AiSession): AiSession {
  return JSON.parse(JSON.stringify(session)) as AiSession
}

export function makeSessionTitle(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim()
  if (!normalized) return '新对话'
  return normalized.length > 32 ? `${normalized.slice(0, 32)}…` : normalized
}

/**
 * 把会话历史压缩成发给 provider 的上下文：
 * - 只包含 user / 已完成 assistant（含工具调用）/ tool 结果；
 * - 以完整 turn（从一条 user 消息到下一轮）为单位从最近往前取，保证 tool_calls 与 tool 结果成对；
 * - 遵守消息数与字符预算。
 */
export function buildChatContext(
  session: AiSession,
  systemPrompt: string = BASE_SYSTEM_PROMPT
): ProviderMessage[] {
  const history: ProviderMessage[] = []
  for (const message of session.messages) {
    if (message.role === 'user') {
      history.push({ role: 'user', content: message.content })
    } else if (message.role === 'assistant') {
      if (message.status !== 'done') continue
      if (message.toolCalls && message.toolCalls.length > 0) {
        history.push({ role: 'assistant', content: message.content, toolCalls: message.toolCalls })
      } else if (message.content.trim()) {
        history.push({ role: 'assistant', content: message.content })
      }
    } else if (message.role === 'tool') {
      if (!message.toolCallId) continue
      history.push({
        role: 'tool',
        content: message.content || '',
        toolCallId: message.toolCallId,
        name: message.toolName,
      })
    }
  }

  const turns: ProviderMessage[][] = []
  let current: ProviderMessage[] = []
  for (const entry of history) {
    if (entry.role === 'user' && current.length > 0) {
      turns.push(current)
      current = []
    }
    current.push(entry)
  }
  if (current.length > 0) turns.push(current)

  const selectedTurns: ProviderMessage[][] = []
  let messageCount = 0
  let chars = 0
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const turn = turns[i]
    const turnChars = turn.reduce((sum, item) => {
      const toolChars = item.toolCalls
        ? item.toolCalls.reduce((total, call) => total + call.name.length + call.arguments.length, 0)
        : 0
      return sum + item.content.length + toolChars + (item.toolCallId?.length ?? 0)
    }, 0)
    if (
      selectedTurns.length > 0 &&
      (messageCount + turn.length > AI_CONTEXT_MAX_MESSAGES || chars + turnChars > AI_CONTEXT_MAX_CHARS)
    ) {
      break
    }
    selectedTurns.unshift(turn)
    messageCount += turn.length
    chars += turnChars
  }
  return [{ role: 'system', content: systemPrompt }, ...selectedTurns.flat()]
}

function truncateText(text: string, max: number): string {
  if (text.length <= max) return text
  return `${text.slice(0, max)}\n…（结果已截断）`
}

function confirmationResolutionText(resolution: Exclude<AiConfirmResolution, 'approved'>): string {
  switch (resolution) {
    case 'denied':
      return '用户拒绝对该工具的确认，工具未执行'
    case 'expired':
      return '确认请求已过期，工具未执行'
    case 'cancelled':
      return '生成已取消，工具未执行'
    case 'unavailable':
      return '确认界面不可用，工具未执行'
  }
}

export class AiRuntime {
  private active: ActiveRun | null = null
  private readonly pendingConfirmations = new Map<string, PendingConfirmation>()

  constructor(private readonly deps: AiRuntimeDeps) {}

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now()
  }

  private newId(): string {
    return this.deps.createId ? this.deps.createId() : randomUUID()
  }

  private emit(event: AiEvent): void {
    try {
      this.deps.emit(event)
    } catch {
      // 窗口已销毁等情况下不影响主进程运行
    }
  }

  private emitSession(session: AiSession): void {
    this.emit({ type: 'session', session: cloneSession(session) })
  }

  private persistSession(session: AiSession): void {
    session.updatedAt = this.now()
    this.deps.sessionStore.upsert(session)
    this.emitSession(session)
  }

  private appendAudit(
    record: Omit<AiAuditRecord, 'timestamp'>
  ): void {
    try {
      this.deps.audit?.append({ timestamp: new Date(this.now()).toISOString(), ...record })
    } catch {
      // 审计失败不影响主流程
    }
  }

  private async loadRunConfig(): Promise<{
    baseUrl: string
    model: string
    apiKey: string
  }> {
    const settings = this.deps.settingsStore.load()
    if (!settings.baseUrl) {
      throw new AiAppError('invalid_settings', '请先配置 provider 的 Base URL')
    }
    if (!settings.model) {
      throw new AiAppError('invalid_settings', '请先选择或填写模型')
    }
    const apiKey = await this.deps.credentialVault.getKey()
    if (!apiKey) {
      throw new AiAppError('not_configured', '请先配置 API Key')
    }
    return { baseUrl: settings.baseUrl, model: settings.model, apiKey }
  }

  async getSettings(): Promise<AiSettingsSnapshot> {
    return {
      settings: this.deps.settingsStore.load(),
      credential: await this.deps.credentialVault.getStatus(),
    }
  }

  async saveSettings(settings: AiProviderSettings): Promise<AiSettingsSnapshot> {
    const saved = this.deps.settingsStore.save(settings)
    return {
      settings: saved,
      credential: await this.deps.credentialVault.getStatus(),
    }
  }

  async setApiKey(apiKey: string): Promise<AiSettingsSnapshot['credential']> {
    return this.deps.credentialVault.setKey(apiKey)
  }

  async clearApiKey(): Promise<AiSettingsSnapshot['credential']> {
    return this.deps.credentialVault.clearKey()
  }

  async listModels(): Promise<AiListModelsResult> {
    try {
      const settings = this.deps.settingsStore.load()
      if (!settings.baseUrl) {
        throw new AiAppError('invalid_settings', '请先配置 provider 的 Base URL')
      }
      const apiKey = await this.deps.credentialVault.getKey()
      if (!apiKey) throw new AiAppError('not_configured', '请先配置 API Key')
      const models = await listProviderModels({
        baseUrl: settings.baseUrl,
        apiKey,
        fetchImpl: this.deps.fetchImpl,
      })
      return { ok: true, models }
    } catch (error) {
      return { ok: false, error: toAiErrorInfo(error) }
    }
  }

  getSessions(): AiSession[] {
    return this.deps.sessionStore.list().map(cloneSession)
  }

  deleteSession(sessionId: string): boolean {
    if (this.active?.sessionId === sessionId) return false
    return this.deps.sessionStore.delete(sessionId)
  }

  async sendMessage(request: AiSendMessageRequest): Promise<AiSendMessageResult> {
    try {
      if (this.active) {
        throw new AiAppError('busy', '已有生成任务正在进行，请等待完成或先停止')
      }
      const text = typeof request?.text === 'string' ? request.text.trim() : ''
      if (!text) throw new AiAppError('invalid_request', '消息不能为空')
      if (text.length > AI_MAX_MESSAGE_CHARS) {
        throw new AiAppError('invalid_request', `消息过长（最多 ${AI_MAX_MESSAGE_CHARS} 字符）`)
      }
      const config = await this.loadRunConfig()
      if (this.active) {
        throw new AiAppError('busy', '已有生成任务正在进行，请等待完成或先停止')
      }

      let session: AiSession
      if (request.sessionId) {
        const existing = this.deps.sessionStore.get(request.sessionId)
        if (!existing) throw new AiAppError('not_found', '会话不存在')
        session = existing
      } else {
        const now = this.now()
        session = {
          id: this.newId(),
          title: '',
          createdAt: now,
          updatedAt: now,
          messages: [],
        }
      }

      const now = this.now()
      const userMessage: AiMessage = {
        id: this.newId(),
        role: 'user',
        content: text,
        createdAt: now,
        status: 'done',
      }
      if (!session.title) session.title = makeSessionTitle(text)
      session.messages.push(userMessage)
      const assistantMessage: AiMessage = {
        id: this.newId(),
        role: 'assistant',
        content: '',
        createdAt: now,
        status: 'streaming',
      }
      session.messages.push(assistantMessage)
      this.persistSession(session)

      const run = this.startRun(session, assistantMessage)
      void this.executeRun(run, session, assistantMessage, config)
      return { ok: true, runId: run.runId, sessionId: session.id }
    } catch (error) {
      return { ok: false, error: toAiErrorInfo(error) }
    }
  }

  async retry(request: AiRetryRequest): Promise<AiSendMessageResult> {
    try {
      if (this.active) {
        throw new AiAppError('busy', '已有生成任务正在进行，请等待完成或先停止')
      }
      const sessionId = typeof request?.sessionId === 'string' ? request.sessionId : ''
      const session = this.deps.sessionStore.get(sessionId)
      if (!session) throw new AiAppError('not_found', '会话不存在')
      const config = await this.loadRunConfig()
      if (this.active) {
        throw new AiAppError('busy', '已有生成任务正在进行，请等待完成或先停止')
      }

      let removed = false
      while (session.messages.length > 0) {
        const last = session.messages[session.messages.length - 1]
        if (last.role === 'assistant' && (last.status === 'failed' || last.status === 'cancelled')) {
          session.messages.pop()
          removed = true
          continue
        }
        break
      }
      if (!removed) throw new AiAppError('invalid_request', '没有可重试的失败回复')
      const last = session.messages[session.messages.length - 1]
      if (!last || (last.role !== 'user' && last.role !== 'tool')) {
        throw new AiAppError('invalid_request', '没有可重试的用户消息或工具结果')
      }

      const now = this.now()
      const assistantMessage: AiMessage = {
        id: this.newId(),
        role: 'assistant',
        content: '',
        createdAt: now,
        status: 'streaming',
      }
      session.messages.push(assistantMessage)
      this.persistSession(session)

      const run = this.startRun(session, assistantMessage)
      void this.executeRun(run, session, assistantMessage, config)
      return { ok: true, runId: run.runId, sessionId: session.id }
    } catch (error) {
      return { ok: false, error: toAiErrorInfo(error) }
    }
  }

  cancelRun(runId: string): boolean {
    if (!this.active || this.active.runId !== runId) return false
    this.settlePendingForRun(runId, 'cancelled')
    this.active.controller.abort()
    return true
  }

  /** 主窗口关闭/渲染层不可用：拒绝所有待确认请求并取消活动运行 */
  handleWindowUnavailable(): void {
    this.settleAllPending('unavailable')
    this.active?.controller.abort()
  }

  respondConfirmation(response: AiConfirmationResponse): boolean {
    if (!response || typeof response.requestId !== 'string') return false
    const pending = this.pendingConfirmations.get(response.requestId)
    if (!pending) return false
    this.settleConfirmation(pending, response.approved === true ? 'approved' : 'denied')
    return true
  }

  dispose(): void {
    this.settleAllPending('unavailable')
    this.active?.controller.abort()
    void this.deps.tools?.dispose()
  }

  private startRun(session: AiSession, assistantMessage: AiMessage): ActiveRun {
    const run: ActiveRun = {
      runId: this.newId(),
      sessionId: session.id,
      assistantMessageId: assistantMessage.id,
      controller: new AbortController(),
    }
    this.active = run
    this.emit({ type: 'run', runId: run.runId, sessionId: session.id, status: 'streaming' })
    return run
  }

  private settleConfirmation(
    pending: PendingConfirmation,
    resolution: AiConfirmResolution
  ): void {
    if (pending.settled) return
    pending.settled = true
    if (pending.timer) clearTimeout(pending.timer)
    pending.timer = null
    this.pendingConfirmations.delete(pending.request.requestId)
    this.emit({ type: 'confirm-resolved', requestId: pending.request.requestId, resolution })
    pending.resolve(resolution)
  }

  private settlePendingForRun(runId: string, resolution: AiConfirmResolution): void {
    for (const pending of Array.from(this.pendingConfirmations.values())) {
      if (pending.request.runId === runId) this.settleConfirmation(pending, resolution)
    }
  }

  private settleAllPending(resolution: AiConfirmResolution): void {
    for (const pending of Array.from(this.pendingConfirmations.values())) {
      this.settleConfirmation(pending, resolution)
    }
  }

  private requestConfirmation(
    run: ActiveRun,
    session: AiSession,
    toolName: string,
    title: string,
    risk: AiToolRisk,
    args: Record<string, unknown>,
    summary: string
  ): Promise<AiConfirmResolution> {
    if (this.deps.isUiAvailable && !this.deps.isUiAvailable()) {
      return Promise.resolve('unavailable')
    }
    const timeoutMs = this.deps.confirmationTimeoutMs ?? AI_CONFIRM_TIMEOUT_MS
    const request: AiToolConfirmationRequest = {
      requestId: this.newId(),
      runId: run.runId,
      sessionId: session.id,
      toolName,
      title,
      risk,
      arguments: args,
      summary,
      expiresAt: this.now() + timeoutMs,
    }
    return new Promise((resolve) => {
      const pending: PendingConfirmation = { request, resolve, timer: null, settled: false }
      pending.timer = setTimeout(() => this.settleConfirmation(pending, 'expired'), timeoutMs)
      this.pendingConfirmations.set(request.requestId, pending)
      if (run.controller.signal.aborted) {
        this.settleConfirmation(pending, 'cancelled')
        return
      }
      this.emit({ type: 'confirm-request', request })
    })
  }

  private findToolMessage(
    session: AiSession,
    assistantMessageId: string,
    toolCallId: string
  ): AiMessage | undefined {
    const assistantIndex = session.messages.findIndex((message) => message.id === assistantMessageId)
    if (assistantIndex < 0) return undefined
    for (let index = assistantIndex + 1; index < session.messages.length; index += 1) {
      const message = session.messages[index]
      if (message.role === 'tool' && message.toolCallId === toolCallId) return message
    }
    return undefined
  }

  private appendMissingToolResults(
    session: AiSession,
    assistantMessageId: string,
    calls: AiToolCall[],
    reason: string
  ): void {
    for (const call of calls) {
      if (this.findToolMessage(session, assistantMessageId, call.id)) continue
      const message: AiMessage = {
        id: this.newId(),
        role: 'tool',
        content: reason,
        createdAt: this.now(),
        status: 'done',
        toolCallId: call.id,
        toolName: call.name,
        toolArguments: call.arguments,
        toolStatus: 'error',
      }
      session.messages.push(message)
    }
  }

  private async runToolCalls(
    run: ActiveRun,
    session: AiSession,
    assistantMessage: AiMessage,
    toolCalls: AiToolCall[],
    toolkit: AgentToolkit
  ): Promise<void> {
    for (let index = 0; index < toolCalls.length; index += 1) {
      const call = toolCalls[index]
      let toolMessage = this.findToolMessage(session, assistantMessage.id, call.id)
      if (!toolMessage) {
        toolMessage = {
          id: this.newId(),
          role: 'tool',
          content: '',
          createdAt: this.now(),
          status: 'done',
          toolCallId: call.id,
          toolName: call.name,
          toolArguments: call.arguments,
          toolStatus: 'pending',
        }
        session.messages.push(toolMessage)
        this.persistSession(session)
      }

      let rawArgs: unknown
      try {
        rawArgs = call.arguments.trim() ? JSON.parse(call.arguments) : {}
      } catch {
        toolMessage.toolStatus = 'error'
        toolMessage.content = '工具参数不是合法 JSON'
        const risk = toolkit.riskOf(call.name) ?? 'read'
        this.appendAudit({
          toolName: call.name,
          risk,
          arguments: truncateText(call.arguments, 2000),
          summary: '参数不是合法 JSON',
          decision: 'invalid',
        })
        this.persistSession(session)
        continue
      }

      const prepared = toolkit.prepare(call.name, rawArgs)
      const risk = toolkit.riskOf(call.name) ?? 'read'
      if (!prepared.ok) {
        toolMessage.toolStatus = 'error'
        toolMessage.content = prepared.message
        if (toolkit.riskOf(call.name)) {
          this.appendAudit({
            toolName: call.name,
            risk,
            arguments: truncateText(JSON.stringify(rawArgs ?? null), 2000),
            summary: '参数校验失败',
            decision: 'invalid',
            result: prepared.message.slice(0, 2000),
          })
        }
        this.persistSession(session)
        continue
      }
      const args = prepared.args
      const summary = toolkit.summarize(call.name, args)
      toolMessage.toolArguments = JSON.stringify(args)

      if (risk === 'destructive') {
        toolMessage.toolStatus = 'awaiting_approval'
        toolMessage.content = ''
        this.persistSession(session)
        this.emit({
          type: 'run',
          runId: run.runId,
          sessionId: session.id,
          status: 'awaiting_approval',
        })
        const resolution = await this.requestConfirmation(
          run,
          session,
          call.name,
          toolkit.titleOf(call.name),
          risk,
          args,
          summary
        )
        if (resolution !== 'approved') {
          toolMessage.toolStatus = 'denied'
          toolMessage.content = confirmationResolutionText(resolution)
          this.appendAudit({
            toolName: call.name,
            risk,
            arguments: JSON.stringify(args),
            summary,
            decision: resolution as AiAuditDecision,
            result: toolMessage.content,
          })
          this.persistSession(session)
          if (run.controller.signal.aborted) {
            this.appendMissingToolResults(
              session,
              assistantMessage.id,
              toolCalls.slice(index + 1),
              '生成已取消，工具未执行'
            )
            this.persistSession(session)
            return
          }
          continue
        }
        toolkit.issueApproval(call.name, args)
      }

      toolMessage.toolStatus = 'running'
      toolMessage.content = ''
      this.persistSession(session)
      this.emit({ type: 'run', runId: run.runId, sessionId: session.id, status: 'waiting_tool' })
      const startedAt = this.now()
      const outcome = await toolkit.callTool(call.name, args)
      toolkit.revokeApprovals()
      const durationMs = Math.max(0, this.now() - startedAt)
      if (outcome.ok) {
        toolMessage.toolStatus = 'success'
        toolMessage.content = truncateText(outcome.text, MAX_TOOL_RESULT_CHARS)
        this.appendAudit({
          toolName: call.name,
          risk,
          arguments: JSON.stringify(args),
          summary,
          decision: 'executed',
          result: truncateText(outcome.text, 2000),
          durationMs,
        })
      } else {
        toolMessage.toolStatus = 'error'
        toolMessage.content = outcome.message
        this.appendAudit({
          toolName: call.name,
          risk,
          arguments: JSON.stringify(args),
          summary,
          decision: 'error',
          result: outcome.message.slice(0, 2000),
          durationMs,
        })
      }
      this.persistSession(session)

      if (run.controller.signal.aborted) {
        this.appendMissingToolResults(
          session,
          assistantMessage.id,
          toolCalls.slice(index + 1),
          '生成已取消，工具未执行'
        )
        this.persistSession(session)
        return
      }
    }
  }

  private async executeRun(
    run: ActiveRun,
    session: AiSession,
    assistantMessage: AiMessage,
    config: { baseUrl: string; model: string; apiKey: string }
  ): Promise<void> {
    let currentAssistant = assistantMessage
    const toolkit = this.deps.tools
    try {
      let toolDefs: AgentToolDefinition[] = []
      if (toolkit) {
        try {
          toolDefs = await toolkit.listTools()
        } catch (error) {
          throw new AiAppError(
            'tool_failed',
            `无法获取宿主工具列表：${error instanceof Error ? error.message : String(error)}`
          )
        }
      }
      if (run.controller.signal.aborted) throw new AiAppError('cancelled', '已停止生成')

      const providerTools: ProviderToolDefinition[] = toolDefs.map((tool) => ({
        name: tool.name,
        description: tool.description,
        risk: tool.risk,
        inputSchema: tool.inputSchema,
      }))
      const systemPrompt =
        toolkit && providerTools.length > 0 ? TOOL_SYSTEM_PROMPT : BASE_SYSTEM_PROMPT
      let step = 0

      while (true) {
        step += 1
        if (run.controller.signal.aborted) throw new AiAppError('cancelled', '已停止生成')
        const result = await streamChatCompletion({
          baseUrl: config.baseUrl,
          apiKey: config.apiKey,
          model: config.model,
          sessionId: session.id,
          messages: buildChatContext(session, systemPrompt),
          tools: providerTools.length > 0 ? providerTools : undefined,
          fetchImpl: this.deps.fetchImpl,
          signal: run.controller.signal,
          onText: (delta) => {
            if (this.active !== run) return
            currentAssistant.content += delta
            this.emit({
              type: 'delta',
              runId: run.runId,
              sessionId: session.id,
              messageId: currentAssistant.id,
              delta,
            })
          },
        })
        if (this.active !== run) return

        if (result.toolCalls.length === 0 || !toolkit) {
          currentAssistant.content = result.content
          if (result.toolCalls.length > 0) currentAssistant.toolCalls = result.toolCalls
          currentAssistant.status = 'done'
          currentAssistant.error = undefined
          this.persistSession(session)
          this.emit({ type: 'run', runId: run.runId, sessionId: session.id, status: 'done' })
          return
        }

        currentAssistant.content = result.content
        currentAssistant.toolCalls = result.toolCalls
        currentAssistant.status = 'done'
        currentAssistant.error = undefined
        this.persistSession(session)
        this.emit({
          type: 'run',
          runId: run.runId,
          sessionId: session.id,
          status: 'waiting_tool',
        })

        await this.runToolCalls(run, session, currentAssistant, result.toolCalls, toolkit)
        if (run.controller.signal.aborted) throw new AiAppError('cancelled', '已停止生成')

        if (step >= MAX_AGENT_STEPS) {
          const error = `已达到最大工具调用轮数（${MAX_AGENT_STEPS}），已停止`
          const failure: AiMessage = {
            id: this.newId(),
            role: 'assistant',
            content: '',
            createdAt: this.now(),
            status: 'failed',
            error,
          }
          session.messages.push(failure)
          this.persistSession(session)
          this.emit({
            type: 'run',
            runId: run.runId,
            sessionId: session.id,
            status: 'failed',
            error: { code: 'tool_failed', message: error },
          })
          return
        }

        currentAssistant = {
          id: this.newId(),
          role: 'assistant',
          content: '',
          createdAt: this.now(),
          status: 'streaming',
        }
        session.messages.push(currentAssistant)
        this.persistSession(session)
        this.emit({
          type: 'run',
          runId: run.runId,
          sessionId: session.id,
          status: 'streaming',
        })
      }
    } catch (error) {
      if (this.active !== run) return
      const info = toAiErrorInfo(error)
      const cancelled = info.code === 'cancelled' || run.controller.signal.aborted
      if (currentAssistant.status === 'streaming') {
        currentAssistant.status = cancelled ? 'cancelled' : 'failed'
        currentAssistant.error = cancelled ? undefined : info.message
      } else if (cancelled) {
        session.messages.push({
          id: this.newId(),
          role: 'assistant',
          content: '',
          createdAt: this.now(),
          status: 'cancelled',
        })
      } else {
        session.messages.push({
          id: this.newId(),
          role: 'assistant',
          content: '',
          createdAt: this.now(),
          status: 'failed',
          error: info.message,
        })
      }
      this.persistSession(session)
      this.emit({
        type: 'run',
        runId: run.runId,
        sessionId: session.id,
        status: cancelled ? 'cancelled' : 'failed',
        error: cancelled ? undefined : info,
      })
    } finally {
      this.settlePendingForRun(run.runId, 'cancelled')
      this.deps.tools?.revokeApprovals()
      if (this.active === run) this.active = null
    }
  }
}
