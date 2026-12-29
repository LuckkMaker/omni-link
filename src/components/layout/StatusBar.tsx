import { useState, useRef, useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { Bell, Usb, ChevronDown, Check, CheckCircle2, AlertTriangle, XCircle, Info, Loader2, Trash2, X, Copy, ArrowDownToLine, ArrowUpFromLine, Activity, BugPlay, BugOff, Cpu } from 'lucide-react'
import { useProbeStore, SPEED_OPTIONS, type DebugInterface } from '@/stores/probe.store'
import { useEspStore } from '@/stores/esp.store'
import { useDeviceSelection } from '@/stores/device.store'
import { useNotificationStore, type Notification } from '@/stores/notification.store'
import { useRttStore } from '@/stores/rtt.store'
import { useMonitorStore } from '@/stores/monitor.store'
import { useZoneStore } from '@/stores/zone.store'
import { useT } from '@/i18n'
import { cn } from '@/lib/utils'

const typeConfig = {
  info: { icon: Info, color: 'text-blue-400' },
  success: { icon: CheckCircle2, color: 'text-green-600 dark:text-green-400' },
  warning: { icon: AlertTriangle, color: 'text-yellow-400' },
  error: { icon: XCircle, color: 'text-red-400' },
  progress: { icon: Loader2, color: 'text-blue-400' },
} as const

function formatTime(ts: number): string {
  const d = new Date(ts)
  return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}:${d.getSeconds().toString().padStart(2, '0')}`
}

/** 复制文本到剪贴板（优先 Clipboard API，失败回退 execCommand） */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(ta)
      return ok
    } catch {
      return false
    }
  }
}

/** 下拉选择器（接口/速度） */
function DropdownSelector({
  label,
  value,
  options,
  onSelect,
  disabled,
}: {
  label: string
  value: string
  options: { label: string; value: string | number }[]
  onSelect: (value: string | number) => void
  disabled?: boolean
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => { if (!disabled) setOpen(!open) }}
        disabled={disabled}
        className="flex items-center gap-1 px-2 py-0.5 text-xs hover:bg-statusbar-foreground/10 rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        title={disabled ? t('status.lockedUntilDisconnect') : label}
      >
        <span className="text-statusbar-foreground/60">{label}:</span>
        <span className="text-statusbar-foreground font-medium">{value}</span>
        <ChevronDown className={cn('size-3 text-statusbar-foreground/60 transition-transform', open && 'rotate-180')} />
      </button>
      {open && !disabled && (
        <div className="absolute bottom-full left-0 mb-1 min-w-[120px] rounded-md border border-border bg-popover text-popover-foreground shadow-lg z-[100] py-0.5">
          {options.map((opt) => {
            const selected = String(opt.value) === value
            return (
              <button
                key={String(opt.value)}
                type="button"
                onClick={() => { onSelect(opt.value); setOpen(false) }}
                className={cn(
                  'flex w-full items-center gap-2 px-3 py-1 text-left text-xs transition-colors',
                  selected ? 'bg-accent font-medium' : 'hover:bg-accent'
                )}
              >
                <Check className={cn('size-3.5 shrink-0', selected ? 'opacity-100' : 'opacity-0')} />
                <span className="flex-1">{opt.label}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** 通知历史面板 */
function NotificationHistory() {
  const t = useT()
  const { history, clearHistory, removeFromHistory, setHistoryVisible } = useNotificationStore()
  const ref = useRef<HTMLDivElement>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setHistoryVisible(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [setHistoryVisible])

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
  }, [])

  const flashCopied = (id: string) => {
    setCopiedId(id)
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    copyTimerRef.current = setTimeout(() => setCopiedId(null), 1500)
  }

  const copyOne = async (n: Notification) => {
    const text = `${n.title}${n.message ? `\n${n.message}` : ''}\n[${formatTime(n.timestamp)}]`
    if (await copyText(text)) flashCopied(n.id)
  }

  return (
    <div
      ref={ref}
      className="absolute bottom-full right-0 mb-1 w-96 max-h-[400px] flex flex-col rounded-md border border-border bg-popover text-popover-foreground shadow-xl z-[100] select-text"
    >
      <div className="flex items-center justify-between px-3 py-2 border-b border-border">
        <span className="text-sm font-medium">{t('status.notificationHistory')}</span>
        <div className="flex items-center gap-1">
          <button
            onClick={clearHistory}
            className="p-1 text-muted-foreground hover:text-destructive transition-colors"
            title={t('status.clearHistory')}
          >
            <Trash2 className="size-3.5" />
          </button>
          <button
            onClick={() => setHistoryVisible(false)}
            className="p-1 text-muted-foreground hover:text-foreground transition-colors"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>
      <div className="overflow-y-auto flex-1">
        {history.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-3 py-8 text-muted-foreground">
            <Bell className="size-8 opacity-40" />
            <span className="text-xs">{t('status.emptyHistory')}</span>
          </div>
        ) : (
          history.map((n) => {
            const config = typeConfig[n.type]
            const Icon = config.icon
            return (
              <div key={n.id} className="group flex items-start gap-2 px-3 py-2 border-b border-border/50 last:border-b-0 hover:bg-muted/30 transition-colors">
                <Icon className={cn('mt-0.5 size-3.5 shrink-0', config.color, n.type === 'progress' && 'animate-spin')} />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium">{n.title}</div>
                  {n.message && <div className="text-xs text-muted-foreground mt-0.5 break-words">{n.message}</div>}
                  <div className="text-[10px] text-muted-foreground/60 mt-0.5">{formatTime(n.timestamp)}</div>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    onClick={() => copyOne(n)}
                    className={cn(
                      'p-0.5 transition-colors',
                      copiedId === n.id
                        ? 'text-green-500'
                        : 'text-muted-foreground/0 group-hover:text-muted-foreground hover:!text-foreground'
                    )}
                    title={t('status.copyNotification')}
                  >
                    {copiedId === n.id ? <Check className="size-3" /> : <Copy className="size-3" />}
                  </button>
                  <button
                    onClick={() => removeFromHistory(n.id)}
                    className="p-0.5 text-muted-foreground/0 group-hover:text-muted-foreground hover:!text-destructive transition-colors"
                    title={t('status.deleteNotification')}
                  >
                    <X className="size-3" />
                  </button>
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

export function StatusBar() {
  const t = useT()
  const pendingInterface = useProbeStore((s) => s.pendingInterface)
  const pendingSpeed = useProbeStore((s) => s.pendingSpeed)
  const setPendingInterface = useProbeStore((s) => s.setPendingInterface)
  const setPendingSpeed = useProbeStore((s) => s.setPendingSpeed)
  const selectedUid = useProbeStore((s) => s.selectedUid)
  const probes = useProbeStore((s) => s.probes)
  const activeKind = useDeviceSelection((s) => s.activeKind)
  const espChannels = useEspStore((s) => s.channels)
  const espSelectedUid = useEspStore((s) => s.selectedUid)
  const espInfo = useEspStore((s) => s.info)
  const espIdentifying = useEspStore((s) => s.identifying)
  const espSelected = espChannels.find((c) => c.uid === espSelectedUid) ?? null
  const espConnected = Boolean(espSelected && espInfo)
  // Zone 会话绑定的探针优先：会话启动后状态栏必须跟随会话探针，
  // 不能因探针列表瞬态变化（Windows WinUSB 独占导致枚举短暂缺失）显示成未连接
  const zoneSessionUid = useZoneStore((s) => s.sessionUid)
  const zoneSessionStatus = useZoneStore((s) => s.sessionStatus)
  const { history, historyVisible, toggleHistory } = useNotificationStore()

  // RTT 统计信息（运行时显示在中间）
  const rttRunning = useRttStore((s) => s.running)
  const rttBytesReceived = useRttStore((s) => s.bytesReceived)
  const rttBytesSent = useRttStore((s) => s.bytesSent)
  const rttRecordToFile = useRttStore((s) => s.recordToFile)
  const rttSendTiming = useRttStore((s) => s.sendTiming)

  // Monitor 统计信息（运行时显示）
  const monRunning = useMonitorStore((s) => s.running)
  const monPaused = useMonitorStore((s) => s.paused)
  const monFollow = useMonitorStore((s) => s.follow)
  const monCoreState = useMonitorStore((s) => s.coreState)
  const monRateHz = useMonitorStore((s) => s.rateHz)
  const monActualRateHz = useMonitorStore((s) => s.actualRateHz)
  const monVarCount = useMonitorStore((s) => s.variables.length)
  const monSampleCount = useMonitorStore((s) => s.samples.length)
  const monTransport = useMonitorStore((s) => s.transport)

  const activeUid = zoneSessionUid ?? selectedUid
  const probe = probes.find((p) => p.uid === activeUid) ?? null
  // 会话已绑定但探针条目暂缺（独占/重连瞬间）：按会话状态保持"已连接"，避免误报 Disconnected
  const sessionBound = zoneSessionUid !== null
  // 会话进行中（connecting/active）即视为持有连接：避免探针列表快照/瞬态事件
  // 把该探针状态覆盖成非 connected 时，状态栏误报 Disconnected
  const sessionHoldsProbe = sessionBound && zoneSessionStatus !== 'idle'
  const isConnected = probe
    ? probe.state === 'connected' || sessionHoldsProbe
    : sessionBound
  const isConnecting =
    !isConnected &&
    (probe?.state === 'connecting' || (sessionBound && zoneSessionStatus === 'connecting'))
  const speedLabel = SPEED_OPTIONS.find((s) => s.value === pendingSpeed)?.label ?? `${pendingSpeed} Hz`
  const interfaceDisabled = isConnected || isConnecting

  // Zone 调试状态（仅 Zone 页面显示）
  const location = useLocation()
  const isOnZonePage = location.pathname === '/zone'
  const zoneState = useZoneStore((s) => s.state)
  const zonePc = useZoneStore((s) => s.pc)
  const zoneBusy = useZoneStore((s) => s.busy)
  const zoneSession = zoneSessionStatus
  // 基于会话生命周期描述状态，区分「会话未启动」与「目标已连接」：
  // connecting/busy → 连接中；active → 目标 halted/running；idle → 无会话
  const zoneConnecting = zoneSession === 'connecting' || zoneBusy
  const zoneActive = zoneSession === 'active'
  const zoneStateLabel = zoneConnecting
    ? 'Connecting'
    : zoneActive
      ? zoneState === 'halted'
        ? 'Halted'
        : zoneState === 'running'
          ? 'Running'
          : 'Unknown'
      : 'No Session'

  /** 格式化字节数为可读字符串 */
  const fmtBytes = (n: number): string => {
    if (n < 1024) return `${n} B`
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
    return `${(n / (1024 * 1024)).toFixed(2)} MB`
  }

  return (
    <div className="flex h-6 items-center justify-between border-t border-statusbar-border bg-statusbar px-1 text-xs text-statusbar-foreground select-none shrink-0">
      {/* 左侧：目标设备连接状态（最前） + 接口/速度 + RTT 统计（紧凑内联） */}
      <div className="flex items-center gap-0.5">
        {activeKind === 'esp' ? (
          <>
            <div className="flex items-center gap-1 px-2">
              {espIdentifying ? (
                <Loader2 className="size-3 animate-spin text-statusbar-foreground/80" />
              ) : espConnected ? (
                <Usb className="size-3 text-green-600 dark:text-green-400" />
              ) : (
                <Usb className="size-3 text-statusbar-foreground/40" />
              )}
              <span className={espConnected ? 'text-statusbar-foreground/80' : 'text-statusbar-foreground/50'}>
                {espIdentifying ? 'Connecting...' : espConnected ? 'Connected' : 'Disconnected'}
              </span>
            </div>
            <div className="w-px h-3 bg-statusbar-foreground/20" />
            <div className="flex items-center gap-1 px-2" title="ESP USB Serial/JTAG">
              <Cpu className="size-3 text-statusbar-foreground/70" />
              <span className="text-statusbar-foreground/80">
                {espSelected ? `ESP · ${espSelected.port}` : '未发现 ESP 设备'}
              </span>
            </div>
            {espConnected && (
              <>
                <div className="w-px h-3 bg-statusbar-foreground/20" />
                <div className="flex items-center gap-2 px-2 font-mono text-[10px] text-statusbar-foreground/70">
                  <span>{espInfo?.chip_type?.replace(/\s*\(.*\)/, '') || 'ESP'}</span>
                  {espInfo?.flash_size && <span>{espInfo.flash_size}</span>}
                </div>
              </>
            )}
          </>
        ) : (
        <>
        {/* 目标设备连接状态（置前） */}
        <div className="flex items-center gap-1 px-2">
          {isConnecting ? (
            <>
              <Loader2 className="size-3 animate-spin text-statusbar-foreground/80" />
              <span className="text-statusbar-foreground/80">Connecting...</span>
            </>
          ) : isConnected ? (
            <>
              <Usb className="size-3 text-green-600 dark:text-green-400" />
              <span className="text-statusbar-foreground/80">Connected</span>
            </>
          ) : (
            <>
              <Usb className="size-3 text-statusbar-foreground/40" />
              <span className="text-statusbar-foreground/50">Disconnected</span>
            </>
          )}
        </div>

        <div className="w-px h-3 bg-statusbar-foreground/20" />

        {/* 接口选择 */}
        <DropdownSelector
          label="IF"
          value={pendingInterface.toUpperCase()}
          options={[
            { label: 'SWD', value: 'swd' as DebugInterface },
            { label: 'JTAG', value: 'jtag' as DebugInterface },
          ]}
          onSelect={(v) => setPendingInterface(v as DebugInterface)}
          disabled={interfaceDisabled}
        />

        {/* 速度选择 */}
        <DropdownSelector
          label="Speed"
          value={speedLabel}
          options={SPEED_OPTIONS.map((s) => ({ label: s.label, value: s.value }))}
          onSelect={(v) => setPendingSpeed(v as number)}
          disabled={interfaceDisabled}
        />

        {/* Zone 调试状态：仅 Zone 页面显示（目标状态 / PC / 错误） */}
        {isOnZonePage && (
          <>
            <div className="w-px h-3 bg-statusbar-foreground/20" />
            <div className="flex items-center gap-1 px-2" title={t('status.debugSession')}>
              {zoneConnecting ? (
                <Loader2 className="size-3 animate-spin text-statusbar-foreground/80" />
              ) : zoneActive ? (
                <BugPlay className="size-3 text-green-600 dark:text-green-400" />
              ) : (
                <BugOff className="size-3 text-statusbar-foreground/40" />
              )}
              <span
                className={cn(
                  zoneConnecting || !zoneActive
                    ? 'text-statusbar-foreground/60'
                    : zoneState === 'halted'
                      ? 'text-amber-600 dark:text-amber-300'
                      : 'text-green-600 dark:text-green-400'
                )}
              >
                {zoneStateLabel}
              </span>
            </div>
            {zonePc !== null && zonePc !== undefined && (
              <div className="flex items-center gap-1 px-2" title={t('status.programCounter')}>
                <span className="text-statusbar-foreground/80 font-mono">
                  PC=0x{(zonePc ?? 0).toString(16).toUpperCase().padStart(8, '0')}
                </span>
              </div>
            )}
          </>
        )}

        {/* RTT 统计：运行时紧凑内联显示，与左侧项一致分隔 */}
        {rttRunning && (
          <>
            <div className="w-px h-3 bg-statusbar-foreground/20" />
            <div className="flex items-center gap-1 px-2" title={t('status.rttRunning')}>
              <Activity className="size-3 text-green-600 dark:text-green-400 animate-pulse" />
              <span className="text-statusbar-foreground/80">RTT</span>
            </div>
            <div className="flex items-center gap-1 px-2" title={t('status.rttReceived', { bytes: rttBytesReceived })}>
              <ArrowDownToLine className="size-3 text-blue-600 dark:text-blue-300" />
              <span className="text-statusbar-foreground/80 font-mono">{fmtBytes(rttBytesReceived)}</span>
            </div>
            <div className="flex items-center gap-1 px-2" title={t('status.rttSent', { bytes: rttBytesSent })}>
              <ArrowUpFromLine className="size-3 text-amber-600 dark:text-amber-300" />
              <span className="text-statusbar-foreground/80 font-mono">{fmtBytes(rttBytesSent)}</span>
            </div>
            {rttRecordToFile && (
              <span className="text-amber-600 dark:text-amber-300 px-1" title={t('status.recording')}>●REC</span>
            )}
            {rttSendTiming && (
              <span className="text-amber-600 dark:text-amber-300 px-1" title={t('status.timerSending')}>⏱</span>
            )}
          </>
        )}

        {/* Monitor 统计：运行时紧凑内联显示 */}
        {monRunning && (
          <>
            <div className="w-px h-3 bg-statusbar-foreground/20" />
            <div className="flex items-center gap-1 px-2" title={t('status.monitorRunning')}>
              <Activity className={cn('size-3 text-green-600 dark:text-green-400', !monPaused && 'animate-pulse')} />
              <span className="text-statusbar-foreground/80">Monitor</span>
            </div>
            {monPaused && (
              <div className="flex items-center gap-1 px-2" title={t('status.monitorPaused')}>
                <span className="text-amber-600 dark:text-amber-300 text-[10px]">{t('status.monitorPausedLabel')}</span>
              </div>
            )}
            {monFollow && !monPaused && (
              <div className="flex items-center gap-1 px-2" title={t('status.monitorFollow')}>
                <span className="text-blue-600 dark:text-blue-300 text-[10px]">Follow</span>
              </div>
            )}
            {monCoreState === 'halted' && (
              <div className="flex items-center gap-1 px-2" title={t('status.coreHalted')}>
                <span className="text-amber-600 dark:text-amber-300 text-[10px]">{t('status.coreHaltedLabel')}</span>
              </div>
            )}
            <div className="flex items-center gap-1 px-2" title={t('status.sampleMode', {
              mode: monTransport === 'rtt'
                ? t('status.sampleModeRtt')
                : monTransport === 'rtt_plus'
                  ? t('status.sampleModeRttPlus')
                  : t('status.sampleModeHss'),
            })}>
              <span className="text-statusbar-foreground/60 text-[10px]">
                {monTransport === 'rtt' ? 'RTT' : monTransport === 'rtt_plus' ? 'RTT+' : 'HSS'}
              </span>
            </div>
            <div className="flex items-center gap-1 px-2" title={t('status.sampleRate', { rate: monRateHz, actual: monActualRateHz.toFixed(1) })}>
              <span className="text-statusbar-foreground/60 text-[10px]">{monRateHz >= 1000 ? `${monRateHz / 1000}kHz` : `${monRateHz}Hz`}</span>
              {monActualRateHz > 0 && (
                <span
                  className={cn('text-[10px]', monActualRateHz < monRateHz * 0.8 ? 'text-amber-600 dark:text-amber-300' : 'text-statusbar-foreground/60')}
                  title={
                    monActualRateHz < monRateHz * 0.8
                      ? t('status.sampleRateLow')
                      : t('status.sampleRateActual')
                  }
                >
                  {t('status.sampleRateShort', {
                    value:
                      monActualRateHz >= 1000
                        ? `${(monActualRateHz / 1000).toFixed(1)}kHz`
                        : `${monActualRateHz.toFixed(0)}Hz`,
                  })}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 px-2" title={t('status.monitoredVars', { count: monVarCount })}>
              <span className="text-statusbar-foreground/60 text-[10px]">{monVarCount} vars</span>
            </div>
            <div className="flex items-center gap-1 px-2" title={t('status.samplesCollected', { count: monSampleCount })}>
              <span className="text-statusbar-foreground/60 text-[10px] font-mono">{monSampleCount} pts</span>
            </div>
          </>
        )}
        </>
        )}
      </div>

      {/* 右侧：版本号 + 铃铛 */}
      <div className="flex items-center">

        {/* 通知计数 */}
        <div className="relative">
          <button
            onClick={toggleHistory}
            className={cn(
              'flex items-center gap-1 px-2 py-0.5 rounded transition-colors',
              historyVisible ? 'bg-statusbar-foreground/20' : 'hover:bg-statusbar-foreground/10'
            )}
            title={t('status.notificationHistory')}
          >
            <Bell className="size-3.5" />
            {history.length > 0 && (
              <span className="text-[10px] bg-statusbar-foreground/20 px-1 rounded-full min-w-[14px] text-center">
                {history.length > 99 ? '99+' : history.length}
              </span>
            )}
          </button>
          {historyVisible && <NotificationHistory />}
        </div>
      </div>
    </div>
  )
}
