import { useEffect, useRef, useCallback } from 'react'
import { Terminal } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { LogEvent } from '@shared/types'
import { LOG_LEVEL_META, type LogLevel } from '@shared/log'
import { formatLogLine, formatLogTime, normalizeLogSource } from '@/lib/logFormat'

const levelColor: Record<LogLevel, string> = {
  debug: 'text-muted-foreground',
  info: 'text-foreground',
  warning: 'text-amber-500',
  error: 'text-red-600',
}

/** 共享日志内容视图；标题、筛选、保存/清空由底部 tab 栏的 OutputToolbar 承载 */
export function LogConsole({ logs }: { logs: LogEvent[] }) {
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

  return (
    <div className="flex h-full flex-col">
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
          className="h-full overflow-y-auto px-3 pt-2 pb-2 font-mono text-xs leading-relaxed outline-none"
        >
          {logs.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
              <Terminal className="size-8 opacity-40" />
              <span className="text-xs">暂无日志</span>
            </div>
          ) : (
            logs.map((log, i) => (
              <div key={i} className="break-words py-0.5">
                <span className="mr-2 text-muted-foreground/60">{formatLogTime(log.timestamp)}</span>
                <span className={cn('font-bold', levelColor[LOG_LEVEL_META[log.level].tone])}>
                  [{LOG_LEVEL_META[log.level].tag}]
                </span>{' '}
                <span className={levelColor[LOG_LEVEL_META[log.level].tone]}>{log.message}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}

/** 工作台面板间隙拖拽条：4px 实心浅灰分隔，支持垂直/水平方向；双击不执行折叠。 */
export function ResizeHandle({
  onResize,
  direction = 'vertical',
}: {
  onResize: (delta: number) => void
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

  return (
    <div
      onMouseDown={handleMouseDown}
      className={cn(
        'group relative flex shrink-0 items-center justify-center transition-colors hover:bg-foreground/5',
        isVertical
          ? 'h-1 w-full cursor-row-resize'
          : 'h-full w-1 cursor-col-resize'
      )}
    >
      {/* 把手条 */}
      <div className={cn(
        'rounded-full bg-muted-foreground/40 opacity-0 transition-opacity group-hover:opacity-100',
        isVertical
          ? 'h-0.5 w-8'
          : 'h-8 w-0.5'
      )} />
    </div>
  )
}
