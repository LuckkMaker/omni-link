import { useEffect, useState } from 'react'
import { ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useAiStore } from '@/stores/ai.store'

/**
 * 破坏性工具的应用级确认对话框。
 * 挂在 MainLayout 根（不是 AI 侧栏内部），因此侧栏折叠或切页时仍然可见；
 * 关闭/拒绝/超时均不执行工具（拒绝结果由主进程处理）。
 */
export function AiConfirmationDialog() {
  const request = useAiStore((s) => s.confirmRequest)
  const respondConfirmation = useAiStore((s) => s.respondConfirmation)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    setSubmitting(false)
  }, [request?.requestId])

  if (!request) return null

  const handleRespond = async (approved: boolean): Promise<void> => {
    if (submitting) return
    setSubmitting(true)
    await respondConfirmation(approved)
    setSubmitting(false)
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) void handleRespond(false)
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldAlert className="size-5 shrink-0 text-destructive" />
            需要确认破坏性操作
          </DialogTitle>
          <DialogDescription>
            模型请求执行以下工具操作。未确认、拒绝或超时都不会执行；确认仅对本次参数与目标生效。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-muted-foreground">工具</span>
            <span className="font-medium text-foreground">{request.title}</span>
            <span className="font-mono text-[11px] text-muted-foreground">{request.toolName}</span>
          </div>
          <p className="text-muted-foreground">{request.summary}</p>
          <div className="rounded-md border border-border bg-muted/30 p-2">
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] text-foreground">
              {JSON.stringify(request.arguments, null, 2)}
            </pre>
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="h-7 gap-1 px-2 text-xs"
            disabled={submitting}
            onClick={() => void handleRespond(false)}
          >
            拒绝
          </Button>
          <Button
            type="button"
            variant="destructive"
            className="h-7 gap-1 px-2 text-xs"
            disabled={submitting}
            onClick={() => void handleRespond(true)}
          >
            确认执行
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
