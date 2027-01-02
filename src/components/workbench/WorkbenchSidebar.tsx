import { useEffect, useState, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { ResizeHandle } from '@/components/LogConsole'
import {
  clampPageSidebarWidth,
  getPageSidebarSections,
  getPageSidebarWidth,
  useLayoutStore,
} from '@/stores/layout.store'
import { WorkbenchSection } from './WorkbenchSection'

export interface WorkbenchSidebarSection {
  id: string
  title: string
  icon?: LucideIcon
  content: React.ReactNode
}

/**
 * 页面左侧视图栏：默认展开，宽度按页面保存，右侧可拖拽/双击折叠。
 * 外层 WorkbenchPage 负责 pageSidebarOpen 开关；关闭时不渲染本组件（避免多余拖拽条）。
 */
export function WorkbenchSidebar({
  pageId,
  sections = [],
  content,
}: {
  pageId: string
  sections?: WorkbenchSidebarSection[]
  content?: ReactNode
}) {
  const storedWidth = useLayoutStore((s) => getPageSidebarWidth(s, pageId))
  const setPageSidebarWidth = useLayoutStore((s) => s.setPageSidebarWidth)
  const togglePageSidebar = useLayoutStore((s) => s.togglePageSidebar)
  const expandedSections = useLayoutStore((s) => getPageSidebarSections(s, pageId))
  const togglePageSidebarSection = useLayoutStore((s) => s.togglePageSidebarSection)
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window === 'undefined' ? 1280 : window.innerWidth
  )

  useEffect(() => {
    const handleResize = (): void => setViewportWidth(window.innerWidth)
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  const width = clampPageSidebarWidth(storedWidth, viewportWidth)
  const handleResize = (delta: number): void => {
    const state = useLayoutStore.getState()
    const current = getPageSidebarWidth(state, pageId, window.innerWidth)
    setPageSidebarWidth(pageId, current + delta, window.innerWidth)
  }

  return (
    <>
      <aside
        aria-label="页面视图栏"
        className="flex h-full min-h-0 shrink-0 flex-col overflow-hidden border-r border-border bg-card"
        style={{ width }}
      >
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {content ??
            sections.map((section) => (
              <WorkbenchSection
                key={section.id}
                id={section.id}
                title={section.title}
                icon={section.icon}
                expanded={expandedSections.includes(section.id)}
                onToggle={() => togglePageSidebarSection(pageId, section.id)}
              >
                {section.content}
              </WorkbenchSection>
            ))}
        </div>
      </aside>
      <ResizeHandle
        direction="horizontal"
        onResize={handleResize}
        onToggle={togglePageSidebar}
        expanded
      />
    </>
  )
}
