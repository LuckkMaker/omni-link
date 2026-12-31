import { useEffect, useState } from 'react'
import { Cpu, Usb, ChevronsUpDown, RefreshCw, Link2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ConnectionConfigDialog } from '@/components/ConnectionConfigDialog'
import { HoverScrollText } from '@/components/HoverScrollText'
import { useProbeStore } from '@/stores/probe.store'
import { useZoneStore } from '@/stores/zone.store'
import { useEspStore } from '@/stores/esp.store'
import { useDeviceSelection } from '@/stores/device.store'
import { useBackendStatus } from '@/hooks/useBackendStatus'
import { useEspBackendStatus } from '@/hooks/useEspBackendStatus'
import { useT, type MessageKey } from '@/i18n'
import type { ProbeState } from '@shared/types'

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
  const {
    channels: espChannels,
    selectedUid: espSelectedUid,
    info: espInfo,
    identifying: espIdentifying,
    refresh: refreshEsp,
    disconnect: disconnectEsp,
  } = useEspStore()
  const activeKind = useDeviceSelection((s) => s.activeKind)
  const espStatus = useEspBackendStatus()
  const espAvailable = espStatus.available
  const espReady = Boolean(espStatus.running && espStatus.port)
  const { status } = useBackendStatus()
  const selectedProbe = getSelectedProbe()
  const target = getSelectedTarget()
  const selectedEsp = espChannels.find((c) => c.uid === espSelectedUid) ?? null
  const espConnected = Boolean(selectedEsp && espInfo && espReady)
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
  const armConnected = effectiveState === 'connected'

  // 当前设备显示名
  const currentDeviceName = target
    ? getDeviceInfo(target.part_number)?.display_name ?? target.part_number
    : pendingTarget
      ? getDeviceInfo(pendingTarget)?.display_name ?? pendingTarget
      : null

  const [configDialogOpen, setConfigDialogOpen] = useState(false)
  const [initialError, setInitialError] = useState<string | null>(null)

  // 后端就绪后加载设备目录
  useEffect(() => {
    if (status) {
      fetchDevices()
    }
  }, [status, fetchDevices])

  // ESP 通道只读扫描：服务可用时保持通道列表最新（不触发 esptool/目标访问）。
  useEffect(() => {
    if (!espReady) return
    void refreshEsp()
    const timer = window.setInterval(() => void refreshEsp(), 5000)
    return () => window.clearInterval(timer)
  }, [espReady, refreshEsp])

  // 连接/断开（按当前活动设备分派）
  const toggleConnection = () => {
    if (activeKind === 'esp') {
      if (espConnected) {
        disconnectEsp()
        return
      }
      setConfigDialogOpen(true)
      return
    }
    if (!selectedProbe) return
    if (armConnected) {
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

  const activeConnected = activeKind === 'esp' ? espConnected : armConnected
  const activeSpinning =
    activeKind === 'esp' ? espIdentifying : connecting || effectiveState === 'connecting'
  const espTitle = selectedEsp
    ? selectedEsp.display_name || 'ESP32-S3 USB Serial/JTAG'
    : espAvailable
      ? '未发现 ESP 调试器'
      : 'ESP 后端不可用'
  const espSubtitle = selectedEsp
    ? `${selectedEsp.port} · ${
        espConnected
          ? espInfo?.chip_type?.replace(/\s*\(.*\)/, '') || selectedEsp.chip || '已连接'
          : '未连接'
      }`
    : '点击打开连接配置'

  // 折叠态：仅一个图标按钮。
  if (collapsed) {
    const spinning = activeSpinning
    const onClick = activeConnected ? toggleConnection : () => setConfigDialogOpen(true)
    const title = activeConnected
      ? t('deviceSwitcher.disconnect')
      : t('deviceSwitcher.openConnectionConfig')

    return (
      <>
        <button
          onClick={onClick}
          disabled={spinning}
          title={title}
          className={cn(
            'mx-auto flex h-9 w-9 items-center justify-center rounded-md transition-colors disabled:opacity-50',
            activeConnected
              ? 'text-green-600 hover:bg-green-500/10'
              : 'text-muted-foreground hover:bg-accent hover:text-foreground'
          )}
        >
          {spinning ? (
            <RefreshCw className="size-5 animate-spin" />
          ) : activeConnected ? (
            <Link2 className="size-5" />
          ) : activeKind === 'esp' ? (
            <Cpu className="size-5" />
          ) : (
            <Usb className="size-5" />
          )}
        </button>
        <ConnectionConfigDialog
          open={configDialogOpen}
          onOpenChange={setConfigDialogOpen}
          mode="config"
          espAvailable={espAvailable}
        />
      </>
    )
  }

  return (
    <>
      <div className="flex items-center gap-1">
        {/* 当前设备：打开连接配置弹窗（ARM 仿真器 / ESP 通道在弹窗中统一选择） */}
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
                activeKind === 'esp'
                  ? espTitle
                  : selectedProbe
                    ? formatProbeName(selectedProbe.product, selectedProbe.vendor)
                    : t('deviceSwitcher.noDeviceSelected')
              }
              className="text-sm font-medium"
            />
            <HoverScrollText
              text={
                activeKind === 'esp'
                  ? espSubtitle
                  : currentDeviceName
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
        {((activeKind === 'arm' && selectedProbe) || (activeKind === 'esp' && selectedEsp)) && (
          <button
            onClick={toggleConnection}
            disabled={activeSpinning || (activeKind === 'arm' && connecting)}
            title={
              activeSpinning
                ? t('deviceSwitcher.processing')
                : activeConnected
                  ? t('deviceSwitcher.disconnect')
                  : activeKind === 'arm' && pendingTarget
                    ? t('deviceSwitcher.connectTarget')
                    : t('deviceSwitcher.openConnectionConfig')
            }
            className={cn(
              'flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition-colors disabled:opacity-50',
              activeConnected
                ? 'text-green-600 hover:bg-green-500/10'
                : 'text-muted-foreground hover:bg-accent hover:text-foreground'
            )}
          >
            {activeSpinning ? (
              <RefreshCw className="size-4 animate-spin" />
            ) : activeConnected ? (
              <Link2 className="size-4" />
            ) : (
              <Link2 className="size-4" />
            )}
          </button>
        )}
      </div>

      {/* 连接配置弹窗（复用组件，config 模式，不显示 ELF 区） */}
      <ConnectionConfigDialog
        open={configDialogOpen}
        onOpenChange={setConfigDialogOpen}
        mode="config"
        initialError={initialError}
        espAvailable={espAvailable}
      />
    </>
  )
}
