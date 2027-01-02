import type { ReactNode } from 'react'
import { Terminal, type LucideIcon } from 'lucide-react'
import { ResizeHandle } from '@/components/LogConsole'
import { cn } from '@/lib/utils'
import { getBottomPanelState, useLayoutStore } from '@/stores/layout.store'
import { OutputPanel } from './OutputPanel'

export interface WorkbenchBottomTab {
  id: string
  label: string
  icon?: LucideIcon
  content: ReactNode
}

const OUTPUT_TAB: WorkbenchBottomTab = {
  id: 'output',
  label: '输出',
  icon: Terminal,
  content: <OutputPanel />,
}

/**
 * 统一底部多 tab 面板：
 * - 内置“输出” tab，页面额外 tabs 追加在后；
 * - 按 pageId 从 layout store 读取 { open, height, activeTab }；
 * - 所有 tab 内容保持挂载，仅激活项可见；面板关闭时容器隐藏（不显示拖拽条）。
 */
export function WorkbenchBottomPanel({
  pageId,
  tabs = [],
  active = true,
}: {
  pageId: string
  tabs?: WorkbenchBottomTab[]
  active?: boolean
}) {
  const panel = useLayoutStore((s) => getBottomPanelState(s, pageId))
  const toggleBottomPanel = useLayoutStore((s) => s.toggleBottomPanel)
  const setBottomPanelHeight = useLayoutStore((s) => s.setBottomPanelHeight)
  const setBottomPanelTab = useLayoutStore((s) => s.setBottomPanelTab)
  const pageTabs = tabs.filter((tab) => tab.id !== 'output')
  const allTabs = [OUTPUT_TAB, ...pageTabs]
  const currentTab = allTabs.some((tab) => tab.id === panel.activeTab)
    ? panel.activeTab
    : 'output'
  const visible = panel.open && panel.height > 0

  const handleResize = (deltaY: number): void => {
    const state = useLayoutStore.getState()
    const current = getBottomPanelState(state, pageId)
    setBottomPanelHeight(pageId, current.height - deltaY, window.innerHeight)
  }

  return (
    <>
      {visible && (
        <ResizeHandle
          direction="vertical"
          onResize={handleResize}
          onToggle={() => toggleBottomPanel(pageId)}
          expanded
        />
      )}
      <div
        data-workbench-bottom-panel={pageId}
        className={cn(
          'flex shrink-0 flex-col overflow-hidden border-t border-border bg-card',
          !visible && 'hidden'
        )}
        style={visible ? { height: panel.height } : undefined}
      >
        <div
          role="tablist"
          aria-label="底部面板"
          className="flex h-8 shrink-0 items-center gap-0.5 overflow-x-auto border-b border-border bg-background px-1"
        >
          {allTabs.map((tab) => {
            const Icon = tab.icon
            const selected = tab.id === currentTab
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                title={tab.label}
                onClick={() => setBottomPanelTab(pageId, tab.id)}
                className={cn(
                  'flex h-7 shrink-0 items-center gap-1 border-b-2 px-2 text-xs transition-colors',
                  selected
                    ? 'border-primary font-medium text-foreground'
                    : 'border-transparent text-muted-foreground hover:bg-accent hover:text-foreground'
                )}
              >
                {Icon && <Icon className="size-3.5 shrink-0" />}
                <span>{tab.label}</span>
              </button>
            )
          })}
        </div>
        <div className="relative min-h-0 flex-1">
          {allTabs.map((tab) => (
            <div
              key={tab.id}
              role="tabpanel"
              className={cn(
                'h-full min-h-0 overflow-hidden',
                tab.id !== currentTab && 'hidden'
              )}
            >
              {tab.id === 'output' && !active ? null : tab.content}
            </div>
          ))}
        </div>
      </div>
    </>
  )
}
