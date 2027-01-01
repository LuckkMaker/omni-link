import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Bot,
  Check,
  History,
  Loader2,
  RotateCcw,
  Send,
  Settings,
  ShieldAlert,
  Square,
  SquarePen,
  Trash2,
  Wrench,
} from 'lucide-react'
import type { AiMessage } from '@shared/ai'
import { ResizeHandle } from '@/components/LogConsole'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n'
import { cn } from '@/lib/utils'
import { useAiStore } from '@/stores/ai.store'
import { clampAiSidebarWidth, useLayoutStore } from '@/stores/layout.store'
import { AiMarkdown } from './AiMarkdown'
import { AiSettingsDialog } from './AiSettingsDialog'

const iconButtonClass =
  'flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40'

const TOOL_STATUS_LABEL: Record<string, string> = {
  pending: '等待执行',
  running: '执行中',
  awaiting_approval: '等待确认',
  success: '已完成',
  denied: '已拒绝',
  error: '失败',
}

function ToolMessage({ message }: { message: AiMessage }) {
  const status = message.toolStatus ?? 'pending'
  const isError = status === 'denied' || status === 'error'
  const isPending = status === 'pending' || status === 'running' || status === 'awaiting_approval'
  return (
    <div className="flex gap-2">
      <Wrench className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1 rounded-md border border-border bg-muted/20 px-2 py-1.5">
        <div className="flex items-center gap-1.5 text-xs">
          <span className="min-w-0 truncate font-medium text-foreground">
            {message.toolName || '工具'}
          </span>
          <span
            className={cn(
              'ml-auto inline-flex shrink-0 items-center gap-1 text-[11px]',
              isError ? 'text-destructive' : 'text-muted-foreground'
            )}
          >
            {status === 'success' && <Check className="size-3" />}
            {isPending && <Loader2 className="size-3 animate-spin" />}
            {isError && <ShieldAlert className="size-3" />}
            {TOOL_STATUS_LABEL[status] ?? status}
          </span>
        </div>
        {message.content && (
          <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words rounded bg-background/60 p-1.5 font-mono text-[11px] text-muted-foreground">
            {message.content}
          </pre>
        )}
      </div>
    </div>
  )
}

/**
 * 全局独立 AI 侧栏（最外层右列，默认隐藏）。
 * 真实对话通过主进程 provider / IPC 完成，API Key 不进入 renderer 存储。
 */
export function AiSidebar() {
  const t = useT()
  const open = useLayoutStore((s) => s.aiSidebarOpen)
  const storedWidth = useLayoutStore((s) => s.aiSidebarWidth)
  const setAiSidebarWidth = useLayoutStore((s) => s.setAiSidebarWidth)
  const toggleAiSidebar = useLayoutStore((s) => s.toggleAiSidebar)
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window === 'undefined' ? 1280 : window.innerWidth
  )
  const [settingsOpen, setSettingsOpen] = useState(false)

  const init = useAiStore((s) => s.init)
  const settings = useAiStore((s) => s.settings)
  const credential = useAiStore((s) => s.credential)
  const models = useAiStore((s) => s.models)
  const sessions = useAiStore((s) => s.sessions)
  const activeSessionId = useAiStore((s) => s.activeSessionId)
  const draft = useAiStore((s) => s.draft)
  const runId = useAiStore((s) => s.runId)
  const lastError = useAiStore((s) => s.lastError)
  const historyOpen = useAiStore((s) => s.historyOpen)
  const setDraft = useAiStore((s) => s.setDraft)
  const sendMessage = useAiStore((s) => s.sendMessage)
  const cancelRun = useAiStore((s) => s.cancelRun)
  const retry = useAiStore((s) => s.retry)
  const newChat = useAiStore((s) => s.newChat)
  const selectSession = useAiStore((s) => s.selectSession)
  const deleteSession = useAiStore((s) => s.deleteSession)
  const toggleHistory = useAiStore((s) => s.toggleHistory)
  const saveSettings = useAiStore((s) => s.saveSettings)

  useEffect(() => {
    void init()
  }, [init])

  useEffect(() => {
    const handleResize = (): void => setViewportWidth(window.innerWidth)
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  const activeSession = useMemo(
    () => (activeSessionId ? sessions.find((session) => session.id === activeSessionId) ?? null : null),
    [activeSessionId, sessions]
  )
  const messages = activeSession?.messages ?? []
  const isRunning = runId !== null
  const lastMessage = messages[messages.length - 1]
  const retryable =
    !isRunning &&
    lastMessage?.role === 'assistant' &&
    (lastMessage.status === 'failed' || lastMessage.status === 'cancelled')
  const scrollRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const node = scrollRef.current
    if (!node) return
    node.scrollTop = node.scrollHeight
  }, [activeSessionId, messages])

  const width = clampAiSidebarWidth(storedWidth, viewportWidth)
  const handleResize = (delta: number): void => {
    setAiSidebarWidth(width - delta, window.innerWidth)
  }

  const handleSend = (): void => {
    if (isRunning || !draft.trim()) return
    void sendMessage()
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      handleSend()
    }
  }

  const handleModelChange = (model: string): void => {
    if (!model || model === settings.model) return
    void saveSettings({ baseUrl: settings.baseUrl, model })
  }

  const renderMessage = (message: AiMessage, index: number) => {
    if (message.role === 'user') {
      return (
        <div key={message.id} className="flex justify-end">
          <div className="max-w-[88%] whitespace-pre-wrap break-words rounded-md bg-primary/10 px-3 py-2 text-sm text-foreground">
            {message.content}
          </div>
        </div>
      )
    }
    if (message.role === 'tool') {
      return <ToolMessage key={message.id} message={message} />
    }
    const streaming = message.status === 'streaming'
    const isLast = index === messages.length - 1
    return (
      <div key={message.id} className="flex gap-2">
        <Bot className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1 space-y-1">
          {message.content && <AiMarkdown content={message.content} />}
          {streaming && (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Loader2 className="size-3 animate-spin" />
              {message.content ? '生成中…' : '正在思考…'}
            </div>
          )}
          {message.status === 'failed' && (
            <div className="flex items-start gap-1.5 text-xs text-destructive">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              <span className="break-words">{message.error || '生成失败'}</span>
            </div>
          )}
          {message.status === 'cancelled' && (
            <p className="text-xs text-muted-foreground">已停止</p>
          )}
          {!streaming &&
            message.status === 'done' &&
            !message.content &&
            (!message.toolCalls || message.toolCalls.length === 0) && (
              <p className="text-xs text-muted-foreground">（空回复）</p>
            )}
          {isLast && retryable && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 gap-1 px-1.5 text-xs text-muted-foreground"
              onClick={() => void retry()}
            >
              <RotateCcw className="size-3" />
              重试
            </Button>
          )}
        </div>
      </div>
    )
  }

  return (
    <>
      {open && (
        <ResizeHandle
          direction="horizontal"
          onResize={handleResize}
          onToggle={toggleAiSidebar}
          expanded
        />
      )}
      <aside
        aria-label={t('ai.title')}
        className={cn(
          'flex shrink-0 flex-col overflow-hidden border-l border-border bg-card',
          !open && 'hidden'
        )}
        style={open ? { width } : undefined}
      >
        <div className="flex shrink-0 items-center gap-1.5 border-b border-border px-2 py-1.5">
          <Bot className="ml-1 size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate text-xs font-medium text-muted-foreground">{t('ai.title')}</span>
          <div className="ml-auto flex items-center gap-0.5">
            <button
              type="button"
              title="新建对话"
              aria-label="新建对话"
              disabled={isRunning}
              className={iconButtonClass}
              onClick={newChat}
            >
              <SquarePen className="size-3.5" />
            </button>
            <button
              type="button"
              title="历史会话"
              aria-label="历史会话"
              aria-pressed={historyOpen}
              className={cn(iconButtonClass, historyOpen && 'bg-accent text-foreground')}
              onClick={toggleHistory}
            >
              <History className="size-3.5" />
            </button>
            <button
              type="button"
              title="AI 设置"
              aria-label="AI 设置"
              className={iconButtonClass}
              onClick={() => setSettingsOpen(true)}
            >
              <Settings className="size-3.5" />
            </button>
          </div>
        </div>

        {historyOpen && (
          <div className="max-h-48 shrink-0 overflow-y-auto border-b border-border p-1">
            {sessions.length === 0 ? (
              <p className="p-2 text-center text-xs text-muted-foreground">暂无历史会话</p>
            ) : (
              sessions.map((session) => (
                <div
                  key={session.id}
                  className={cn(
                    'group flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors',
                    session.id === activeSessionId
                      ? 'bg-accent text-foreground'
                      : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                  )}
                >
                  <button
                    type="button"
                    className="min-w-0 flex-1 truncate text-left"
                    title={session.title || '新对话'}
                    onClick={() => selectSession(session.id)}
                  >
                    {session.title || '新对话'}
                  </button>
                  <button
                    type="button"
                    title="删除会话"
                    aria-label="删除会话"
                    disabled={isRunning && session.id === activeSessionId}
                    className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground opacity-60 transition-colors hover:bg-destructive/10 hover:text-destructive disabled:pointer-events-none disabled:opacity-30"
                    onClick={(event) => {
                      event.stopPropagation()
                      void deleteSession(session.id)
                    }}
                  >
                    <Trash2 className="size-3" />
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto p-3">
          {messages.length === 0 ? (
            <div className="flex h-full min-h-40 flex-col items-center justify-center gap-3 p-4 text-center">
              <Bot className="size-8 text-muted-foreground opacity-40" />
              <p className="text-xs text-muted-foreground">
                {!credential.configured
                  ? '配置 API Key 和模型后开始对话'
                  : !settings.model
                    ? '请选择或填写模型'
                    : '开始新的对话'}
              </p>
              {(!credential.configured || !settings.model) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => setSettingsOpen(true)}
                >
                  配置 AI
                </Button>
              )}
            </div>
          ) : (
            <div className="space-y-4">{messages.map(renderMessage)}</div>
          )}
        </div>

        <div className="shrink-0 border-t border-border p-2">
          <div className="rounded-md border border-input bg-background focus-within:border-primary">
            <textarea
              value={draft}
              rows={2}
              placeholder="输入消息…（Enter 发送，Shift+Enter 换行）"
              className="max-h-40 min-h-[52px] w-full resize-none bg-transparent px-2.5 py-2 text-sm outline-none placeholder:text-muted-foreground"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleKeyDown}
            />
            <div className="flex items-center justify-between gap-2 px-2 pb-2">
              <div className="min-w-0 flex-1">
                {models.length > 0 ? (
                  <select
                    value={settings.model}
                    title="选择模型"
                    className="h-6 w-full max-w-[190px] truncate rounded border border-border bg-background px-1.5 text-[11px] text-muted-foreground outline-none focus:border-primary"
                    onChange={(event) => handleModelChange(event.target.value)}
                  >
                    {!models.includes(settings.model) && settings.model && (
                      <option value={settings.model}>{settings.model}</option>
                    )}
                    {models.map((model) => (
                      <option key={model} value={model}>
                        {model}
                      </option>
                    ))}
                  </select>
                ) : (
                  <button
                    type="button"
                    title="选择或填写模型"
                    className="max-w-full truncate text-[11px] text-muted-foreground transition-colors hover:text-foreground"
                    onClick={() => setSettingsOpen(true)}
                  >
                    {settings.model || '选择或填写模型'}
                  </button>
                )}
              </div>
              {isRunning ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-7 shrink-0 gap-1 px-2 text-xs"
                  onClick={() => void cancelRun()}
                >
                  <Square className="size-3" />
                  停止
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  className="h-7 shrink-0 gap-1 px-2 text-xs"
                  disabled={!draft.trim()}
                  onClick={handleSend}
                >
                  <Send className="size-3" />
                  发送
                </Button>
              )}
            </div>
          </div>
          {lastError && !isRunning && (
            <p className="mt-1 px-0.5 text-[11px] text-destructive">{lastError.message}</p>
          )}
        </div>
      </aside>
      <AiSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </>
  )
}
