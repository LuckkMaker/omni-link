import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EspChannel } from '@shared/esp'

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  identify: vi.fn()
}))

vi.mock('@/services/esp', () => ({
  listEspChannels: mocks.list,
  identifyEspChannel: mocks.identify
}))

import { selectedEspChannel, useEspStore } from './esp.store'
import { useLogStore } from './log.store'

const channel = (uid: string, port: string): EspChannel => ({
  uid,
  kind: 'esp-usb-serial-jtag',
  port,
  chip: 'esp32s3',
  capabilities: ['flash.program']
})

function espLogs() {
  return useLogStore.getState().logs
    .filter((l) => l.device === 'esp')
    .map(({ level, message }) => ({ level, message }))
}

describe('ESP device store', () => {
  beforeEach(() => {
    mocks.list.mockReset()
    mocks.identify.mockReset()
    useLogStore.setState({ logs: [], filter: 'all', showDebug: false })
    useEspStore.setState({
      channels: [],
      selectedUid: null,
      info: null,
      loading: false,
      identifying: false,
      error: null
    })
  })

  it('selects the first channel and keeps a still-present selection on refresh', async () => {
    mocks.list.mockResolvedValue([channel('esp-usb-jtag:com15', 'COM15'), channel('esp:com16', 'COM16')])
    await useEspStore.getState().refresh()
    expect(useEspStore.getState().selectedUid).toBe('esp-usb-jtag:com15')
    expect(selectedEspChannel()?.port).toBe('COM15')

    useEspStore.getState().select('esp:com16')
    mocks.list.mockResolvedValue([channel('esp-usb-jtag:com15', 'COM15'), channel('esp:com16', 'COM16')])
    await useEspStore.getState().refresh()
    expect(useEspStore.getState().selectedUid).toBe('esp:com16')
  })

  it('clears selection/info when the channel disappears or a different channel is selected', async () => {
    mocks.list.mockResolvedValue([channel('esp-a', 'COM15')])
    await useEspStore.getState().refresh()
    useEspStore.setState({ info: { success: true, port: 'COM15', chip: 'esp32s3' } })
    useEspStore.getState().select('esp-b')
    expect(useEspStore.getState().info).toBeNull()

    mocks.list.mockResolvedValue([])
    await useEspStore.getState().refresh()
    expect(useEspStore.getState().channels).toEqual([])
    expect(useEspStore.getState().selectedUid).toBeNull()
    expect(useEspStore.getState().info).toBeNull()
  })

  it('connects by explicit identify and disconnect clears only UI state', async () => {
    mocks.list.mockResolvedValue([channel('esp-a', 'COM15')])
    await useEspStore.getState().refresh()
    mocks.identify.mockResolvedValue({
      success: true,
      port: 'COM15',
      chip: 'esp32s3',
      chip_type: 'ESP32-S3 (QFN56) (revision v0.2)',
      flash_size: '16MB'
    })
    expect(await useEspStore.getState().connect()).toBe(true)
    expect(useEspStore.getState().info?.chip_type).toContain('ESP32-S3')
    expect(useEspStore.getState().error).toBeNull()

    useEspStore.getState().disconnect()
    expect(useEspStore.getState().info).toBeNull()
    expect(useEspStore.getState().channels).toHaveLength(1)

    mocks.identify.mockRejectedValue(new Error('目标被占用'))
    expect(await useEspStore.getState().connect()).toBe(false)
    expect(useEspStore.getState().error).toBe('目标被占用')
    expect(useEspStore.getState().channels).toHaveLength(1)

    mocks.list.mockRejectedValue(new Error('后端未启动'))
    await useEspStore.getState().refresh()
    expect(useEspStore.getState().error).toBe('后端未启动')
    expect(useEspStore.getState().channels).toHaveLength(1)
  })

  it('logs connection start, success and real disconnect under the esp source', async () => {
    mocks.list.mockResolvedValue([channel('esp-a', 'COM15')])
    await useEspStore.getState().refresh()
    mocks.identify.mockResolvedValue({
      success: true,
      port: 'COM15',
      chip: 'esp32s3',
      chip_type: 'ESP32-S3 (QFN56) (revision v0.2)',
      flash_size: '16MB'
    })

    expect(await useEspStore.getState().connect()).toBe(true)
    expect(espLogs()).toEqual([
      { level: 'info', message: '正在连接（COM15）：esptool 识别' },
      { level: 'info', message: '连接成功（COM15）：ESP32-S3 (QFN56) (revision v0.2)' }
    ])
    expect(useLogStore.getState().logs.every((l) => l.source === 'system' && l.device === 'esp' && !Number.isNaN(Date.parse(l.timestamp)))).toBe(true)

    useEspStore.getState().disconnect()
    expect(espLogs()).toEqual([
      { level: 'info', message: '正在连接（COM15）：esptool 识别' },
      { level: 'info', message: '连接成功（COM15）：ESP32-S3 (QFN56) (revision v0.2)' },
      { level: 'info', message: '已断开（COM15）' }
    ])

    useEspStore.getState().disconnect()
    expect(espLogs()).toHaveLength(3)
  })

  it('keeps the backend error in failed connection logs', async () => {
    mocks.list.mockResolvedValue([channel('esp-a', 'COM15')])
    await useEspStore.getState().refresh()
    mocks.identify.mockRejectedValue(new Error('目标被占用'))

    expect(await useEspStore.getState().connect()).toBe(false)
    expect(espLogs()).toEqual([
      { level: 'info', message: '正在连接（COM15）：esptool 识别' },
      { level: 'error', message: '连接失败（COM15）：目标被占用' }
    ])
    expect(useEspStore.getState().error).toBe('目标被占用')
  })

  it('does not log channel refresh, selection, or disconnect without info', async () => {
    expect(await useEspStore.getState().connect()).toBe(false)

    mocks.list.mockResolvedValue([channel('esp-a', 'COM15'), channel('esp-b', 'COM16')])
    await useEspStore.getState().refresh()
    await useEspStore.getState().refresh()
    useEspStore.getState().select('esp-b')
    mocks.list.mockRejectedValue(new Error('后端未启动'))
    await useEspStore.getState().refresh()
    expect(useEspStore.getState().error).toBe('后端未启动')

    useEspStore.getState().disconnect()
    expect(useLogStore.getState().logs).toHaveLength(0)
  })
})
