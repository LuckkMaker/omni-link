import { beforeEach, describe, expect, it, vi } from 'vitest'
import { espLog } from './espLog'
import { useLogStore } from './log.store'

describe('global log store', () => {
  beforeEach(() => {
    vi.useRealTimers()
    useLogStore.setState({ logs: [], filter: 'all', showDebug: false })
  })

  it('keeps an explicit source instead of inferring it from the message', () => {
    useLogStore.getState().addLog({
      timestamp: '2026-12-29T10:00:00.000Z',
      level: 'info',
      message: 'Flash Program Verify 完成',
      source: 'flash',
      device: 'esp',
    })

    expect(useLogStore.getState().logs[0]).toMatchObject({
      source: 'flash',
      device: 'esp',
      message: 'Flash Program Verify 完成',
    })
  })

  it('normalizes legacy or unknown sources to System', () => {
    useLogStore.getState().addLog({
      timestamp: '2026-12-29T10:00:00.000Z',
      level: 'warning',
      message: '旧 ESP 日志',
      source: 'esp' as never,
    })
    useLogStore.getState().addLog({
      timestamp: '2026-12-29T10:00:01.000Z',
      level: 'info',
      message: '没有来源的消息',
    })

    expect(useLogStore.getState().logs.map((log) => log.source)).toEqual(['system', 'system'])
  })

  it('writes esp helper entries with a timestamp, level, source and device', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-29T10:40:00.000Z'))

    espLog('error', 'flash', '编程失败：目标被占用')

    expect(useLogStore.getState().logs[0]).toEqual({
      timestamp: '2026-12-29T10:40:00.000Z',
      level: 'error',
      message: '编程失败：目标被占用',
      source: 'flash',
      device: 'esp',
    })
  })
})
