export type LogLevel = 'debug' | 'info' | 'warning' | 'error'

export type LogSource =
  | 'system'
  | 'flash'
  | 'zone'
  | 'commander'
  | 'rtt'
  | 'monitor'
  | 'tools'
  | 'settings'
  | 'ai'

export type DeviceKind = 'arm' | 'esp'

/** 全局日志的来源筛选项（页面名）；工具/设置目前只作为通知来源。 */
export type LogFilterSource = Exclude<LogSource, 'tools' | 'settings' | 'ai'>
export type LogFilter = 'all' | LogFilterSource

export interface LogLevelMeta {
  tag: string
  tone: LogLevel
}

export const LOG_LEVEL_META: Record<LogLevel, LogLevelMeta> = {
  debug: { tag: 'DBG', tone: 'debug' },
  info: { tag: 'INF', tone: 'info' },
  warning: { tag: 'WRN', tone: 'warning' },
  error: { tag: 'ERR', tone: 'error' },
}

export interface LogSourceMeta {
  label: string
  logFilter: boolean
}

export const LOG_SOURCE_META: Record<LogSource, LogSourceMeta> = {
  system: { label: 'System', logFilter: true },
  flash: { label: 'Flash', logFilter: true },
  zone: { label: 'Zone', logFilter: true },
  commander: { label: 'Commander', logFilter: true },
  rtt: { label: 'RTT', logFilter: true },
  monitor: { label: 'Monitor', logFilter: true },
  tools: { label: 'Tools', logFilter: false },
  settings: { label: 'Settings', logFilter: false },
  ai: { label: 'AI', logFilter: false },
}

/** 来源筛选下拉顺序：全部/System 固定在前，其余沿用字母序。 */
export const LOG_FILTER_SOURCE_ORDER: LogFilterSource[] = [
  'system',
  'commander',
  'flash',
  'monitor',
  'rtt',
  'zone',
]
