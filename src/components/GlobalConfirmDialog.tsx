import { useEffect, useRef, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import {
  registerConfirmHandler,
  type ConfirmOptions,
} from '@/services/confirm.service'

interface Pending {
  options: ConfirmOptions
  resolve: (value: boolean) => void
}

/**
 * 全局确认框宿主：把 `confirmAction()` 的请求渲染成应用内 Dialog。
 * 在 App 根部挂载一次即可（任何页面/service 都能调用）。
 */
export function GlobalConfirmDialog() {
  const [pending, setPending] = useState<Pending | null>(null)
  const pendingRef = useRef<Pending | null>(null)

  useEffect(() => {
    registerConfirmHandler(
      (options) =>
        new Promise<boolean>((resolve) => {
          const next = { options, resolve }
          pendingRef.current = next
          setPending(next)
        })
    )
    return () => registerConfirmHandler(null)
  }, [])

  const settle = (value: boolean) => {
    pendingRef.current?.resolve(value)
    pendingRef.current = null
    setPending(null)
  }

  const danger = pending?.options.danger !== false

  return (
    <Dialog
      open={pending !== null}
      onOpenChange={(open) => {
        if (!open) settle(false)
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {danger ? <AlertTriangle className="size-4 text-destructive" /> : null}
            {pending?.options.title}
          </DialogTitle>
          <DialogDescription asChild>
            <div className="whitespace-pre-wrap text-sm text-muted-foreground">
              {pending?.options.message}
            </div>
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => settle(false)}>
            {pending?.options.cancelLabel ?? '取消'}
          </Button>
          <Button variant={danger ? 'destructive' : 'default'} onClick={() => settle(true)}>
            {pending?.options.confirmLabel ?? '确认'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
