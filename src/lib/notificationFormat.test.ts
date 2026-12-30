import { describe, expect, it } from 'vitest'
import { formatNotificationCopy, notificationBody } from './notificationFormat'
import { NOTIFICATION_TYPE_META } from './notificationMeta'

const base = {
  timestamp: new Date('2026-12-29T19:05:12.345').getTime(),
  source: 'flash' as const,
  device: 'esp' as const,
  title: '编程并校验失败',
  message: '目标被占用',
}

describe('notification formatting', () => {
  it('maps notification types to shared copy tags', () => {
    expect(NOTIFICATION_TYPE_META.info.copyTag).toBe('INF')
    expect(NOTIFICATION_TYPE_META.success.copyTag).toBe('INF')
    expect(NOTIFICATION_TYPE_META.progress.copyTag).toBe('INF')
    expect(NOTIFICATION_TYPE_META.warning.copyTag).toBe('WRN')
    expect(NOTIFICATION_TYPE_META.error.copyTag).toBe('ERR')
  })

  it('puts the source tag in the notification body instead of the title', () => {
    expect(notificationBody({ source: 'flash', message: '目标已复位' })).toBe('[Flash] 目标已复位')
    expect(notificationBody({ source: 'system', message: '' })).toBe('[System]')
  })

  it('formats copy text with time, level, title and prefixed body', () => {
    expect(formatNotificationCopy({ ...base, type: 'error' })).toMatch(
      /^\[\d{2}:\d{2}:\d{2}\.\d{3}\] \[ERR\] 编程并校验失败：\[Flash\] 目标被占用$/
    )
    expect(formatNotificationCopy({ ...base, type: 'warning', source: 'system', device: undefined })).toMatch(
      /^\[\d{2}:\d{2}:\d{2}\.\d{3}\] \[WRN\] 编程并校验失败：\[System\] 目标被占用$/
    )
    expect(formatNotificationCopy({ ...base, type: 'success', message: undefined })).toMatch(
      /^\[\d{2}:\d{2}:\d{2}\.\d{3}\] \[INF\] 编程并校验失败：\[Flash\]$/
    )
  })
})
