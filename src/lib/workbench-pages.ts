import type { DeviceKind } from '@shared/log'

export interface BottomPanelDefaults {
  open: boolean
  height: number
  activeTab: string
}

export interface WorkbenchPageMeta {
  label: string
  hasPageSidebar: boolean
  defaultSidebarWidth: number
  defaultExpandedSections: string[]
  defaultBottomPanel: BottomPanelDefaults
}

const DEFAULT_OUTPUT_PANEL: BottomPanelDefaults = {
  open: false,
  height: 200,
  activeTab: 'output',
}

export const WORKBENCH_PAGE_META: Record<string, WorkbenchPageMeta> = {
  'flash-arm': {
    label: 'Flash',
    hasPageSidebar: true,
    defaultSidebarWidth: 288,
    defaultExpandedSections: ['device', 'flash'],
    defaultBottomPanel: DEFAULT_OUTPUT_PANEL,
  },
  'flash-esp': {
    label: 'ESP Flash',
    hasPageSidebar: true,
    defaultSidebarWidth: 288,
    defaultExpandedSections: ['device', 'flash', 'partitions'],
    defaultBottomPanel: DEFAULT_OUTPUT_PANEL,
  },
  commander: {
    label: 'Commander',
    hasPageSidebar: false,
    defaultSidebarWidth: 288,
    defaultExpandedSections: ['terminal-control', 'path-convert', 'quick-commands'],
    defaultBottomPanel: DEFAULT_OUTPUT_PANEL,
  },
  rtt: {
    label: 'RTT Viewer',
    hasPageSidebar: false,
    defaultSidebarWidth: 288,
    defaultExpandedSections: ['session', 'target', 'receive', 'send'],
    defaultBottomPanel: DEFAULT_OUTPUT_PANEL,
  },
  monitor: {
    label: 'Monitor',
    hasPageSidebar: false,
    defaultSidebarWidth: 360,
    defaultExpandedSections: ['sampling-control', 'target-control', 'sampling-config', 'variables'],
    defaultBottomPanel: { open: true, height: 180, activeTab: 'watch' },
  },
  'zone-arm': {
    label: 'Zone',
    hasPageSidebar: false,
    defaultSidebarWidth: 440,
    defaultExpandedSections: ['source', 'disasm'],
    defaultBottomPanel: { open: true, height: 220, activeTab: 'console' },
  },
  'zone-esp': {
    label: 'ESP Zone',
    hasPageSidebar: false,
    defaultSidebarWidth: 440,
    defaultExpandedSections: ['source', 'disasm'],
    defaultBottomPanel: { open: true, height: 220, activeTab: 'console' },
  },
  settings: {
    label: 'Settings',
    hasPageSidebar: false,
    defaultSidebarWidth: 0,
    defaultExpandedSections: [],
    defaultBottomPanel: DEFAULT_OUTPUT_PANEL,
  },
  tools: {
    label: 'Tools',
    hasPageSidebar: false,
    defaultSidebarWidth: 0,
    defaultExpandedSections: [],
    defaultBottomPanel: DEFAULT_OUTPUT_PANEL,
  },
}

/** 解析当前路由对应的页面 id（ARM/ESP 分支由 activeKind 决定） */
export function resolveWorkbenchPageId(pathname: string, activeKind: DeviceKind): string {
  if (pathname === '/zone') return activeKind === 'esp' ? 'zone-esp' : 'zone-arm'
  if (pathname === '/flash') return activeKind === 'esp' ? 'flash-esp' : 'flash-arm'
  if (pathname === '/commander') return 'commander'
  if (pathname === '/rtt') return 'rtt'
  if (pathname === '/monitor') return 'monitor'
  if (pathname === '/settings') return 'settings'
  if (pathname.startsWith('/tools')) return `tools:${pathname}`
  return 'zone-arm'
}

/** 取得页面元数据；Tools 子路由使用统一的 tools 元数据 */
export function getWorkbenchPageMeta(pageId: string): WorkbenchPageMeta {
  if (WORKBENCH_PAGE_META[pageId]) return WORKBENCH_PAGE_META[pageId]
  if (pageId.startsWith('tools:')) return WORKBENCH_PAGE_META.tools
  return WORKBENCH_PAGE_META['zone-arm']
}
