import {
  LOG_LEVEL_META,
  LOG_SOURCE_META,
  type DeviceKind,
  type LogFilter,
  type LogLevel,
  type LogSource,
} from '@shared/log'

export interface LogLike {
  timestamp: string | number
  level: LogLevel
  source: LogSource
  device?: DeviceKind
  message: string
}

export function normalizeLogSource(source: string | null | undefined): LogSource {
  if (source && Object.prototype.hasOwnProperty.call(LOG_SOURCE_META, source)) {
    return source as LogSource
  }
  return 'system'
}

export function sourceLabel(source: LogSource, device?: DeviceKind): string {
  const label = LOG_SOURCE_META[source]?.label ?? LOG_SOURCE_META.system.label
  return device ? `${label} · ${device.toUpperCase()}` : label
}

export function formatLogTime(ts: string | number): string {
  try {
    const d = new Date(ts)
    return d.toLocaleTimeString('zh-CN', { hour12: false }) + '.' + String(d.getMilliseconds()).padStart(3, '0')
  } catch {
    return String(ts)
  }
}

export function filterLogs<T extends Pick<LogLike, 'level' | 'source'>>(
  logs: T[],
  filter: LogFilter,
  showDebug: boolean
): T[] {
  return logs.filter((log) => {
    if (!showDebug && log.level === 'debug') return false
    return filter === 'all' || log.source === filter
  })
}

export function formatLogLine(
  entry: LogLike,
  options: { includeSource?: boolean } = {}
): string {
  const includeSource = options.includeSource ?? true
  const prefix = `[${formatLogTime(entry.timestamp)}] [${LOG_LEVEL_META[entry.level].tag}]`
  if (!includeSource) return `${prefix} ${entry.message}`
  return `${prefix} ${sourceLabel(entry.source, entry.device)} ${entry.message}`
}
