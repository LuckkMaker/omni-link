import type { ReactNode } from 'react'
import { Terminal, type LucideIcon } from 'lucide-react'
import { ResizeHandle } from '@/components/LogConsole'
import { cn } from '@/lib/utils'
import { getBottomPanelState, useLayoutStore } from '@/stores/layout.store'
import { OutputPanel } from './OutputPanel'
import { OutputToolbar } from './OutputToolbar'

export interface WorkbenchBottomTab {
  id: string
  label: string
  icon?: LucideIcon
  /** 当前 tab 激活时显示在 tab 栏最右侧的工具条（例如 Output 的筛选/保存） */
  toolbar?: ReactNode
  content: ReactNode
}

const OUTPUT_TAB: WorkbenchBottomTab = {
  id: 'output',
  label: '输出',
  icon: Terminal,
  toolbar: <OutputToolbar />,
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
  const setBottomPanelHeight = useLayoutStore((s) => s.setBottomPanelHeight)
  const setBottomPanelTab = useLayoutStore((s) => s.setBottomPanelTab)
  const pageTabs = tabs.filter((tab) => tab.id !== 'output')
  const allTabs = [OUTPUT_TAB, ...pageTabs]
  const currentTab = allTabs.some((tab) => tab.id === panel.activeTab)
    ? panel.activeTab
    : 'output'
  const currentToolbar = allTabs.find((tab) => tab.id === currentTab)?.toolbar ?? null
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
        />
      )}
      <div
        data-workbench-bottom-panel={pageId}
        className={cn(
          'flex shrink-0 flex-col overflow-hidden rounded-md bg-card',
          !visible && 'hidden'
        )}
        style={visible ? { height: panel.height } : undefined}
      >
        <div className="flex h-8 shrink-0 items-center border-b border-border bg-card px-1">
          <div
            role="tablist"
            aria-label="底部面板"
            className="flex min-w-[6rem] flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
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
                    'flex h-7 shrink-0 items-center gap-1 whitespace-nowrap border-b-2 px-2 text-xs transition-colors',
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
          {currentToolbar && (
            <div
              data-output-toolbar
              className="ml-2 flex min-w-0 shrink items-center overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {currentToolbar}
            </div>
          )}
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
