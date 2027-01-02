import { useEffect, useState } from 'react'
import { Copy, Minus, Square, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { useBackendStatus } from '@/hooks/useBackendStatus'
import { useT } from '@/i18n'
import { systemService } from '@/services/system.service'
import { useNotificationStore } from '@/stores/notification.store'
import { AboutDialog } from './AboutDialog'

/** 窗口控制按钮：统一尺寸，关闭按钮 hover 走系统红 */
const controlClass =
  'app-no-drag flex h-9 w-11 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground'

/** 标题栏面板状态图标：展开时填充窄条区域，收起时保持空心描边（沿用 lucide 的 24x24 线条规格） */
function PanelStateIcon({
  side,
  expanded,
}: {
  side: 'left' | 'bottom' | 'right'
  expanded: boolean
}) {
  const divider = side === 'left' ? 'M9 3v18' : side === 'bottom' ? 'M3 15h18' : 'M15 3v18'
  const fillPath =
    side === 'left'
      ? 'M9 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4V3Z'
      : side === 'bottom'
        ? 'M3 15h18v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4Z'
        : 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4V3Z'
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-4"
      aria-hidden="true"
    >
      {expanded && <path d={fillPath} fill="currentColor" stroke="none" />}
      <rect width="18" height="18" x="3" y="3" rx="2" />
      <path d={divider} />
    </svg>
  )
}

/**
 * 自绘标题栏（窗口为 frame: false）。
 * 左侧：导航栏开关 + 应用菜单；右侧：页面视图栏 / 底部面板 / AI 侧栏 + 窗口控制。
 * 整条标题栏为拖拽区，交互控件需标记 app-no-drag。
 */
export function TitleBar({
  navSidebarOpen,
  onToggleNavSidebar,
  pageSidebarOpen,
  onTogglePageSidebar,
  pageSidebarAvailable,
  panelOpen,
  onTogglePanel,
  aiSidebarOpen,
  onToggleAiSidebar,
}: {
  navSidebarOpen: boolean
  onToggleNavSidebar: () => void
  pageSidebarOpen: boolean
  onTogglePageSidebar: () => void
  pageSidebarAvailable: boolean
  panelOpen: boolean
  onTogglePanel: () => void
  aiSidebarOpen: boolean
  onToggleAiSidebar: () => void
}) {
  const [maximized, setMaximized] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [backendVersion, setBackendVersion] = useState<string | null>(null)
  const [restarting, setRestarting] = useState(false)
  const { status: backendRunning, restart } = useBackendStatus()
  const t = useT()

  useEffect(() => {
    window.electron?.windowIsMaximized?.().then(setMaximized)
    return window.electron?.onWindowMaximizedChange?.(setMaximized)
  }, [])

  // 每次打开应用菜单时刷新后端版本；后端未运行则显示占位
  useEffect(() => {
    if (!menuOpen) return
    let cancelled = false
    systemService
      .getInfo()
      .then((info) => {
        if (!cancelled) setBackendVersion(info.backend_version)
      })
      .catch(() => {
        if (!cancelled) setBackendVersion(null)
      })
    return () => {
      cancelled = true
    }
  }, [menuOpen])

  const handleLaunchCli = async (): Promise<void> => {
    let result: { ok: boolean; error?: string } | undefined
    try {
      result = await window.electron?.launchCli?.()
    } catch (err) {
      result = { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
    if (!result) {
      result = { ok: false, error: t('titlebar.cliUnsupported') }
    }
    if (result.ok) return
    const message =
      result.error === 'cli-not-installed'
        ? t('titlebar.cliNotInstalled')
        : result.error === 'unsupported-platform'
          ? t('titlebar.cliUnsupported')
          : (result.error ?? '')
    useNotificationStore.getState().push({
      source: 'system',
      type: 'error',
      title: t('titlebar.launchCliFailed'),
      message,
      autoClose: true,
      autoCloseDelay: 6000,
    })
  }

  const handleRestartBackend = async (): Promise<void> => {
    if (restarting) return
    setRestarting(true)
    // 点击后立即给出进行中反馈，完成后原地更新为成功/失败
    const notificationId = useNotificationStore.getState().push({
      source: 'system',
      type: 'progress',
      title: t('titlebar.restartNotifyTitle'),
      message: t('titlebar.restartNotifyMessage'),
    })
    try {
      const result = await restart()
      if (!result.running) throw new Error(t('titlebar.backendNotRunning'))
      // 版本查询失败不应判定重启失败，后端此时已通过健康检查
      setBackendVersion(null)
      try {
        const info = await systemService.getInfo()
        setBackendVersion(info.backend_version)
      } catch {
        // 忽略版本查询失败
      }
      useNotificationStore.getState().update(notificationId, {
        type: 'success',
        title: t('titlebar.restarted'),
        message: t('titlebar.servicePort', { port: result.port ?? '' }),
        autoClose: true,
        autoCloseDelay: 5000,
      })
    } catch (err) {
      setBackendVersion(null)
      useNotificationStore.getState().update(notificationId, {
        type: 'error',
        title: t('titlebar.restartFailed'),
        message: err instanceof Error ? err.message : String(err),
        autoClose: true,
        autoCloseDelay: 8000,
      })
    } finally {
      setRestarting(false)
    }
  }

  return (
    <header className="app-drag flex h-9 shrink-0 select-none items-center bg-gutter pl-2">
      <button
        type="button"
        onClick={onToggleNavSidebar}
        title={t(navSidebarOpen ? 'titlebar.collapseSidebar' : 'titlebar.expandSidebar')}
        aria-label={t(navSidebarOpen ? 'titlebar.collapseSidebar' : 'titlebar.expandSidebar')}
        aria-pressed={navSidebarOpen}
        className={cn(
          'app-no-drag flex size-7 items-center justify-center rounded-md transition-colors',
          navSidebarOpen
            ? 'bg-background text-foreground dark:bg-accent'
            : 'text-muted-foreground hover:bg-background/70 hover:text-foreground dark:hover:bg-accent'
        )}
      >
        <PanelStateIcon side="left" expanded={navSidebarOpen} />
      </button>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <button
            title={t('titlebar.appMenu')}
            className="app-no-drag ml-1 flex h-7 items-center rounded-md px-2 text-xs text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus-visible:outline-none"
          >
            {t('titlebar.app')}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-52">
          <DropdownMenuItem
            className="text-xs"
            disabled={restarting}
            onSelect={() => void handleRestartBackend()}
          >
            {restarting ? t('titlebar.restarting') : t('titlebar.restartBackend')}
            <span
              className={cn(
                'ml-auto rounded px-1.5 py-0.5 text-xs leading-none',
                backendRunning
                  ? 'bg-emerald-500/10 text-emerald-500'
                  : 'bg-muted text-muted-foreground'
              )}
            >
              {backendRunning ? (backendVersion ? `v${backendVersion}` : t('titlebar.running')) : t('titlebar.stopped')}
            </span>
          </DropdownMenuItem>
          <DropdownMenuItem className="text-xs" onSelect={() => void handleLaunchCli()}>
            {t('titlebar.launchCli')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="text-xs" onSelect={() => setAboutOpen(true)}>
            {t('titlebar.about')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <div className="ml-auto flex h-full">
        <div className="flex items-center gap-0.5 pr-1">
          <button
            type="button"
            onClick={onTogglePageSidebar}
            disabled={!pageSidebarAvailable}
            title={
              pageSidebarAvailable
                ? t(pageSidebarOpen ? 'titlebar.collapsePageSidebar' : 'titlebar.expandPageSidebar')
                : t('titlebar.pageSidebarUnavailable')
            }
            aria-label={
              pageSidebarAvailable
                ? t(pageSidebarOpen ? 'titlebar.collapsePageSidebar' : 'titlebar.expandPageSidebar')
                : t('titlebar.pageSidebarUnavailable')
            }
            aria-pressed={pageSidebarOpen}
            className={cn(
              'app-no-drag flex size-7 items-center justify-center rounded-md transition-colors',
              !pageSidebarAvailable
                ? 'cursor-not-allowed text-muted-foreground opacity-40'
                : pageSidebarOpen
                  ? 'bg-background text-foreground dark:bg-accent'
                  : 'text-muted-foreground hover:bg-background/70 hover:text-foreground dark:hover:bg-accent'
            )}
          >
            <PanelStateIcon side="left" expanded={pageSidebarOpen && pageSidebarAvailable} />
          </button>
          <button
            type="button"
            onClick={onTogglePanel}
            title={t('titlebar.togglePanel')}
            aria-label={t('titlebar.togglePanel')}
            aria-pressed={panelOpen}
            className={cn(
              'app-no-drag flex size-7 items-center justify-center rounded-md transition-colors',
              panelOpen
                ? 'bg-background text-foreground dark:bg-accent'
                : 'text-muted-foreground hover:bg-background/70 hover:text-foreground dark:hover:bg-accent'
            )}
          >
            <PanelStateIcon side="bottom" expanded={panelOpen} />
          </button>
          <button
            type="button"
            onClick={onToggleAiSidebar}
            title={t(aiSidebarOpen ? 'titlebar.collapseAiSidebar' : 'titlebar.expandAiSidebar')}
            aria-label={t(aiSidebarOpen ? 'titlebar.collapseAiSidebar' : 'titlebar.expandAiSidebar')}
            aria-pressed={aiSidebarOpen}
            className={cn(
              'app-no-drag flex size-7 items-center justify-center rounded-md transition-colors',
              aiSidebarOpen
                ? 'bg-background text-foreground dark:bg-accent'
                : 'text-muted-foreground hover:bg-background/70 hover:text-foreground dark:hover:bg-accent'
            )}
          >
            <PanelStateIcon side="right" expanded={aiSidebarOpen} />
          </button>
        </div>
        <div className="my-2 w-px shrink-0 bg-border" aria-hidden="true" />
        <button
          onClick={() => window.electron?.windowMinimize()}
          title={t('titlebar.minimize')}
          className={controlClass}
        >
          <Minus className="size-3.5" />
        </button>
        <button
          onClick={() => window.electron?.windowToggleMaximize()}
          title={maximized ? t('titlebar.restore') : t('titlebar.maximize')}
          className={controlClass}
        >
          {maximized ? <Copy className="size-3" /> : <Square className="size-3" />}
        </button>
        <button
          onClick={() => window.electron?.windowClose()}
          title={t('titlebar.close')}
          className={cn(controlClass, 'hover:bg-red-600 hover:text-white')}
        >
          <X className="size-3.5" />
        </button>
      </div>

      <AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} />
    </header>
  )
}
