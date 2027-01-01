import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AI_SIDEBAR_DEFAULT_WIDTH,
  LOG_PANEL_DEFAULT_HEIGHT,
  clampAiSidebarWidth,
  clampLogHeight,
  resetLayoutStore,
  useLayoutStore,
} from './layout.store'

describe('layout store', () => {
  beforeEach(() => {
    if (typeof localStorage !== 'undefined') localStorage.clear()
    resetLayoutStore()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('defaults: AI sidebar hidden, bottom log collapsed, main sidebar open', () => {
    const state = useLayoutStore.getState()
    expect(state.sidebarOpen).toBe(true)
    expect(state.logOpen).toBe(false)
    expect(state.logHeight).toBe(LOG_PANEL_DEFAULT_HEIGHT)
    expect(state.aiSidebarOpen).toBe(false)
    expect(state.aiSidebarWidth).toBe(AI_SIDEBAR_DEFAULT_WIDTH)
  })

  it('toggles the three panels independently', () => {
    useLayoutStore.getState().toggleAiSidebar()
    expect(useLayoutStore.getState().aiSidebarOpen).toBe(true)
    expect(useLayoutStore.getState().logOpen).toBe(false)
    expect(useLayoutStore.getState().sidebarOpen).toBe(true)

    useLayoutStore.getState().toggleLog()
    expect(useLayoutStore.getState().logOpen).toBe(true)
    expect(useLayoutStore.getState().aiSidebarOpen).toBe(true)

    useLayoutStore.getState().toggleSidebar()
    expect(useLayoutStore.getState().sidebarOpen).toBe(false)

    useLayoutStore.getState().toggleAiSidebar()
    expect(useLayoutStore.getState().aiSidebarOpen).toBe(false)
  })

  it('keeps the last expanded log height when collapsing', () => {
    useLayoutStore.getState().setLogHeight(320, 1000)
    expect(useLayoutStore.getState().logOpen).toBe(true)
    expect(useLayoutStore.getState().logHeight).toBe(320)

    useLayoutStore.getState().setLogHeight(0, 1000)
    expect(useLayoutStore.getState().logOpen).toBe(false)
    expect(useLayoutStore.getState().logHeight).toBe(320)

    useLayoutStore.getState().toggleLog()
    expect(useLayoutStore.getState().logOpen).toBe(true)
    expect(useLayoutStore.getState().logHeight).toBe(320)
  })

  it('clamps log height to half of the viewport', () => {
    expect(clampLogHeight(900, 1000)).toBe(500)
    expect(clampLogHeight(-10, 1000)).toBe(0)
    expect(clampLogHeight(Number.NaN, 1000)).toBe(0)

    useLayoutStore.getState().setLogHeight(900, 1000)
    expect(useLayoutStore.getState().logHeight).toBe(500)
  })

  it('clamps AI sidebar width between 280px and 45% of the viewport', () => {
    expect(clampAiSidebarWidth(100, 1280)).toBe(280)
    expect(clampAiSidebarWidth(900, 1280)).toBe(Math.floor(1280 * 0.45))
    expect(clampAiSidebarWidth(400, 1280)).toBe(400)
    expect(clampAiSidebarWidth(400, 900)).toBe(400)
    expect(clampAiSidebarWidth(500, 900)).toBe(Math.floor(900 * 0.45))

    useLayoutStore.getState().setAiSidebarWidth(900, 1280)
    expect(useLayoutStore.getState().aiSidebarWidth).toBe(576)
    useLayoutStore.getState().setAiSidebarWidth(100, 1280)
    expect(useLayoutStore.getState().aiSidebarWidth).toBe(280)
  })

  it('persists only layout switches and the AI sidebar width', () => {
    const setItem = vi.fn()
    const store: Record<string, string> = {}
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store[key] ?? null,
      setItem: (key: string, value: string) => {
        store[key] = value
        setItem(key, value)
      },
      clear: () => undefined,
    })

    useLayoutStore.getState().toggleAiSidebar()
    useLayoutStore.getState().setAiSidebarWidth(420, 1280)
    useLayoutStore.getState().toggleLog()
    useLayoutStore.getState().setLogHeight(260, 1000)

    expect(setItem).toHaveBeenCalled()
    const raw = store['omni-link.layout']
    expect(raw).toBeDefined()
    const persisted = JSON.parse(raw) as Record<string, unknown>
    expect(Object.keys(persisted).sort()).toEqual(
      ['aiSidebarOpen', 'aiSidebarWidth', 'logHeight', 'logOpen', 'sidebarOpen'].sort()
    )
    expect(persisted).toMatchObject({
      aiSidebarOpen: true,
      aiSidebarWidth: 420,
      logOpen: true,
      logHeight: 260,
      sidebarOpen: true,
    })
    expect(JSON.stringify(persisted)).not.toMatch(/apiKey|api_key|conversation|message/i)
  })
})
