import { create } from 'zustand'
import type { LogEvent } from '@shared/types'
import type { LogFilter, LogSource } from '@shared/log'
import { normalizeLogSource } from '@/lib/logFormat'

/** 全局日志条目（带来源标记） */
export interface GlobalLogEntry extends LogEvent {
  /** 推断出的来源（后端 source 字段缺失时按消息前缀兜底） */
  source: LogSource
}

/** 全局日志保留条数上限 */
const MAX_LOGS = 1000

interface LogState {
  logs: GlobalLogEntry[]
  /** 当前筛选来源 */
  filter: LogFilter
  /** 是否在全局日志中显示 debug 诊断日志 */
  showDebug: boolean

  addLog: (entry: LogEvent) => void
  clearLogs: () => void
  setFilter: (filter: LogFilter) => void
  setShowDebug: (show: boolean) => void
}

/** 按消息内容兜底推断来源（后端未带 source 时使用，与后端 _infer_log_source 规则一致） */
function inferSource(message: string): LogSource {
  const msg = message || ''
  if (msg.includes('Monitor')) return 'monitor'
  if (msg.includes('RTT')) return 'rtt'
  if (msg.includes('Commander')) return 'commander'
  if (['Zone', 'Debug', 'Session', 'ELF', 'Breakpoint', 'Register'].some((k) => msg.includes(k))) {
    return 'zone'
  }
  if (['Flash', '烧录', '擦除', 'Program', 'Erase', 'Verify', 'Read Back', 'Check Blank', '固件'].some((k) => msg.includes(k))) {
    return 'flash'
  }
  return 'system'
}

export const useLogStore = create<LogState>((set) => ({
  logs: [],
  filter: 'all',
  showDebug: false,

  addLog: (entry) =>
    set((s) => ({
      logs: [
        ...s.logs,
        { ...entry, source: normalizeLogSource(entry.source ?? inferSource(entry.message)) },
      ].slice(-MAX_LOGS),
    })),

  clearLogs: () => set({ logs: [] }),
  setFilter: (filter) => set({ filter }),
  setShowDebug: (showDebug) => set({ showDebug }),
}))
