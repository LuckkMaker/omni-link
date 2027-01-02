import { useMemo } from 'react'
import { LogConsole } from '@/components/LogConsole'
import { useLogStore } from '@/stores/log.store'
import { filterLogs } from '@/lib/logFormat'

/**
 * 全局输出内容区（OutputPanel 在底部多 tab 面板中复用，应用内所有页面共用）。
 * 输出标题、筛选、显示调试日志、保存/清空由底部 tab 栏右侧的 OutputToolbar 承载。
 */
export function GlobalLogConsole() {
  const logs = useLogStore((s) => s.logs)
  const filter = useLogStore((s) => s.filter)
  const showDebug = useLogStore((s) => s.showDebug)

  const visibleLogs = useMemo(
    () => filterLogs(logs, filter, showDebug),
    [logs, filter, showDebug]
  )

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 min-h-0">
        <LogConsole logs={visibleLogs} />
      </div>
    </div>
  )
}

/** 底部面板“输出”tab 的内容容器。 */
export function GlobalLogArea() {
  return (
    <div className="h-full">
      <GlobalLogConsole />
    </div>
  )
}
