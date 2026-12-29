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
import { useEspFlashStore } from '@/stores/espFlash.store'
import { parseHex } from '../utils/sectors'

/** ESP .bin firmware offset dialog (independent of the ARM target address). */
export function EspBinAddressDialog() {
  const { showAddressDialog, setShowAddressDialog, setPendingBinPath, confirmBinAddress } = useEspFlashStore()
  const [inputValue, setInputValue] = useState('0x000000')
  const [error, setError] = useState('')

  useEffect(() => {
    if (showAddressDialog) {
      setInputValue('0x000000')
      setError('')
    }
  }, [showAddressDialog])

  const handleConfirm = (): void => {
    const addr = parseHex(inputValue)
    if (addr == null || addr < 0) {
      setError('请输入有效的偏移地址（如 0x000000）')
      return
    }
    if (addr % 4096 !== 0) {
      setError('ESP Flash 偏移必须按 4096 字节对齐')
      return
    }
    void confirmBinAddress(addr)
  }

  return (
    <Dialog open={showAddressDialog} onOpenChange={(open) => { if (!open) setShowAddressDialog(false) }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Flash 偏移地址</DialogTitle>
          <DialogDescription>BIN 文件不包含地址信息，请输入烧录起始偏移（4 KB 对齐）。</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <input
            value={inputValue}
            onChange={(e) => { setInputValue(e.target.value); setError('') }}
            onKeyDown={(e) => { if (e.key === 'Enter') handleConfirm() }}
            placeholder="0x000000"
            spellCheck={false}
            autoComplete="off"
            className="w-full rounded-md border border-border bg-transparent px-3 py-2 font-mono text-sm outline-none focus:border-primary"
            autoFocus
          />
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => { setShowAddressDialog(false); setPendingBinPath(null) }}
          >
            取消
          </Button>
          <Button onClick={handleConfirm}>确认</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
