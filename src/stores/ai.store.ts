import { create } from 'zustand'
import {
  AI_DEFAULT_BASE_URL,
  type AiCredentialStatus,
  type AiErrorInfo,
  type AiEvent,
  type AiListModelsResult,
  type AiProviderSettings,
  type AiRunStatus,
  type AiSession,
  type AiToolConfirmationRequest,
} from '@shared/ai'
import { normalizeAiBaseUrl } from '@shared/ai-providers'
import { useNotificationStore } from './notification.store'

interface AiState {
  initialized: boolean
  loading: boolean
  settings: AiProviderSettings
  credential: AiCredentialStatus
  models: string[]
  modelsLoading: boolean
  modelsError: AiErrorInfo | null
  sessions: AiSession[]
  activeSessionId: string | null
  runId: string | null
  runStatus: AiRunStatus | 'idle'
  runError: AiErrorInfo | null
  draft: string
  lastError: AiErrorInfo | null
  historyOpen: boolean
  confirmRequest: AiToolConfirmationRequest | null
  handleEvent: (event: AiEvent) => void
  init: () => Promise<void>
  refreshSettings: () => Promise<void>
  saveSettings: (settings: AiProviderSettings) => Promise<AiErrorInfo | null>
  setApiKey: (apiKey: string) => Promise<AiErrorInfo | null>
  clearApiKey: () => Promise<AiErrorInfo | null>
  refreshModels: () => Promise<AiListModelsResult>
  newChat: () => void
  selectSession: (sessionId: string | null) => void
  deleteSession: (sessionId: string) => Promise<boolean>
  setDraft: (draft: string) => void
  sendMessage: (text?: string) => Promise<AiErrorInfo | null>
  retry: () => Promise<AiErrorInfo | null>
  cancelRun: () => Promise<void>
  toggleHistory: () => void
  respondConfirmation: (approved: boolean) => Promise<boolean>
}

const DEFAULT_CREDENTIAL: AiCredentialStatus = {
  configured: false,
  masked: null,
  storage: 'none',
}

function reportError(error: AiErrorInfo, title = 'AI 请求失败'): void {
  useNotificationStore.getState().push({
    source: 'ai',
    type: 'error',
    title,
    message: error.message,
    autoClose: true,
    autoCloseDelay: 6000,
  })
}

function errorFromUnknown(error: unknown, fallback: string): AiErrorInfo {
  return {
    code: 'internal',
    message: error instanceof Error && error.message ? error.message : fallback,
  }
}

function sortSessions(sessions: AiSession[]): AiSession[] {
  return [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)
}

let unsubscribeEvents: (() => void) | null = null

export const useAiStore = create<AiState>((set, get) => ({
  initialized: false,
  loading: false,
  settings: { baseUrl: AI_DEFAULT_BASE_URL, model: '' },
  credential: DEFAULT_CREDENTIAL,
  models: [],
  modelsLoading: false,
  modelsError: null,
  sessions: [],
  activeSessionId: null,
  runId: null,
  runStatus: 'idle',
  runError: null,
  draft: '',
  lastError: null,
  historyOpen: false,
  confirmRequest: null,

  handleEvent: (event) => {
    if (event.type === 'session') {
      const incoming = event.session
      const existing = get().sessions
      const next = existing.some((session) => session.id === incoming.id)
        ? existing.map((session) => (session.id === incoming.id ? incoming : session))
        : [incoming, ...existing]
      set({ sessions: sortSessions(next) })
      return
    }
    if (event.type === 'delta') {
      set({
        sessions: get().sessions.map((session) => {
          if (session.id !== event.sessionId) return session
          return {
            ...session,
            messages: session.messages.map((message) =>
              message.id === event.messageId && message.role === 'assistant'
                ? { ...message, content: message.content + event.delta }
                : message
            ),
          }
        }),
      })
      return
    }
    if (event.type === 'run') {
      if (
        event.status === 'streaming' ||
        event.status === 'waiting_tool' ||
        event.status === 'awaiting_approval'
      ) {
        set({ runId: event.runId, runStatus: event.status, runError: null })
        return
      }
      set({
        runId: null,
        runStatus: event.status,
        runError: event.error ?? null,
        lastError: event.error ?? get().lastError,
      })
      if (event.status === 'failed' && event.error) {
        reportError(event.error)
      }
      return
    }
    if (event.type === 'confirm-request') {
      set({ confirmRequest: event.request, runStatus: 'awaiting_approval' })
      return
    }
    if (event.type === 'confirm-resolved') {
      if (get().confirmRequest?.requestId === event.requestId) {
        set({ confirmRequest: null })
      }
    }
  },

  init: async () => {
    if (get().initialized || get().loading) return
    set({ loading: true })
    try {
      if (typeof window === 'undefined' || !window.electron?.ai) {
        set({ initialized: true, loading: false })
        return
      }
      const ai = window.electron.ai
      if (!unsubscribeEvents) {
        unsubscribeEvents = ai.onEvent((event) => useAiStore.getState().handleEvent(event))
      }
      const [snapshot, sessions] = await Promise.all([ai.getSettings(), ai.getSessions()])
      set({
        settings: snapshot.settings,
        credential: snapshot.credential,
        sessions: sortSessions(sessions),
        initialized: true,
        loading: false,
      })
    } catch (error) {
      set({ initialized: true, loading: false })
      const info = errorFromUnknown(error, 'AI 初始化失败')
      set({ lastError: info })
      reportError(info, 'AI 初始化失败')
    }
  },

  refreshSettings: async () => {
    try {
      if (typeof window === 'undefined' || !window.electron?.ai) return
      const snapshot = await window.electron.ai.getSettings()
      set({ settings: snapshot.settings, credential: snapshot.credential })
    } catch (error) {
      const info = errorFromUnknown(error, '读取 AI 设置失败')
      set({ lastError: info })
      reportError(info, '读取 AI 设置失败')
    }
  },

  saveSettings: async (settings) => {
    try {
      if (typeof window === 'undefined' || !window.electron?.ai) return errorFromUnknown(undefined, 'AI 不可用')
      const result = await window.electron.ai.saveSettings(settings)
      if (!result.ok) {
        set({ lastError: result.error })
        reportError(result.error, '保存 AI 设置失败')
        return result.error
      }
      const baseUrlChanged =
        normalizeAiBaseUrl(result.snapshot.settings.baseUrl) !==
        normalizeAiBaseUrl(get().settings.baseUrl)
      set({
        settings: result.snapshot.settings,
        credential: result.snapshot.credential,
        lastError: null,
        ...(baseUrlChanged ? { models: [], modelsError: null } : {}),
      })
      return null
    } catch (error) {
      const info = errorFromUnknown(error, '保存 AI 设置失败')
      set({ lastError: info })
      reportError(info, '保存 AI 设置失败')
      return info
    }
  },

  setApiKey: async (apiKey) => {
    try {
      if (typeof window === 'undefined' || !window.electron?.ai) return errorFromUnknown(undefined, 'AI 不可用')
      const credential = await window.electron.ai.setApiKey(apiKey)
      set({ credential, lastError: null })
      return null
    } catch (error) {
      const info = errorFromUnknown(error, '保存 API Key 失败')
      set({ lastError: info })
      reportError(info, '保存 API Key 失败')
      return info
    }
  },

  clearApiKey: async () => {
    try {
      if (typeof window === 'undefined' || !window.electron?.ai) return errorFromUnknown(undefined, 'AI 不可用')
      const credential = await window.electron.ai.clearApiKey()
      set({ credential, lastError: null })
      return null
    } catch (error) {
      const info = errorFromUnknown(error, '清除 API Key 失败')
      set({ lastError: info })
      reportError(info, '清除 API Key 失败')
      return info
    }
  },

  refreshModels: async () => {
    if (get().modelsLoading) {
      return { ok: false, error: { code: 'busy', message: '正在获取模型列表' } }
    }
    set({ modelsLoading: true, modelsError: null })
    try {
      if (typeof window === 'undefined' || !window.electron?.ai) {
        const error: AiErrorInfo = { code: 'internal', message: 'AI 不可用' }
        set({ modelsLoading: false, modelsError: error })
        return { ok: false, error }
      }
      const result = await window.electron.ai.listModels()
      if (!result.ok) {
        set({ modelsLoading: false, modelsError: result.error })
        reportError(result.error, '获取模型列表失败')
        return result
      }
      set({ modelsLoading: false, models: result.models, modelsError: null })
      return result
    } catch (error) {
      const info = errorFromUnknown(error, '获取模型列表失败')
      set({ modelsLoading: false, modelsError: info })
      reportError(info, '获取模型列表失败')
      return { ok: false, error: info }
    }
  },

  newChat: () => {
    set({ activeSessionId: null, draft: '', lastError: null, runError: null, historyOpen: false })
  },

  selectSession: (sessionId) => {
    set({ activeSessionId: sessionId, draft: '', lastError: null, runError: null, historyOpen: false })
  },

  deleteSession: async (sessionId) => {
    try {
      if (typeof window === 'undefined' || !window.electron?.ai) return false
      const deleted = await window.electron.ai.deleteSession(sessionId)
      if (!deleted) return false
      set((state) => ({
        sessions: state.sessions.filter((session) => session.id !== sessionId),
        activeSessionId: state.activeSessionId === sessionId ? null : state.activeSessionId,
      }))
      return true
    } catch (error) {
      const info = errorFromUnknown(error, '删除会话失败')
      set({ lastError: info })
      reportError(info, '删除会话失败')
      return false
    }
  },

  setDraft: (draft) => set({ draft }),

  sendMessage: async (text) => {
    const explicit = typeof text === 'string'
    const content = (explicit ? text : get().draft).trim()
    if (!content) return null
    if (get().runId) {
      const error: AiErrorInfo = { code: 'busy', message: '已有生成任务正在进行，请等待完成或先停止' }
      set({ lastError: error })
      return error
    }
    try {
      if (typeof window === 'undefined' || !window.electron?.ai) return errorFromUnknown(undefined, 'AI 不可用')
      const result = await window.electron.ai.sendMessage({
        sessionId: get().activeSessionId,
        text: content,
      })
      if (!result.ok) {
        set({ lastError: result.error })
        reportError(result.error)
        return result.error
      }
      set((state) => ({
        activeSessionId: result.sessionId,
        runId: result.runId,
        runStatus: 'streaming',
        runError: null,
        lastError: null,
        draft: explicit ? state.draft : '',
      }))
      return null
    } catch (error) {
      const info = errorFromUnknown(error, '发送消息失败')
      set({ lastError: info })
      reportError(info, '发送消息失败')
      return info
    }
  },

  retry: async () => {
    if (get().runId) {
      const error: AiErrorInfo = { code: 'busy', message: '已有生成任务正在进行，请等待完成或先停止' }
      set({ lastError: error })
      return error
    }
    const sessionId = get().activeSessionId
    if (!sessionId) return null
    try {
      if (typeof window === 'undefined' || !window.electron?.ai) return errorFromUnknown(undefined, 'AI 不可用')
      const result = await window.electron.ai.retry({ sessionId })
      if (!result.ok) {
        set({ lastError: result.error })
        reportError(result.error)
        return result.error
      }
      set({
        runId: result.runId,
        runStatus: 'streaming',
        runError: null,
        lastError: null,
      })
      return null
    } catch (error) {
      const info = errorFromUnknown(error, '重试失败')
      set({ lastError: info })
      reportError(info, '重试失败')
      return info
    }
  },

  cancelRun: async () => {
    const runId = get().runId
    if (!runId) return
    try {
      if (typeof window === 'undefined' || !window.electron?.ai) return
      await window.electron.ai.cancelRun(runId)
    } catch (error) {
      const info = errorFromUnknown(error, '停止生成失败')
      set({ lastError: info })
    }
  },

  toggleHistory: () => set((state) => ({ historyOpen: !state.historyOpen })),

  respondConfirmation: async (approved) => {
    const request = get().confirmRequest
    if (!request) return false
    try {
      if (typeof window === 'undefined' || !window.electron?.ai) return false
      const accepted = await window.electron.ai.respondConfirmation({
        requestId: request.requestId,
        approved,
      })
      set({ confirmRequest: null })
      return accepted
    } catch (error) {
      const info = errorFromUnknown(error, '提交确认失败')
      set({ lastError: info })
      reportError(info, '提交确认失败')
      set({ confirmRequest: null })
      return false
    }
  },
}))

/** 仅用于测试/调试：重置 AI store 内存状态（不删除主进程会话与密钥） */
export function resetAiStore(): void {
  if (unsubscribeEvents) {
    unsubscribeEvents()
    unsubscribeEvents = null
  }
  useAiStore.setState({
    initialized: false,
    loading: false,
    settings: { baseUrl: AI_DEFAULT_BASE_URL, model: '' },
    credential: DEFAULT_CREDENTIAL,
    models: [],
    modelsLoading: false,
    modelsError: null,
    sessions: [],
    activeSessionId: null,
    runId: null,
    runStatus: 'idle',
    runError: null,
    draft: '',
    lastError: null,
    historyOpen: false,
    confirmRequest: null,
  })
}
