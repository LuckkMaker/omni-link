import type { ReactNode } from 'react'
import { useLayoutStore } from '@/stores/layout.store'
import {
  WorkbenchBottomPanel,
  type WorkbenchBottomTab,
} from './WorkbenchBottomPanel'
import {
  WorkbenchSidebar,
  type WorkbenchSidebarSection,
} from './WorkbenchSidebar'

export interface WorkbenchPageProps {
  pageId: string
  active?: boolean
  sidebar?: { sections?: WorkbenchSidebarSection[]; content?: ReactNode }
  bottomTabs?: WorkbenchBottomTab[]
  children: ReactNode
}

/**
 * 页面工作区框架：
 * [页面左侧视图栏 + ResizeHandle] + [主内容列（页面主体 + 底部多 tab 面板）]
 * 只管理展示壳与布局状态；页面业务组件、props、局部状态仍在 children 所属页面内。
 */
export function WorkbenchPage({
  pageId,
  active = true,
  sidebar,
  bottomTabs,
  children,
}: WorkbenchPageProps) {
  const pageSidebarOpen = useLayoutStore((s) => s.pageSidebarOpen)
  const hasSidebar = Boolean(
    sidebar && ((sidebar.sections?.length ?? 0) > 0 || sidebar.content)
  )

  return (
    <div className="flex h-full min-h-0 min-w-0">
      {hasSidebar && sidebar && pageSidebarOpen && (
        <WorkbenchSidebar
          pageId={pageId}
          sections={sidebar.sections}
          content={sidebar.content}
        />
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="relative min-h-0 flex-1 overflow-auto rounded-md bg-card">{children}</div>
        <WorkbenchBottomPanel pageId={pageId} tabs={bottomTabs} active={active} />
      </div>
    </div>
  )
}
