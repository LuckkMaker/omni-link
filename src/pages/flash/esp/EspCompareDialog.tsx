import { useState, useEffect } from 'react'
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

/** ESP .bin 与当前 tab 的逐字节比较（地址为从 0 起的 Flash 偏移）。 */
export function EspCompareDialog() {
  const { showCompareDialog, setShowCompareDialog, doCompare } = useEspFlashStore()
  const activeTab = useEspFlashStore((s) => s.tabs.find((t) => t.id === s.activeTabId) ?? null)

  const [startAddr, setStartAddr] = useState('0x00000000')
  const [compareSize, setCompareSize] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (showCompareDialog) {
      const base = activeTab?.baseAddress ?? 0
      setStartAddr(`0x${base.toString(16).toUpperCase().padStart(8, '0')}`)
      setCompareSize('')
      setError('')
    }
    // 只在打开对话框时重置，避免用户输入被其他状态刷新覆盖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCompareDialog])

  const handleSelectFile = async () => {
    const start = parseHex(startAddr)
    if (start == null) {
      setError('请输入有效的起始偏移（十六进制）')
      return
    }
    let size: number | undefined
    if (compareSize.trim()) {
      const parsed = parseHex(compareSize)
      if (parsed == null || parsed <= 0) {
        setError('请输入有效的比较大小（十六进制）')
        return
      }
      size = parsed
    }

    const path = await window.electron?.openFileDialog?.({
      extensions: ['bin'],
      title: '选择对比文件 (.bin)',
      pathKey: 'firmware-esp-compare'
    })
    if (!path) return

    setShowCompareDialog(false)
    void doCompare(path, { startAddress: start, size })
  }

  const HexInput = ({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) => (
    <div className="flex items-center flex-1 rounded-md border border-border overflow-hidden focus-within:ring-1 focus-within:ring-ring">
      <span className="px-1.5 py-1 text-xs font-mono text-muted-foreground bg-muted/50 border-r border-border">0x</span>
      <input
        value={value.replace(/^0x/i, '')}
        onChange={(e) => { onChange(e.target.value); setError('') }}
        spellCheck={false}
        autoComplete="off"
        placeholder={placeholder}
        className="flex-1 px-1.5 py-1 font-mono text-sm bg-transparent outline-none"
      />
    </div>
  )

  return (
    <Dialog open={showCompareDialog} onOpenChange={(open) => { if (!open) setShowCompareDialog(false) }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>比较</DialogTitle>
          <DialogDescription>选择一个 .bin 文件与当前 tab 数据进行逐字节对比</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <label className="text-sm w-20 shrink-0">起始偏移</label>
            <HexInput value={startAddr} onChange={setStartAddr} placeholder="00000000" />
          </div>

          <div className="flex items-center gap-2">
            <label className="text-sm w-20 shrink-0">比较大小</label>
            <HexInput value={compareSize} onChange={setCompareSize} placeholder="可选，留空比较到末尾" />
          </div>

          <div className="rounded-md bg-muted/30 px-3 py-2 text-xs text-muted-foreground space-y-0.5">
            <div>起始偏移：比较窗口在 ESP Flash 中的起点（Flash 起始地址为 0）</div>
            <div>两侧按偏移一一对齐，窗口外的字节标为「仅左侧 / 仅右侧」</div>
            <div>比较后视图会自动跳到首个差异的偏移</div>
            <div>比较大小：留空则覆盖两侧数据范围的并集</div>
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setShowCompareDialog(false)}>取消</Button>
          <Button onClick={handleSelectFile}>选择文件...</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
