import { useEffect, useState, useCallback, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { FileCode2, FunctionSquare, MemoryStick, SquareTerminal, Eye, ListTree, ListChecks } from 'lucide-react'
import { EspDebugToolbar } from './components/EspDebugToolbar'
import { SourceFilesPanel } from './components/SourceFilesPanel'
import { FunctionsPanel } from './components/FunctionsPanel'
import { MemoryUsagePanel } from './components/MemoryUsagePanel'
import { SourceView } from './components/SourceViewLazy'
import { InspectorDock, MemoryPanel } from './components/InspectorDock'
import { ConsoleDock } from './components/ConsoleDock'
import { WatchPanel } from './components/WatchPanel'
import { CallStackPanel } from './components/CallStackPanel'
import { BreakPointsPanel } from './components/BreakPointsPanel'
import { ResizeHandle } from '@/components/LogConsole'
import { WorkbenchPage } from '@/components/workbench/WorkbenchPage'
import { useZoneStore } from './store'
import * as zoneService from '@/services/espZone.service'
import { wsClient } from '@/services/ws'
import { useNotificationStore } from '@/stores/notification.store'
import { cn } from '@/lib/utils'
import { useEspStore } from '@/stores/esp.store'
import { useLayoutStore } from '@/stores/layout.store'

// ── 尺寸常量 ──────────────────────────────
const SOURCE_PANEL_DEFAULT = 300
const SOURCE_PANEL_MAX_RATIO = 0.3

const DOCK_DEFAULT_WIDTH = 440
const DOCK_MAX_RATIO = 0.5

function ratioOf(max: number): number {
  return Math.floor((window.innerWidth ?? 1280) * max)
}

type LeftTab = 'source' | 'functions' | 'memory'

/** 左侧纵向 tab 按钮（垂直列表：图标 + 完整标签横向排列） */
function RailTab({
  active,
  onClick,
  icon: Icon,
  label,
  title,
}: {
  active: boolean
  onClick: () => void
  icon: React.ElementType
  label: string
  title?: string
}) {
  return (
    <button
      onClick={onClick}
      title={title ?? label}
      className={cn(
        'flex w-full items-center gap-2 border-l-2 px-3 py-1.5 text-left text-xs transition-colors',
        active
          ? 'border-primary bg-primary/10 font-medium text-primary'
          : 'border-transparent text-muted-foreground hover:bg-muted/40 hover:text-foreground'
      )}
    >
      <Icon className="size-3.5 shrink-0" />
      <span className="truncate">{label}</span>
    </button>
  )
}

/**
 * Zone 调试工作台主页（SEGGER Ozone 式布局）
 * 顶部工具栏 + 左侧纵向tab(源码文件/函数/内存占用) + 主源码视图 + 右侧(反汇编/纵向tab检查器) + 底部(控制台/调用栈/调用图/观察)
 */
export default function EspZonePage({ active = true }: { active?: boolean }) {
  const location = useLocation()
  const onZone = location.pathname === '/zone'
  const selectedEspUid = useEspStore((s) => s.selectedUid)
  const espChannels = useEspStore((s) => s.channels)
  const espInfo = useEspStore((s) => s.info)
  const espChannel = espChannels.find((c) => c.uid === selectedEspUid) ?? null
  const jtag = espChannel?.transports?.find((t) => t.kind === 'usb-jtag')
  const jtagAvailable =
    jtag?.available === true && (jtag.capabilities ?? []).includes('debug.status')
  const connectedUid = selectedEspUid && espInfo ? selectedEspUid : null
  const isConnected = Boolean(connectedUid && jtagAvailable)
  // 会话启动后，检查器/反汇编/断点必须始终绑定会话的 uid，而不是只依赖当前设备选择器。
  const sessionUid = useZoneStore((s) => s.sessionUid)
  const sessionStatus = useZoneStore((s) => s.sessionStatus)
  const uid = sessionUid ?? connectedUid
  const panelsConnected = isConnected && sessionStatus === 'active'

  // 左侧 dock 宽度（0 = 隐藏）
  const [sourceWidth, setSourceWidth] = useState(SOURCE_PANEL_DEFAULT)
  // 右侧 dock 宽度（0 = 隐藏）
  const [dockWidth, setDockWidth] = useState(DOCK_DEFAULT_WIDTH)

  // 左侧手风琴：可同时展开多个 section，折叠的固定在底部（Source Files 默认展开）
  const [expandedLeft, setExpandedLeft] = useState<LeftTab[]>(['source'])
  const setBottomPanelTab = useLayoutStore((s) => s.setBottomPanelTab)

  const toggleLeft = useCallback((id: LeftTab) => {
    setExpandedLeft((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }, [])

  // 连接断开时重置调试状态，避免残留
  const refreshStatus = useZoneStore((s) => s.refreshStatus)
  useEffect(() => {
    if (isConnected && uid && sessionStatus === 'active') {
      void refreshStatus(uid)
    } else if (!isConnected) {
      // ESP 显式断开：停止运行时调试会话并重置本地状态（不触碰 ARM 探针）。
      const current = useZoneStore.getState()
      if (current.sessionUid && current.sessionStatus !== 'idle') {
        void current.stopSession(current.sessionUid)
      } else if (current.sessionStatus !== 'idle' || current.sessionUid) {
        current.endSessionLocal()
      }
    }
  }, [isConnected, uid, sessionStatus, refreshStatus])

  // 跟踪 PC 所在函数：暂停时把 PC 解析为函数名，供 Step Out 按钮禁用判断（非函数行禁用）
  const setCurrentFunction = useZoneStore((s) => s.setCurrentFunction)
  const zoneState = useZoneStore((s) => s.state)
  const pc = useZoneStore((s) => s.pc)
  useEffect(() => {
    if (!uid || zoneState !== 'halted' || pc == null) {
      setCurrentFunction(null)
      return
    }
    let cancelled = false
    zoneService
      .zoneSourceLine(uid, pc)
      .then((line) => {
        if (!cancelled) setCurrentFunction(line?.function ?? null)
      })
      .catch(() => {
        if (!cancelled) setCurrentFunction(null)
      })
    return () => {
      cancelled = true
    }
  }, [uid, zoneState, pc, setCurrentFunction])

  // 周期轮询目标运行状态：在 on_stop 刷新模式下，Run 后目标若命中断点而暂停，
  // 状态不会自动同步到 store —— 必须主动轮询才能把 run→halt 的转变反映到 state/pc，
  // 否则断点命中后界面仍停留在"运行中"，表现为"没停在断点处"。
  // 仅会话 active 时轮询：连接/启动/停止过渡期不查询，避免旧会话的过期状态经轮询写入。
  // 仅会话 active 时轮询：连接/启动/停止过渡期不查询，避免旧会话的过期状态经轮询写入。
  useEffect(() => {
    if (!onZone || !isConnected || !uid || sessionStatus !== 'active') return
    // 250ms 轮询：断点命中（目标自行 halt）的检测延迟从 ≤1s 降到 ≤250ms，
    // 命中瞬间即递增 refreshTick 驱动面板立即刷新（事件驱动，不等周期刷新）
    const timer = setInterval(() => {
      void refreshStatus(uid)
    }, 250)
    return () => clearInterval(timer)
  }, [onZone, isConnected, uid, refreshStatus, sessionStatus])

  // ── 软断点跳过事件订阅 ──
  // log/execute/条件不满足的断点命中时，目标会经 FPB「跳断点继续」流程自动恢复运行（不真正暂停）。
  // 订阅 zone.breakpoint.skip：弹 toast 让用户感知这次跳过。同一断点（address+reason）1s 内
  // 去重，避免高频断点（如每条消息都打的 log 点）反复弹窗刷屏。
  const lastSkipRef = useRef<Record<string, number>>({})
  useEffect(() => {
    if (!uid) return
    const off = wsClient.on('zone.breakpoint.skip', (data: unknown) => {
      const ev = data as {
        uid: string
        address: number
        file: string
        line: number
        mode: string
        reason: string
        error?: string
      }
      if (ev.uid !== uid) return
      const now = Date.now()
      const key = `${ev.address}-${ev.reason}`
      if (now - (lastSkipRef.current[key] ?? 0) < 1000) return
      lastSkipRef.current[key] = now
      const reasonText: Record<string, string> = {
        log: '日志点',
        execute: '执行断点',
        condition_false: '条件不满足',
      }
      const loc = ev.file ? `${ev.file}:${ev.line}` : `0x${(ev.address >>> 0).toString(16)}`
      useNotificationStore.getState().push({
        source: 'zone',
        type: 'info',
        title: `${reasonText[ev.reason] ?? '断点'}已跳过`,
        message: `${loc} (${ev.mode})${ev.error ? ` · ${ev.error}` : ''}`,
        autoClose: true,
        autoCloseDelay: 3000,
      })
    })
    return off
  }, [uid])

  // 左侧面板宽度拖拽（面板在分隔条左侧：向右拖动→变宽）
  const handleSourceResize = useCallback((delta: number) => {
    setSourceWidth((w) => Math.max(0, Math.min(ratioOf(SOURCE_PANEL_MAX_RATIO), w + delta)))
  }, [])
  const handleToggleSource = useCallback(() => {
    setSourceWidth((w) => (w > 0 ? 0 : SOURCE_PANEL_DEFAULT))
  }, [])

  // 右侧 dock 宽度拖拽（面板在分隔条右侧：向左拖动→变宽）
  const handleDockResize = useCallback((delta: number) => {
    setDockWidth((w) => Math.max(0, Math.min(ratioOf(DOCK_MAX_RATIO), w - delta)))
  }, [])
  const handleToggleDock = useCallback(() => {
    setDockWidth((w) => (w > 0 ? 0 : DOCK_DEFAULT_WIDTH))
  }, [])

  // 左侧手风琴 section 配置：可多选展开，共享显示空间，折叠项固定在底部
  const leftSections = [
    { id: 'source' as LeftTab, label: 'Source Files', icon: FileCode2, content: <SourceFilesPanel uid={uid} connected={panelsConnected} /> },
    { id: 'functions' as LeftTab, label: 'Functions', icon: FunctionSquare, content: <FunctionsPanel uid={uid} connected={panelsConnected} /> },
    { id: 'memory' as LeftTab, label: 'Memory Usage', icon: MemoryStick, content: <MemoryUsagePanel uid={uid} connected={panelsConnected} /> },
  ]

  const zoneBottomTabs = [
    { id: 'console', label: 'Console', icon: SquareTerminal, content: <ConsoleDock /> },
    { id: 'callstack', label: 'Call Stack', icon: ListTree, content: <CallStackPanel uid={uid} connected={panelsConnected} /> },
    { id: 'watch', label: 'Watch', icon: Eye, content: <WatchPanel uid={uid} connected={panelsConnected} onShowMemory={() => setBottomPanelTab('zone-esp', 'memory')} /> },
    { id: 'memory', label: 'Memory', icon: MemoryStick, content: <MemoryPanel uid={uid} connected={panelsConnected} /> },
    { id: 'breakpoints', label: 'BreakPoints', icon: ListChecks, content: <BreakPointsPanel uid={uid} connected={panelsConnected} /> },
  ]

  return (
    <WorkbenchPage pageId="zone-esp" active={active} bottomTabs={zoneBottomTabs}>
    <div className="flex h-full min-h-0 flex-col">
      {/* 顶部工具栏 */}
      <EspDebugToolbar
        uid={uid}
        connectedUid={connectedUid}
        canDebug={isConnected}
        targetReady={Boolean(uid)}
      />

      {/* 中部：左侧dock | 主源码 | 右侧dock */}
      <div className="flex min-h-0 flex-1">
        {/* 左侧 dock：手风琴（多选展开，共享高度） */}
        <div
          className={sourceWidth > 0 ? 'flex shrink-0 flex-col overflow-hidden border-r border-border bg-card' : 'hidden'}
          style={sourceWidth > 0 ? { width: sourceWidth } : undefined}
        >
          {/* 左侧手风琴：所有 section 保持挂载，折叠时仅隐藏内容区（避免重挂载导致重新拉取数据） */}
          {leftSections.map((s) => {
            const isExpanded = expandedLeft.includes(s.id)
            return (
              <div
                key={s.id}
                className={isExpanded ? 'flex min-h-0 flex-1 flex-col' : 'flex shrink-0 flex-col'}
              >
                <RailTab active={isExpanded} onClick={() => toggleLeft(s.id)} icon={s.icon} label={s.label} title={s.label} />
                <div className={isExpanded ? 'flex min-h-0 flex-1 flex-col overflow-hidden border-t border-border' : 'hidden'}>
                  {s.content}
                </div>
              </div>
            )
          })}
        </div>
        <ResizeHandle
          direction="horizontal"
          onResize={handleSourceResize}
          onToggle={handleToggleSource}
          expanded={sourceWidth > 0}
        />

        {/* 主源码视图 */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-hidden">
            <SourceView uid={uid} />
          </div>
        </div>

        {/* 右侧 dock 分隔条 */}
        <ResizeHandle
          direction="horizontal"
          onResize={handleDockResize}
          onToggle={handleToggleDock}
          expanded={dockWidth > 0}
        />

        {/* 右侧 dock：检查器手风琴（反汇编/寄存器/外设/内存，多选展开） */}
        <div
          className={dockWidth > 0 ? 'flex shrink-0 flex-col overflow-hidden border-l border-border bg-card' : 'hidden'}
          style={dockWidth > 0 ? { width: dockWidth } : undefined}
        >
          <InspectorDock uid={uid} connected={panelsConnected} />
        </div>
      </div>
    </div>
    </WorkbenchPage>
  )
}
