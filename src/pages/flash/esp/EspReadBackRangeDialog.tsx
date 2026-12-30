import { useEffect, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { useEspStore } from '@/stores/esp.store'
import { parseEspFlashSize, useEspFlashStore } from '@/stores/espFlash.store'
import { formatHex, parseHex } from '../utils/sectors'

function HexInput({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder?: string }) {
  return (
    <div className="flex flex-1 items-center overflow-hidden rounded-md border border-border focus-within:ring-1 focus-within:ring-ring">
      <span className="border-r border-border bg-muted/50 px-1.5 py-1 font-mono text-xs text-muted-foreground">0x</span>
      <input
        value={value.replace(/^0x/i, '')}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
        autoComplete="off"
        placeholder={placeholder}
        className="flex-1 bg-transparent px-1.5 py-1 font-mono text-sm outline-none"
      />
    </div>
  )
}

export function EspReadBackRangeDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const info = useEspStore((s) => s.info)
  const doReadBackRange = useEspFlashStore((s) => s.doReadBackRange)
  const flashSize = parseEspFlashSize(info?.flash_size) ?? 0
  const flashEnd = flashSize > 0 ? flashSize - 1 : 0
  const [startAddr, setStartAddr] = useState('')
  const [endAddr, setEndAddr] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setStartAddr(formatHex(0))
    setEndAddr(formatHex(flashEnd))
    setError('')
  }, [open, flashEnd])

  const handleConfirm = (): void => {
    const start = parseHex(startAddr)
    const end = parseHex(endAddr)
    if (start == null) return setError('请输入有效的起始地址（十六进制）')
    if (end == null) return setError('请输入有效的结束地址（十六进制）')
    if (end < start) return setError('结束地址不能小于起始地址')
    if (flashSize <= 0) return setError('未读取到 Flash 容量')
    if (start < 0 || end > flashEnd) return setError(`地址超出 Flash 范围（0x00000000 - ${formatHex(flashEnd)}）`)
    void doReadBackRange(start, end - start + 1)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>按地址范围读回</DialogTitle>
          <DialogDescription>输入起始地址和结束地址，读取 ESP Flash 内容。</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <label className="w-16 shrink-0 text-sm">起始地址</label>
            <HexInput value={startAddr} onChange={setStartAddr} />
          </div>
          <div className="flex items-center gap-2">
            <label className="w-16 shrink-0 text-sm">结束地址</label>
            <HexInput value={endAddr} onChange={setEndAddr} />
          </div>
          <div className="space-y-0.5 rounded-md bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            <div className="flex justify-between">
              <span>Flash 范围</span>
              <span className="font-mono">{formatHex(0)} - {formatHex(flashEnd)}</span>
            </div>
            <div className="flex justify-between">
              <span>Flash 总大小</span>
              <span className="font-mono">{flashSize > 0 ? info?.flash_size : '—'}</span>
            </div>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
          <Button onClick={handleConfirm}>读取</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
