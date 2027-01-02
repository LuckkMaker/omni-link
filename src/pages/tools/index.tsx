import { Outlet, useLocation } from 'react-router-dom'
import { WorkbenchPage } from '@/components/workbench/WorkbenchPage'

export default function ToolsLayout() {
  const location = useLocation()
  return (
    <WorkbenchPage pageId={`tools:${location.pathname}`}>
      <Outlet />
    </WorkbenchPage>
  )
}
