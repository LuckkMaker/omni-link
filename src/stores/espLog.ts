import type { LogEvent } from '@shared/types'
import type { LogSource } from '@shared/log'
import { useLogStore } from './log.store'

/** 写 ESP 设备日志：页面来源显式传入，device 固定为 esp。 */
export function espLog(level: LogEvent['level'], source: LogSource, message: string): void {
  useLogStore.getState().addLog({
    timestamp: new Date().toISOString(),
    level,
    message,
    source,
    device: 'esp',
  })
}
