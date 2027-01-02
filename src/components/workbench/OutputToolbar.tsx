import { useMemo } from 'react'
import { Download, Filter, Terminal, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLogStore } from '@/stores/log.store'
import { useNotificationStore } from '@/stores/notification.store'
import { filterLogs, formatLogLine, normalizeLogSource } from '@/lib/logFormat'
import {
  LOG_FILTER_SOURCE_ORDER,
  LOG_SOURCE_META,
  type LogFilter,
} from '@shared/log'

/** 来源筛选选项：全部/系统 固定在前，其余按字母序排列 */
const FILTER_OPTIONS: { value: LogFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  ...LOG_FILTER_SOURCE_ORDER.map((source) => ({
    value: source as LogFilter,
    label: LOG_SOURCE_META[source].label,
  })),
]

/**
 * “输出”tab 的工具条：标题、筛选、显示调试日志、保存/清空。
 * 由 WorkbenchBottomPanel 渲染在当前底部 tab 栏最右侧；全应用共用。
 */
export function OutputToolbar() {
  const logs = useLogStore((s) => s.logs)
  const filter = useLogStore((s) => s.filter)
  const setFilter = useLogStore((s) => s.setFilter)
  const showDebug = useLogStore((s) => s.showDebug)
  const setShowDebug = useLogStore((s) => s.setShowDebug)
  const clearLogs = useLogStore((s) => s.clearLogs)

  const visibleLogs = useMemo(() => filterLogs(logs, filter, showDebug), [logs, filter, showDebug])
  const filterableLogs = useMemo(() => filterLogs(logs, 'all', showDebug), [logs, showDebug])

  const handleSave = async () => {
    if (visibleLogs.length === 0) return
    // 文件名用本地时间（toISOString 是 UTC，会比系统时间少 8 小时）
    const now = new Date()
    const p = (n: number) => String(n).padStart(2, '0')
    const ts = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}_${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`
    const savePath = await window.electron?.saveFileDialog?.(`log_${ts}.log`)
    if (!savePath) return

    const content = visibleLogs
      .map((log) => formatLogLine({ ...log, source: normalizeLogSource(log.source) }))
      .join('\n')

    const base64 = btoa(unescape(encodeURIComponent(content)))
    const { api } = await import('@/services/api')
    const client = await api()
    await client.post('/api/files/save', { file_path: savePath, data: base64 })

    useNotificationStore.getState().push({
      source: 'system',
      type: 'success',
      title: '日志已保存',
      message: savePath.split(/[\\/]/).pop() ?? savePath,
      autoClose: true,
      autoCloseDelay: 3000,
    })
  }

  return (
    <div className="flex items-center gap-1.5 whitespace-nowrap text-muted-foreground">
      <span className="flex items-center gap-1 text-xs font-medium text-foreground">
        <Terminal className="size-3.5 text-muted-foreground" />
        输出
        {visibleLogs.length > 0 && (
          <span className="text-[10px] font-normal text-muted-foreground">({visibleLogs.length})</span>
        )}
      </span>
      <span className="flex items-center gap-1">
        <Filter className="size-3" />
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value as LogFilter)}
          title="按来源筛选"
          className="h-6 rounded border border-border bg-background px-1.5 text-[11px] text-foreground outline-none focus:border-primary"
        >
          {FILTER_OPTIONS.map((opt) => {
            const count = opt.value === 'all'
              ? filterableLogs.length
              : filterableLogs.filter((l) => l.source === opt.value).length
            return (
              <option key={opt.value} value={opt.value}>
                {opt.label} ({count})
              </option>
            )
          })}
        </select>
      </span>
      <label
        className="ml-0.5 flex cursor-pointer items-center gap-1 text-[11px] text-muted-foreground"
        title="显示调试日志"
      >
        <input
          type="checkbox"
          checked={showDebug}
          onChange={(e) => setShowDebug(e.target.checked)}
          className="size-3 accent-primary"
        />
        显示调试日志
      </label>
      <span className="flex items-center gap-0.5">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void handleSave()}
          disabled={visibleLogs.length === 0}
          className="h-6 w-6 p-0"
          title="保存日志"
        >
          <Download className="size-3" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={clearLogs}
          disabled={visibleLogs.length === 0}
          className="h-6 w-6 p-0"
          title="清除日志"
        >
          <Trash2 className="size-3" />
        </Button>
      </span>
    </div>
  )
}
