import { useEffect, useState } from 'react'
import { Copy, Minus, PanelLeftClose, PanelLeftOpen, Square, X } from 'lucide-react'
import appIcon from '../../../assets/images/icon.png'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'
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

  useEffect(() => {
    window.electron?.windowIsMaximized?.().then(setMaximized)
    return window.electron?.onWindowMaximizedChange?.(setMaximized)
  }, [])

  return (
    <header className="app-drag flex h-9 shrink-0 select-none items-center border-b border-border bg-background pl-2">
      <button
        onClick={onToggleSidebar}
        title={`${sidebarOpen ? '收起' : '展开'}侧边栏 (Ctrl+B)`}
        className="app-no-drag flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      >
        {sidebarOpen ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
      </button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            title="应用菜单"
            className="app-no-drag ml-1 flex h-7 items-center rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            应用
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-40">
          <DropdownMenuItem onSelect={() => setAboutOpen(true)}>关于 OMNI Link</DropdownMenuItem>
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
        <DialogContent className="max-w-xs">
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
