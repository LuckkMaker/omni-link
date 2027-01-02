import { useCallback } from 'react'
import { getPageSidebarSections, useLayoutStore } from '@/stores/layout.store'

/** 自定义左侧视图内容时使用：读取/切换某个分组在当前页面的展开状态 */
export function useWorkbenchSectionState(pageId: string, sectionId: string): {
  expanded: boolean
  toggle: () => void
} {
  const togglePageSidebarSection = useLayoutStore((s) => s.togglePageSidebarSection)
  const expanded = useLayoutStore((s) =>
    getPageSidebarSections(s, pageId).includes(sectionId)
  )
  const toggle = useCallback(
    () => togglePageSidebarSection(pageId, sectionId),
    [togglePageSidebarSection, pageId, sectionId]
  )
  return { expanded, toggle }
}
