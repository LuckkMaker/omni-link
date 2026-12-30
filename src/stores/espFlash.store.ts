import { create } from 'zustand'
import type { EspFlashResult } from '@shared/esp'
import * as espService from '@/services/esp'
import { readFile } from '@/services/file.service'
import { useDeviceSelection } from './device.store'
import { useEspStore } from './esp.store'
import { useNotificationStore } from './notification.store'
import { espLog } from './espLog'
import { base64ToBytes, buildCompareWindow, describeCompare } from '@/pages/flash/utils/compare'
import {
  ESP_PARTITION_TABLE_OFFSET,
  ESP_PARTITION_TABLE_READ_SIZE,
  parseEspPartitionTable,
  type EspPartition
} from '@/pages/flash/utils/espPartition'

export interface EspFlashTab {
  id: string
  title: string
  kind: 'file' | 'device' | 'compare'
  filePath: string | null
  baseAddress: number
  data: string | null
  size: number
  loading: boolean
  eraseMode: 'sector' | 'chip'
  verifyAfter: boolean
  resetAfter: boolean
  jumpAddr?: string
  highlightOffset?: number | null
  scrollTop?: number
  // compare tab 专用
  rightData?: string | null
  rightBaseAddress?: number
  rightTitle?: string
  leftTitle?: string
  windowStart?: number
  windowSize?: number
  firstDiff?: number | null
}

interface EspFlashStore {
  tabs: EspFlashTab[]
  activeTabId: string | null
  busy: boolean
  result: EspFlashResult | null
  showAddressDialog: boolean
  showCompareDialog: boolean
  partitions: EspPartition[]
  partitionsUid: string | null
  partitionsLoading: boolean
  partitionsError: string | null
  /** 数据已成功读取，但 0x8000 处不存在 ESP-IDF 分区表（固件未使用分区表） */
  partitionsAbsent: boolean
  pendingBinPath: string | null
  openFileTab: () => Promise<void>
  setShowAddressDialog: (show: boolean) => void
  setShowCompareDialog: (show: boolean) => void
  setPendingBinPath: (path: string | null) => void
  confirmBinAddress: (address: number) => Promise<void>
  closeTab: (id: string) => void
  selectTab: (id: string) => void
  updateTab: (id: string, patch: Partial<EspFlashTab>) => void
  setTabOption: (id: string, patch: Partial<Pick<EspFlashTab, 'eraseMode' | 'verifyAfter' | 'resetAfter'>>) => void
  saveTabAs: (id: string) => Promise<void>
  getActiveTab: () => EspFlashTab | null
  addDeviceTab: () => void
  doProgram: (verify?: boolean) => Promise<void>
  doVerify: () => Promise<void>
  doEraseChip: () => Promise<void>
  doReadBackChip: () => Promise<void>
  doReadBackRange: (address: number, size: number) => Promise<void>
  doResetRun: () => Promise<void>
  doReset: () => Promise<void>
  doFillMemory: (address: number, size: number, value: number) => Promise<void>
  doCompare: (filePath: string, options?: { startAddress?: number; size?: number }) => Promise<void>
  readPartitions: () => Promise<void>
  clearPartitions: () => void
}

let tabCounter = 0
const nextId = (): string => `esp-tab-${++tabCounter}`

function newDeviceTab(title: string): EspFlashTab {
  return {
    id: nextId(),
    title,
    kind: 'device',
    filePath: null,
    baseAddress: 0,
    data: null,
    size: 0,
    loading: false,
    eraseMode: 'sector',
    verifyAfter: true,
    resetAfter: false
  }
}

function fileName(path: string): string {
  return path.replace(/\\/g, '/').split('/').pop() || path
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

function formatHex(addr: number): string {
  return `0x${addr.toString(16).toUpperCase().padStart(8, '0')}`
}

/** Parse esptool's "16MB" / "4MB" style flash size into bytes. */
export function parseEspFlashSize(value: string | undefined | null): number | null {
  if (!value) return null
  const match = /^\s*(\d+(?:\.\d+)?)\s*(KB|MB)?\s*$/i.exec(value)
  if (!match) return null
  const amount = Number(match[1])
  if (!Number.isFinite(amount) || amount <= 0) return null
  const unit = (match[2] || 'MB').toUpperCase()
  return Math.round(amount * (unit === 'KB' ? 1024 : 1024 * 1024))
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

async function runOperation(
  title: string,
  startMessage: string,
  fn: (uid: string) => Promise<EspFlashResult>,
  successMessage: (result: EspFlashResult) => string
): Promise<EspFlashResult | null> {
  const flash = useEspFlashStore.getState()
  if (flash.busy) return null
  const esp = useEspStore.getState()
  if (useDeviceSelection.getState().activeKind !== 'esp' || !esp.selectedUid || !esp.info) {
    espLog('warning', 'flash', `${title}未执行：ESP 调试器尚未连接`)
    useNotificationStore.getState().push({
      source: 'flash',
      device: 'esp',
      type: 'warning',
      title: `${title}未执行`,
      message: 'ESP 调试器尚未连接',
      autoClose: true,
      autoCloseDelay: 3000
    })
    return null
  }

  const notif = useNotificationStore.getState()
  const notifId = notif.push({ source: 'flash', device: 'esp', type: 'progress', title: `正在${title}`, message: startMessage })
  espLog('info', 'flash', `${title}：${startMessage}`)
  useEspFlashStore.setState({ busy: true, result: null })
  try {
    const result = await fn(esp.selectedUid)
    useEspFlashStore.setState({ result })
    if (result.success) {
      const detail = successMessage(result)
      espLog('info', 'flash', `${title}完成：${detail}`)
      notif.update(notifId, {
        type: 'success',
        title: `${title}完成`,
        message: detail,
        autoClose: true,
        autoCloseDelay: 5000
      })
    } else {
      const message = result.error || '未知错误'
      espLog('error', 'flash', `${title}失败：${message}`)
      notif.update(notifId, {
        type: 'error',
        title: `${title}失败`,
        message,
        autoClose: true,
        autoCloseDelay: 7000
      })
    }
    return result
  } catch (err) {
    const message = errorMessage(err)
    useEspFlashStore.setState({ result: { success: false, error: message } })
    espLog('error', 'flash', `${title}失败：${message}`)
    notif.update(notifId, {
      type: 'error',
      title: `${title}失败`,
      message,
      autoClose: true,
      autoCloseDelay: 7000
    })
    return null
  } finally {
    useEspFlashStore.setState({ busy: false })
  }
}

async function readBack(address: number, size: number, title: string): Promise<void> {
  if (!Number.isFinite(size) || size <= 0) return
  const store = useEspFlashStore.getState()
  let target = store.getActiveTab()
  if (!target || target.kind !== 'device') {
    target = store.tabs.find((t) => t.kind === 'device') ?? null
  }
  if (!target) {
    store.addDeviceTab()
    target = useEspFlashStore.getState().getActiveTab()
  }
  if (!target) return
  const targetId = target.id
  useEspFlashStore.setState((state) => ({
    activeTabId: targetId,
    tabs: state.tabs.map((t) => t.id === targetId
      ? { ...t, loading: true, jumpAddr: '', highlightOffset: null, scrollTop: 0 }
      : t)
  }))

  const result = await runOperation(
    title,
    `正在读取 Flash 0x${address.toString(16).toUpperCase()} (${formatBytes(size)})...`,
    (uid) => espService.readEspFlash(uid, address, size),
    (result) => {
      if (result.success && result.base64_data) {
        useEspFlashStore.setState((state) => ({
          tabs: state.tabs.map((t) => t.id === targetId
            ? {
                ...t,
                baseAddress: result.base_address ?? address,
                data: result.base64_data!,
                size: result.bytes_read ?? size,
                loading: false,
                jumpAddr: '',
                highlightOffset: null,
                scrollTop: 0
              }
            : t)
        }))
      }
      return `读取 ${formatBytes(result.bytes_read ?? size)} · 耗时 ${((result.duration_ms ?? 0) / 1000).toFixed(2)}s`
    }
  )
  if (!result || !result.success || !result.base64_data) {
    useEspFlashStore.setState((state) => ({
      tabs: state.tabs.map((t) => t.id === targetId ? { ...t, loading: false } : t)
    }))
  }
}

const initialDeviceTab = newDeviceTab('Device Memory')

export const useEspFlashStore = create<EspFlashStore>((set, get) => ({
  tabs: [initialDeviceTab],
  activeTabId: initialDeviceTab.id,
  busy: false,
  result: null,
  showAddressDialog: false,
  showCompareDialog: false,
  partitions: [],
  partitionsUid: null,
  partitionsLoading: false,
  partitionsError: null,
  partitionsAbsent: false,
  pendingBinPath: null,

  openFileTab: async () => {
    const path = await window.electron?.openFileDialog({
      extensions: ['bin'],
      title: '选择 ESP 固件 (.bin)',
      pathKey: 'firmware-esp'
    })
    if (!path) return
    if (!path.toLowerCase().endsWith('.bin')) {
      useNotificationStore.getState().push({
        source: 'flash',
        device: 'esp',
        type: 'warning',
        title: '无法打开固件',
        message: 'ESP Flash 当前仅支持 .bin 文件',
        autoClose: true,
        autoCloseDelay: 4000
      })
      return
    }
    set({ pendingBinPath: path, showAddressDialog: true })
  },

  setShowAddressDialog: (show) => set({ showAddressDialog: show }),
  setShowCompareDialog: (show) => set({ showCompareDialog: show }),
  setPendingBinPath: (path) => set({ pendingBinPath: path }),

  confirmBinAddress: async (address) => {
    const path = get().pendingBinPath
    set({ showAddressDialog: false, pendingBinPath: null })
    if (!path) return
    const id = nextId()
    const tab: EspFlashTab = {
      id,
      title: fileName(path),
      kind: 'file',
      filePath: path,
      baseAddress: address,
      data: null,
      size: 0,
      loading: true,
      eraseMode: 'sector',
      verifyAfter: true,
      resetAfter: false
    }
    set((state) => ({ tabs: [...state.tabs, tab], activeTabId: id }))
    try {
      const data = await readFile(path, address)
      get().updateTab(id, {
        data: data.data,
        baseAddress: address,
        size: data.size,
        loading: false
      })
    } catch (err) {
      get().updateTab(id, { loading: false })
      useNotificationStore.getState().push({
        source: 'flash',
        device: 'esp',
        type: 'error',
        title: '打开固件失败',
        message: errorMessage(err),
        autoClose: true,
        autoCloseDelay: 6000
      })
    }
  },

  closeTab: (id) => {
    set((state) => {
      const index = state.tabs.findIndex((t) => t.id === id)
      if (index < 0) return state
      if (index === 0 && state.tabs[index].kind === 'device') return state
      const tabs = state.tabs.filter((t) => t.id !== id)
      let activeTabId = state.activeTabId
      if (state.activeTabId === id) {
        activeTabId = tabs.length > 0 ? tabs[tabs.length - 1].id : null
      }
      return { tabs, activeTabId }
    })
  },

  selectTab: (id) => set({ activeTabId: id }),

  updateTab: (id, patch) => {
    set((state) => ({
      tabs: state.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t))
    }))
  },

  setTabOption: (id, patch) => {
    get().updateTab(id, patch)
  },

  saveTabAs: async (id) => {
    const tab = get().tabs.find((t) => t.id === id)
    if (!tab?.data) return
    const defaultName = `${tab.title.replace(/\.[^.]+$/, '').replace(/\s+/g, '_')}.bin`
    const savePath = await window.electron?.saveFileDialog?.(defaultName)
    if (!savePath) return
    try {
      const { api } = await import('@/services/api')
      const client = await api()
      await client.post('/api/files/save', { file_path: savePath, data: tab.data })
      useNotificationStore.getState().push({
        source: 'flash',
        device: 'esp',
        type: 'success',
        title: '另存为成功',
        message: `已保存到 ${fileName(savePath)}`,
        autoClose: true,
        autoCloseDelay: 3000
      })
    } catch (err) {
      useNotificationStore.getState().push({
        source: 'flash',
        device: 'esp',
        type: 'error',
        title: '另存为失败',
        message: errorMessage(err),
        autoClose: true,
        autoCloseDelay: 6000
      })
    }
  },

  getActiveTab: () => {
    const { tabs, activeTabId } = get()
    return tabs.find((t) => t.id === activeTabId) ?? null
  },

  addDeviceTab: () => {
    const deviceCount = get().tabs.filter((t) => t.kind === 'device').length
    const tab = newDeviceTab(deviceCount > 0 ? `Device Memory ${deviceCount + 1}` : 'Device Memory')
    set((state) => ({ tabs: [...state.tabs, tab], activeTabId: tab.id }))
  },

  doProgram: async (verify) => {
    const tab = get().getActiveTab()
    if (!tab || tab.kind !== 'file' || !tab.filePath || !tab.data) return
    const shouldVerify = verify ?? tab.verifyAfter
    const eraseMode = tab.eraseMode
    const resetAfter = tab.resetAfter
    const baseAddress = tab.baseAddress
    await runOperation(
      shouldVerify ? '编程并校验' : '编程',
      '正在通过 USB Serial/JTAG (COM) 调用 esptool...',
      (uid) => espService.programEsp(uid, {
        filePath: tab.filePath!,
        baseAddress,
        verify: shouldVerify,
        reset: resetAfter,
        erase: eraseMode
      }),
      (result) => {
        const bytes = result.bytes_written ?? tab.size
        const duration = ((result.duration_ms ?? 0) / 1000).toFixed(2)
        return `写入 ${formatBytes(bytes)} · 耗时 ${duration}s${shouldVerify ? ' · 已校验' : ''}`
      }
    )
  },

  doVerify: async () => {
    const tab = get().getActiveTab()
    if (!tab || tab.kind !== 'file' || !tab.filePath) return
    const filePath = tab.filePath
    const baseAddress = tab.baseAddress
    await runOperation(
      '校验',
      '正在通过 USB Serial/JTAG (COM) 校验 Flash...',
      (uid) => espService.verifyEsp(uid, filePath, baseAddress),
      (result) => `校验通过 ${formatBytes(result.bytes_verified ?? tab.size)} · 耗时 ${((result.duration_ms ?? 0) / 1000).toFixed(2)}s`
    )
  },

  doEraseChip: async () => {
    const result = await runOperation(
      '整片擦除',
      '正在擦除整片 Flash...',
      (uid) => espService.eraseEspChip(uid),
      (result) => `已整片擦除 ${formatBytes(result.bytes_erased ?? 0)} · 耗时 ${((result.duration_ms ?? 0) / 1000).toFixed(2)}s`
    )
    if (result?.success) set({ partitions: [], partitionsUid: null, partitionsError: null, partitionsAbsent: false })
  },

  doReadBackChip: async () => {
    const size = parseEspFlashSize(useEspStore.getState().info?.flash_size)
    if (!size) {
      espLog('warning', 'flash', '读回整片未执行：未读取到 Flash 容量，请重新连接 ESP 调试器')
      useNotificationStore.getState().push({
        source: 'flash',
        device: 'esp',
        type: 'warning',
        title: '读回整片未执行',
        message: '未读取到 Flash 容量，请重新连接 ESP 调试器',
        autoClose: true,
        autoCloseDelay: 5000
      })
      return
    }
    await readBack(0, size, '读回整片')
  },

  doReadBackRange: async (address, size) => {
    await readBack(address, size, '按范围读回')
  },

  doResetRun: async () => {
    await runOperation(
      'Reset Run',
      '正在复位并运行...',
      (uid) => espService.resetEsp(uid, true),
      () => '目标已复位并运行'
    )
  },

  doReset: async () => {
    await runOperation(
      'Reset',
      '正在复位...',
      (uid) => espService.resetEsp(uid, false),
      () => '目标已复位'
    )
  },

  doFillMemory: async (address, size, value) => {
    // 纯前端操作：仅修改当前 tab 的内存数据，不写 Flash、不调用后端。
    const tab = get().getActiveTab()
    const notif = useNotificationStore.getState()
    const addrStr = formatHex(address)
    const endStr = formatHex(address + size - 1)
    const valStr = `0x${value.toString(16).toUpperCase().padStart(2, '0')}`

    if (!tab) {
      notif.push({ source: 'flash', device: 'esp', type: 'warning', title: '填充内存未执行', message: '没有激活的数据 Tab', autoClose: true, autoCloseDelay: 5000 })
      return
    }
    if (tab.kind === 'compare') {
      notif.push({ source: 'flash', device: 'esp', type: 'warning', title: '填充内存未执行', message: '比较 Tab 不支持填充操作，请切换到文件或设备 Tab', autoClose: true, autoCloseDelay: 5000 })
      return
    }
    if (!tab.data) {
      notif.push({ source: 'flash', device: 'esp', type: 'warning', title: '填充内存未执行', message: '当前 Tab 没有数据，请先打开文件或读回 Flash', autoClose: true, autoCloseDelay: 5000 })
      return
    }

    const fillStart = address
    const fillEnd = address + size - 1
    const dataStart = tab.baseAddress
    const dataEnd = tab.baseAddress + tab.size - 1
    if (fillStart < dataStart || fillEnd > dataEnd) {
      notif.push({
        source: 'flash',
        device: 'esp',
        type: 'warning',
        title: '填充内存未执行',
        message: `地址范围超出数据范围。数据范围: ${formatHex(dataStart)}..${formatHex(dataEnd)}，请求范围: ${addrStr}..${endStr}`,
        autoClose: true,
        autoCloseDelay: 5000
      })
      return
    }

    const notifId = notif.push({ source: 'flash', device: 'esp', type: 'progress', title: '正在填充内存', message: `填充 ${addrStr}..${endStr} (${valStr})`, progress: 0 })
    try {
      const bytes = base64ToBytes(tab.data)
      bytes.fill(value, address - tab.baseAddress, address - tab.baseAddress + size)
      let newBinary = ''
      const chunkSize = 0x8000
      for (let i = 0; i < bytes.length; i += chunkSize) {
        newBinary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunkSize)) as unknown as number[])
      }
      const newBase64 = btoa(newBinary)
      get().updateTab(tab.id, { data: newBase64, size: bytes.length })
      notif.update(notifId, {
        type: 'success',
        title: '填充内存完成',
        message: `已填充 ${addrStr}..${endStr} (${valStr})`,
        autoClose: true,
        autoCloseDelay: 3000
      })
    } catch (err) {
      notif.update(notifId, {
        type: 'error',
        title: '填充内存失败',
        message: errorMessage(err),
        autoClose: true,
        autoCloseDelay: 5000
      })
    }
  },

  doCompare: async (filePath, options) => {
    const tab = get().getActiveTab()
    if (!tab?.data || tab.kind === 'compare') return
    set({ showCompareDialog: false })

    const notif = useNotificationStore.getState()
    const notifId = notif.push({ source: 'flash', device: 'esp', type: 'progress', title: '正在比较', message: '正在加载参考文件…' })

    try {
      const isBin = filePath.toLowerCase().endsWith('.bin')
      // ESP 的地址是 Flash 偏移；.bin 按窗口偏移加载，其它固件格式若被选中则用文件自带地址
      const windowStart = options?.startAddress ?? tab.baseAddress
      let refBaseAddr: number
      let refData: string
      if (isBin) {
        const data = await readFile(filePath, windowStart)
        refData = data.data
        refBaseAddr = data.base_address ?? windowStart
      } else {
        const data = await readFile(filePath)
        refData = data.data
        refBaseAddr = data.base_address
      }

      const compareWindow = buildCompareWindow(
        { bytes: base64ToBytes(tab.data), base: tab.baseAddress },
        { bytes: base64ToBytes(refData), base: refBaseAddr },
        { start: windowStart, size: options?.size }
      )

      const id = nextId()
      const leftTitle = tab.title
      const rightTitle = fileName(filePath)
      set((state) => ({
        tabs: [...state.tabs, {
          id,
          title: `Compare: ${leftTitle} vs ${rightTitle}`,
          kind: 'compare' as const,
          filePath: null,
          baseAddress: tab.baseAddress,
          data: tab.data,
          size: tab.size,
          loading: false,
          eraseMode: 'sector',
          verifyAfter: true,
          resetAfter: false,
          rightData: refData,
          rightBaseAddress: refBaseAddr,
          leftTitle,
          rightTitle,
          windowStart: compareWindow.start,
          windowSize: compareWindow.size,
          firstDiff: compareWindow.firstDiff
        }],
        activeTabId: id
      }))

      const hasDiff = compareWindow.diffCount > 0 || compareWindow.onlyLeft > 0 || compareWindow.onlyRight > 0
      const diffAddr = compareWindow.firstDiff != null ? ` · 首个差异 ${formatHex(compareWindow.firstDiff)}` : ''
      notif.update(notifId, {
        type: hasDiff ? 'warning' : 'success',
        title: '比较完成',
        message: `${describeCompare(compareWindow)}${diffAddr}`,
        autoClose: true,
        autoCloseDelay: 5000
      })
    } catch (err) {
      notif.update(notifId, { type: 'error', title: '比较失败', message: errorMessage(err), autoClose: true, autoCloseDelay: 5000 })
    }
  },

  readPartitions: async () => {
    const flash = get()
    if (flash.partitionsLoading || flash.busy) return
    const esp = useEspStore.getState()
    if (useDeviceSelection.getState().activeKind !== 'esp' || !esp.selectedUid || !esp.info) {
      set({ partitions: [], partitionsUid: null, partitionsError: 'ESP 调试器尚未连接', partitionsAbsent: false })
      return
    }
    const uid = esp.selectedUid
    set({ busy: true, partitionsLoading: true, partitionsError: null, partitionsAbsent: false })
    try {
      const result = await espService.readEspFlash(uid, ESP_PARTITION_TABLE_OFFSET, ESP_PARTITION_TABLE_READ_SIZE)
      if (!result.success || !result.base64_data) {
        throw new Error(result.error || '读取 ESP 分区表失败')
      }
      const parsed = parseEspPartitionTable(base64ToBytes(result.base64_data))
      if (parsed.error) {
        set({ partitions: [], partitionsUid: uid, partitionsError: parsed.error, partitionsAbsent: true })
        espLog('warning', 'flash', `未读取到 ESP 分区表：${parsed.error}`)
        return
      }
      set({ partitions: parsed.partitions, partitionsUid: uid, partitionsError: null })
      espLog('info', 'flash', `读取分区表完成：发现 ${parsed.partitions.length} 个分区`)
    } catch (err) {
      const message = errorMessage(err)
      set({ partitions: [], partitionsUid: uid, partitionsError: message, partitionsAbsent: false })
      espLog('error', 'flash', `读取分区表失败：${message}`)
    } finally {
      set({ busy: false, partitionsLoading: false })
    }
  },

  clearPartitions: () => {
    set({ partitions: [], partitionsUid: null, partitionsError: null, partitionsAbsent: false })
  }
}))
