import { RefreshCw } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import type { RttCandidate } from '@/services/rtt.service'

/** 字节数格式化（与扫描设置弹窗保持一致） */
function formatBytes(n: number): string {
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${n} B`
}

/** 通道摘要：数量 + 第一个通道的名称/缓冲大小 */
function channelSummary(channels: RttCandidate['up_channels']): string {
  if (channels.length === 0) return '无'
  const first = channels[0]
  const name = first.name ? ` ${first.name}` : ''
  return `${channels.length} 个（Channel ${first.index}${name} ${formatBytes(first.size)}）`
}

interface ControlBlockDialogProps {
  open: boolean
  candidates: RttCandidate[]
  onOpenChange: (open: boolean) => void
  /** 选中某个候选后启动会话 */
  onSelect: (candidate: RttCandidate) => void
  /** 重新扫描 RAM 中的控制块 */
  onRescan: () => void
}

/**
 * 多控制块选择弹窗。
 *
 * app 跳 boot 时 SRAM 不清零，RAM 中可能同时存在两个 SEGGER RTT 控制块
 * （旧 app 的残留块 + boot 新初始化的块）。启动前扫描到多个候选时，
 * 由用户选择要连接的那一个，而不是盲目采用第一个命中。
 */
export function ControlBlockDialog({
  open,
  candidates,
  onOpenChange,
  onSelect,
  onRescan,
}: ControlBlockDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>选择 RTT 控制块</DialogTitle>
          <DialogDescription>
            目标 RAM 中存在多个 RTT 控制块（通常是 app 与 boot 固件的控制块残留）。
            请选择当前运行的固件对应的控制块。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5">
          {candidates.map((candidate) => (
            <button
              key={candidate.address}
              onClick={() => onSelect(candidate)}
              className="w-full rounded-md border border-border px-3 py-2 text-left transition-colors hover:bg-muted"
            >
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm">
                  0x{candidate.address.toString(16).toUpperCase().padStart(8, '0')}
                </span>
                {candidate.matches_elf && (
                  <span className="rounded border border-border px-1 text-[10px] text-muted-foreground">
                    ELF 符号地址
                  </span>
                )}
              </div>
              <div className="mt-0.5 truncate text-xs text-muted-foreground">
                Up {channelSummary(candidate.up_channels)}
              </div>
              <div className="truncate text-xs text-muted-foreground">
                Down {channelSummary(candidate.down_channels)}
              </div>
            </button>
          ))}
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onRescan} className="gap-1">
            <RefreshCw className="size-3.5" />
            重新扫描
          </Button>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            取消
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
