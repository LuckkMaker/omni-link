import type { ReactNode } from 'react'
import { ChevronRight, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface WorkbenchSectionProps {
  id: string
  title: string
  icon?: LucideIcon
  badge?: ReactNode
  expanded: boolean
  onToggle: () => void
  children: ReactNode
}

/**
 * 页面左侧视图栏的单个可折叠分组：
 * - VS Code 风格原位折叠，折叠时内容保持挂载（hidden），不丢面板状态；
 * - 折叠/展开由父组件控制（多个分组可同时展开）。
 */
export function WorkbenchSection({
  id,
  title,
  icon: Icon,
  badge,
  expanded,
  onToggle,
  children,
}: WorkbenchSectionProps) {
  return (
    <section data-workbench-section={id} className="flex flex-col border-b border-border last:border-b-0">
      <button
        type="button"
        title={title}
        aria-expanded={expanded}
        onClick={onToggle}
        className="flex w-full shrink-0 items-center gap-1.5 px-2 py-1.5 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground"
      >
        {Icon && <Icon className="size-3.5 shrink-0" />}
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {badge !== undefined && (
          <span className="shrink-0 text-[10px] text-muted-foreground">{badge}</span>
        )}
        <ChevronRight
          className={cn('size-3.5 shrink-0 transition-transform', expanded && 'rotate-90')}
        />
      </button>
      <div className={cn('min-h-0', expanded ? 'flex-1 overflow-y-auto' : 'hidden')}>
        {children}
      </div>
    </section>
  )
}
