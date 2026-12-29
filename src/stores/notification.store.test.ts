import { beforeEach, describe, expect, it } from 'vitest'
import { useNotificationStore } from './notification.store'

describe('notification store', () => {
  beforeEach(() => {
    useNotificationStore.setState({ notifications: [], history: [], historyVisible: false })
  })

  it('keeps source and device through push and update', () => {
    const id = useNotificationStore.getState().push({
      type: 'progress',
      source: 'flash',
      device: 'esp',
      title: '正在编程并校验',
      message: '正在通过 USB Serial/JTAG (COM) 调用 esptool…',
    })
    useNotificationStore.getState().update(id, {
      type: 'success',
      title: '编程并校验完成',
      message: '写入 54.7 KB · 耗时 2.42s · 已校验',
    })

    const notification = useNotificationStore.getState().notifications[0]
    expect(notification).toMatchObject({
      id,
      type: 'success',
      source: 'flash',
      device: 'esp',
      title: '编程并校验完成',
      message: '写入 54.7 KB · 耗时 2.42s · 已校验',
    })
    expect(useNotificationStore.getState().history[0]).toMatchObject(notification)
  })

  it('moves a dismissed notification into history without losing its source', () => {
    const id = useNotificationStore.getState().push({
      type: 'warning',
      source: 'system',
      title: '校验未执行',
      message: 'ESP 调试器尚未连接',
    })
    useNotificationStore.getState().dismiss(id)

    expect(useNotificationStore.getState().notifications).toHaveLength(0)
    expect(useNotificationStore.getState().history[0]).toMatchObject({
      id,
      source: 'system',
      title: '校验未执行',
    })
  })
})
