import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { RefreshCw, Cpu, FileCode2, Settings2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { TargetDeviceDialog } from '@/components/TargetDeviceDialog'
import { JLinkDeviceDialog } from '@/components/JLinkDeviceDialog'
import { useProbeStore, SPEED_OPTIONS, CONNECT_MODE_OPTIONS } from '@/stores/probe.store'
import { useEspStore } from '@/stores/esp.store'
import { useDeviceSelection } from '@/stores/device.store'
import { useBackendStatus } from '@/hooks/useBackendStatus'
import type { JLinkDeviceInfo } from '@shared/types'

function formatProbeName(product: string, vendor: string): string {
  if (product && product !== 'Unknown') return product
  if (vendor && vendor !== 'Unknown') return vendor
  return 'DAPLink'
}

/** 超长序列号中间加省略号：既能一眼区分同型号多设备，又不至于把名称挤没（保留头尾便于核对） */
function shortenSerial(serial: string, max = 13, keep = 4): string {
  if (!serial) return ''
  if (serial.length <= max) return serial
  return `${serial.slice(0, keep)}…${serial.slice(-keep)}`
}

/** 字节 → 可读容量（J-Link 设备的 Flash/RAM 以字节计） */
function fmtBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(0)} MB`
  return `${(bytes / 1024).toFixed(0)} KB`
}

/**
 * 型号名 → 家族前缀：通配型号（如 APM32F407xG）在 J-Link 库中只有具体型号
 * （APM32F407IGT6…），取第一个 `x` 之前的字符作前缀锚点。返回大写形式。
 */
function familyPrefixOf(partUpper: string): string | null {
  const idx = partUpper.indexOf('X')
  if (idx <= 0) return null
  const prefix = partUpper.slice(0, idx).replace(/[_-]+$/, '')
  return prefix.length >= 4 ? prefix : null
}

/**
 * 设备 core → J-Link 通用核心设备名（如 Cortex-M4F → Cortex-M4）。
 * 找不到对应通用核心名时返回 null。
 */
function genericCoreName(devices: JLinkDeviceInfo[], core: string | undefined | null): string | null {
  if (!core) return null
  const uppercore = core.toUpperCase()
  if (!uppercore.startsWith('CORTEX-M')) return null
  let num = ''
  for (const ch of uppercore.slice('CORTEX-M'.length)) {
    if (ch >= '0' && ch <= '9') num += ch
    else if (ch === '+') num += ch
    else break
  }
  if (!num) return null
  const cand = `Cortex-M${num}`
  return devices.some((d) => d.name.toUpperCase() === cand.toUpperCase()) ? cand : null
}

/** localStorage key：记录「运行到 main()」开关，跨会话保持一致（含已连接快速启动路径） */
export const RUN_TO_MAIN_KEY = 'omni_link_run_to_main'

/** localStorage key：记录上次使用的 ELF/AXF 路径，启动会话时预填，避免每次重新选择 */
export const LAST_ELF_KEY = 'omni_link_last_elf'

interface ConnectionConfigDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /**
   * 显示模式：
   * - 'config'：仅保存连接配置（侧边栏入口），不显示 ELF/会话选项区；
   * - 'start'：zone 页调试会话配置入口，显示 ELF 选择区与会话选项，确认后携带 ELF 路径和会话选项启动会话。
   */
  mode: 'config' | 'start'
  /** mode='start' 时，确认后回调携带用户选择的 ELF 路径与「运行到 main()」开关 */
  onStartSession?: (elfPath: string, runToMain: boolean) => void
  /** 打开时由外部注入的初始提示（如"请先选择目标设备"），关闭/确认后清除 */
  initialError?: string | null
  /**
   * mode='start' 时是否在确认后发起会话启动：
   * - true（Start 自动弹出）：确认 =「连接并启动」，校验仿真器/ELF 并回调 onStartSession；
   * - false（齿轮入口）：仅作为配置编辑态，确认 =「完成」，只保存选项（勾选即持久化），不启动会话。
   */
  startOnConfirm?: boolean
  /** mode='start' 且设备已连接时（Start 自动弹出）：默认聚焦「会话」tab，并在可执行文件处抖动引导选择 ELF */
  startConnected?: boolean
  /** 当前应用是否拥有可用的 ESP 后端；不可用时不显示 ESP 设备分组。 */
  espAvailable?: boolean
}

/**
 * 会话启动配置弹窗：仿真器 / 目标设备 / 接口 / 速度 / 连接模式。
 * mode='start' 时升级为「调试会话配置」，追加 ELF 选择与「运行到 main()」会话选项。
 * 仅保存配置与收集选项，不在此发起连接（连接由 startSession 统一处理，避免双重连接）。
 */
export function ConnectionConfigDialog({
  open,
  onOpenChange,
  mode,
  onStartSession,
  initialError,
  startOnConfirm = true,
  startConnected = false,
  espAvailable = false,
}: ConnectionConfigDialogProps) {
  const {
    probes,
    selectedUid,
    deviceList,
    jlinkDevices,
    loadingJlinkDevices,
    connecting,
    loadingProbes,
    pendingTarget,
    pendingInterface,
    pendingSpeed,
    pendingConnectMode,
    pendingJlinkDevice,
    fetchProbes,
    fetchDevices,
    fetchJlinkDevices,
    selectProbe,
    connectProbe,
    disconnectProbe,
    setPendingTarget,
    setPendingInterface,
    setPendingSpeed,
    setPendingConnectMode,
    setPendingJlinkDevice,
    getSelectedProbe,
    getSelectedTarget,
    getDeviceInfo,
  } = useProbeStore()
  const navigate = useNavigate()
  const {
    channels: espChannels,
    selectedUid: espSelectedUid,
    info: espInfo,
    loading: espLoading,
    identifying: espIdentifying,
    error: espError,
    refresh: refreshEsp,
    select: selectEsp,
    connect: connectEsp,
    disconnect: disconnectEsp,
  } = useEspStore()
  const { activeKind, setActiveKind } = useDeviceSelection()

  const { status } = useBackendStatus()
  const selectedProbe = getSelectedProbe()
  const target = getSelectedTarget()
  const isConnected = selectedProbe?.state === 'connected'
  // ESP 调试会话配置同样复用本弹窗（Start Session 入口），因此 start 模式也要刷新 ESP 通道。
  const espInteractive = espAvailable
  const effectiveKind = espInteractive && activeKind === 'esp' ? 'esp' : 'arm'
  const selectedEsp = espChannels.find((c) => c.uid === espSelectedUid) ?? null
  const espConnected = Boolean(selectedEsp && espInfo)

  // J-Link 探针（product 或 vendor 命中 SEGGER）：需要填写 J-Link 设备名才能建立目标连接
  const isJlink =
    /j[- ]?link|segger/i.test(
      `${selectedProbe?.product ?? ''} ${selectedProbe?.vendor ?? ''}`
    )

  // J-Link 设备名选择弹窗开关：点击下方的只读输入框打开模态窗，在其中搜索并选择
  const [jlinkDialogOpen, setJlinkDialogOpen] = useState(false)

  /** 自动匹配 J-Link 设备名的结果（用于提示；manual=由用户手动选择，none=未匹配到，ambiguous=多候选已取首个，generic=回退通用核心名） */
  const [jlinkMatch, setJlinkMatch] = useState<{
    manual: boolean
    none: boolean
    ambiguous: boolean
    generic: boolean
  }>({ manual: false, none: false, ambiguous: false, generic: false })

  const showElf = mode === 'start'

  const [deviceDialogOpen, setDeviceDialogOpen] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [probeError, setProbeError] = useState<string | null>(null)
  const [elfError, setElfError] = useState<string | null>(null)
  const [elfPath, setElfPath] = useState<string | null>(null)
  // 连接/会话 tab（start 模式）：默认按入口——Start 自动弹出先确认连接，齿轮打开聚焦会话
  const [activeTab, setActiveTab] = useState<'connect' | 'session'>('connect')
  // 「运行到 main()」会话选项：默认不选中，跨会话持久化（含已连接快速启动路径读取同一 key）
  const [runToMain, setRunToMain] = useState<boolean>(() =>
    localStorage.getItem(RUN_TO_MAIN_KEY) === '1'
  )

  // ── 派生值（须在所有 useState 之后声明，避免引用未初始化） ──
  // 设备已连接点击 Start：需先选 ELF → 会话 tab 可执行文件处做引导（抖动/高亮）
  const needElf = showElf && startOnConfirm && startConnected && !elfPath

  // 当前设备显示名
  const currentDeviceName = target
    ? getDeviceInfo(target.part_number)?.display_name ?? target.part_number
    : pendingTarget
      ? getDeviceInfo(pendingTarget)?.display_name ?? pendingTarget
      : null

  // 打开时刷新仿真器列表，并注入外部初始提示
  useEffect(() => {
    if (open && status) {
      fetchProbes()
      if (deviceList.length === 0) fetchDevices()
    }
    if (open) {
      // 默认 tab：Start 且设备已连接 → 聚焦「会话」引导选 ELF；Start 未连接 → 先确认连接；齿轮 → 会话
      setActiveTab(startOnConfirm ? (startConnected ? 'session' : 'connect') : 'session')
      setErrorMsg(initialError ?? null)
      setProbeError(null)
      setElfError(null)
    }
  }, [open, status, initialError, startOnConfirm, startConnected, fetchProbes, fetchDevices, deviceList.length])

  // 启动会话时预填上次使用的 ELF/AXF（仍可点击"选择"更换）。
  // 仅在打开对话框时执行一次：后续连接状态变化不会覆盖用户已选的文件。
  useEffect(() => {
    if (!open || !startOnConfirm) return
    const saved = localStorage.getItem(LAST_ELF_KEY)
    if (saved) setElfPath(saved)
  }, [open, startOnConfirm])

  // 打开且为 J-Link 探针时，确保全量设备库已加载（MainLayout 启动时已预取，此处兜底补拉）
  useEffect(() => {
    if (open && effectiveKind === 'arm' && isJlink) void fetchJlinkDevices()
  }, [open, effectiveKind, isJlink, fetchJlinkDevices])

  // 自动匹配 J-Link 设备名：仅在新选/切换目标设备时触发，避免覆盖用户改动；设备库就绪后首次会补算。
  const lastAutoTargetRef = useRef<string | null>(null)
  useEffect(() => {
    if (effectiveKind !== 'arm' || !isJlink || !pendingTarget) return
    if (jlinkDevices.length === 0 && loadingJlinkDevices) return
    if (lastAutoTargetRef.current === pendingTarget) return
    lastAutoTargetRef.current = pendingTarget

    const dev = getDeviceInfo(pendingTarget)
    let name: string | null = null
    let none = false
    let ambiguous = false
    let generic = false

    if (dev?.jlink_device) {
      // 内置型号自带明确设备名，直接采用
      name = dev.jlink_device
    } else if (jlinkDevices.length > 0) {
      const up = pendingTarget.toUpperCase()
      const exact = jlinkDevices.find((d) => d.name.toUpperCase() === up)
      if (exact) {
        name = exact.name
      } else {
        // 精确无匹配：按锚点依次在库中检索候选，命中第一个即采用。
        // 锚点优先级: 型号前缀 → jlink_search → 家族前缀(去 x 通配) → 通用核心名(兜底)。
        // 仅当锚点为通用核心名时才视为 generic 回退，并同样标记 ambiguous 提示可调。
        const pickAnchor = (anchor: string, isGeneric: boolean): void => {
          const au = anchor.toUpperCase()
          const hits = jlinkDevices.filter((d) => d.name.toUpperCase().startsWith(au))
          if (hits.length === 0) return
          name = hits[0].name
          ambiguous = hits.length > 1 || isGeneric
          generic = isGeneric
        }
        const tryAnchor = (anchor: string | null | undefined, isGeneric = false): boolean => {
          if (!anchor) return false
          pickAnchor(anchor, isGeneric)
          return name !== null
        }
        const family = familyPrefixOf(up)
        if (
          !tryAnchor(up) &&
          !tryAnchor(dev?.jlink_search) &&
          !tryAnchor(family) &&
          !tryAnchor(genericCoreName(jlinkDevices, dev?.core), true)
        ) {
          none = true
        }
      }
    } else {
      none = true
    }

    setJlinkMatch({ manual: false, none, ambiguous, generic })
    if (name) {
      setPendingJlinkDevice(name)
    } else if (dev?.jlink_device === undefined) {
      setPendingJlinkDevice(null)
    }
  }, [effectiveKind, isJlink, pendingTarget, jlinkDevices, loadingJlinkDevices])

  // ESP 通道只读扫描：弹窗打开且 esp 后端可用时持续刷新。
  useEffect(() => {
    if (!open || !espInteractive) return
    void refreshEsp()
  }, [open, espInteractive, refreshEsp])

  // 选择 ELF 文件（仅 start 模式；每次启动会话都须重新选择文件，但对话框会记住上次目录）
  const handlePickElf = async () => {
    const path = await window.electron?.openFileDialog?.({
      extensions: effectiveKind === 'esp' ? ['elf'] : ['elf', 'axf'],
      title: effectiveKind === 'esp' ? '选择 ESP ELF 文件' : '选择 ELF 文件',
      pathKey: 'elf',
    })
    if (path) {
      setElfPath(path)
      setElfError(null)
      // 记住最近使用的固件，下次启动会话时预填
      localStorage.setItem(LAST_ELF_KEY, path)
    }
  }

  const handleConfirm = () => {
    if (showElf && startOnConfirm) {
      if (effectiveKind === 'esp') {
        if (!espConnected) {
          setProbeError('请先连接 ESP 调试器')
          setActiveTab('connect')
          return
        }
        if (!elfPath) {
          setElfError('请选择 ELF 文件')
          setActiveTab('session')
          return
        }
        const path = elfPath
        localStorage.setItem(LAST_ELF_KEY, path)
        onOpenChange(false)
        setErrorMsg(null)
        setProbeError(null)
        setElfError(null)
        setElfPath(null)
        onStartSession?.(path, false)
        return
      }
      if (!selectedProbe) {
        setProbeError('请先选择仿真器')
        setActiveTab('connect')
        return
      }
      if (!elfPath) {
        setElfError('请选择 ELF/AXF 文件')
        setActiveTab('session')
        return
      }
      const path = elfPath
      const runToMainValue = runToMain
      localStorage.setItem(RUN_TO_MAIN_KEY, runToMain ? '1' : '0')
      // 记住本次启动使用的固件路径（下一次启动直接预填，仍可更换）
      localStorage.setItem(LAST_ELF_KEY, path)
      onOpenChange(false)
      setErrorMsg(null)
      setProbeError(null)
      setElfError(null)
      setElfPath(null)
      onStartSession?.(path, runToMainValue)
    } else {
      // 非启动确认（config 模式 / 齿轮配置态）：仅关闭，选项已在勾选/选择时即时持久化
      onOpenChange(false)
      setErrorMsg(null)
      setProbeError(null)
      setElfError(null)
    }
  }

  /** [取消]：仅关闭弹窗并清除错误提示，不发起连接，不改动已持久化的选项 */
  const handleCancel = () => {
    onOpenChange(false)
    setErrorMsg(null)
    setProbeError(null)
    setElfError(null)
  }

  /** [完成并连接]：config 模式保存配置并立即发起连接（校验仿真器与目标设备） */
  const handleConnect = () => {
    if (!selectedProbe) {
      setProbeError('请先选择仿真器')
      return
    }
    if (!pendingTarget) {
      setErrorMsg('请先选择目标设备')
      return
    }
    if (isJlink && !pendingJlinkDevice) {
      setProbeError('请填写 J-Link 设备名')
      return
    }
    onOpenChange(false)
    setErrorMsg(null)
    setProbeError(null)
    setElfError(null)
    void connectProbe(selectedProbe.uid)
  }

  /** 统一设备选择：值以 `arm:` / `esp:` 区分来源，切换活动设备族。 */
  const handleDeviceChange = (value: string) => {
    setProbeError(null)
    setErrorMsg(null)
    if (value.startsWith('esp:')) {
      setActiveKind('esp')
      selectEsp(value.slice(4))
      return
    }
    if (value.startsWith('arm:')) {
      setActiveKind('arm')
      selectProbe(value.slice(4))
    }
  }

  /** ESP 连接=显式 esptool 识别；失败留在弹窗内展示后端原文。 */
  const handleEspConnect = async () => {
    if (!selectedEsp) {
      setProbeError('请先选择 ESP 调试器')
      return
    }
    setErrorMsg(null)
    setProbeError(null)
    const ok = await connectEsp()
    if (ok) {
      onOpenChange(false)
      navigate('/zone', { replace: true })
      setErrorMsg(null)
      setProbeError(null)
      setElfError(null)
    } else {
      // Keep the backend's original error visible until the next user action;
      // the 5s channel scan clears its own store error on the next successful poll.
      setProbeError(useEspStore.getState().error || 'ESP 调试器识别失败')
    }
  }

  /** [断开连接]：config 模式且已连接时，断开当前仿真器并关闭弹窗 */
  const handleDisconnect = () => {
    if (effectiveKind === 'esp') {
      disconnectEsp()
      onOpenChange(false)
      setErrorMsg(null)
      setProbeError(null)
      setElfError(null)
      return
    }
    if (!selectedProbe) return
    disconnectProbe(selectedProbe.uid)
    onOpenChange(false)
    setErrorMsg(null)
    setProbeError(null)
    setElfError(null)
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="w-[440px] max-w-[calc(100vw-2rem)]">
          <DialogHeader>
            <DialogTitle>{showElf ? '调试会话配置' : '连接配置'}</DialogTitle>
          </DialogHeader>

          {/* 连接/会话 两个 tab（仅 start 模式），风格与设置页 tab 一致 */}
          {showElf && (
            <div className="flex gap-1 border-b border-border">
              <button
                type="button"
                onClick={() => setActiveTab('connect')}
                className={cn(
                  'border-b-2 px-3 py-1.5 text-xs font-medium transition-colors',
                  activeTab === 'connect'
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-transparent text-muted-foreground hover:bg-muted/40 hover:text-foreground'
                )}
              >
                连接
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('session')}
                className={cn(
                  'border-b-2 px-3 py-1.5 text-xs font-medium transition-colors',
                  activeTab === 'session'
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-transparent text-muted-foreground hover:bg-muted/40 hover:text-foreground'
                )}
              >
                会话
              </button>
            </div>
          )}

          {/* 连接配置（mode='config' 或 start 模式的「连接」tab） */}
          {(!showElf || activeTab === 'connect') && (
          <>
          {/* 设备/仿真器选择 + 刷新 */}
          <div className="min-w-0 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">
                {espAvailable ? '设备' : '仿真器'}
                {probeError && <span className="ml-2 text-xs font-normal text-red-500">{probeError}</span>}
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => { void fetchProbes(); if (espAvailable) void refreshEsp() }}
                disabled={loadingProbes || (espAvailable && espLoading)}
              >
                <RefreshCw className={cn('size-4', (loadingProbes || (espAvailable && espLoading)) && 'animate-spin')} />
              </Button>
            </div>
            <Select
              value={
                effectiveKind === 'esp'
                  ? espSelectedUid ? `esp:${espSelectedUid}` : ''
                  : selectedUid ? `arm:${selectedUid}` : ''
              }
              onValueChange={handleDeviceChange}
              disabled={probes.length === 0 && !(espInteractive && espChannels.length > 0)}
            >
              <SelectTrigger className="h-9">
                <SelectValue
                  placeholder={
                    loadingProbes || (espInteractive && espLoading)
                      ? '扫描中...'
                      : espAvailable ? '未检测到设备' : '未检测到仿真器'
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {espAvailable ? (
                  <>
                    <SelectGroup>
                      <SelectLabel className="text-[11px] text-muted-foreground">ARM 调试器</SelectLabel>
                      {probes.map((probe) => (
                        <SelectItem key={probe.uid} value={`arm:${probe.uid}`}>
                          <span className="flex min-w-0 items-center gap-2">
                            {/* 名称优先占满可用空间，超长时省略；SN 被压缩成固定短格式，二者互不挤压 */}
                            <span className="min-w-0 flex-1 truncate font-medium">
                              {formatProbeName(probe.product, probe.vendor)}
                            </span>
                            {probe.serial && (
                              <span
                                className="shrink-0 font-mono text-xs text-muted-foreground"
                                title={probe.serial}
                              >
                                {shortenSerial(probe.serial)}
                              </span>
                            )}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectGroup>
                    <SelectSeparator />
                    <SelectGroup>
                      <SelectLabel className="text-[11px] text-muted-foreground">ESP 调试器</SelectLabel>
                      {espChannels.map((channel) => (
                        <SelectItem key={channel.uid} value={`esp:${channel.uid}`}>
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="min-w-0 flex-1 truncate font-medium">
                              {channel.display_name || 'ESP32-S3 USB Serial/JTAG'}
                            </span>
                            <span
                              className="shrink-0 font-mono text-xs text-muted-foreground"
                              title={channel.serial || channel.port}
                            >
                              {channel.port}{channel.serial ? ` · ${shortenSerial(channel.serial)}` : ''}
                            </span>
                          </span>
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </>
                ) : (
                  probes.map((probe) => (
                    <SelectItem key={probe.uid} value={`arm:${probe.uid}`}>
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="min-w-0 flex-1 truncate font-medium">
                          {formatProbeName(probe.product, probe.vendor)}
                        </span>
                        {probe.serial && (
                          <span
                            className="shrink-0 font-mono text-xs text-muted-foreground"
                            title={probe.serial}
                          >
                            {shortenSerial(probe.serial)}
                          </span>
                        )}
                      </span>
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
            {espAvailable && espChannels.length === 0 && !espLoading && (
              <p className="text-xs text-muted-foreground">未发现 ESP 调试器；连接 ESP32-S3 后点击刷新。</p>
            )}
          </div>

          {effectiveKind === 'esp' ? (
            <div className="min-w-0 space-y-2">
              <span className="text-sm font-medium">目标设备</span>
              {selectedEsp ? (
                <>
                  <div
                    className="flex w-full items-center justify-between gap-3 rounded-md border border-input bg-background px-3 py-2 text-sm"
                    title={espInfo?.chip_type || selectedEsp.chip}
                  >
                    <div className="min-w-0">
                      <div className="font-medium">
                        {selectedEsp.chip?.toLowerCase() === 'esp32s3'
                          ? 'ESP32-S3'
                          : selectedEsp.chip || 'ESP32-S3'}
                      </div>
                      <div className="mt-0.5 break-all font-mono text-[11px] text-muted-foreground">
                        MAC {(espInfo?.mac || selectedEsp.serial || '待识别').toUpperCase()}
                      </div>
                    </div>
                    <Cpu className="size-4 shrink-0 text-muted-foreground" />
                  </div>
                  {espError && <p className="text-xs text-red-500">{espError}</p>}
                </>
              ) : (
                <p className="rounded-md border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">
                  {espLoading
                    ? '正在扫描 ESP 调试器…'
                    : '未发现 ESP32-S3 USB Serial/JTAG 调试器；连接设备后点击刷新。'}
                </p>
              )}
            </div>
          ) : (
          <>
          {/* 目标设备 */}
          <div className="min-w-0 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">目标设备</span>
              {isJlink && (
                <button
                  type="button"
                  onClick={() => setJlinkDialogOpen(true)}
                  title="选择 / 修改 J-Link 设备名"
                  className={cn(
                    'inline-flex min-w-0 max-w-[14rem] items-center gap-1.5 rounded-md border border-input bg-background px-2 py-0.5 text-[11px] font-mono text-muted-foreground transition-colors hover:bg-accent',
                    jlinkMatch.none && !pendingJlinkDevice && 'border-red-400 text-red-500'
                  )}
                >
                  <Settings2 className="size-3.5 shrink-0" />
                  <span className="truncate">
                    {pendingJlinkDevice
                      ? pendingJlinkDevice
                      : loadingJlinkDevices
                        ? '设备库加载中…'
                        : '选择设备名'}
                  </span>
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => { setDeviceDialogOpen(true); setErrorMsg(null) }}
              className="flex w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors hover:bg-accent"
            >
              <span className={currentDeviceName ? 'font-medium' : 'text-muted-foreground'}>
                {currentDeviceName ?? '点击选择目标设备'}
              </span>
              <Cpu className="size-4 text-muted-foreground" />
            </button>
            {isJlink && !loadingJlinkDevices && pendingTarget ? (
              jlinkMatch.manual ? (
                <p className="text-xs text-muted-foreground">
                  已选择 J-Link 设备名：{pendingJlinkDevice}
                </p>
              ) : jlinkMatch.generic ? (
                <p className="text-xs text-amber-600">
                  未匹配到具体 J-Link 型号，已回退通用核心 {pendingJlinkDevice}，可点击调整
                </p>
              ) : jlinkMatch.ambiguous ? (
                <p className="text-xs text-amber-600">
                  匹配到多个 J-Link 设备，已选 {pendingJlinkDevice}，可点击调整
                </p>
              ) : jlinkMatch.none ? (
                <p className="text-xs text-red-500">
                  未在 J-Link 库中匹配到设备名，请点击选择
                </p>
              ) : pendingJlinkDevice ? (
                <p className="text-xs text-muted-foreground">
                  已自动匹配 J-Link 设备名：{pendingJlinkDevice}
                </p>
              ) : null
            ) : null}
            {errorMsg && (
              <p className="text-xs text-red-500">{errorMsg}</p>
            )}
          </div>

          {/* 接口 + 速度 */}
          <div className="grid min-w-0 grid-cols-2 gap-4">
            <div className="space-y-2">
              <span className="text-sm font-medium">接口</span>
              <Select value={pendingInterface} onValueChange={(v) => setPendingInterface(v as 'swd' | 'jtag')}>
                <SelectTrigger className="h-9" disabled={isConnected}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="swd">SWD</SelectItem>
                  <SelectItem value="jtag">JTAG</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <span className="text-sm font-medium">速度</span>
              <Select value={String(pendingSpeed)} onValueChange={(v) => setPendingSpeed(Number(v))}>
                <SelectTrigger className="h-9" disabled={isConnected}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SPEED_OPTIONS.map((s) => (
                    <SelectItem key={s.value} value={String(s.value)}>{s.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* 连接模式 */}
          <div className="min-w-0 space-y-2">
            <div className="flex items-center gap-1">
              <span className="text-sm font-medium">连接模式</span>
              <span
                className="text-[10px] text-muted-foreground cursor-help"
                title={CONNECT_MODE_OPTIONS.map((m) => `${m.label}：${m.desc}`).join('\n')}
              >
                ⓘ
              </span>
            </div>
            <Select
              value={pendingConnectMode}
              onValueChange={(v) => setPendingConnectMode(v as typeof pendingConnectMode)}
            >
              <SelectTrigger className="h-9" disabled={isConnected}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CONNECT_MODE_OPTIONS.map((m) => (
                  <SelectItem key={m.value} value={m.value}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[10px] leading-relaxed text-muted-foreground">
              {CONNECT_MODE_OPTIONS.find((m) => m.value === pendingConnectMode)?.desc}
            </p>
          </div>
          </>
          )}
          </>
          )}

          {/* 会话配置（仅 zone 页「会话」tab 显示） */}
          {showElf && activeTab === 'session' && (
          <>
          {/* ELF 文件选择 */}
          <div className="min-w-0 space-y-2">
              <span className="text-sm font-medium">
                可执行文件
                {elfError && <span className="ml-2 text-xs font-normal text-red-500">{elfError}</span>}
              </span>
              <button
                onClick={handlePickElf}
                title={elfPath ?? undefined}
                className={cn(
                  'flex w-full items-center justify-between gap-2 rounded-md border bg-background px-3 py-2 text-sm transition-colors',
                  needElf
                    ? 'border-primary/70 zone-elf-need hover:bg-primary/5'
                    : 'border-input hover:bg-accent'
                )}
              >
                <span className={cn('min-w-0 truncate', needElf ? 'font-medium text-primary' : elfPath ? 'font-medium' : 'text-muted-foreground')}>
                  {elfPath ? elfPath.split(/[\\/]/).pop() : needElf ? '请选择可执行文件' : '点击选择可执行文件'}
                </span>
                <FileCode2 className={cn('size-4 shrink-0', needElf ? 'text-primary' : 'text-muted-foreground')} />
              </button>
              {needElf && (
                <p className="text-xs text-amber-600">
                  {effectiveKind === 'esp'
                    ? '请选择要加载到目标的 ELF 可执行文件，再点击“连接并启动”'
                    : '请选择要加载到目标的 ELF/AXF 可执行文件，再点击“连接并启动”'}
                </p>
              )}
            </div>

            {/* 会话选项 */}
            {effectiveKind !== 'esp' && (
            <div className="min-w-0 space-y-2">
              <span className="text-sm font-medium">会话选项</span>
              <label
                className="flex cursor-pointer items-center gap-2 rounded-md border border-border/60 bg-background px-3 py-2 text-sm transition-colors hover:bg-accent"
                title="Download & Reset 后复位目标，并自动运行到 main() 后暂停，便于从程序入口开始调试"
              >
                <Checkbox
                  checked={runToMain}
                  onCheckedChange={(v) => {
                    const next = !!v
                    setRunToMain(next)
                    localStorage.setItem(RUN_TO_MAIN_KEY, next ? '1' : '0')
                  }}
                  className="size-4"
                  id="zone-run-to-main"
                />
                <span className="select-none">运行到 main()</span>
              </label>
            </div>
            )}
          </>
          )}

          {/* 操作按钮 */}
          <div className="flex items-center justify-between pt-2">
            <Button variant="outline" onClick={handleCancel}>
              取消
            </Button>
            <div className="flex gap-2">
              {!showElf && (
                <>
                  <Button
                    variant="outline"
                    onClick={handleConfirm}
                    disabled={connecting || (effectiveKind === 'esp' && espIdentifying)}
                  >
                    确认
                  </Button>
                  {effectiveKind === 'esp' ? (
                    espConnected ? (
                      <Button
                        variant="destructive"
                        className="gap-2"
                        disabled={espIdentifying}
                        onClick={handleDisconnect}
                      >
                        断开连接
                      </Button>
                    ) : (
                      <Button
                        className="gap-2"
                        onClick={() => void handleEspConnect()}
                        disabled={!selectedEsp || espIdentifying}
                      >
                        {espIdentifying ? '识别中…' : '确认并连接'}
                      </Button>
                    )
                  ) : isConnected ? (
                    <Button
                      variant="destructive"
                      className="gap-2"
                      disabled={connecting || selectedProbe?.state === 'connecting'}
                      onClick={handleDisconnect}
                    >
                      断开连接
                    </Button>
                  ) : (
                    <Button
                      className="gap-2"
                      onClick={handleConnect}
                      disabled={!selectedProbe || connecting || selectedProbe.state === 'connecting'}
                    >
                      确认并连接
                    </Button>
                  )}
                </>
              )}
              {showElf && (
                <Button
                  className="gap-2"
                  onClick={handleConfirm}
                  disabled={
                    effectiveKind === 'esp'
                      ? espIdentifying
                      : connecting || selectedProbe?.state === 'connecting'
                  }
                >
                  {startOnConfirm ? '连接并启动' : '完成'}
                </Button>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* 目标设备选择弹窗（二级） */}
      <TargetDeviceDialog
        open={deviceDialogOpen}
        onOpenChange={setDeviceDialogOpen}
        deviceList={deviceList}
        currentPartNumber={pendingTarget}
        onConfirm={(partNumber) => {
          setPendingTarget(partNumber)
        }}
      />
    {/* J-Link 设备名选择弹窗（二级，仅 J-Link 探针） */}
      <JLinkDeviceDialog
        open={jlinkDialogOpen}
        onOpenChange={setJlinkDialogOpen}
        devices={jlinkDevices}
        loading={loadingJlinkDevices && jlinkDevices.length === 0}
        value={pendingJlinkDevice ?? ''}
        onConfirm={(name) => {
          setPendingJlinkDevice(name)
          setJlinkMatch({ manual: true, none: false, ambiguous: false, generic: false })
        }}
      />
    </>
  )
}
