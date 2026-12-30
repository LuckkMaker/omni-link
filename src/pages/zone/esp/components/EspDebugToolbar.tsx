import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  BugOff,
  BugPlay,
  ChevronDown,
  CircleSlash,
  FolderOpen,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
import { formatHex } from '@/pages/flash/utils/sectors'
import type { EspDebugRunState } from '@/services/espDebug.service'
import { useZoneStore } from '../store'

/** 与 ARM Zone Toolbar 相同的拆分按钮。 */
function SplitButton({
  main,
  onClick,
  disabled,
  children,
  className,
  title,
}: {
  main: React.ReactNode
  onClick?: () => void
  disabled?: boolean
  children: React.ReactNode
  className?: string
  title?: string
}) {
  return (
    <div className={cn('flex items-stretch', className)}>
      <Button
        variant="ghost"
        size="sm"
        onClick={onClick}
        disabled={disabled}
        title={title}
        className="h-[30px] gap-1.5 rounded-r-none text-[13px]"
      >
        {main}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled}
            className="h-[30px] w-6 shrink-0 rounded-l-none px-0"
          >
            <ChevronDown className="size-3 opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" onCloseAutoFocus={(e) => e.preventDefault()}>
          {children}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

function runStateText(state: EspDebugRunState): string {
  switch (state) {
    case 'halted':
      return '已暂停'
    case 'running':
      return '运行中'
    case 'disconnected':
      return '未开始'
    default:
      return '未知'
  }
}

function runStateClass(state: EspDebugRunState): string {
  switch (state) {
    case 'halted':
      return 'text-amber-600'
    case 'running':
      return 'text-green-600'
    default:
      return 'text-muted-foreground'
  }
}

export function EspDebugToolbar({
  uid,
  connectedUid,
  canDebug,
  targetReady,
}: {
  uid: string | null
  connectedUid: string | null
  canDebug: boolean
  targetReady: boolean
}) {
  const state = useZoneStore((s) => s.state)
  const pc = useZoneStore((s) => s.pc)
  const busy = useZoneStore((s) => s.busy)
  const elfPath = useZoneStore((s) => s.elfPath)
  const breakpoints = useZoneStore((s) => s.breakpoints)
  const sessionStatus = useZoneStore((s) => s.sessionStatus)
  const startSession = useZoneStore((s) => s.startSession)
  const stopSession = useZoneStore((s) => s.stopSession)
  const halt = useZoneStore((s) => s.halt)
  const run = useZoneStore((s) => s.continue)
  const resetTarget = useZoneStore((s) => s.reset)
  const stepInto = useZoneStore((s) => s.step)
  const refreshStatus = useZoneStore((s) => s.refreshStatus)
  const clearBreakpoints = useZoneStore((s) => s.clearBreakpoints)

  const sessionActive = sessionStatus === 'active'
  const sessionConnecting = sessionStatus === 'connecting'
  const startStopDisabled =
    !canDebug || !connectedUid || !targetReady || busy || sessionConnecting
  const controlsDisabled =
    !canDebug || !targetReady || !sessionActive || busy || !uid

  // 与 ARM Toolbar 相同的紧凑模式：内容溢出时隐藏按钮文字（仅图标 + tooltip）。
  const containerRef = useRef<HTMLDivElement>(null)
  const [compact, setCompact] = useState(false)
  const fullWidthRef = useRef(0)
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      if (compact) {
        if (el.clientWidth >= fullWidthRef.current + 48) setCompact(false)
      } else {
        fullWidthRef.current = el.scrollWidth
        if (el.scrollWidth > el.clientWidth + 1) setCompact(true)
      }
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [compact])

  const handleStartStop = useCallback(() => {
    if (startStopDisabled || !connectedUid) return
    if (sessionActive) {
      if (uid) void stopSession(uid)
      return
    }
    void startSession(connectedUid, 'attach_running', '')
  }, [startStopDisabled, connectedUid, sessionActive, uid, stopSession, startSession])

  const handlePickElf = useCallback(async () => {
    if (!canDebug || !connectedUid || !targetReady || busy) return
    const path = await window.electron?.openFileDialog?.({
      extensions: ['elf'],
      title: '选择 ESP ELF 文件',
      pathKey: 'elf',
    })
    if (!path) return
    await useZoneStore.getState().loadElf(connectedUid, path)
  }, [canDebug, connectedUid, targetReady, busy])

  return (
    <div
      ref={containerRef}
      className={cn(
        'flex shrink-0 items-center gap-1 border-b border-border bg-card px-3 py-1.5',
        compact && 'toolbar-compact'
      )}
    >
      {/* Start / Stop Session */}
      <Button
        variant="ghost"
        size="sm"
        disabled={startStopDisabled}
        onClick={handleStartStop}
        className="h-[30px] gap-1.5 text-[13px]"
        title={sessionActive ? 'Stop ESP debug session' : 'Start ESP debug session'}
      >
        {sessionConnecting ? (
          <RefreshCw className="size-4 animate-spin" />
        ) : sessionActive ? (
          <BugPlay className="size-4 text-green-600" />
        ) : (
          <BugOff className="size-4 text-muted-foreground" />
        )}
        <span data-toolbar-label>{sessionActive ? 'Stop Session' : 'Start Session'}</span>
      </Button>

      <Separator orientation="vertical" className="mx-1 h-5" />

      {/* Reset：与 ARM 相同的拆分按钮；ESP 只支持 halt/run 两种模式 */}
      <SplitButton
        main={
          <>
            <RotateCcw className="size-4" />
            <span data-toolbar-label>Reset</span>
          </>
        }
        disabled={controlsDisabled}
        onClick={() => uid && void resetTarget(uid, 'halt')}
        title="Reset the CPU"
      >
        <DropdownMenuItem onClick={() => uid && void resetTarget(uid, 'halt')}>
          <RotateCcw className="mr-1.5 size-3.5" />
          Reset &amp; Halt
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => uid && void resetTarget(uid, 'run')}>
          <RotateCcw className="mr-1.5 size-3.5" />
          Reset &amp; Run
        </DropdownMenuItem>
      </SplitButton>

      {/* Run：Start code execution；仅目标暂停时可用 */}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => uid && void run(uid)}
        disabled={controlsDisabled || state !== 'halted'}
        className="h-[30px] gap-1.5 text-[13px]"
        title={state !== 'halted' ? '目标未暂停，无法启动执行' : 'Start code execution'}
      >
        <Play className="size-4 text-green-600" />
        <span data-toolbar-label>Run</span>
      </Button>

      {/* Stop/Halt：Stop code execution；仅目标运行时可用 */}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => uid && void halt(uid)}
        disabled={controlsDisabled || state !== 'running'}
        className="h-[30px] gap-1.5 text-[13px]"
        title={state !== 'running' ? '目标未在运行，无需停止' : 'Stop code execution'}
      >
        <Square className="size-4 text-red-600" />
        <span data-toolbar-label>Stop</span>
      </Button>

      <Separator orientation="vertical" className="mx-1 h-5" />

      {/* Step Into：ESP 仅支持指令级 into */}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => uid && void stepInto(uid, 'into')}
        disabled={controlsDisabled || state !== 'halted'}
        className="h-[30px] gap-1.5 text-[13px]"
        title={state !== 'halted' ? '请先暂停目标' : 'Step one instruction'}
      >
        <ArrowDown className="size-4" />
        <span data-toolbar-label>Step Into</span>
      </Button>

      <Separator orientation="vertical" className="mx-1 h-5" />

      {/* Kill All Breakpoints */}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => uid && void clearBreakpoints(uid)}
        disabled={controlsDisabled || breakpoints.length === 0}
        className="h-[30px] gap-1.5 text-[13px]"
        title="Kill all breakpoints in current target"
      >
        <CircleSlash className="size-4" />
        <span data-toolbar-label>Kill All Breakpoints</span>
      </Button>

      <Separator orientation="vertical" className="mx-1 h-5" />

      {/* Refresh：ESP 的手动状态刷新（用于 409/503 后重试） */}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => uid && void refreshStatus(uid)}
        disabled={controlsDisabled}
        className="h-[30px] gap-1.5 text-[13px]"
        title="Refresh target status"
      >
        <RefreshCw className="size-4" />
        <span data-toolbar-label>Refresh</span>
      </Button>

      <Separator orientation="vertical" className="mx-1 h-5" />

      {/* ESP ELF 选择（ARM 由会话配置弹窗完成） */}
      <Button
        variant="ghost"
        size="sm"
        disabled={!canDebug || !connectedUid || !targetReady || busy || sessionConnecting}
        onClick={() => void handlePickElf()}
        className="h-[30px] max-w-48 gap-1.5 text-[13px]"
        title={elfPath ?? 'Load ELF'}
      >
        <FolderOpen className="size-4 shrink-0" />
        <span className="truncate" data-toolbar-label>
          {elfPath ? elfPath.split(/[\\/]/).pop() || elfPath : 'Load ELF'}
        </span>
      </Button>

      {sessionActive ? (
        <div className="ml-auto flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
          <span className={cn('inline-flex items-center gap-1', runStateClass(state))}>
            <span className="size-1.5 rounded-full bg-current" />
            {runStateText(state)}
          </span>
          <span className="font-mono">PC {pc == null ? '—' : formatHex(pc)}</span>
        </div>
      ) : (
        <div className="ml-auto" />
      )}
    </div>
  )
}
