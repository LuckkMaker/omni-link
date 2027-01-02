import { create } from 'zustand'
import { getWorkbenchPageMeta } from '@/lib/workbench-pages'

/** AI 侧栏默认宽度（px） */
export const AI_SIDEBAR_DEFAULT_WIDTH = 360
/** AI 侧栏最小宽度（px） */
export const AI_SIDEBAR_MIN_WIDTH = 280
/** AI 侧栏最大宽度占窗口宽度的比例 */
export const AI_SIDEBAR_MAX_RATIO = 0.45
/** 底部全局日志区默认展开高度（px） */
export const LOG_PANEL_DEFAULT_HEIGHT = 200
/** 页面左侧视图栏最小宽度（px） */
export const PAGE_SIDEBAR_MIN_WIDTH = 220
/** 页面左侧视图栏最大宽度占窗口宽度的比例 */
export const PAGE_SIDEBAR_MAX_RATIO = 0.45

const LAYOUT_STORAGE_KEY = 'omni-link.layout'

export interface BottomPanelState {
  open: boolean
  height: number
  activeTab: string
}

export interface LayoutSnapshot {
  // 旧布局兼容字段（步骤 02/03 迁移后移除）
  sidebarOpen: boolean
  logOpen: boolean
  logHeight: number
  aiSidebarOpen: boolean
  aiSidebarWidth: number
  // 新工作台布局字段
  navSidebarOpen: boolean
  pageSidebarOpen: boolean
  pageSidebarWidths: Record<string, number>
  pageSidebarSections: Record<string, string[]>
  bottomPanels: Record<string, BottomPanelState>
}

export interface LayoutState extends LayoutSnapshot {
  setSidebarOpen: (open: boolean) => void
  toggleSidebar: () => void
  setLogOpen: (open: boolean) => void
  toggleLog: () => void
  /** 拖拽调整底部日志高度；height<=0 折叠并保留上一次展开高度 */
  setLogHeight: (height: number, viewportHeight: number) => void
  setAiSidebarOpen: (open: boolean) => void
  toggleAiSidebar: () => void
  setAiSidebarWidth: (width: number, viewportWidth: number) => void

  setNavSidebarOpen: (open: boolean) => void
  toggleNavSidebar: () => void
  setPageSidebarOpen: (open: boolean) => void
  togglePageSidebar: () => void
  setPageSidebarWidth: (pageId: string, width: number, viewportWidth: number) => void
  togglePageSidebarSection: (pageId: string, sectionId: string) => void
  setBottomPanelOpen: (pageId: string, open: boolean) => void
  toggleBottomPanel: (pageId: string) => void
  setBottomPanelHeight: (pageId: string, height: number, viewportHeight: number) => void
  setBottomPanelTab: (pageId: string, activeTab: string) => void
}

/** 把 AI 侧栏宽度限制在 [AI_SIDEBAR_MIN_WIDTH, 视口宽 * 45%] 内 */
export function clampAiSidebarWidth(width: number, viewportWidth: number): number {
  const safeViewport = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1280
  const max = Math.max(AI_SIDEBAR_MIN_WIDTH, Math.floor(safeViewport * AI_SIDEBAR_MAX_RATIO))
  const safeWidth = Number.isFinite(width) ? width : AI_SIDEBAR_DEFAULT_WIDTH
  return Math.max(AI_SIDEBAR_MIN_WIDTH, Math.min(max, Math.round(safeWidth)))
}

/** 把底部面板高度限制在 [0, 视口高 / 2] 内 */
export function clampLogHeight(height: number, viewportHeight: number): number {
  const safeViewport = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 800
  const safeHeight = Number.isFinite(height) ? height : 0
  return Math.max(0, Math.min(Math.floor(safeViewport / 2), Math.round(safeHeight)))
}

/** 把页面左侧视图栏宽度限制在 [220, 视口宽 * 45%] 内 */
export function clampPageSidebarWidth(width: number, viewportWidth: number): number {
  const safeViewport = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1280
  const max = Math.max(PAGE_SIDEBAR_MIN_WIDTH, Math.floor(safeViewport * PAGE_SIDEBAR_MAX_RATIO))
  const safeWidth = Number.isFinite(width) ? width : 288
  return Math.max(PAGE_SIDEBAR_MIN_WIDTH, Math.min(max, Math.round(safeWidth)))
}

const DEFAULT_LAYOUT: LayoutSnapshot = {
  sidebarOpen: true,
  logOpen: false,
  logHeight: LOG_PANEL_DEFAULT_HEIGHT,
  aiSidebarOpen: false,
  aiSidebarWidth: AI_SIDEBAR_DEFAULT_WIDTH,
  navSidebarOpen: false,
  pageSidebarOpen: true,
  pageSidebarWidths: {},
  pageSidebarSections: {},
  bottomPanels: {},
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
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
    if (typeof data.navSidebarOpen === 'boolean') snapshot.navSidebarOpen = data.navSidebarOpen
    if (typeof data.pageSidebarOpen === 'boolean') snapshot.pageSidebarOpen = data.pageSidebarOpen
    if (isRecord(data.pageSidebarWidths)) {
      const widths: Record<string, number> = {}
      for (const [pageId, value] of Object.entries(data.pageSidebarWidths)) {
        if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
          widths[pageId] = clampPageSidebarWidth(
            value,
            typeof window !== 'undefined' ? window.innerWidth : 1280
          )
        }
      }
      snapshot.pageSidebarWidths = widths
    }
    if (isRecord(data.pageSidebarSections)) {
      const sections: Record<string, string[]> = {}
      for (const [pageId, value] of Object.entries(data.pageSidebarSections)) {
        if (Array.isArray(value)) {
          sections[pageId] = value.filter((item): item is string => typeof item === 'string')
        }
      }
      snapshot.pageSidebarSections = sections
    }
    if (isRecord(data.bottomPanels)) {
      const panels: Record<string, BottomPanelState> = {}
      for (const [pageId, value] of Object.entries(data.bottomPanels)) {
        if (!isRecord(value)) continue
        if (typeof value.open !== 'boolean' || typeof value.height !== 'number') continue
        const height = clampLogHeight(
          value.height,
          typeof window !== 'undefined' ? window.innerHeight : 800
        )
        panels[pageId] = {
          open: value.open && height > 0,
          height: height > 0 ? height : LOG_PANEL_DEFAULT_HEIGHT,
          activeTab: typeof value.activeTab === 'string' ? value.activeTab : 'output',
        }
      }
      snapshot.bottomPanels = panels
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
        navSidebarOpen: state.navSidebarOpen,
        pageSidebarOpen: state.pageSidebarOpen,
        pageSidebarWidths: state.pageSidebarWidths,
        pageSidebarSections: state.pageSidebarSections,
        bottomPanels: state.bottomPanels,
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
    navSidebarOpen: state.navSidebarOpen,
    pageSidebarOpen: state.pageSidebarOpen,
    pageSidebarWidths: state.pageSidebarWidths,
    pageSidebarSections: state.pageSidebarSections,
    bottomPanels: state.bottomPanels,
  }
}

type WorkbenchStateSlice = Pick<
  LayoutState,
  'pageSidebarWidths' | 'pageSidebarSections' | 'bottomPanels'
>

/** 页面左侧视图栏的有效宽度（没有保存过时回退页面默认宽度） */
export function getPageSidebarWidth(
  state: WorkbenchStateSlice,
  pageId: string,
  viewportWidth?: number
): number {
  const raw = state.pageSidebarWidths[pageId] ?? getWorkbenchPageMeta(pageId).defaultSidebarWidth
  return viewportWidth === undefined ? raw : clampPageSidebarWidth(raw, viewportWidth)
}

/** 页面左侧视图栏当前展开的分组 id（没有保存过时回退页面默认展开项） */
export function getPageSidebarSections(state: WorkbenchStateSlice, pageId: string): string[] {
  return state.pageSidebarSections[pageId] ?? getWorkbenchPageMeta(pageId).defaultExpandedSections
}

/** 页面底部面板的有效状态（没有保存过时回退页面默认值） */
export function getBottomPanelState(state: WorkbenchStateSlice, pageId: string): BottomPanelState {
  return state.bottomPanels[pageId] ?? getWorkbenchPageMeta(pageId).defaultBottomPanel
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

  setNavSidebarOpen: (open) => {
    set({ navSidebarOpen: open })
    persistLayout(snapshotOf(get()))
  },
  toggleNavSidebar: () => {
    set((s) => ({ navSidebarOpen: !s.navSidebarOpen }))
    persistLayout(snapshotOf(get()))
  },
  setPageSidebarOpen: (open) => {
    set({ pageSidebarOpen: open })
    persistLayout(snapshotOf(get()))
  },
  togglePageSidebar: () => {
    set((s) => ({ pageSidebarOpen: !s.pageSidebarOpen }))
    persistLayout(snapshotOf(get()))
  },
  setPageSidebarWidth: (pageId, width, viewportWidth) => {
    set((state) => ({
      pageSidebarWidths: {
        ...state.pageSidebarWidths,
        [pageId]: clampPageSidebarWidth(width, viewportWidth),
      },
    }))
    persistLayout(snapshotOf(get()))
  },
  togglePageSidebarSection: (pageId, sectionId) => {
    set((state) => {
      const current = getPageSidebarSections(state, pageId)
      const next = current.includes(sectionId)
        ? current.filter((id) => id !== sectionId)
        : [...current, sectionId]
      return {
        pageSidebarSections: { ...state.pageSidebarSections, [pageId]: next },
      }
    })
    persistLayout(snapshotOf(get()))
  },
  setBottomPanelOpen: (pageId, open) => {
    set((state) => {
      const current = getBottomPanelState(state, pageId)
      return {
        bottomPanels: { ...state.bottomPanels, [pageId]: { ...current, open } },
      }
    })
    persistLayout(snapshotOf(get()))
  },
  toggleBottomPanel: (pageId) => {
    set((state) => {
      const current = getBottomPanelState(state, pageId)
      return {
        bottomPanels: { ...state.bottomPanels, [pageId]: { ...current, open: !current.open } },
      }
    })
    persistLayout(snapshotOf(get()))
  },
  setBottomPanelHeight: (pageId, height, viewportHeight) => {
    set((state) => {
      const current = getBottomPanelState(state, pageId)
      const next = clampLogHeight(height, viewportHeight)
      const entry =
        next <= 0
          ? { ...current, open: false }
          : { ...current, open: true, height: next }
      return { bottomPanels: { ...state.bottomPanels, [pageId]: entry } }
    })
    persistLayout(snapshotOf(get()))
  },
  setBottomPanelTab: (pageId, activeTab) => {
    set((state) => {
      const current = getBottomPanelState(state, pageId)
      return {
        bottomPanels: { ...state.bottomPanels, [pageId]: { ...current, activeTab } },
      }
    })
    persistLayout(snapshotOf(get()))
  },
}))

/** 仅用于测试/调试：恢复默认布局（不删除 localStorage 里的数据） */
export function resetLayoutStore(): void {
  useLayoutStore.setState({ ...DEFAULT_LAYOUT })
}
