import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AI_SIDEBAR_DEFAULT_WIDTH,
  LOG_PANEL_DEFAULT_HEIGHT,
  clampAiSidebarWidth,
  clampLogHeight,
  clampPageSidebarWidth,
  getBottomPanelState,
  getPageSidebarSections,
  getPageSidebarWidth,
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
    expect(state.navSidebarOpen).toBe(false)
    expect(state.pageSidebarOpen).toBe(true)
  })

  it('provides per-page sidebar and bottom-panel defaults', () => {
    const state = useLayoutStore.getState()
    expect(getPageSidebarWidth(state, 'flash-arm')).toBe(288)
    expect(getPageSidebarWidth(state, 'monitor')).toBe(360)
    expect(getPageSidebarWidth(state, 'zone-arm')).toBe(440)
    expect(getPageSidebarSections(state, 'commander')).toEqual([
      'terminal-control',
      'path-convert',
      'quick-commands',
    ])
    expect(getPageSidebarSections(state, 'zone-arm')).toEqual(['source', 'disasm'])
    expect(getBottomPanelState(state, 'flash-arm')).toEqual({
      open: false,
      height: 200,
      activeTab: 'output',
    })
    expect(getBottomPanelState(state, 'monitor')).toEqual({
      open: true,
      height: 180,
      activeTab: 'watch',
    })
    expect(getBottomPanelState(state, 'zone-esp')).toEqual({
      open: true,
      height: 220,
      activeTab: 'console',
    })
  })

  it('toggles page sidebar sections in place without affecting other pages', () => {
    useLayoutStore.getState().togglePageSidebarSection('flash-arm', 'flash')
    expect(getPageSidebarSections(useLayoutStore.getState(), 'flash-arm')).toEqual(['device'])
    expect(getPageSidebarSections(useLayoutStore.getState(), 'flash-esp')).toEqual([
      'device',
      'flash',
      'partitions',
    ])

    useLayoutStore.getState().togglePageSidebarSection('flash-arm', 'flash')
    expect(getPageSidebarSections(useLayoutStore.getState(), 'flash-arm')).toEqual([
      'device',
      'flash',
    ])
  })

  it('keeps bottom panel state independent per page', () => {
    useLayoutStore.getState().toggleBottomPanel('flash-arm')
    expect(getBottomPanelState(useLayoutStore.getState(), 'flash-arm').open).toBe(true)
    expect(getBottomPanelState(useLayoutStore.getState(), 'rtt').open).toBe(false)

    useLayoutStore.getState().setBottomPanelTab('zone-arm', 'watch')
    useLayoutStore.getState().setBottomPanelHeight('zone-arm', 320, 1000)
    expect(getBottomPanelState(useLayoutStore.getState(), 'zone-arm')).toEqual({
      open: true,
      height: 320,
      activeTab: 'watch',
    })
    expect(getBottomPanelState(useLayoutStore.getState(), 'zone-esp')).toEqual({
      open: true,
      height: 220,
      activeTab: 'console',
    })

    useLayoutStore.getState().setBottomPanelHeight('zone-arm', 0, 1000)
    expect(getBottomPanelState(useLayoutStore.getState(), 'zone-arm')).toEqual({
      open: false,
      height: 320,
      activeTab: 'watch',
    })
  })

  it('clamps page sidebar width between 220px and 45% of the viewport', () => {
    expect(clampPageSidebarWidth(100, 1280)).toBe(220)
    expect(clampPageSidebarWidth(900, 1280)).toBe(Math.floor(1280 * 0.45))
    expect(clampPageSidebarWidth(400, 1280)).toBe(400)
    expect(clampPageSidebarWidth(500, 900)).toBe(Math.floor(900 * 0.45))

    useLayoutStore.getState().setPageSidebarWidth('monitor', 900, 1280)
    expect(getPageSidebarWidth(useLayoutStore.getState(), 'monitor')).toBe(576)
    useLayoutStore.getState().setPageSidebarWidth('monitor', 100, 1280)
    expect(getPageSidebarWidth(useLayoutStore.getState(), 'monitor')).toBe(220)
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
    useLayoutStore.getState().toggleNavSidebar()
    useLayoutStore.getState().togglePageSidebar()
    useLayoutStore.getState().setPageSidebarWidth('flash-arm', 330, 1280)
    useLayoutStore.getState().togglePageSidebarSection('flash-arm', 'flash')
    useLayoutStore.getState().setBottomPanelTab('monitor', 'watch')

    expect(setItem).toHaveBeenCalled()
    const raw = store['omni-link.layout']
    expect(raw).toBeDefined()
    const persisted = JSON.parse(raw) as Record<string, unknown>
    expect(Object.keys(persisted).sort()).toEqual(
      [
        'aiSidebarOpen',
        'aiSidebarWidth',
        'logHeight',
        'logOpen',
        'sidebarOpen',
        'navSidebarOpen',
        'pageSidebarOpen',
        'pageSidebarWidths',
        'pageSidebarSections',
        'bottomPanels',
      ].sort()
    )
    expect(persisted).toMatchObject({
      aiSidebarOpen: true,
      aiSidebarWidth: 420,
      logOpen: true,
      logHeight: 260,
      sidebarOpen: true,
      navSidebarOpen: true,
      pageSidebarOpen: false,
      pageSidebarWidths: { 'flash-arm': 330 },
      pageSidebarSections: { 'flash-arm': ['device'] },
      bottomPanels: { monitor: { open: true, height: 180, activeTab: 'watch' } },
    })
    expect(JSON.stringify(persisted)).not.toMatch(/apiKey|api_key|conversation|message/i)
  })
})
