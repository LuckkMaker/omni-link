import { lazy, Suspense, useEffect, useRef } from 'react'
import { FileCode2, FunctionSquare, MemoryStick, SquareTerminal, Eye, ListTree, ListChecks, Binary, Cpu, Settings2, Blocks } from 'lucide-react'
import { Toolbar } from './components/Toolbar'
import { SourceFilesPanel } from './components/SourceFilesPanel'
import { FunctionsPanel } from './components/FunctionsPanel'
import { MemoryUsagePanel } from './components/MemoryUsagePanel'
import { SourceView } from './components/SourceViewLazy'
import { DisasmView } from './components/DisasmView'
import { RegistersPanel, PeripheralsPanel, MemoryPanel } from './components/InspectorDock'
import { CorePeripheralsPanel } from './components/CorePeripheralsPanel'
import { ConsoleDock } from './components/ConsoleDock'
import { WatchPanel } from './components/WatchPanel'
import { CallStackPanel } from './components/CallStackPanel'
import { BreakPointsPanel } from './components/BreakPointsPanel'
import { WorkbenchPage } from '@/components/workbench/WorkbenchPage'
import { WorkbenchSection } from '@/components/workbench/WorkbenchSection'
import { useWorkbenchSectionState } from '@/components/workbench/useWorkbenchSectionState'
import { useProbeStore } from '@/stores/probe.store'
import { useZoneStore } from './store'
import * as zoneService from '@/services/zone.service'
import { wsClient } from '@/services/ws'
import { useNotificationStore } from '@/stores/notification.store'
import { useDeviceSelection } from '@/stores/device.store'
import { useLayoutStore } from '@/stores/layout.store'
const EspZonePage = lazy(() => import('./esp'))

/** Zone 页面左侧视图栏：固定 7 组，原位折叠，所有内容保持挂载 */
function ZoneSidebar({ uid, connected }: { uid: string | null; connected: boolean }) {
  const source = useWorkbenchSectionState('zone-arm', 'source')
  const functions = useWorkbenchSectionState('zone-arm', 'functions')
  const memory = useWorkbenchSectionState('zone-arm', 'memory')
  const disasm = useWorkbenchSectionState('zone-arm', 'disasm')
  const registers = useWorkbenchSectionState('zone-arm', 'registers')
  const corePeripheral = useWorkbenchSectionState('zone-arm', 'coreperipheral')
  const peripherals = useWorkbenchSectionState('zone-arm', 'peripherals')

  return (
    <div className="flex w-full flex-1 flex-col">
      <WorkbenchSection id="source" title="Source Files" icon={FileCode2} expanded={source.expanded} onToggle={source.toggle} fill={source.expanded}>
        <SourceFilesPanel uid={uid} connected={connected} />
      </WorkbenchSection>
      <WorkbenchSection id="functions" title="Functions" icon={FunctionSquare} expanded={functions.expanded} onToggle={functions.toggle} fill={functions.expanded}>
        <FunctionsPanel uid={uid} connected={connected} />
      </WorkbenchSection>
      <WorkbenchSection id="memory" title="Memory Usage" icon={MemoryStick} expanded={memory.expanded} onToggle={memory.toggle} fill={memory.expanded}>
        <MemoryUsagePanel uid={uid} connected={connected} />
      </WorkbenchSection>
      <WorkbenchSection id="disasm" title="Disassembly" icon={Binary} expanded={disasm.expanded} onToggle={disasm.toggle} fill={disasm.expanded}>
        <DisasmView uid={uid} connected={connected} />
      </WorkbenchSection>
      <WorkbenchSection id="registers" title="Registers" icon={Cpu} expanded={registers.expanded} onToggle={registers.toggle} fill={registers.expanded}>
        <RegistersPanel uid={uid} connected={connected} />
      </WorkbenchSection>
      <WorkbenchSection id="coreperipheral" title="Core Peripherals" icon={Settings2} expanded={corePeripheral.expanded} onToggle={corePeripheral.toggle} fill={corePeripheral.expanded}>
        <CorePeripheralsPanel uid={uid} connected={connected} />
      </WorkbenchSection>
      <WorkbenchSection id="peripherals" title="Peripherals" icon={Blocks} expanded={peripherals.expanded} onToggle={peripherals.toggle} fill={peripherals.expanded}>
        <PeripheralsPanel uid={uid} connected={connected} />
      </WorkbenchSection>
    </div>
  )
}

/**
 * Zone 调试工作台主页（SEGGER Ozone 式布局）
 * 顶部工具栏 + 左侧纵向tab(源码文件/函数/内存占用) + 主源码视图 + 右侧(反汇编/纵向tab检查器) + 底部(控制台/调用栈/调用图/观察)
 */
function ArmZonePage({ active = true }: { active?: boolean }) {
  const selectedProbe = useProbeStore((s) => {
    const uid = s.selectedUid
    return uid ? s.probes.find((p) => p.uid === uid) ?? null : null
  })
  // 会话启动后，检查器/反汇编/断点必须始终绑定"会话的探针"，而不是顶部当前选中的探针。
  // 否则探针列表刷新（如 ST-Link 被 WinUSB 独占后短暂从枚举消失再出现）把 selectedUid
  // 切到另一支探针（如 J-Link）时，这里会误判"未连接"，整页会话状态被重置成 disconnected
  // （表现就是加载后界面显示 link 断开、断点报"探针未连接"）。
  const sessionUid = useZoneStore((s) => s.sessionUid)
  const sessionStatus = useZoneStore((s) => s.sessionStatus)
  const sessionProbe = useProbeStore((s) =>
    sessionUid ? s.probes.find((p) => p.uid === sessionUid) ?? null : null
  )
  const isConnected = sessionUid
    // 会话绑定的探针暂时从列表消失（枚举/独占瞬态）时保持连接态，避免误重置会话；
    // 会话进行中探针出现瞬态 connecting（如配置弹窗再次点"连接"，后端实际是复用连接）
    // 也不视为断开，否则会把正常会话误复位成 idle。
    ? (sessionProbe
        ? sessionProbe.state === 'connected' ||
          (sessionProbe.state === 'connecting' && sessionStatus !== 'idle')
        : true)
    : selectedProbe?.state === 'connected'
  const uid = sessionUid ?? selectedProbe?.uid ?? null

  const setBottomPanelTab = useLayoutStore((s) => s.setBottomPanelTab)

  // 连接断开时重置调试状态，避免残留
  const refreshStatus = useZoneStore((s) => s.refreshStatus)
  useEffect(() => {
    if (isConnected && uid) {
      void refreshStatus(uid)
    } else {
      // 探针断开/拔出（含启动中途失联）：统一走 zone.store 的全量会话复位，
      // 与 "Stop Session" 使用同一套清理逻辑，避免两条断开路径清理范围不一致。
      useZoneStore.getState().endSessionLocal()
    }
  }, [isConnected, uid, refreshStatus])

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
    if (!isConnected || !uid || sessionStatus !== 'active') return
    // 250ms 轮询：断点命中（目标自行 halt）的检测延迟从 ≤1s 降到 ≤250ms，
    // 命中瞬间即递增 refreshTick 驱动面板立即刷新（事件驱动，不等周期刷新）
    const timer = setInterval(() => {
      void refreshStatus(uid)
    }, 250)
    return () => clearInterval(timer)
  }, [isConnected, uid, refreshStatus, sessionStatus])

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

  const zoneBottomTabs = [
    { id: 'console', label: 'Console', icon: SquareTerminal, content: <ConsoleDock /> },
    { id: 'callstack', label: 'Call Stack', icon: ListTree, content: <CallStackPanel uid={uid} connected={isConnected} /> },
    { id: 'watch', label: 'Watch', icon: Eye, content: <WatchPanel uid={uid} connected={isConnected} onShowMemory={() => setBottomPanelTab('zone-arm', 'memory')} /> },
    { id: 'memory', label: 'Memory', icon: MemoryStick, content: <MemoryPanel uid={uid} connected={isConnected} /> },
    { id: 'breakpoints', label: 'BreakPoints', icon: ListChecks, content: <BreakPointsPanel uid={uid} connected={isConnected} /> },
  ]

  return (
    <WorkbenchPage
      pageId="zone-arm"
      active={active}
      bottomTabs={zoneBottomTabs}
      sidebar={{ content: <ZoneSidebar uid={uid} connected={isConnected} /> }}
    >
    <div className="flex h-full min-h-0 flex-col">
      {/* 顶部工具栏 */}
      <Toolbar uid={uid} connected={isConnected} />

      {/* 主源码视图 */}
      <div className="min-h-0 flex-1 overflow-hidden">
        <SourceView uid={uid} />
      </div>
    </div>
    </WorkbenchPage>
  )
}

export default function ZonePage({ active = true }: { active?: boolean }) {
  const activeKind = useDeviceSelection((s) => s.activeKind)
  return activeKind === 'esp' ? (
    <Suspense fallback={<div className="flex h-full items-center justify-center text-xs text-muted-foreground">加载中...</div>}>
      <EspZonePage active={active} />
    </Suspense>
  ) : (
    <ArmZonePage active={active} />
  )
}
