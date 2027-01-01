import { create } from 'zustand'

/** AI 侧栏默认宽度（px） */
export const AI_SIDEBAR_DEFAULT_WIDTH = 360
/** AI 侧栏最小宽度（px） */
export const AI_SIDEBAR_MIN_WIDTH = 280
/** AI 侧栏最大宽度占窗口宽度的比例 */
export const AI_SIDEBAR_MAX_RATIO = 0.45
/** 底部全局日志区默认展开高度（px） */
export const LOG_PANEL_DEFAULT_HEIGHT = 200

const LAYOUT_STORAGE_KEY = 'omni-link.layout'

export interface LayoutSnapshot {
  sidebarOpen: boolean
  logOpen: boolean
  logHeight: number
  aiSidebarOpen: boolean
  aiSidebarWidth: number
}

interface LayoutState extends LayoutSnapshot {
  setSidebarOpen: (open: boolean) => void
  toggleSidebar: () => void
  setLogOpen: (open: boolean) => void
  toggleLog: () => void
  /** 拖拽调整底部日志高度；height<=0 折叠并保留上一次展开高度 */
  setLogHeight: (height: number, viewportHeight: number) => void
  setAiSidebarOpen: (open: boolean) => void
  toggleAiSidebar: () => void
  setAiSidebarWidth: (width: number, viewportWidth: number) => void
}

/** 把 AI 侧栏宽度限制在 [AI_SIDEBAR_MIN_WIDTH, 视口宽 * 45%] 内 */
export function clampAiSidebarWidth(width: number, viewportWidth: number): number {
  const safeViewport = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1280
  const max = Math.max(AI_SIDEBAR_MIN_WIDTH, Math.floor(safeViewport * AI_SIDEBAR_MAX_RATIO))
  const safeWidth = Number.isFinite(width) ? width : AI_SIDEBAR_DEFAULT_WIDTH
  return Math.max(AI_SIDEBAR_MIN_WIDTH, Math.min(max, Math.round(safeWidth)))
}

/** 把底部日志高度限制在 [0, 视口高 / 2] 内 */
export function clampLogHeight(height: number, viewportHeight: number): number {
  const safeViewport = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 800
  const safeHeight = Number.isFinite(height) ? height : 0
  return Math.max(0, Math.min(Math.floor(safeViewport / 2), Math.round(safeHeight)))
}

const DEFAULT_LAYOUT: LayoutSnapshot = {
  sidebarOpen: true,
  logOpen: false,
  logHeight: LOG_PANEL_DEFAULT_HEIGHT,
  aiSidebarOpen: false,
  aiSidebarWidth: AI_SIDEBAR_DEFAULT_WIDTH,
}

function readStoredLayout(): Partial<LayoutSnapshot> {
  try {
    if (typeof localStorage === 'undefined') return {}
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return {}
    const data = parsed as Record<string, unknown>
    const snapshot: Partial<LayoutSnapshot> = {}
    if (typeof data.sidebarOpen === 'boolean') snapshot.sidebarOpen = data.sidebarOpen
    if (typeof data.logOpen === 'boolean') snapshot.logOpen = data.logOpen
    if (
      typeof data.logHeight === 'number' &&
      Number.isFinite(data.logHeight) &&
      data.logHeight > 0
    ) {
      snapshot.logHeight = clampLogHeight(
        data.logHeight,
        typeof window !== 'undefined' ? window.innerHeight : 800
      )
      if (snapshot.logHeight <= 0) snapshot.logHeight = LOG_PANEL_DEFAULT_HEIGHT
    }
    if (typeof data.aiSidebarOpen === 'boolean') snapshot.aiSidebarOpen = data.aiSidebarOpen
    if (
      typeof data.aiSidebarWidth === 'number' &&
      Number.isFinite(data.aiSidebarWidth) &&
      data.aiSidebarWidth > 0
    ) {
      snapshot.aiSidebarWidth = clampAiSidebarWidth(
        data.aiSidebarWidth,
        typeof window !== 'undefined' ? window.innerWidth : 1280
      )
    }
    return snapshot
  } catch {
    return {}
  }
}

function persistLayout(state: LayoutSnapshot): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(
      LAYOUT_STORAGE_KEY,
      JSON.stringify({
        sidebarOpen: state.sidebarOpen,
        logOpen: state.logOpen,
        logHeight: state.logHeight,
        aiSidebarOpen: state.aiSidebarOpen,
        aiSidebarWidth: state.aiSidebarWidth,
      })
    )
  } catch {
    // localStorage 不可用时忽略
  }
}

function snapshotOf(state: LayoutState): LayoutSnapshot {
  return {
    sidebarOpen: state.sidebarOpen,
    logOpen: state.logOpen,
    logHeight: state.logHeight,
    aiSidebarOpen: state.aiSidebarOpen,
    aiSidebarWidth: state.aiSidebarWidth,
  }
}

export const useLayoutStore = create<LayoutState>((set, get) => ({
  ...DEFAULT_LAYOUT,
  ...readStoredLayout(),

  setSidebarOpen: (open) => {
    set({ sidebarOpen: open })
    persistLayout(snapshotOf(get()))
  },
  toggleSidebar: () => {
    set((s) => ({ sidebarOpen: !s.sidebarOpen }))
    persistLayout(snapshotOf(get()))
  },

  setLogOpen: (open) => {
    set({ logOpen: open })
    persistLayout(snapshotOf(get()))
  },
  toggleLog: () => {
    set((s) => ({ logOpen: !s.logOpen }))
    persistLayout(snapshotOf(get()))
  },
  setLogHeight: (height, viewportHeight) => {
    const next = clampLogHeight(height, viewportHeight)
    if (next <= 0) {
      // 折叠时保留上一次展开高度
      set({ logOpen: false })
    } else {
      set({ logOpen: true, logHeight: next })
    }
    persistLayout(snapshotOf(get()))
  },

  setAiSidebarOpen: (open) => {
    set({ aiSidebarOpen: open })
    persistLayout(snapshotOf(get()))
  },
  toggleAiSidebar: () => {
    set((s) => ({ aiSidebarOpen: !s.aiSidebarOpen }))
    persistLayout(snapshotOf(get()))
  },
  setAiSidebarWidth: (width, viewportWidth) => {
    set({ aiSidebarWidth: clampAiSidebarWidth(width, viewportWidth) })
    persistLayout(snapshotOf(get()))
  },
}))

/** 仅用于测试/调试：恢复默认布局 */
export function resetLayoutStore(): void {
  useLayoutStore.setState({ ...DEFAULT_LAYOUT })
}
