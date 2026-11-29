import { useEffect, useState } from 'react'
import { Copy, Minus, PanelLeftClose, PanelLeftOpen, Square, X } from 'lucide-react'
import appIcon from '../../../assets/images/icon.png'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { useBackendStatus } from '@/hooks/useBackendStatus'
import { systemService } from '@/services/system.service'
import { useNotificationStore } from '@/stores/notification.store'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

/** 窗口控制按钮：统一尺寸，关闭按钮 hover 走系统红 */
const controlClass =
  'app-no-drag flex h-9 w-11 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground'

/**
 * 自绘标题栏（窗口为 frame: false）。
 * 左侧：侧边栏折叠 + 应用菜单；右侧：最小化 / 最大化 / 关闭。
 * 整条标题栏为拖拽区，交互控件需标记 app-no-drag。
 */
export function TitleBar({
  sidebarOpen,
  onToggleSidebar,
}: {
  sidebarOpen: boolean
  onToggleSidebar: () => void
}) {
  const [maximized, setMaximized] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [backendVersion, setBackendVersion] = useState<string | null>(null)
  const [restarting, setRestarting] = useState(false)
  const { status: backendRunning, restart } = useBackendStatus()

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

  const handleRestartBackend = async (): Promise<void> => {
    if (restarting) return
    setRestarting(true)
    // 点击后立即给出进行中反馈，完成后原地更新为成功/失败
    const notificationId = useNotificationStore.getState().push({
      type: 'progress',
      title: '正在重启后端',
      message: '正在停止旧进程并等待服务就绪…',
    })
    try {
      const result = await restart()
      if (!result.running) throw new Error('后端进程未启动')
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
        title: '后端已重启',
        message: `服务端口 ${result.port}`,
        autoClose: true,
        autoCloseDelay: 5000,
      })
    } catch (err) {
      setBackendVersion(null)
      useNotificationStore.getState().update(notificationId, {
        type: 'error',
        title: '后端重启失败',
        message: err instanceof Error ? err.message : String(err),
        autoClose: true,
        autoCloseDelay: 8000,
      })
    } finally {
      setRestarting(false)
    }
  }

  return (
    <header className="app-drag flex h-9 shrink-0 select-none items-center border-b border-border bg-background pl-2">
      <button
        onClick={onToggleSidebar}
        title={`${sidebarOpen ? '收起' : '展开'}侧边栏 (Ctrl+B)`}
        className="app-no-drag flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      >
        {sidebarOpen ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
      </button>

      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <button
            title="应用菜单"
            className="app-no-drag ml-1 flex h-7 items-center rounded-md px-2 text-xs text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus-visible:outline-none"
          >
            应用
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-52">
          <DropdownMenuItem
            className="text-xs"
            disabled={restarting}
            onSelect={() => void handleRestartBackend()}
          >
            {restarting ? '正在重启后端…' : '重启后端'}
            <span
              className={cn(
                'ml-auto rounded px-1.5 py-0.5 text-xs leading-none',
                backendRunning
                  ? 'bg-emerald-500/10 text-emerald-500'
                  : 'bg-muted text-muted-foreground'
              )}
            >
              {backendRunning ? (backendVersion ? `v${backendVersion}` : '运行中') : '未运行'}
            </span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="text-xs" onSelect={() => setAboutOpen(true)}>
            关于 OMNI Link
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <div className="ml-auto flex h-full">
        <button
          onClick={() => window.electron?.windowMinimize()}
          title="最小化"
          className={controlClass}
        >
          <Minus className="size-3.5" />
        </button>
        <button
          onClick={() => window.electron?.windowToggleMaximize()}
          title={maximized ? '还原' : '最大化'}
          className={controlClass}
        >
          {maximized ? <Copy className="size-3" /> : <Square className="size-3" />}
        </button>
        <button
          onClick={() => window.electron?.windowClose()}
          title="关闭"
          className={cn(controlClass, 'hover:bg-red-600 hover:text-white')}
        >
          <X className="size-3.5" />
        </button>
      </div>

      <Dialog open={aboutOpen} onOpenChange={setAboutOpen}>
        <DialogContent className="max-w-xs" onOpenAutoFocus={(e) => e.preventDefault()}>
          <DialogHeader className="items-center gap-1 py-4 text-center">
            <img src={appIcon} alt="OMNI Link" className="size-16 shrink-0" draggable={false} />
            <DialogTitle className="app-wordmark pt-2 text-xl">OMNI Link</DialogTitle>
            <DialogDescription className="text-xs">版本 v{__APP_VERSION__}</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    </header>
  )
}
