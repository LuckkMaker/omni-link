import { describe, expect, it } from 'vitest'
import {
  LOG_FILTER_SOURCE_ORDER,
  LOG_LEVEL_META,
  LOG_SOURCE_META,
  type LogSource,
} from '@shared/log'
import { filterLogs, formatLogLine, normalizeLogSource, sourceLabel } from './logFormat'

interface TestLog {
  level: 'debug' | 'info' | 'warning' | 'error'
  source: LogSource
  message: string
  timestamp: string
  device?: 'arm' | 'esp'
}

const entry = (patch: Partial<TestLog> = {}): TestLog => ({
  timestamp: '2026-12-29T10:00:00.000Z',
  level: 'info',
  source: 'system',
  message: 'message',
  ...patch,
})

describe('global log formatting', () => {
  it('uses fixed three-letter level tags and English source labels', () => {
    expect(LOG_LEVEL_META).toMatchObject({
      debug: { tag: 'DBG' },
      info: { tag: 'INF' },
      warning: { tag: 'WRN' },
      error: { tag: 'ERR' },
    })
    expect(LOG_SOURCE_META.system.label).toBe('System')
    expect(LOG_SOURCE_META.tools.label).toBe('Tools')
    expect(LOG_SOURCE_META.settings.label).toBe('Settings')
    expect(LOG_FILTER_SOURCE_ORDER).toEqual(['system', 'commander', 'flash', 'monitor', 'rtt', 'zone'])
    expect(sourceLabel('flash', 'esp')).toBe('Flash · ESP')
    expect(sourceLabel('system', 'esp')).toBe('System · ESP')
  })

  it('normalizes legacy/unknown sources to System', () => {
    expect(normalizeLogSource('flash')).toBe('flash')
    expect(normalizeLogSource('esp')).toBe('system')
    expect(normalizeLogSource(undefined)).toBe('system')
    expect(normalizeLogSource('unknown')).toBe('system')
  })

  it('filters by page and hides debug unless the debug switch is on', () => {
    const logs = [
      entry({ level: 'info', source: 'system', message: 'connect' }),
      entry({ level: 'info', source: 'flash', device: 'esp', message: 'program' }),
      entry({ level: 'debug', source: 'zone', message: 'disasm' }),
      entry({ level: 'error', source: 'flash', message: 'failed' }),
    ]

    expect(filterLogs(logs, 'all', false).map((l) => l.message)).toEqual(['connect', 'program', 'failed'])
    expect(filterLogs(logs, 'flash', false).map((l) => l.message)).toEqual(['program', 'failed'])
    expect(filterLogs(logs, 'zone', false)).toEqual([])
    expect(filterLogs(logs, 'all', true)).toHaveLength(4)
    expect(filterLogs(logs, 'zone', true).map((l) => l.message)).toEqual(['disasm'])
  })

  it('formats copy/save lines with level and source and without source when requested', () => {
    const flash = entry({
      level: 'info',
      source: 'flash',
      device: 'esp',
      message: '编程并校验完成',
    })
    expect(formatLogLine(flash)).toMatch(/^\[\d{2}:\d{2}:\d{2}\.\d{3}\] \[INF\] Flash · ESP 编程并校验完成$/)
    expect(formatLogLine(flash, { includeSource: false })).toMatch(/^\[\d{2}:\d{2}:\d{2}\.\d{3}\] \[INF\] 编程并校验完成$/)
    expect(formatLogLine(entry({ level: 'debug', source: 'zone', message: '反汇编：test' }))).toMatch(
      /\[DBG\] Zone 反汇编：test$/
    )
    expect(formatLogLine(entry({ level: 'warning', source: 'system', message: 'test' }))).toContain('[WRN] System test')
    expect(formatLogLine(entry({ level: 'error', source: 'system', message: 'test' }))).toContain('[ERR] System test')
  })
})
