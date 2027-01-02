import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PAGE_SIDEBAR_WIDTH,
  getWorkbenchPageMeta,
  resolveWorkbenchPageId,
} from './workbench-pages'

describe('workbench page metadata', () => {
  it('resolves page ids from route and device kind', () => {
    expect(resolveWorkbenchPageId('/zone', 'arm')).toBe('zone-arm')
    expect(resolveWorkbenchPageId('/zone', 'esp')).toBe('zone-esp')
    expect(resolveWorkbenchPageId('/flash', 'arm')).toBe('flash-arm')
    expect(resolveWorkbenchPageId('/flash', 'esp')).toBe('flash-esp')
    expect(resolveWorkbenchPageId('/commander', 'esp')).toBe('commander')
    expect(resolveWorkbenchPageId('/rtt', 'arm')).toBe('rtt')
    expect(resolveWorkbenchPageId('/monitor', 'arm')).toBe('monitor')
    expect(resolveWorkbenchPageId('/settings', 'arm')).toBe('settings')
    expect(resolveWorkbenchPageId('/tools/fault', 'arm')).toBe('tools:/tools/fault')
  })

  it('keeps confirmed defaults for each page', () => {
    expect(getWorkbenchPageMeta('flash-arm')).toMatchObject({
      hasPageSidebar: true,
      defaultSidebarWidth: 288,
      defaultExpandedSections: ['device', 'flash'],
    })
    expect(getWorkbenchPageMeta('commander').defaultExpandedSections).toEqual([
      'terminal-control',
      'path-convert',
      'quick-commands',
    ])
    expect(getWorkbenchPageMeta('monitor')).toMatchObject({
      defaultSidebarWidth: DEFAULT_PAGE_SIDEBAR_WIDTH,
      defaultBottomPanel: { open: true, height: 180, activeTab: 'watch' },
    })
    expect(getWorkbenchPageMeta('zone-arm')).toMatchObject({
      defaultSidebarWidth: DEFAULT_PAGE_SIDEBAR_WIDTH,
      defaultExpandedSections: ['source', 'disasm'],
      defaultBottomPanel: { open: true, height: 220, activeTab: 'console' },
    })
    expect(getWorkbenchPageMeta('zone-esp').defaultBottomPanel).toEqual({
      open: true,
      height: 220,
      activeTab: 'console',
    })
    expect(getWorkbenchPageMeta('settings').hasPageSidebar).toBe(false)
    expect(getWorkbenchPageMeta('tools:/tools/fault')).toMatchObject({
      hasPageSidebar: false,
      defaultBottomPanel: { open: false, height: 200, activeTab: 'output' },
    })
  })

  it('uses the same default page sidebar width on every page with a sidebar', () => {
    for (const pageId of [
      'flash-arm',
      'flash-esp',
      'commander',
      'rtt',
      'monitor',
      'zone-arm',
      'zone-esp',
    ]) {
      expect(getWorkbenchPageMeta(pageId).defaultSidebarWidth).toBe(DEFAULT_PAGE_SIDEBAR_WIDTH)
    }
    expect(DEFAULT_PAGE_SIDEBAR_WIDTH).toBe(288)
  })
})
