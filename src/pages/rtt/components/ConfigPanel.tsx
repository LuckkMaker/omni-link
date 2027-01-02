import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Eraser, Trash2, Download, Keyboard, MessageSquare, FileDown, ListChecks,
  Play, Pause, RotateCcw, Square, Loader2, ScanSearch, MoreHorizontal,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select'
import { useRttStore, type RttScanMode } from '@/stores/rtt.store'
import { useNotificationStore } from '@/stores/notification.store'
import {
  rttService,
  type RttAttachResult,
  type RttCandidate,
  type RttStartOptions,
  type RttStartResult,
} from '@/services/rtt.service'
import { CHECKSUM_OPTIONS, type ChecksumType } from '@/utils/checksum'
import { cn } from '@/lib/utils'
import { WorkbenchSection } from '@/components/workbench/WorkbenchSection'
import { useWorkbenchSectionState } from '@/components/workbench/useWorkbenchSectionState'
import { SaveFormatDialog } from './SaveFormatDialog'
import { SendFileButton } from './SendFileButton'
import { ScanSettingsDialog } from './ScanSettingsDialog'
import { ControlBlockDialog } from './ControlBlockDialog'

/** 扫描模式在会话控制行的简短标签 */
const SCAN_MODE_LABEL: Record<RttScanMode, string> = {
  auto: '自动检测',
  address: '指定地址',
  range: '地址范围',
}

/** 校验起始字节选项（UI 为 1-based 显示，值为 0-based 内部索引） */
const CHECKSUM_START_OPTIONS = Array.from({ length: 8 }, (_, i) => ({
  label: `第${i + 1}字节`,
  value: i,
}))

/** 校验结束字节选项（负值表示从末尾排除 N 字节） */
const CHECKSUM_END_OPTIONS = [
  { label: '末尾', value: -1 },
  { label: '倒数第1字节', value: -2 },
  { label: '倒数第2字节', value: -3 },
  { label: '倒数第3字节', value: -4 },
  { label: '倒数第4字节', value: -5 },
]

/** 从 axios 错误响应中提取后端 HTTPException 的 detail 字段 */
function extractErrorMessage(e: unknown): string {
  const axiosErr = e as { response?: { data?: { detail?: string } }; message?: string }
  return axiosErr.response?.data?.detail ?? (e instanceof Error ? e.message : String(e))
}

/** 控制块地址格式化：0x20000840 */
function formatAddress(address: number): string {
  return `0x${address.toString(16).toUpperCase().padStart(8, '0')}`
}

interface ConfigPanelProps {
  uid: string | null
  connected: boolean
  terminalRef: React.RefObject<{ clear: () => void; getData: () => Uint8Array; clearData: () => void } | null>
  /** 打开多字符串对话框 */
  onOpenMultiString: () => void
  /** 切换目标内核 Run/Halt */
  onToggleDevice: () => void
  /** 复位目标芯片 */
  onReset: () => void
  /** 目标内核状态 */
  coreState: 'running' | 'halted' | 'unknown'
}

/** 统一配置行：复选框 + 文字（+ 可选右侧配置项）。
 *  间距统一 gap-2，行高 h-7，保证整个侧边栏复选框行视觉一致。 */
function CheckRow({
  label,
  checked,
  onCheckedChange,
  disabled,
  title,
  children,
}: {
  label: string
  checked: boolean
  onCheckedChange: (v: boolean) => void
  disabled?: boolean
  title?: string
  children?: React.ReactNode
}) {
  return (
    <div className="flex h-7 items-center gap-2">
      <Checkbox
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        title={title}
      />
      <span className="text-[11px] whitespace-nowrap" title={title}>{label}</span>
      {children && (
        <div className="ml-auto flex items-center gap-1">
          {children}
        </div>
      )}
    </div>
  )
}

/** 配置项的次行容器：常驻显示，未勾选时禁用并降低视觉权重。
 *  用于"定时发送"、"加校验"等需要展开额外配置的复选项。 */
function ConfigSubRow({
  disabled,
  children,
  className,
}: {
  disabled?: boolean
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn(
      'flex h-7 items-center gap-1.5 pl-6',
      disabled && 'opacity-50 pointer-events-none',
      className,
    )}>
      {children}
    </div>
  )
}

export function ConfigPanel({ uid, connected, terminalRef, onOpenMultiString, onToggleDevice, onReset, coreState }: ConfigPanelProps) {
  const [showSaveDialog, setShowSaveDialog] = useState(false)
  const [showScanDialog, setShowScanDialog] = useState(false)

  const {
    running,
    starting,
    scanMode,
    displayMode,
    receiveTimestamp,
    inputMode,
    localEcho,
    recordToFile,
    sendHex,
    sendNewline,
    sendTimestamp,
    sendTiming,
    sendTimingInterval,
    sendChecksum,
    sendChecksumType,
    sendChecksumStart,
    sendChecksumEnd,
    setDisplayMode,
    setReceiveTimestamp,
    setInputMode,
    setLocalEcho,
    setRecordToFile,
    setSendHex,
    setSendNewline,
    setSendTimestamp,
    setSendTiming,
    setSendTimingInterval,
    setSendChecksum,
    setSendChecksumType,
    setSendChecksumStart,
    setSendChecksumEnd,
  } = useRttStore()

  const activeTabId = useRttStore((s) => s.activeTabId)
  const activeTab = useRttStore((s) => s.tabs.find((t) => t.id === s.activeTabId))

  const handleClear = useCallback(() => { terminalRef.current?.clear() }, [terminalRef])
  const handleClearData = useCallback(() => {
    terminalRef.current?.clear()
    terminalRef.current?.clearData()
    // 仅清空当前 Tab 的 xterm 视图与数据缓冲；
    // 不再重置全局收发字节统计，保留 status bar 所有 tab 累计统计
  }, [terminalRef])

  const handleSave = useCallback((format: 'txt' | 'log' | 'csv' | 'bin') => {
    const data = terminalRef.current?.getData()
    if (!data || data.length === 0) return
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
    let blob: Blob
    let ext: string
    switch (format) {
      case 'bin':
        blob = new Blob([data.buffer as ArrayBuffer], { type: 'application/octet-stream' })
        ext = 'bin'
        break
      case 'csv': {
        const lines: string[] = ['Offset,Hex,ASCII']
        const chunkSize = 16
        for (let i = 0; i < data.length; i += chunkSize) {
          const chunk = data.slice(i, i + chunkSize)
          const hex = Array.from(chunk).map((b) => b.toString(16).padStart(2, '0')).join(' ')
          const ascii = Array.from(chunk).map((b) => (b >= 32 && b < 127) ? String.fromCharCode(b) : '.').join('')
          lines.push(`${i.toString(16).padStart(8, '0')},"${hex}","${ascii}"`)
        }
        blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' })
        ext = 'csv'
        break
      }
      case 'log': {
        const text = new TextDecoder('utf-8', { fatal: false }).decode(data)
        const lines = text.split(/\r?\n/)
        const stamped = lines.map((line) => {
          const now = new Date().toISOString().replace('T', ' ').slice(0, 23)
          return `[${now}] ${line}`
        })
        blob = new Blob([stamped.join('\n')], { type: 'text/plain;charset=utf-8' })
        ext = 'log'
        break
      }
      case 'txt':
      default: {
        const text = new TextDecoder('utf-8', { fatal: false }).decode(data)
        blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
        ext = 'txt'
        break
      }
    }
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `rtt_${timestamp}.${ext}`
    a.click()
    URL.revokeObjectURL(url)
  }, [terminalRef])

  const handleToggleRecord = useCallback(() => {
    setRecordToFile(!recordToFile, null)
  }, [recordToFile, setRecordToFile])

  const getSendChannel = useCallback(() => {
    const tab = useRttStore.getState().tabs.find((t) => t.id === activeTabId)
    if (tab?.mode === 'single' && tab.channel !== undefined) return tab.channel
    return useRttStore.getState().selectedDownChannel
  }, [activeTabId])

  // 启停操作序号：启动请求可能在 Stop 之后才返回（后端扫描较慢时尤其明显）。
  // 用序号把"迟到的结果"丢掉，避免已停止后又弹"启动成功"、或把 running 置回 true。
  const opSeqRef = useRef(0)

  // 多控制块场景：扫描到多个候选时由用户选择（boot + app 双固件）
  const [controlBlockCandidates, setControlBlockCandidates] = useState<RttCandidate[]>([])
  const [showControlBlockDialog, setShowControlBlockDialog] = useState(false)

  // 探针断开时关掉选择弹窗，避免对着已断开的探针点选
  useEffect(() => {
    if (!connected) setShowControlBlockDialog(false)
  }, [connected])

  /** 启动成功后的统一状态落地 */
  const applyStartResult = useCallback((result: RttStartResult) => {
    const { setChannels, setRunning, setSelectedUpChannel, setSelectedDownChannel } = useRttStore.getState()
    setChannels(result.up_channels, result.down_channels)
    setRunning(true)
    setSelectedUpChannel(result.up_channel)
    setSelectedDownChannel(result.down_channel)
    useRttStore.getState().resetTabs()
  }, [])

  /**
   * 执行一次启动请求。
   * 后端失败时返回 HTTP 400（Axios 会 reject），这里统一转成 success=false，
   * 避免调用方把"地址失效/控制块不存在"当成异常直接终止而不做回退处理。
   */
  const runStart = useCallback(async (opts: RttStartOptions): Promise<RttStartResult> => {
    if (!uid) {
      return {
        success: false, up_channels: [], down_channels: [],
        up_channel: 0, down_channel: 0, error: '未选择探针',
      }
    }
    try {
      const result = await rttService.start(uid, opts)
      if (result.success) applyStartResult(result)
      return result
    } catch (e) {
      return {
        success: false, up_channels: [], down_channels: [],
        up_channel: 0, down_channel: 0, error: extractErrorMessage(e),
      }
    }
  }, [uid, applyStartResult])

  /**
   * 执行一次 attach（扫描 + 启动一次完成）。
   * 后端用 error_code 表达预期失败，异常统一转成 internal，调用方无需解析文案。
   */
  const runAttach = useCallback(async (opts: RttStartOptions): Promise<RttAttachResult> => {
    if (!uid) {
      return {
        success: false, up_channels: [], down_channels: [],
        up_channel: 0, down_channel: 0, error: '未选择探针',
        error_code: 'not_connected',
      }
    }
    try {
      const result = await rttService.attach(uid, opts)
      if (result.success) applyStartResult(result)
      return result
    } catch (e) {
      return {
        success: false, up_channels: [], down_channels: [],
        up_channel: 0, down_channel: 0, error: extractErrorMessage(e),
        error_code: 'internal',
      }
    }
  }, [uid, applyStartResult])

  /** 把过期的启动进度通知收掉，避免一直转圈 */
  const settleStale = useCallback((notifId: string) => {
    useNotificationStore.getState().update(notifId, {
      type: 'info',
      title: 'RTT 启动结果已忽略',
      message: '启动期间会话状态已变化',
      autoClose: true,
      autoCloseDelay: 3000,
    })
  }, [])

  const handleStart = useCallback(async () => {
    if (!uid) return
    const seq = ++opSeqRef.current
    const st = useRttStore.getState()
    st.setStarting(true)
    st.setError(null)
    // 整合"启动中"与"已完成"为同一条通知：先以 progress 显示，完成后 update 为 success/error
    const notifId = useNotificationStore.getState().push({
      source: 'rtt',
      type: 'progress',
      title: '正在启动 RTT 会话',
      message: st.scanMode === 'auto' ? '正在扫描 RTT 控制块...' : '正在与下位机建立 RTT 连接...',
    })

    const channelOpts = () => {
      const s = useRttStore.getState()
      return { up_channel: s.selectedUpChannel, down_channel: s.selectedDownChannel }
    }
    const fail = (message: string) => {
      useRttStore.getState().setError(message)
      useNotificationStore.getState().update(notifId, {
        type: 'error',
        title: 'RTT 启动失败',
        message,
        autoClose: true,
        autoCloseDelay: 8000,
      })
    }

    try {
      let result: RttStartResult | null = null
      let usedAddress: number | undefined

      if (st.scanMode === 'auto') {
        // 自动模式：一次 attach 完成"扫描当前控制块 + 启动"。
        // boot/app 互跳后旧地址属于另一个固件，因此不做地址记忆、不复用旧地址。
        const attached = await runAttach(channelOpts())
        if (seq !== opSeqRef.current) { settleStale(notifId); return }

        if (attached.error_code === 'multiple_candidates') {
          setControlBlockCandidates(attached.candidates ?? [])
          setShowControlBlockDialog(true)
          useRttStore.getState().setStarting(false)
          useNotificationStore.getState().update(notifId, {
            type: 'info',
            title: '发现多个 RTT 控制块',
            message: '请在弹窗中选择当前固件对应的控制块',
            autoClose: true,
            autoCloseDelay: 5000,
          })
          return
        }

        usedAddress = attached.address ?? undefined
        result = attached
      } else {
        // 指定地址 / 地址范围：尊重用户配置，不做扫描
        usedAddress = st.scanAddress
        result = await runStart({
          ...channelOpts(),
          address: st.scanAddress,
          ...(st.scanMode === 'range' ? { size: st.scanSize } : {}),
        })
      }

      if (seq !== opSeqRef.current) { settleStale(notifId); return }
      if (!result || !result.success) { fail(result?.error || '启动失败'); return }

      useNotificationStore.getState().update(notifId, {
        type: 'success',
        title: 'RTT 会话已启动',
        message: `Up: Channel ${result.up_channel}, Down: Channel ${result.down_channel}`
          + (usedAddress !== undefined ? ` · 控制块 ${formatAddress(usedAddress)}` : ''),
        autoClose: true,
        autoCloseDelay: 3000,
      })
    } catch (e) {
      if (seq !== opSeqRef.current) { settleStale(notifId); return }
      fail(extractErrorMessage(e))
    } finally {
      if (seq === opSeqRef.current) useRttStore.getState().setStarting(false)
    }
  }, [uid, runStart, runAttach, settleStale])

  /** 多控制块弹窗：用户选择某个控制块后启动 */
  const handleSelectControlBlock = useCallback(async (candidate: RttCandidate) => {
    if (!uid) return
    setShowControlBlockDialog(false)
    const seq = ++opSeqRef.current
    const st = useRttStore.getState()
    st.setStarting(true)
    st.setError(null)
    const notifId = useNotificationStore.getState().push({
      source: 'rtt',
      type: 'progress',
      title: '正在启动 RTT 会话',
      message: `正在连接控制块 ${formatAddress(candidate.address)}…`,
    })
    const finishError = (message: string) => {
      useRttStore.getState().setError(message)
      useNotificationStore.getState().update(notifId, {
        type: 'error',
        title: 'RTT 启动失败',
        message,
        autoClose: true,
        autoCloseDelay: 8000,
      })
    }
    try {
      const result = await runAttach({
        up_channel: st.selectedUpChannel,
        down_channel: st.selectedDownChannel,
        address: candidate.address,
      })
      if (seq !== opSeqRef.current) { settleStale(notifId); return }
      if (!result.success) { finishError(result.error || '启动失败'); return }
      useNotificationStore.getState().update(notifId, {
        type: 'success',
        title: 'RTT 会话已启动',
        message: `Up: Channel ${result.up_channel}, Down: Channel ${result.down_channel} · 控制块 ${formatAddress(candidate.address)}`,
        autoClose: true,
        autoCloseDelay: 3000,
      })
    } catch (e) {
      if (seq !== opSeqRef.current) { settleStale(notifId); return }
      finishError(extractErrorMessage(e))
    } finally {
      if (seq === opSeqRef.current) useRttStore.getState().setStarting(false)
    }
  }, [uid, runStart, runAttach, settleStale])

  const handleStop = useCallback(async () => {
    if (!uid) return
    // 让仍在返回途中的启动结果失效（后端也会取消后台启动流程）
    opSeqRef.current += 1
    const { setRunning, setStarting, reset } = useRttStore.getState()
    setStarting(false)
    try { await rttService.stop(uid) } catch { /* 忽略 */ }
    setRunning(false)
    reset()
    useNotificationStore.getState().push({
      source: 'rtt',
      type: 'info',
      title: 'RTT 会话已停止',
    })
  }, [uid])

  /** 弹窗内"重新扫描"：关闭弹窗后走完整启动流程（重新扫描候选） */
  const handleRescanControlBlocks = useCallback(() => {
    setShowControlBlockDialog(false)
    void handleStart()
  }, [handleStart])

  const canStart = !!uid && connected && !running && !starting && !showControlBlockDialog

  const dataSize = activeTab?.bufferSize ?? 0
  const sessionSection = useWorkbenchSectionState('rtt', 'session')
  const targetSection = useWorkbenchSectionState('rtt', 'target')
  const receiveSection = useWorkbenchSectionState('rtt', 'receive')
  const sendSection = useWorkbenchSectionState('rtt', 'send')

  return (
    <div className="flex w-full flex-col text-xs">
      {/* ① 会话控制：左侧启停按钮，右侧控制块扫描模式（"更多"展开设置） */}
      <WorkbenchSection
        id="session"
        title="会话控制"
        expanded={sessionSection.expanded}
        onToggle={sessionSection.toggle}
      >
        <div className="p-2">
          {/* 与下方"目标设备控制"、"清屏/清空"保持同一列宽（50/50），跨区域对齐 */}
          <div className="grid grid-cols-2 gap-1.5">
            {running ? (
              <Button
                onClick={handleStop}
                variant="destructive"
                size="sm"
                className="h-7 gap-1 text-[11px]"
                title="停止 RTT 会话"
              >
                <Square className="size-3" />
                停止
              </Button>
            ) : (
              <Button
                onClick={handleStart}
                disabled={!canStart}
                size="sm"
                className="h-7 gap-1 text-[11px]"
                title={connected ? '启动 RTT 会话' : '请先连接仿真器'}
              >
                {starting ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <Play className="size-3" />
                )}
                {starting ? '启动中...' : '启动'}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowScanDialog(true)}
              className="h-7 gap-1 px-2 text-[11px] text-muted-foreground"
              title="RTT 控制块扫描设置（自动检测 / 指定地址 / 地址范围）"
            >
              <ScanSearch className="size-3.5" />
              <span>{SCAN_MODE_LABEL[scanMode]}</span>
              <MoreHorizontal className="size-3.5 opacity-60" />
            </Button>
          </div>
        </div>
      </WorkbenchSection>

      {/* ② 目标设备控制 */}
      <WorkbenchSection
        id="target"
        title="目标设备控制"
        expanded={targetSection.expanded}
        onToggle={targetSection.toggle}
      >
        <div className="space-y-1.5 p-2">
          {/* [Run/Halt] [Reset]：直接操作 CPU 内核，与 RTT 轮询独立 */}
          <div className="flex gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className={cn(
                'h-7 flex-1 gap-1 text-[11px]',
                coreState === 'running'
                  ? 'border-amber-500/50 bg-amber-500/10 text-amber-600 hover:bg-amber-500/20 hover:text-amber-600'
                  : 'border-emerald-500/50 bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20 hover:text-emerald-600',
              )}
              onClick={onToggleDevice}
              disabled={!connected}
              title="Run/Halt 目标内核（不影响 RTT 轮询）"
            >
              {coreState === 'running' ? <><Pause className="size-3" /> Halt</> : <><Play className="size-3" /> Run</>}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-7 flex-1 gap-1 text-[11px] text-muted-foreground"
              onClick={onReset}
              disabled={!connected}
              title="复位目标芯片并重新初始化 RTT 控制块"
            >
              <RotateCcw className="size-3" /> Reset
            </Button>
          </div>
        </div>
      </WorkbenchSection>

      {/* ③ 接收配置 */}
      <WorkbenchSection
        id="receive"
        title="接收配置"
        expanded={receiveSection.expanded}
        onToggle={receiveSection.toggle}
      >
        <div className="space-y-1 p-2">

        {/* 输入模式切换（segmented） */}
        <div className="flex items-center rounded-md border border-border p-0.5">
          <button
            onClick={() => setInputMode('bar')}
            className={cn(
              'flex h-6 flex-1 items-center justify-center gap-1 rounded text-[11px] font-medium transition-colors',
              inputMode === 'bar' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
            )}
            title="输入栏模式"
          >
            <MessageSquare className="size-3" />
            输入栏
          </button>
          <button
            onClick={() => setInputMode('terminal')}
            className={cn(
              'flex h-6 flex-1 items-center justify-center gap-1 rounded text-[11px] font-medium transition-colors',
              inputMode === 'terminal' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
            )}
            title="终端模式"
          >
            <Keyboard className="size-3" />
            终端
          </button>
        </div>

        {/* 本地回显 / HEX 显示 / 时间戳：2x2 网格，与发送配置一致 */}
        <div className="grid grid-cols-2 gap-x-2 gap-y-1">
          {/* 本地回显：复选框 + 文字（仅终端模式） */}
          {inputMode === 'terminal' && (
            <CheckRow
              label="本地回显"
              checked={localEcho}
              onCheckedChange={setLocalEcho}
              title="开启后输入立即显示在终端。下位机 shell 通常会回显，无需开启；仅当下位机不回显时开启"
            />
          )}

          {/* HEX 显示：复选框 + 文字 */}
          <CheckRow
            label="HEX 显示"
            checked={displayMode === 'hex'}
            onCheckedChange={(v) => setDisplayMode(v ? 'hex' : 'text')}
            title="以十六进制格式显示接收数据"
          />

          {/* 接收时间戳：每行数据前追加时间戳（HEX 显示下不适用） */}
          <CheckRow
            label="时间戳"
            checked={receiveTimestamp}
            onCheckedChange={setReceiveTimestamp}
            disabled={displayMode === 'hex'}
            title="每行接收数据前追加时间戳（HEX 显示下不可用）"
          />
        </div>

        <div className="grid grid-cols-2 gap-1.5 pt-0.5">
          <Button variant="outline" size="sm" onClick={handleClear} className="h-7 text-[11px]" title="清屏：保留数据缓冲">
            <Eraser className="mr-1 h-3 w-3" />
            清屏
          </Button>
          <Button variant="outline" size="sm" onClick={handleClearData} className="h-7 text-[11px]" title="清空：清除数据缓冲">
            <Trash2 className="mr-1 h-3 w-3" />
            清空
          </Button>
        </div>

        <Button variant="outline" size="sm" onClick={() => setShowSaveDialog(true)} disabled={dataSize === 0} className="h-7 w-full text-[11px]" title="保存接收数据到文件">
          <Download className="mr-1 h-3 w-3" />
          保存数据{dataSize > 0 ? ` (${dataSize < 1024 ? `${dataSize}B` : `${(dataSize / 1024).toFixed(1)}K`})` : ''}
        </Button>

        <Button variant={recordToFile ? 'default' : 'outline'} size="sm" onClick={handleToggleRecord} disabled={!running} className="h-7 w-full text-[11px]" title="开启后持续把接收到的数据存入 .dat 文件">
          <FileDown className="mr-1 h-3 w-3" />
          {recordToFile ? '停止接收' : '接收数据到文件'}
        </Button>
        </div>
      </WorkbenchSection>

      {/* ④ 发送配置 */}
      <WorkbenchSection
        id="send"
        title="发送配置"
        expanded={sendSection.expanded}
        onToggle={sendSection.toggle}
      >
        <div className="space-y-1 p-2">

        {/* HEX 发送 / 回车换行 / 时间戳：2x2 网格 */}
        <div className="grid grid-cols-2 gap-x-2 gap-y-1">
          <CheckRow
            label="HEX 发送"
            checked={sendHex}
            onCheckedChange={setSendHex}
            disabled={!running}
            title="以十六进制格式发送"
          />
          <CheckRow
            label="回车换行"
            checked={sendNewline}
            onCheckedChange={setSendNewline}
            disabled={!running || sendHex}
            title="发送时追加换行符"
          />
          {/* 发送时间戳：发送内容前追加时间戳（HEX 发送下不适用） */}
          <CheckRow
            label="时间戳"
            checked={sendTimestamp}
            onCheckedChange={setSendTimestamp}
            disabled={!running || sendHex}
            title="输入栏发送文本时在内容前追加时间戳"
          />
        </div>

        {/* 定时发送：第 1 行复选框 + 文字；第 2 行常驻间隔配置 */}
        <CheckRow
          label="定时发送"
          checked={sendTiming}
          onCheckedChange={setSendTiming}
          disabled={!running}
          title="按间隔自动发送输入栏内容"
        />
        <ConfigSubRow disabled={!sendTiming || !running}>
          <span className="text-[10px] text-muted-foreground">间隔</span>
          <Input
            type="number"
            min={10}
            max={60000}
            value={sendTimingInterval}
            onChange={(e) => setSendTimingInterval(Number(e.target.value))}
            disabled={!sendTiming || !running}
            className="h-5 flex-1 px-1.5 text-[11px] font-mono"
            title="定时发送间隔（ms）"
          />
          <span className="text-[10px] text-muted-foreground">ms</span>
        </ConfigSubRow>

        {/* 校验：第 1 行复选框 + 文字；第 2 行类型选择；第 3 行字节范围 */}
        <CheckRow
          label="加校验"
          checked={sendChecksum}
          onCheckedChange={setSendChecksum}
          disabled={!running}
          title="附加校验值到数据末尾"
        />
        <ConfigSubRow disabled={!sendChecksum || !running}>
          <span className="text-[10px] text-muted-foreground">类型</span>
          <Select value={sendChecksumType} onValueChange={(v) => setSendChecksumType(v as ChecksumType)}>
            <SelectTrigger className="h-5 flex-1 text-[11px] px-1.5" title="校验类型">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CHECKSUM_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value} className="text-xs">
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </ConfigSubRow>
        {/* 校验范围：第 3 行起始字节下拉；第 4 行结束字节下拉 */}
        <ConfigSubRow disabled={!sendChecksum || !running}>
          <span className="text-[10px] text-muted-foreground">起始</span>
          <Select
            value={String(sendChecksumStart)}
            onValueChange={(v) => setSendChecksumStart(Number(v))}
          >
            <SelectTrigger className="h-5 flex-1 text-[11px] px-1.5" title="校验起始字节">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CHECKSUM_START_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={String(opt.value)} className="text-xs">
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </ConfigSubRow>
        <ConfigSubRow disabled={!sendChecksum || !running}>
          <span className="text-[10px] text-muted-foreground">结束</span>
          <Select
            value={String(sendChecksumEnd)}
            onValueChange={(v) => setSendChecksumEnd(Number(v))}
          >
            <SelectTrigger className="h-5 flex-1 text-[11px] px-1.5" title="校验结束字节">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CHECKSUM_END_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={String(opt.value)} className="text-xs">
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </ConfigSubRow>

        {/* 发送文件：高度统一 h-7 */}
        <SendFileButton uid={uid} running={running} getSendChannel={getSendChannel} />

        {/* 多字符串：高度统一 h-7 */}
        <Button variant="outline" size="sm" onClick={onOpenMultiString} disabled={!running} className="w-full justify-start text-[11px] h-7" title="多字符串管理">
          <ListChecks className="mr-1.5 h-3 w-3" />
          多字符串
        </Button>
        </div>
      </WorkbenchSection>

      <SaveFormatDialog open={showSaveDialog} onOpenChange={setShowSaveDialog} onConfirm={handleSave} dataSize={dataSize} />
      <ScanSettingsDialog
        open={showScanDialog}
        onOpenChange={setShowScanDialog}
        onRescan={() => {
          setShowScanDialog(false)
          handleRescanControlBlocks()
        }}
        canRescan={!!uid && connected && !running && !starting}
      />
      <ControlBlockDialog
        open={showControlBlockDialog}
        candidates={controlBlockCandidates}
        onOpenChange={setShowControlBlockDialog}
        onSelect={(candidate) => { void handleSelectControlBlock(candidate) }}
        onRescan={handleRescanControlBlocks}
      />
    </div>
  )
}
