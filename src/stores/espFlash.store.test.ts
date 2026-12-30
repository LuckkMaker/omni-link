import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  programEsp: vi.fn(),
  verifyEsp: vi.fn(),
  eraseEspChip: vi.fn(),
  readEspFlash: vi.fn(),
  resetEsp: vi.fn(),
  readFile: vi.fn(),
  push: vi.fn(),
  update: vi.fn()
}))

vi.mock('@/services/esp', () => ({
  listEspChannels: vi.fn(),
  identifyEspChannel: vi.fn(),
  programEsp: mocks.programEsp,
  verifyEsp: mocks.verifyEsp,
  eraseEspChip: mocks.eraseEspChip,
  readEspFlash: mocks.readEspFlash,
  resetEsp: mocks.resetEsp
}))

vi.mock('@/services/file.service', () => ({
  readFile: mocks.readFile
}))

vi.mock('@/stores/notification.store', () => ({
  useNotificationStore: {
    getState: () => ({ push: mocks.push, update: mocks.update })
  }
}))

import { parseEspFlashSize, useEspFlashStore } from './espFlash.store'
import { useEspStore } from './esp.store'
import { useDeviceSelection } from './device.store'
import { useLogStore } from './log.store'

const uid = 'esp-usb-jtag:com15'

function connected() {
  useDeviceSelection.setState({ activeKind: 'esp' })
  useEspStore.setState({
    channels: [{ uid, kind: 'esp-usb-serial-jtag', port: 'COM15', chip: 'esp32s3', capabilities: [] }],
    selectedUid: uid,
    info: { success: true, port: 'COM15', chip: 'esp32s3', flash_size: '16MB' },
    loading: false,
    identifying: false,
    error: null
  })
}

function fileTab() {
  return {
    id: 'tab-file',
    title: 'omni.bin',
    kind: 'file' as const,
    filePath: 'C:\\fw\\omni.bin',
    baseAddress: 0x1000,
    data: 'AQID',
    size: 3,
    loading: false,
    eraseMode: 'sector' as const,
    verifyAfter: true,
    resetAfter: false
  }
}

function deviceTab() {
  return {
    id: 'tab-device',
    title: 'Device Memory',
    kind: 'device' as const,
    filePath: null,
    baseAddress: 0,
    data: null,
    size: 0,
    loading: false,
    eraseMode: 'sector' as const,
    verifyAfter: true,
    resetAfter: false
  }
}

function espLogs() {
  return useLogStore.getState().logs
    .filter((l) => l.device === 'esp')
    .map(({ level, message }) => ({ level, message }))
}

function toBase64(values: number[]): string {
  return btoa(String.fromCharCode(...values))
}

function fromBase64(data: string): number[] {
  return Array.from(atob(data)).map((ch) => ch.charCodeAt(0))
}

function toBase64Bytes(bytes: Uint8Array): string {
  return btoa(String.fromCharCode.apply(null, Array.from(bytes) as unknown as number[]))
}

function partitionEntry(type: number, subtype: number, offset: number, size: number, label: string): number[] {
  const bytes = new Uint8Array(32)
  const view = new DataView(bytes.buffer)
  bytes[0] = 0xaa
  bytes[1] = 0x50
  bytes[2] = type
  bytes[3] = subtype
  view.setUint32(4, offset, true)
  view.setUint32(8, size, true)
  for (let i = 0; i < label.length; i++) bytes[12 + i] = label.charCodeAt(i)
  return Array.from(bytes)
}

describe('ESP Flash store', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.push.mockReturnValue('notif-1')
    useLogStore.setState({ logs: [], filter: 'all', showDebug: false })
    connected()
    const dev = deviceTab()
    useEspFlashStore.setState({
      tabs: [dev],
      activeTabId: dev.id,
      busy: false,
      result: null,
      showAddressDialog: false,
      showCompareDialog: false,
      partitions: [],
      partitionsUid: null,
      partitionsLoading: false,
      partitionsError: null,
      partitionsAbsent: false,
      pendingBinPath: null
    })
  })

  it('parses esptool flash sizes', () => {
    expect(parseEspFlashSize('16MB')).toBe(16 * 1024 * 1024)
    expect(parseEspFlashSize('4 MB')).toBe(4 * 1024 * 1024)
    expect(parseEspFlashSize('512KB')).toBe(512 * 1024)
    expect(parseEspFlashSize('')).toBeNull()
    expect(parseEspFlashSize('auto')).toBeNull()
  })

  it('loads a .bin tab at the requested flash offset', async () => {
    mocks.readFile.mockResolvedValue({ format: 'bin', base_address: 0x1000, data: 'AQID', size: 3 })
    useEspFlashStore.setState({ pendingBinPath: 'C:\\fw\\omni.bin', showAddressDialog: true })
    await useEspFlashStore.getState().confirmBinAddress(0x1000)
    const state = useEspFlashStore.getState()
    expect(state.tabs).toHaveLength(2)
    const file = state.tabs.find((t) => t.kind === 'file')
    expect(file).toMatchObject({
      title: 'omni.bin',
      kind: 'file',
      baseAddress: 0x1000,
      data: 'AQID',
      size: 3,
      loading: false
    })
    expect(state.activeTabId).toBe(file?.id)
    expect(state.showAddressDialog).toBe(false)
  })

  it('programs with the selected erase/reset options and CDC transport', async () => {
    const tab = { ...fileTab(), eraseMode: 'chip' as const, resetAfter: true }
    useEspFlashStore.setState({ tabs: [tab], activeTabId: tab.id })
    mocks.programEsp.mockResolvedValue({ success: true, bytes_written: 3, duration_ms: 120, verified: true })
    await useEspFlashStore.getState().doProgram(true)
    expect(mocks.programEsp).toHaveBeenCalledWith(uid, {
      filePath: 'C:\\fw\\omni.bin',
      baseAddress: 0x1000,
      verify: true,
      reset: true,
      erase: 'chip'
    })
    expect(useEspFlashStore.getState().busy).toBe(false)
    expect(useEspFlashStore.getState().result?.success).toBe(true)
    expect(mocks.update).toHaveBeenCalledWith('notif-1', expect.objectContaining({ type: 'success' }))
  })

  it('uses the per-tab verify option for plain Program and lets Program & Verify override it', async () => {
    mocks.programEsp.mockResolvedValue({ success: true, bytes_written: 3, duration_ms: 120, verified: true })
    const tab = { ...fileTab(), verifyAfter: true }
    useEspFlashStore.setState({ tabs: [tab], activeTabId: tab.id })

    await useEspFlashStore.getState().doProgram()
    expect(mocks.programEsp).toHaveBeenLastCalledWith(uid, expect.objectContaining({ verify: true }))

    const noVerify = { ...fileTab(), verifyAfter: false }
    useEspFlashStore.setState({ tabs: [noVerify], activeTabId: noVerify.id })
    await useEspFlashStore.getState().doProgram()
    expect(mocks.programEsp).toHaveBeenLastCalledWith(uid, expect.objectContaining({ verify: false }))

    await useEspFlashStore.getState().doProgram(true)
    expect(mocks.programEsp).toHaveBeenLastCalledWith(uid, expect.objectContaining({ verify: true }))
  })

  it('maps verify/erase to esptool endpoints and does not dispatch when disconnected', async () => {
    const tab = fileTab()
    useEspFlashStore.setState({ tabs: [tab], activeTabId: tab.id })
    mocks.verifyEsp.mockResolvedValue({ success: true, bytes_verified: 3, duration_ms: 10 })
    mocks.eraseEspChip.mockResolvedValue({ success: true, bytes_erased: 16 * 1024 * 1024, duration_ms: 20 })
    await useEspFlashStore.getState().doVerify()
    expect(mocks.verifyEsp).toHaveBeenCalledWith(uid, 'C:\\fw\\omni.bin', 0x1000)
    await useEspFlashStore.getState().doEraseChip()
    expect(mocks.eraseEspChip).toHaveBeenCalledWith(uid)

    useEspStore.setState({ info: null })
    await useEspFlashStore.getState().doVerify()
    expect(mocks.verifyEsp).toHaveBeenCalledTimes(1)
    expect(mocks.push).toHaveBeenCalledWith(expect.objectContaining({
      title: '校验未执行',
      type: 'warning',
      source: 'flash',
      device: 'esp'
    }))
  })

  it('reads back whole-chip/range into a tab and maps reset run/halt', async () => {
    const dev = deviceTab()
    useEspFlashStore.setState({ tabs: [dev, fileTab()], activeTabId: 'tab-file' })
    mocks.readEspFlash.mockResolvedValueOnce({ success: true, base64_data: 'AQID', bytes_read: 3, base_address: 0, duration_ms: 5 })
    await useEspFlashStore.getState().doReadBackChip()
    expect(mocks.readEspFlash).toHaveBeenCalledWith(uid, 0, 16 * 1024 * 1024)
    let state = useEspFlashStore.getState()
    expect(state.tabs).toHaveLength(2)
    expect(state.tabs.find((t) => t.id === dev.id)).toMatchObject({ kind: 'device', baseAddress: 0, data: 'AQID', size: 3, loading: false })
    expect(state.activeTabId).toBe(dev.id)

    mocks.readEspFlash.mockResolvedValueOnce({ success: true, base64_data: 'BAUG', bytes_read: 0x20, base_address: 0x1000, duration_ms: 6 })
    await useEspFlashStore.getState().doReadBackRange(0x1000, 0x20)
    expect(mocks.readEspFlash).toHaveBeenLastCalledWith(uid, 0x1000, 0x20)
    state = useEspFlashStore.getState()
    expect(state.tabs.find((t) => t.id === dev.id)).toMatchObject({ baseAddress: 0x1000, data: 'BAUG', size: 0x20 })

    mocks.resetEsp.mockResolvedValue({ success: true, duration_ms: 5 })
    await useEspFlashStore.getState().doResetRun()
    await useEspFlashStore.getState().doReset()
    expect(mocks.resetEsp).toHaveBeenNthCalledWith(1, uid, true)
    expect(mocks.resetEsp).toHaveBeenNthCalledWith(2, uid, false)
    state = useEspFlashStore.getState()
    expect(state.busy).toBe(false)
  })

  it('keeps the first Device Memory tab and adds new device tabs', () => {
    const initial = useEspFlashStore.getState()
    expect(initial.tabs.map((t) => t.kind)).toEqual(['device'])
    expect(initial.tabs[0].title).toBe('Device Memory')
    initial.closeTab(initial.tabs[0].id)
    expect(useEspFlashStore.getState().tabs).toHaveLength(1)

    useEspFlashStore.getState().addDeviceTab()
    const withSecond = useEspFlashStore.getState()
    expect(withSecond.tabs.map((t) => t.title)).toEqual(['Device Memory', 'Device Memory 2'])
    expect(withSecond.tabs[1]).toMatchObject({ kind: 'device', baseAddress: 0, data: null })
    expect(withSecond.activeTabId).toBe(withSecond.tabs[1].id)

    withSecond.closeTab(withSecond.tabs[1].id)
    expect(useEspFlashStore.getState().tabs).toHaveLength(1)
    expect(useEspFlashStore.getState().activeTabId).toBe(initial.tabs[0].id)
  })

  it('logs every existing flash operation with start and success entries', async () => {
    const cases = [
      { title: '编程', run: () => useEspFlashStore.getState().doProgram(false) },
      { title: '编程并校验', run: () => useEspFlashStore.getState().doProgram(true) },
      { title: '校验', run: () => useEspFlashStore.getState().doVerify() },
      { title: '整片擦除', run: () => useEspFlashStore.getState().doEraseChip() },
      { title: '读回整片', run: () => useEspFlashStore.getState().doReadBackChip() },
      { title: '按范围读回', run: () => useEspFlashStore.getState().doReadBackRange(0x1000, 0x20) },
      { title: 'Reset Run', run: () => useEspFlashStore.getState().doResetRun() },
      { title: 'Reset', run: () => useEspFlashStore.getState().doReset() },
    ]
    const resetResult = { success: true, duration_ms: 5 }
    mocks.programEsp.mockResolvedValue({ success: true, bytes_written: 3, duration_ms: 120, verified: true })
    mocks.verifyEsp.mockResolvedValue({ success: true, bytes_verified: 3, duration_ms: 10 })
    mocks.eraseEspChip.mockResolvedValue({ success: true, bytes_erased: 16 * 1024 * 1024, duration_ms: 20 })
    mocks.readEspFlash.mockResolvedValue({ success: true, base64_data: 'AQID', bytes_read: 3, base_address: 0, duration_ms: 5 })
    mocks.resetEsp.mockResolvedValue(resetResult)

    for (const item of cases) {
      vi.clearAllMocks()
      mocks.push.mockReturnValue('notif-1')
      useLogStore.setState({ logs: [], filter: 'all', showDebug: false })
      connected()
      useEspFlashStore.setState({
        tabs: [fileTab(), deviceTab()],
        activeTabId: 'tab-file',
        busy: false,
        result: null,
        showAddressDialog: false,
        pendingBinPath: null
      })

      await item.run()

      const logs = espLogs()
      expect(logs).toHaveLength(2)
      expect(useLogStore.getState().logs.every((l) => l.source === 'flash' && l.device === 'esp')).toBe(true)
      expect(logs[0].level).toBe('info')
      expect(logs[0].message.startsWith(`${item.title}：`)).toBe(true)
      expect(logs[1].level).toBe('info')
      expect(logs[1].message.startsWith(`${item.title}完成：`)).toBe(true)
      expect(mocks.push).toHaveBeenCalledTimes(1)
      expect(mocks.update).toHaveBeenCalledTimes(1)
      expect(useEspFlashStore.getState().busy).toBe(false)
    }
  })

  it('fills bytes in the active tab in memory and rejects out-of-range fills', async () => {
    const tab = { ...fileTab(), baseAddress: 0, data: 'AQID', size: 3 }
    useEspFlashStore.setState({ tabs: [tab], activeTabId: tab.id })
    mocks.push.mockReturnValue('notif-fill')

    await useEspFlashStore.getState().doFillMemory(1, 2, 0xaa)
    const filled = useEspFlashStore.getState().tabs.find((t) => t.id === tab.id)
    expect(fromBase64(filled?.data ?? '')).toEqual([1, 0xaa, 0xaa])
    expect(mocks.programEsp).not.toHaveBeenCalled()
    expect(mocks.update).toHaveBeenCalledWith('notif-fill', expect.objectContaining({ type: 'success' }))

    vi.clearAllMocks()
    mocks.push.mockReturnValue('notif-fill')
    await useEspFlashStore.getState().doFillMemory(0, 4, 0)
    const unchanged = useEspFlashStore.getState().tabs.find((t) => t.id === tab.id)
    expect(fromBase64(unchanged?.data ?? '')).toEqual([1, 0xaa, 0xaa])
    expect(mocks.push).toHaveBeenCalledWith(expect.objectContaining({
      title: '填充内存未执行',
      type: 'warning',
      source: 'flash',
      device: 'esp'
    }))
  })

  it('compares a .bin by ESP flash offset and creates a compare tab', async () => {
    const tab = { ...fileTab(), baseAddress: 0, data: 'AQID', size: 3 }
    useEspFlashStore.setState({ tabs: [tab], activeTabId: tab.id })
    mocks.push.mockReturnValue('notif-compare')
    mocks.readFile.mockResolvedValue({ data: toBase64([1, 2, 9]), format: 'bin', base_address: 0, size: 3 })

    await useEspFlashStore.getState().doCompare('ref.bin')

    expect(mocks.readFile).toHaveBeenCalledWith('ref.bin', 0)
    expect(mocks.update).toHaveBeenCalledWith('notif-compare', expect.objectContaining({ type: 'warning', title: '比较完成' }))
    const state = useEspFlashStore.getState()
    const active = state.tabs.find((t) => t.id === state.activeTabId)
    expect(active).toMatchObject({
      kind: 'compare',
      baseAddress: 0,
      rightBaseAddress: 0,
      rightTitle: 'ref.bin',
      windowStart: 0,
      windowSize: 3,
      firstDiff: 2
    })
  })

  it('reads and parses the ESP partition table from flash offset 0x8000', async () => {
    const table = new Uint8Array([
      ...partitionEntry(0x01, 0x02, 0x9000, 0x6000, 'nvs'),
      ...partitionEntry(0x00, 0x00, 0x10000, 0x100000, 'factory')
    ])
    mocks.readEspFlash.mockResolvedValue({
      success: true,
      base64_data: toBase64Bytes(table),
      bytes_read: table.length,
      base_address: 0x8000,
      duration_ms: 5
    })

    await useEspFlashStore.getState().readPartitions()

    expect(mocks.readEspFlash).toHaveBeenCalledWith(uid, 0x8000, 0x1000)
    const state = useEspFlashStore.getState()
    expect(state.partitionsUid).toBe(uid)
    expect(state.partitionsLoading).toBe(false)
    expect(state.busy).toBe(false)
    expect(state.partitionsError).toBeNull()
    expect(state.partitionsAbsent).toBe(false)
    expect(state.partitions).toEqual([
      expect.objectContaining({ label: 'nvs', typeName: 'data', subtypeName: 'nvs', offset: 0x9000, size: 0x6000 }),
      expect.objectContaining({ label: 'factory', typeName: 'app', subtypeName: 'factory', offset: 0x10000, size: 0x100000 })
    ])
    expect(espLogs()).toEqual([{ level: 'info', message: '读取分区表完成：发现 2 个分区' }])
  })

  it('reports an invalid partition table and refuses to read when ESP is disconnected', async () => {
    mocks.readEspFlash.mockResolvedValue({
      success: true,
      base64_data: toBase64Bytes(new Uint8Array(0x40)),
      bytes_read: 0x40,
      base_address: 0x8000,
      duration_ms: 5
    })
    await useEspFlashStore.getState().readPartitions()
    let state = useEspFlashStore.getState()
    expect(state.partitions).toEqual([])
    expect(state.partitionsError).toContain('未找到有效的 ESP 分区表')
    expect(state.partitionsAbsent).toBe(true)
    expect(state.busy).toBe(false)
    expect(espLogs()).toEqual([{
      level: 'warning',
      message: '未读取到 ESP 分区表：未找到有效的 ESP 分区表（设备 0x8000 处不是分区表）'
    }])

    vi.clearAllMocks()
    useEspStore.setState({ info: null })
    await useEspFlashStore.getState().readPartitions()
    expect(mocks.readEspFlash).not.toHaveBeenCalled()
    state = useEspFlashStore.getState()
    expect(state.partitionsError).toBe('ESP 调试器尚未连接')
    expect(state.partitionsAbsent).toBe(false)
  })

  it('logs business failures and request exceptions with the original error text', async () => {
    const tab = fileTab()
    useEspFlashStore.setState({ tabs: [tab], activeTabId: tab.id, busy: false, result: null })

    const conflict = '目标 esp-usb-jtag:com15 正被 esp (pid 15112, jtag-debug) 占用'
    mocks.programEsp.mockResolvedValue({ success: false, error: conflict })
    await useEspFlashStore.getState().doProgram(true)
    expect(espLogs()).toEqual([
      { level: 'info', message: '编程并校验：正在通过 USB Serial/JTAG (COM) 调用 esptool...' },
      { level: 'error', message: `编程并校验失败：${conflict}` }
    ])
    expect(mocks.update).toHaveBeenLastCalledWith('notif-1', expect.objectContaining({
      type: 'error',
      message: conflict
    }))

    useLogStore.setState({ logs: [], filter: 'all', showDebug: false })
    vi.clearAllMocks()
    mocks.push.mockReturnValue('notif-1')
    useEspFlashStore.setState({ tabs: [fileTab()], activeTabId: 'tab-file', busy: false, result: null })
    const leaseError = '无法停止占用目标的调试会话: 目标 esp-usb-jtag:com15 正被 esp (pid 15112, jtag-debug) 占用'
    mocks.verifyEsp.mockRejectedValue(new Error(leaseError))
    await useEspFlashStore.getState().doVerify()
    expect(espLogs()).toEqual([
      { level: 'info', message: '校验：正在通过 USB Serial/JTAG (COM) 校验 Flash...' },
      { level: 'error', message: `校验失败：${leaseError}` }
    ])
    expect(useEspFlashStore.getState().result).toEqual({ success: false, error: leaseError })
    expect(useEspFlashStore.getState().busy).toBe(false)
    expect(mocks.update).toHaveBeenLastCalledWith('notif-1', expect.objectContaining({
      type: 'error',
      message: leaseError
    }))
  })

  it('logs blocked operations and missing read-back capacity without dispatching services', async () => {
    const tab = fileTab()
    useEspFlashStore.setState({ tabs: [tab], activeTabId: tab.id, busy: false, result: null })
    useEspStore.setState({ info: null })

    await useEspFlashStore.getState().doVerify()
    expect(mocks.verifyEsp).not.toHaveBeenCalled()
    expect(espLogs()).toEqual([{ level: 'warning', message: '校验未执行：ESP 调试器尚未连接' }])
    expect(mocks.push).toHaveBeenCalledWith(expect.objectContaining({
      title: '校验未执行',
      type: 'warning',
      source: 'flash',
      device: 'esp'
    }))

    useLogStore.setState({ logs: [], filter: 'all', showDebug: false })
    vi.clearAllMocks()
    mocks.push.mockReturnValue('notif-1')
    connected()
    useEspStore.setState({ info: { success: true, port: 'COM15', chip: 'esp32s3' } })
    await useEspFlashStore.getState().doReadBackChip()
    expect(mocks.readEspFlash).not.toHaveBeenCalled()
    expect(espLogs()).toEqual([{
      level: 'warning',
      message: '读回整片未执行：未读取到 Flash 容量，请重新连接 ESP 调试器'
    }])
    expect(mocks.push).toHaveBeenCalledWith(expect.objectContaining({
      title: '读回整片未执行',
      type: 'warning',
      source: 'flash',
      device: 'esp'
    }))

    useLogStore.setState({ logs: [], filter: 'all', showDebug: false })
    vi.clearAllMocks()
    mocks.push.mockReturnValue('notif-1')
    connected()
    useEspFlashStore.setState({ tabs: [fileTab()], activeTabId: 'tab-file', busy: true, result: null })
    await useEspFlashStore.getState().doVerify()
    expect(mocks.verifyEsp).not.toHaveBeenCalled()
    expect(useLogStore.getState().logs).toHaveLength(0)
  })
})
