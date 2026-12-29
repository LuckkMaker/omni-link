import { useEffect, useRef, useCallback } from 'react'
import { Terminal, Trash2, Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useNotificationStore } from '@/stores/notification.store'
import { cn } from '@/lib/utils'
import type { LogEvent } from '@shared/types'
import { LOG_LEVEL_META, type LogLevel } from '@shared/log'
import { formatLogLine, formatLogTime, normalizeLogSource, sourceLabel } from '@/lib/logFormat'

const levelColor: Record<LogLevel, string> = {
  debug: 'text-muted-foreground',
  info: 'text-foreground',
  warning: 'text-yellow-500',
  error: 'text-red-500',
}

interface LogConsoleProps {
  logs: LogEvent[]
  onClear: () => void
  title?: string
  /** 标题栏插槽：渲染在标题右侧（可用于来源筛选等），最右为保存/清除 */
  headerExtra?: React.ReactNode
  /** 是否显示来源列（全局日志为 true；仅展示单一来源的嵌入控制台可关闭） */
  showSource?: boolean
}

/** 共享日志控制台组件，可被 Flash / RTT / Commander 等页面复用 */
export function LogConsole({ logs, onClear, title = '日志', headerExtra, showSource = true }: LogConsoleProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  // 鼠标是否在日志区域内：Ctrl+A 只在"人在日志区操作"时拦截
  const hoverRef = useRef(false)

  // 自动滚动到底部
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [logs])

  // Ctrl+A 全选日志区内所有文本。
  // 用 document 级监听：点击日志区后焦点可能落在 body/其他控件上，只挂在容器上的
  // onKeyDown 不会触发，浏览器默认的"全选整页"就会把日志区外的内容一起选中。
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return
      if (e.key.toLowerCase() !== 'a') return
      const el = scrollRef.current
      if (!el) return
      // 正在输入框/下拉里操作时不拦截
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
      ) {
        return
      }
      // 仅当鼠标悬停在日志区，或焦点在日志区内时，把全选范围限定为日志内容
      if (!hoverRef.current && !el.contains(document.activeElement)) return
      e.preventDefault()
      const range = document.createRange()
      range.selectNodeContents(el)
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
      el.focus({ preventScroll: true })
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  // Ctrl+C 复制选中文本
  const handleCopy = useCallback((e: React.ClipboardEvent) => {
    const selection = window.getSelection()
    if (selection && selection.toString().length > 0) return
    e.preventDefault()
    const lastLog = logs[logs.length - 1]
    if (lastLog) {
      e.clipboardData.setData('text/plain', formatLogLine({ ...lastLog, source: normalizeLogSource(lastLog.source) }))
    }
  }, [logs])

  const handleSave = async () => {
    if (logs.length === 0) return
    // 文件名用本地时间（toISOString 是 UTC，会比系统时间少 8 小时）
    const now = new Date()
    const p = (n: number) => String(n).padStart(2, '0')
    const ts = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}_${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`
    const savePath = await window.electron?.saveFileDialog?.(`log_${ts}.log`)
    if (!savePath) return

    const content = logs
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
    <div className="flex flex-col h-full">
      <div className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 border-b border-border">
        <Terminal className="size-3.5 text-muted-foreground" />
        <span className="text-xs font-medium">{title}</span>
        {logs.length > 0 && (
          <span className="text-[10px] text-muted-foreground">({logs.length})</span>
        )}
        {headerExtra}
        <div className="ml-auto flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleSave}
            disabled={logs.length === 0}
            className="h-6 w-6 p-0"
            title="保存日志"
          >
            <Download className="size-3" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={onClear}
            disabled={logs.length === 0}
            className="h-6 w-6 p-0"
            title="清除日志"
          >
            <Trash2 className="size-3" />
          </Button>
        </div>
      </div>
      <div className="flex-1 overflow-hidden">
        <div
          ref={scrollRef}
          tabIndex={0}
          onCopy={handleCopy}
          onMouseEnter={() => {
            hoverRef.current = true
          }}
          onMouseLeave={() => {
            hoverRef.current = false
          }}
          onMouseDown={() => scrollRef.current?.focus()}
          className="h-full overflow-y-auto px-3 pb-2 font-mono text-xs leading-relaxed outline-none"
        >
          {logs.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
              <Terminal className="size-8 opacity-40" />
              <span className="text-xs">暂无日志</span>
            </div>
          ) : (
            logs.map((log, i) => (
              <div key={i} className="flex gap-2 py-0.5">
                <span className="shrink-0 text-muted-foreground/60">{formatLogTime(log.timestamp)}</span>
                <span className={cn('shrink-0 font-bold', levelColor[LOG_LEVEL_META[log.level].tone])}>
                  [{LOG_LEVEL_META[log.level].tag}]
                </span>
                {showSource && (
                  <span
                    className="w-28 shrink-0 truncate text-muted-foreground"
                    title={sourceLabel(normalizeLogSource(log.source), log.device)}
                  >
                    {sourceLabel(normalizeLogSource(log.source), log.device)}
                  </span>
                )}
                <span className={levelColor[LOG_LEVEL_META[log.level].tone]}>{log.message}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}

/** 拖拽分隔条组件，支持垂直/水平方向 + 双击折叠/展开
 *
 *  折叠态（onToggle 存在且 expanded===false）升级为可见把手：
 *  - 尺寸加粗（8px）+ 浅色背景，在页面中可见
 *  - 中间把手条加宽，颜色更明显
 *  - tooltip 提示"双击展开"
 *  折叠/展开样式在水平与垂直方向保持一致（不额外绘制方向箭头）。
 *  展开态保持原 1.5px 细条样式，低视觉干扰。
 */
export function ResizeHandle({
  onResize,
  onToggle,
  expanded,
  direction = 'vertical',
}: {
  onResize: (delta: number) => void
  onToggle?: () => void
  expanded?: boolean
  direction?: 'vertical' | 'horizontal'
}) {
  const dragging = useRef(false)
  const lastPos = useRef(0)

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    dragging.current = true
    lastPos.current = direction === 'vertical' ? e.clientY : e.clientX
    document.body.style.cursor = direction === 'vertical' ? 'row-resize' : 'col-resize'
    document.body.style.userSelect = 'none'
  }, [direction])

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!dragging.current) return
      const currentPos = direction === 'vertical' ? e.clientY : e.clientX
      const delta = currentPos - lastPos.current
      lastPos.current = currentPos
      onResize(delta)
    }
    const handleMouseUp = () => {
      if (dragging.current) {
        dragging.current = false
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
      }
    }
    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)
    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
    }
  }, [onResize, direction])

  const isVertical = direction === 'vertical'
  // 折叠态判定：有 onToggle 且明确 expanded===false 才算折叠（无 onToggle 时按展开态样式）
  const isCollapsed = onToggle !== undefined && expanded === false
  const toggleTitle = onToggle
    ? (isCollapsed
        ? (isVertical ? '双击展开日志区' : '双击展开侧栏')
        : (isVertical ? '双击隐藏日志区' : '双击隐藏侧栏'))
    : undefined

  return (
    <div
      onMouseDown={handleMouseDown}
      onDoubleClick={onToggle}
      title={toggleTitle}
      className={cn(
        'group relative flex shrink-0 items-center justify-center transition-colors',
        isVertical
          ? (isCollapsed
              ? 'h-2 w-full cursor-row-resize bg-muted/60 hover:bg-primary/15'
              : 'h-1.5 w-full cursor-row-resize hover:bg-primary/20')
          : (isCollapsed
              ? 'h-full w-2 cursor-col-resize bg-muted/60 hover:bg-primary/15'
              : 'h-full w-1.5 cursor-col-resize hover:bg-primary/20')
      )}
    >
      {/* 把手条 */}
      <div className={cn(
        'rounded-full transition-colors',
        isVertical
          ? (isCollapsed
              ? 'h-1 w-12 bg-primary/50 group-hover:bg-primary/70'
              : 'h-0.5 w-8 bg-border group-hover:bg-primary/40')
          : (isCollapsed
              ? 'w-1 h-12 bg-primary/50 group-hover:bg-primary/70'
              : 'w-0.5 h-8 bg-border group-hover:bg-primary/40')
      )} />
    </div>
  )
}
