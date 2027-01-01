import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { AI_MAX_SESSIONS, type AiMessage, type AiSession } from '../../src/shared/ai'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function sanitizeMessage(raw: unknown): AiMessage | null {
  if (!isRecord(raw)) return null
  if (typeof raw.id !== 'string' || typeof raw.content !== 'string') return null
  if (raw.role !== 'user' && raw.role !== 'assistant' && raw.role !== 'tool') return null
  const status =
    raw.status === 'streaming' ||
    raw.status === 'done' ||
    raw.status === 'cancelled' ||
    raw.status === 'failed'
      ? raw.status
      : 'done'
  const message: AiMessage = {
    id: raw.id,
    role: raw.role,
    content: raw.content,
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
    status,
  }
  // 上次运行中途退出留下的 streaming 占位：下次加载视为失败，避免界面永远显示生成中
  if (message.status === 'streaming') {
    message.status = 'failed'
    message.error = message.error ?? '生成已中断'
  }
  if (typeof raw.error === 'string') message.error = raw.error
  if (Array.isArray(raw.toolCalls)) {
    message.toolCalls = raw.toolCalls
      .filter(
        (call): call is { id: string; name: string; arguments: string } =>
          isRecord(call) &&
          typeof call.id === 'string' &&
          typeof call.name === 'string' &&
          typeof call.arguments === 'string'
      )
      .map((call) => ({ id: call.id, name: call.name, arguments: call.arguments }))
  }
  if (typeof raw.toolCallId === 'string') message.toolCallId = raw.toolCallId
  if (typeof raw.toolName === 'string') message.toolName = raw.toolName
  if (typeof raw.toolArguments === 'string') message.toolArguments = raw.toolArguments
  if (
    raw.toolStatus === 'pending' ||
    raw.toolStatus === 'running' ||
    raw.toolStatus === 'awaiting_approval' ||
    raw.toolStatus === 'success' ||
    raw.toolStatus === 'denied' ||
    raw.toolStatus === 'error'
  ) {
    message.toolStatus = raw.toolStatus
  }
  // 上次应用退出时尚未完成的工具调用：下次加载标记为失败，避免界面卡在执行中
  if (
    message.role === 'tool' &&
    (message.toolStatus === 'pending' ||
      message.toolStatus === 'running' ||
      message.toolStatus === 'awaiting_approval')
  ) {
    message.toolStatus = 'error'
    message.content = message.content || '工具执行已中断'
  }
  if (raw.risk === 'read' || raw.risk === 'destructive') message.risk = raw.risk
  return message
}

function sanitizeSession(raw: unknown): AiSession | null {
  if (!isRecord(raw)) return null
  if (typeof raw.id !== 'string' || typeof raw.title !== 'string') return null
  if (!Array.isArray(raw.messages)) return null
  const messages = raw.messages
    .map((message) => sanitizeMessage(message))
    .filter((message): message is AiMessage => message !== null)
  return {
    id: raw.id,
    title: raw.title,
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
    messages,
  }
}

/**
 * 本地 JSON 会话库（不含任何密钥）。
 * 清理策略：最多保留 AI_MAX_SESSIONS(50) 个会话，超出时丢弃 updatedAt 最早的；单个会话消息完整保留。
 */
export class SessionStore {
  private sessions: AiSession[] = []
  private loaded = false

  constructor(private readonly filePath: string) {}

  private ensureLoaded(): void {
    if (this.loaded) return
    this.loaded = true
    try {
      if (!existsSync(this.filePath)) return
      const parsed: unknown = JSON.parse(readFileSync(this.filePath, 'utf-8'))
      if (!Array.isArray(parsed)) return
      this.sessions = parsed
        .map((session) => sanitizeSession(session))
        .filter((session): session is AiSession => session !== null)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, AI_MAX_SESSIONS)
    } catch {
      this.sessions = []
    }
  }

  private persist(): void {
    mkdirSync(dirname(this.filePath), { recursive: true })
    writeFileSync(this.filePath, JSON.stringify(this.sessions), 'utf-8')
  }

  list(): AiSession[] {
    this.ensureLoaded()
    return this.sessions
  }

  get(id: string): AiSession | undefined {
    this.ensureLoaded()
    return this.sessions.find((session) => session.id === id)
  }

  upsert(session: AiSession): void {
    this.ensureLoaded()
    const index = this.sessions.findIndex((existing) => existing.id === session.id)
    if (index >= 0) this.sessions[index] = session
    else this.sessions.unshift(session)
    this.sessions.sort((a, b) => b.updatedAt - a.updatedAt)
    if (this.sessions.length > AI_MAX_SESSIONS) {
      this.sessions = this.sessions.slice(0, AI_MAX_SESSIONS)
    }
    this.persist()
  }

  delete(id: string): boolean {
    this.ensureLoaded()
    const before = this.sessions.length
    this.sessions = this.sessions.filter((session) => session.id !== id)
    if (this.sessions.length === before) return false
    this.persist()
    return true
  }
}
