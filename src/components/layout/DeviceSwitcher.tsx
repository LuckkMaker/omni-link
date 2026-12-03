import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Usb, ChevronsUpDown, RefreshCw, Link2, Box, Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ConnectionConfigDialog } from '@/components/ConnectionConfigDialog'
import { Badge } from '@/components/ui/badge'
import { HoverScrollText } from '@/components/HoverScrollText'
import { omniPersonalityBadge } from '@/pages/omni-tool/service'
import { isOmniToolPath } from '@/pages/omni-tool/sections'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'
import { useProbeStore } from '@/stores/probe.store'
import { useZoneStore } from '@/stores/zone.store'
import { useBackendStatus } from '@/hooks/useBackendStatus'
import { useOmniToolStore } from '@/pages/omni-tool/store'
import { ENABLE_OMNI_TOOL } from '@/lib/features'
import { useT, type MessageKey } from '@/i18n'
import type { ProbeState } from '@shared/types'

/**
 * 连接来源（两个互相独立的设备池）：
 * - probe：调试探针（任意 CMSIS-DAP：ST-Link / J-Link / DAPLink …），供 Zone/Flash/Commander/RTT 使用
 * - omni ：OMNI Tool 设备自身的 CDC 命令口，供 /omni-tool 使用
 */
type Source = 'probe' | 'omni'

const stateLabelKeys: Record<ProbeState, MessageKey> = {
  disconnected: 'deviceSwitcher.notConnected',
  connecting: 'deviceSwitcher.connecting',
  connected: 'deviceSwitcher.connected',
  error: 'deviceSwitcher.error',
}

function formatProbeName(product: string, vendor: string): string {
  if (product && product !== 'Unknown') return product
  if (vendor && vendor !== 'Unknown') return vendor
  return 'DAPLink'
}

export function DeviceSwitcher({ collapsed = false }: { collapsed?: boolean }) {
  const t = useT()
  const {
    pendingTarget,
    connecting,
    fetchDevices,
    getSelectedProbe,
    getSelectedTarget,
    getDeviceInfo,
    connectProbe,
    disconnectProbe,
  } = useProbeStore()

  const { status } = useBackendStatus()
  const selectedProbe = getSelectedProbe()
  const target = getSelectedTarget()
  // 会话进行中（connecting/active）时以会话为准：后端已确认持有会话，
  // 即使探针列表快照/瞬态事件把该探针状态覆盖成非 connected，也不应显示"未连接"。
  const zoneSessionUid = useZoneStore((s) => s.sessionUid)
  const zoneSessionStatus = useZoneStore((s) => s.sessionStatus)
  const sessionHoldsProbe =
    zoneSessionUid !== null && zoneSessionUid === selectedProbe?.uid && zoneSessionStatus !== 'idle'
  // 展示/交互用状态：会话持有该探针时固定按 connected 处理
  const effectiveState: ProbeState | undefined = selectedProbe
    ? sessionHoldsProbe
      ? 'connected'
      : selectedProbe.state
    : undefined
  const isConnected = effectiveState === 'connected'

  // 当前设备显示名
  const currentDeviceName = target
    ? getDeviceInfo(target.part_number)?.display_name ?? target.part_number
    : pendingTarget
      ? getDeviceInfo(pendingTarget)?.display_name ?? pendingTarget
      : null

  const [configDialogOpen, setConfigDialogOpen] = useState(false)
  const [initialError, setInitialError] = useState<string | null>(null)
  // OMNI 设备下拉是否展开（展开时轮询设备列表，等待 USB 重新枚举）
  const [omniMenuOpen, setOmniMenuOpen] = useState(false)

  // ── 连接来源 ──
  // 跟随当前页面（/omni-tool 用 OMNI Tool，其余页面用调试探针）。
  // 侧边栏不再提供手动切换：要连 OMNI Tool 设备时走「连接配置」里的 OMNI Tool tab，
  // 那个入口直接管理 OMNI 设备池（见 ConnectionConfigDialog）。
  const location = useLocation()
  // OMNI Tool 仅开发环境保留：生产构建固定使用调试探针设备池
  const source: Source =
    ENABLE_OMNI_TOOL && isOmniToolPath(location.pathname) ? 'omni' : 'probe'

  // ── OMNI Tool 设备状态（与 /omni-tool 页共用同一 store，单一真相）──
  const omniDevices = useOmniToolStore((s) => s.devices)
  const omniSession = useOmniToolStore((s) => s.session)
  const omniBusy = useOmniToolStore((s) => s.busy)
  const omniConnected = omniSession.connected
  const selectedPort = useOmniToolStore((s) => s.selectedPort)
  const omniRefreshing = useOmniToolStore((s) => s.refreshing)
  // 已连接时以实际会话端口为准，否则用列表中的选中项
  const omniSelected =
    omniDevices.find((d) => d.port === (omniSession.port ?? selectedPort)) ?? null
  // 列表可能滞后于会话（如设备刚复位重枚举），此时回退到会话端口，
  // 不能显示"未发现设备"——会话仍在，设备就在。
  const omniSerial = omniSelected
    ? omniSelected.serial_number || omniSelected.port
    : omniSession.port ?? selectedPort ?? ''

  // 后端就绪后加载设备目录
  useEffect(() => {
    if (status) {
      fetchDevices()
    }
  }, [status, fetchDevices])

  // 切到 OMNI 来源时扫描一次设备列表。
  // 注意：不能只在列表为空时扫——设备从 app 切到 boot 重新枚举后，列表里
  // 仍留着旧的 app 条目（非空），不重扫就永远看不到 boot 设备与新序列号。
  useEffect(() => {
    if (status && source === 'omni') {
      useOmniToolStore.getState().refreshDevicesNow()
    }
  }, [status, source])

  // 打开 OMNI 设备下拉：强制重新扫描，让列表反映最新的 USB 枚举结果。
  // 设备人格切换（app <-> boot）会让端口与序列号变化，只有重新枚举后才拿得到。
  const handleOmniOpenChange = (open: boolean) => {
    setOmniMenuOpen(open)
    if (open && status) {
      useOmniToolStore.getState().refreshDevicesNow()
    }
  }

  // 下拉打开期间轮询：Windows 上 app -> boot 的 USB 重枚举可能耗时数秒，
  // 单次扫描容易正好落在枚举中途，导致列表仍是旧人格。关闭后停止，避免无谓枚举。
  useEffect(() => {
    if (!omniMenuOpen || !status) return
    const timer = setInterval(() => {
      useOmniToolStore.getState().refreshDevicesNow()
    }, 1200)
    return () => clearInterval(timer)
  }, [omniMenuOpen, status])

  // 已连接时的低频巡检：设备被拔掉、或被烧成别的固件后重新枚举，后端仍会认为
  // 链路是打开的，只有重新枚举才能发现端口已不再是 OMNI Tool（store 会据此自动
  // 断开），否则页面会一直停在"已连接 COMxx"的假状态上。
  useEffect(() => {
    if (!status || source !== 'omni' || !omniConnected) return
    const timer = setInterval(() => {
      useOmniToolStore.getState().refreshDevicesNow()
    }, 3000)
    return () => clearInterval(timer)
  }, [status, source, omniConnected])

  // 连接/断开（调试探针）
  const toggleProbeConnection = () => {
    if (!selectedProbe) return
    if (effectiveState === 'connected') {
      disconnectProbe(selectedProbe.uid)
      return
    }
    if (!pendingTarget) {
      setInitialError(t('deviceSwitcher.selectTargetFirst'))
      setConfigDialogOpen(true)
      return
    }
    if (effectiveState === 'disconnected' || effectiveState === 'error') {
      connectProbe(selectedProbe.uid)
    }
  }

  // 折叠态：仅一个图标按钮。
  // 已连接 → 断开；未连接 → 切换来源（沿用"折叠态优先断开"以避免连接后无法断开的死锁）。
  if (collapsed) {
    const isOmni = ENABLE_OMNI_TOOL && source === 'omni'
    const connected = isOmni ? omniConnected : isConnected
    const spinning = isOmni ? omniBusy : connecting || effectiveState === 'connecting'
    const onClick = connected
      ? isOmni
        ? () => useOmniToolStore.getState().disconnect()
        : toggleProbeConnection
      : () => setConfigDialogOpen(true)
    const title = connected
      ? t('deviceSwitcher.disconnect')
      : t('deviceSwitcher.openConnectionConfig')

    return (
      <button
        onClick={onClick}
        disabled={spinning}
        title={title}
        className={cn(
          'mx-auto flex h-9 w-9 items-center justify-center rounded-md transition-colors disabled:opacity-50',
          connected
            ? 'text-green-600 hover:bg-green-500/10'
            : 'text-muted-foreground hover:bg-accent hover:text-foreground'
        )}
      >
        {spinning ? (
          <RefreshCw className="size-5 animate-spin" />
        ) : connected ? (
          <Link2 className="size-5" />
        ) : isOmni ? (
          <Box className="size-5" />
        ) : (
          <Usb className="size-5" />
        )}
      </button>
    )
  }

  return (
    <>
      <div className="flex items-center gap-1">
        {source === 'omni' ? (
          <>
            {/* OMNI Tool：下拉仅"选择"，连接/断开由右侧按钮执行（与调试探针三段式一致） */}
            <DropdownMenu open={omniMenuOpen} onOpenChange={handleOmniOpenChange}>
              <DropdownMenuTrigger asChild>
                <button
                  disabled={omniBusy}
                  className="flex flex-1 min-w-0 items-center gap-2 rounded-md px-2 py-2 text-left text-sm transition-colors hover:bg-accent disabled:opacity-50"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">OMNI Tool</div>
                    <HoverScrollText
                      text={omniSerial || t('deviceSwitcher.noDeviceFound')}
                      className="text-xs text-muted-foreground"
                    />
                  </div>
                  <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="right" align="start" className="w-64">
                {omniDevices.length === 0 ? (
                  omniConnected ? (
                    /* 列表滞后于会话（设备刚重枚举）：显示当前会话，避免误报"未发现" */
                    <div className="px-2 py-1.5 text-xs text-muted-foreground">
                      {t('deviceSwitcher.currentSession', { port: omniSession.port ?? '' })}
                      <span className="ml-1 opacity-70">{t('deviceSwitcher.listRefreshing')}</span>
                    </div>
                  ) : omniRefreshing ? (
                    /* 正在扫描：设备刚复位/跳转时枚举尚未完成，给出明确反馈 */
                    <div className="px-2 py-1.5 text-xs text-muted-foreground">
                      {t('deviceSwitcher.scanning')}
                    </div>
                  ) : (
                    <div className="px-2 py-1.5 text-xs text-muted-foreground">
                      {t('deviceSwitcher.noOmniToolDevice')}
                    </div>
                  )
                ) : (
                  omniDevices.map((d) => (
                    <DropdownMenuItem
                      key={d.port}
                      onSelect={() => useOmniToolStore.getState().selectPort(d.port)}
                    >
                      <Box className="size-3.5 shrink-0" />
                      <HoverScrollText
                        text={`OMNI Tool ${d.serial_number || d.port}`}
                        className="min-w-0 flex-1 text-muted-foreground"
                      />
                      <Badge
                        variant={d.personality === 'app' ? 'secondary' : 'outline'}
                        className="shrink-0"
                      >
                        {omniPersonalityBadge[d.personality]}
                      </Badge>
                      {d.port === selectedPort && <Check className="size-3.5 shrink-0" />}
                    </DropdownMenuItem>
                  ))
                )}
                <DropdownMenuItem
                  onSelect={() => useOmniToolStore.getState().refreshDevicesNow()}
                >
                  <RefreshCw className={cn('size-3.5', omniRefreshing && 'animate-spin')} />
                  <span>{t('deviceSwitcher.refreshDevices')}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* 连接/断开 */}
            <button
              onClick={() => {
                if (omniConnected) {
                  useOmniToolStore.getState().disconnect()
                } else if (selectedPort) {
                  useOmniToolStore.getState().connect(selectedPort)
                }
              }}
              disabled={omniBusy || (!omniConnected && !selectedPort)}
              title={omniConnected ? t('deviceSwitcher.disconnect') : t('deviceSwitcher.connectTarget')}
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition-colors disabled:opacity-50',
                omniConnected
                  ? 'text-green-600 hover:bg-green-500/10'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground'
              )}
            >
              {omniBusy ? (
                <RefreshCw className="size-4 animate-spin" />
              ) : omniConnected ? (
                <Link2 className="size-4" />
              ) : (
                <Link2 className="size-4" />
              )}
            </button>
          </>
        ) : (
          <>
            {/* 调试探针：打开连接配置弹窗 */}
            <button
              onClick={() => {
                setInitialError(null)
                setConfigDialogOpen(true)
              }}
              className="flex flex-1 min-w-0 items-center gap-2 rounded-md px-2 py-2 text-left text-sm transition-colors hover:bg-accent"
            >
              <div className="min-w-0 flex-1">
                <HoverScrollText
                  text={
                    selectedProbe
                      ? formatProbeName(selectedProbe.product, selectedProbe.vendor)
                      : t('deviceSwitcher.noDeviceSelected')
                  }
                  className="text-sm font-medium"
                />
                <HoverScrollText
                  text={
                    currentDeviceName
                      ? currentDeviceName
                      : effectiveState
                        ? t(stateLabelKeys[effectiveState])
                        : t('deviceSwitcher.clickToSelectProbe')
                  }
                  className="text-xs text-muted-foreground"
                />
              </div>
              <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
            </button>

            {/* 连接/断开图标按钮 */}
            {selectedProbe && (
              <button
                onClick={toggleProbeConnection}
                disabled={connecting || effectiveState === 'connecting'}
                title={
                  connecting
                    ? t('deviceSwitcher.processing')
                    : isConnected
                      ? t('deviceSwitcher.disconnect')
                      : pendingTarget
                        ? t('deviceSwitcher.connectTarget')
                        : t('deviceSwitcher.selectTargetFirst')
                }
                className={cn(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition-colors disabled:opacity-50',
                  isConnected
                    ? 'text-green-600 hover:bg-green-500/10'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                )}
              >
                {connecting || effectiveState === 'connecting' ? (
                  <RefreshCw className="size-4 animate-spin" />
                ) : isConnected ? (
                  <Link2 className="size-4" />
                ) : (
                  <Link2 className="size-4" />
                )}
              </button>
            )}
          </>
        )}
      </div>

      {/* 连接配置弹窗（复用组件，config 模式，不显示 ELF 区） */}
      <ConnectionConfigDialog
        open={configDialogOpen}
        onOpenChange={setConfigDialogOpen}
        mode="config"
        initialError={initialError}
      />
    </>
  )
}