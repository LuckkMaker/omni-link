import { lazy, Suspense, useEffect, useState, useCallback } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Download, SquareTerminal, Logs, Settings, SquareActivity, Wrench, ChevronDown, AlertOctagon, FileBarChart, Binary, FileCheck2, Bug } from 'lucide-react'
import appIcon from '../../assets/images/icon.png'
import { cn } from '@/lib/utils'
import {
  SidebarProvider,
  Sidebar,
  SidebarHeader,
  SidebarContent,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarMenuSub,
  SidebarMenuSubItem,
  SidebarMenuSubButton,
} from '@/components/ui/sidebar'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'
import { useBackendStatus } from '@/hooks/useBackendStatus'
import { useProbeWs } from '@/hooks/useProbeWs'
import { useRttSession } from '@/hooks/useRttSession'
import { useProbeStore } from '@/stores/probe.store'
import { useEspStore } from '@/stores/esp.store'
import { useDeviceSelection } from '@/stores/device.store'
import { resetApiClient } from '@/services/api'
import { isEspHiddenRoute } from '@/lib/device-routes'
import { useT } from '@/i18n'
import { DeviceSwitcher } from '@/components/layout/DeviceSwitcher'
import { StatusBar } from '@/components/layout/StatusBar'
import { TitleBar } from '@/components/layout/TitleBar'
import { AiSidebar } from '@/components/ai/AiSidebar'
import { AiConfirmationDialog } from '@/components/ai/AiConfirmationDialog'
import { NotificationContainer } from '@/components/NotificationContainer'
import { ResizeHandle } from '@/components/LogConsole'
import { GlobalLogArea } from '@/components/GlobalLogConsole'
import { useLayoutStore } from '@/stores/layout.store'
// 两个常驻页面只在首次进入时加载，加载后仍按原逻辑隐藏在 DOM 中保留状态
const CommanderPage = lazy(() => import('@/pages/commander'))
const ZonePage = lazy(() => import('@/pages/zone'))

/** 全局日志区最小高度（0 = 完全隐藏）与默认展开高度 */
const LOG_MIN_HEIGHT = 0

const toolsSubItems = [
  { to: '/tools/fault', label: 'Fault Analyzer', icon: AlertOctagon },
  { to: '/tools/map', label: 'Map Analyzer', icon: FileBarChart },
  { to: '/tools/number', label: 'Number Converter', icon: Binary },
  { to: '/tools/checksum', label: 'File Checksum', icon: FileCheck2 },
]

function PageLoading() {
  return (
    <div className="flex h-full min-h-0 w-full items-center justify-center text-xs text-muted-foreground">
      加载中...
    </div>
  )
}

export default function MainLayout() {
  const t = useT()
  const navItems = [
    { to: '/zone', label: 'Zone', icon: Bug },
    { to: '/flash', label: 'Flash', icon: Download },
    { to: '/commander', label: 'Commander', icon: SquareTerminal },
    { to: '/rtt', label: 'RTT Viewer', icon: Logs },
    { to: '/monitor', label: 'Monitor', icon: SquareActivity },
    { to: '/settings', label: t('nav.settings'), icon: Settings },
  ]

  const { status, port, epoch } = useBackendStatus()
  useProbeWs(port)
  useRttSession()  // 全局 RTT 会话管理（切换页面不停止）

  const { fetchProbes, fetchTargets, fetchJlinkDevices } = useProbeStore()
  const activeKind = useDeviceSelection((s) => s.activeKind)
  const espChannels = useEspStore((s) => s.channels)
  const espSelectedUid = useEspStore((s) => s.selectedUid)
  const espInfo = useEspStore((s) => s.info)
  const navigate = useNavigate()
  const location = useLocation()
  const isToolsActive = location.pathname.startsWith('/tools')
  const [toolsExpanded, setToolsExpanded] = useState(isToolsActive)

  // ── 侧边栏自动折叠：目标设备连接后折叠为窄图标栏，断开后自动展开 ──
  const probeConnected = useProbeStore(
    (s) => s.probes.find((p) => p.uid === s.selectedUid)?.state === 'connected'
  )
  const espConnected =
    activeKind === 'esp' &&
    Boolean(espChannels.some((c) => c.uid === espSelectedUid) && espInfo)
  const isConnected = activeKind === 'esp' ? espConnected : probeConnected
  const sidebarOpen = useLayoutStore((s) => s.sidebarOpen)
  const setSidebarOpen = useLayoutStore((s) => s.setSidebarOpen)
  const toggleSidebar = useLayoutStore((s) => s.toggleSidebar)
  const logOpen = useLayoutStore((s) => s.logOpen)
  const logHeight = useLayoutStore((s) => s.logHeight)
  const toggleLog = useLayoutStore((s) => s.toggleLog)
  const aiSidebarOpen = useLayoutStore((s) => s.aiSidebarOpen)
  const toggleAiSidebar = useLayoutStore((s) => s.toggleAiSidebar)
  // 展开/收起只由显式点击触发（去掉边缘 hover，避免操作页面时鼠标扫过侧栏边误展开）
  const effectiveSidebarOpen = sidebarOpen
  useEffect(() => {
    setSidebarOpen(!isConnected)
  }, [isConnected, setSidebarOpen])

  // B 方案：ESP 尚无功能页时先隔离 ARM-only 路由，避免把 ESP 选中态用于 ARM 操作。
  useEffect(() => {
    if (activeKind === 'esp' && isEspHiddenRoute(location.pathname)) {
      navigate('/zone', { replace: true })
    }
  }, [activeKind, location.pathname, navigate])

  // 快捷键：Ctrl+B 主侧栏、Ctrl+J 底部日志面板、Ctrl+Alt+B AI 侧栏
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.metaKey) return
      const key = e.key.toLowerCase()
      if (key === 'b' && !e.altKey && !e.shiftKey) {
        e.preventDefault()
        toggleSidebar()
        return
      }
      if (key === 'j' && !e.altKey && !e.shiftKey) {
        e.preventDefault()
        toggleLog()
        return
      }
      if (key === 'b' && e.altKey && !e.shiftKey) {
        e.preventDefault()
        toggleAiSidebar()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [toggleSidebar, toggleLog, toggleAiSidebar])

  // Commander keep-alive：首次进入 /commander 才挂载，之后切走仅隐藏（display:none），
  // 保留 xterm 实例与命令历史，切回时触发 resize 让 FitAddon 重算尺寸。
  const isOnCommander = location.pathname === '/commander'
  const [commanderMounted, setCommanderMounted] = useState(false)
  useEffect(() => {
    if (isOnCommander) setCommanderMounted(true)
  }, [isOnCommander])
  useEffect(() => {
    if (isOnCommander) {
      const timer = setTimeout(() => window.dispatchEvent(new Event('resize')), 50)
      return () => clearTimeout(timer)
    }
  }, [isOnCommander])

  // Zone keep-alive：首次进入 /zone 才挂载，之后切走仅隐藏（display:none），
  // 保留源码视图、面板展开/宽度、终端等全部内容与 UI 状态；切回时触发 resize 让布局重算。
  const isOnZone = location.pathname === '/zone'
  const [zoneMounted, setZoneMounted] = useState(false)
  useEffect(() => {
    if (isOnZone) setZoneMounted(true)
  }, [isOnZone])
  useEffect(() => {
    if (isOnZone) {
      const timer = setTimeout(() => window.dispatchEvent(new Event('resize')), 50)
      return () => clearTimeout(timer)
    }
  }, [isOnZone])

  // ── 全局日志区：拖拽/折叠状态在 layout store（双击恢复/隐藏，记录上次展开高度）──
  const logVisible = logOpen && logHeight > 0
  const handleLogResize = useCallback((deltaY: number) => {
    const state = useLayoutStore.getState()
    const base = state.logOpen ? state.logHeight : LOG_MIN_HEIGHT
    state.setLogHeight(base - deltaY, window.innerHeight)
  }, [])

  // 路由变化到 tools 时自动展开
  useEffect(() => {
    if (isToolsActive) {
      setToolsExpanded(true)
    }
  }, [isToolsActive])

  useEffect(() => {
    if (status) {
      resetApiClient()
      fetchProbes()
      fetchTargets()
      fetchJlinkDevices()
    }
  }, [status, epoch, fetchProbes, fetchTargets, fetchJlinkDevices])

  const visibleNavItems = activeKind === 'esp'
    ? navItems.filter((item) => !isEspHiddenRoute(item.to))
    : navItems
  const settingsStart = visibleNavItems.length - 1

  return (
    <div className="flex h-screen w-full flex-col">
      <TitleBar
        sidebarOpen={effectiveSidebarOpen}
        onToggleSidebar={toggleSidebar}
        panelOpen={logVisible}
        onTogglePanel={toggleLog}
        aiSidebarOpen={aiSidebarOpen}
        onToggleAiSidebar={toggleAiSidebar}
      />
      <div className="flex flex-1 min-h-0">
        <SidebarProvider open={effectiveSidebarOpen} onOpenChange={setSidebarOpen}>
          <Sidebar>
            <SidebarHeader>
              {effectiveSidebarOpen ? (
                <div className="mb-2 flex items-center gap-2 px-2 py-1">
                  <span className="h-5 w-[3px] shrink-0 rounded-sm bg-primary" aria-hidden="true" />
                  <img src={appIcon} alt="OMNI Link" className="size-6 shrink-0" />
                  <span className="app-wordmark truncate text-base">OMNI Link</span>
                </div>
              ) : (
                <div className="mb-2 flex justify-center py-1">
                  <img src={appIcon} alt="OMNI Link" className="size-7 shrink-0" />
                </div>
              )}
              <DeviceSwitcher collapsed={!effectiveSidebarOpen} />
            </SidebarHeader>

            <SidebarContent>
              <SidebarGroup>
                <SidebarMenu>
                  {visibleNavItems.slice(0, settingsStart).map((item) => (
                    <SidebarMenuItem key={item.to}>
                      <SidebarMenuButton
                        asChild
                        isActive={location.pathname === item.to}
                        tooltip={item.label}
                      >
                        <NavLink to={item.to}>
                          <item.icon className="size-[18px]" />
                          <span>{item.label}</span>
                        </NavLink>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}

                  {/* 工具 — 可展开的二级菜单 */}
                  <SidebarMenuItem>
                    {!effectiveSidebarOpen ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <SidebarMenuButton isActive={isToolsActive} collapseIconOnly={false}>
                            <span className="relative flex items-center justify-center">
                              <Wrench className="size-5 shrink-0" />
                              <ChevronDown className="absolute -right-1.5 -bottom-1.5 size-3 rounded-sm bg-background text-muted-foreground shadow-sm" />
                            </span>
                          </SidebarMenuButton>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent side="right" align="start" className="w-48">
                          {toolsSubItems.map((item) => (
                            <DropdownMenuItem key={item.to} asChild>
                              <NavLink to={item.to}>
                                <item.icon className="size-3.5" />
                                <span>{item.label}</span>
                              </NavLink>
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : (
                      <>
                        <SidebarMenuButton
                          onClick={() => setToolsExpanded(!toolsExpanded)}
                          isActive={isToolsActive}
                        >
                          <Wrench className="size-[18px]" />
                          <span className="flex-1 text-left">{t('nav.tools')}</span>
                          <ChevronDown
                            className={cn('size-4 transition-transform', toolsExpanded && 'rotate-180')}
                          />
                        </SidebarMenuButton>
                        {toolsExpanded && (
                          <SidebarMenuSub>
                            {toolsSubItems.map((item) => (
                              <SidebarMenuSubItem key={item.to}>
                                <SidebarMenuSubButton asChild isActive={location.pathname === item.to}>
                                  <NavLink to={item.to}>
                                    <item.icon className="size-3.5" />
                                    <span>{item.label}</span>
                                  </NavLink>
                                </SidebarMenuSubButton>
                              </SidebarMenuSubItem>
                            ))}
                          </SidebarMenuSub>
                        )}
                      </>
                    )}
                  </SidebarMenuItem>

                  {visibleNavItems.slice(settingsStart).map((item) => (
                    <SidebarMenuItem key={item.to}>
                      <SidebarMenuButton
                        asChild
                        isActive={location.pathname === item.to}
                        tooltip={item.label}
                      >
                        <NavLink to={item.to}>
                          <item.icon className="size-[18px]" />
                          <span>{item.label}</span>
                        </NavLink>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroup>
            </SidebarContent>
          </Sidebar>
        </SidebarProvider>
        <main className="relative flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          {/* 页面内容区（滚动） */}
          <div className="relative flex-1 min-h-0 overflow-auto">
            {/* 非 Commander / Zone 页面：正常路由渲染 */}
            {!isOnCommander && !isOnZone && (
              <Suspense fallback={<PageLoading />}>
                <Outlet />
              </Suspense>
            )}
            {/* Commander 页面：keep-alive 常驻，切走仅隐藏 */}
            {commanderMounted && (
              <div className={cn('absolute inset-0', isOnCommander ? 'block' : 'hidden')}>
                <Suspense fallback={<PageLoading />}>
                  <CommanderPage />
                </Suspense>
              </div>
            )}
            {/* Zone 页面：keep-alive 常驻，切走仅隐藏（保留内容与 UI 状态） */}
            {zoneMounted && (
              <div className={cn('absolute inset-0', isOnZone ? 'block' : 'hidden')}>
                <Suspense fallback={<PageLoading />}>
                  <ZonePage />
                </Suspense>
              </div>
            )}
          </div>

          {/* 可拖拽分隔（双击完全隐藏/恢复） */}
          <ResizeHandle
            onResize={handleLogResize}
            onToggle={toggleLog}
            expanded={logVisible}
          />

          {/* 底部：全局日志区（高度为 0 时完全隐藏，避免残留 border） */}
          <div
            className={logVisible ? 'shrink-0 border-t border-border' : 'hidden'}
            style={logVisible ? { height: logHeight } : undefined}
          >
            <GlobalLogArea />
          </div>
        </main>
        <AiSidebar />
      </div>

      <StatusBar />
      <NotificationContainer />
      <AiConfirmationDialog />
    </div>
  )
}
