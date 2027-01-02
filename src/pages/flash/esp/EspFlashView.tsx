import { useCallback, useEffect, useRef, useState } from 'react'
import {
  CheckCircle,
  ChevronDown,
  Cpu,
  Download,
  Eraser,
  FileText,
  GitCompare,
  Loader2,
  PaintBucket,
  Play,
  Plus,
  RotateCcw,
  Save,
  Upload,
  X
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Separator } from '@/components/ui/separator'
import { ResizeHandle } from '@/components/LogConsole'
import { WorkbenchPage } from '@/components/workbench/WorkbenchPage'
import { HexToolbar, HexViewer, type ByteWidth } from '../components/HexViewer'
import { CompareView } from '../components/CompareView'
import { useEspStore } from '@/stores/esp.store'
import { parseEspFlashSize, useEspFlashStore } from '@/stores/espFlash.store'
import { cn } from '@/lib/utils'
import { formatHex, parseHex } from '../utils/sectors'
import { EspBinAddressDialog } from './EspBinAddressDialog'
import { EspReadBackRangeDialog } from './EspReadBackRangeDialog'
import { EspFlashInfoPanel } from './EspFlashInfoPanel'
import { EspCompareDialog } from './EspCompareDialog'

const SIDEBAR_MAX_RATIO = 0.25
const SIDEBAR_DEFAULT_WIDTH = 288

function getSidebarMaxWidth(): number {
  return Math.floor((window.innerWidth ?? 1280) * SIDEBAR_MAX_RATIO)
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

export function EspFlashView() {
  const {
    tabs,
    activeTabId,
    busy,
    openFileTab,
    closeTab,
    selectTab,
    updateTab,
    setTabOption,
    saveTabAs,
    addDeviceTab,
    doProgram,
    doVerify,
    doEraseChip,
    doReadBackChip,
    doResetRun,
    doReset,
    doFillMemory
  } = useEspFlashStore()
  const espInfo = useEspStore((s) => s.info)
  const isConnected = Boolean(espInfo)
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null
  const canProgram = activeTab?.kind === 'file' && !!activeTab.filePath && !!activeTab.data && !activeTab.loading
  const canReadBack = isConnected && Boolean(parseEspFlashSize(espInfo?.flash_size))

  const [byteWidth, setByteWidth] = useState<ByteWidth>(1)
  const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_DEFAULT_WIDTH)
  const [readBackOpen, setReadBackOpen] = useState(false)
  const [fillOpen, setFillOpen] = useState(false)
  const [fillAddress, setFillAddress] = useState('0x00000000')
  const [fillSize, setFillSize] = useState('4096')
  const [fillValue, setFillValue] = useState('0xFF')

  const handleSidebarResize = useCallback((delta: number) => {
    setSidebarWidth((w) => Math.max(0, Math.min(getSidebarMaxWidth(), w - delta)))
  }, [])
  const handleToggleSidebar = useCallback(() => {
    setSidebarWidth((w) => (w > 0 ? 0 : getSidebarMaxWidth()))
  }, [])

  const openFillDialog = (): void => {
    if (!activeTab || activeTab.kind === 'compare' || !activeTab.data) return
    setFillAddress(formatHex(activeTab.baseAddress))
    setFillSize(String(Math.min(Math.max(activeTab.size, 1), 4096)))
    setFillValue('0xFF')
    setFillOpen(true)
  }

  const submitFill = (): void => {
    const addr = parseHex(fillAddress)
    const sizeText = fillSize.trim()
    const size = Number(sizeText)
    const valueText = fillValue.trim()
    const value = valueText.toLowerCase().startsWith('0x') ? parseInt(valueText, 16) : Number(valueText)
    if (addr == null || !Number.isInteger(size) || size <= 0 || !Number.isFinite(value) || value < 0 || value > 255) return
    setFillOpen(false)
    void doFillMemory(addr, size, value)
  }

  // Match the ARM Flash toolbar's compact behavior when the window narrows.
  const containerRef = useRef<HTMLDivElement>(null)
  const [compact, setCompact] = useState(false)
  const fullWidthRef = useRef(0)
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      if (compact) {
        if (el.clientWidth >= fullWidthRef.current + 48) setCompact(false)
      } else {
        fullWidthRef.current = el.scrollWidth
        if (el.scrollWidth > el.clientWidth + 1) setCompact(true)
      }
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [compact])

  return (
    <WorkbenchPage pageId="flash-esp">
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        {/* 顶部工具栏：只渲染 ESP CDC/esptool 支持的操作 */}
        <div
          ref={containerRef}
          className={cn(
            'flex shrink-0 items-center gap-1 border-b border-border px-3 py-1.5',
            compact && 'toolbar-compact'
          )}
        >
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                disabled={!isConnected || busy || !canProgram}
                className="h-[30px] gap-1.5 text-[13px]"
                title="Program firmware to the ESP target"
              >
                <Upload className="size-4" />
                <span data-toolbar-label>Program</span>
                <ChevronDown className="size-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={() => void doProgram()}>Program</DropdownMenuItem>
              <DropdownMenuItem onClick={() => void doProgram(true)}>
                <CheckCircle className="mr-1.5 size-3.5" />
                Program &amp; Verify
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Separator orientation="vertical" className="mx-1 h-5" />

          <Button
            variant="ghost"
            size="sm"
            disabled={!isConnected || busy}
            onClick={() => void doEraseChip()}
            className="h-[30px] gap-1.5 text-[13px]"
            title="Erase the whole flash chip"
          >
            <Eraser className="size-4" />
            <span data-toolbar-label>Erase</span>
          </Button>

          <Separator orientation="vertical" className="mx-1 h-5" />

          <Button
            variant="ghost"
            size="sm"
            disabled={!isConnected || busy || !canProgram}
            onClick={() => void doVerify()}
            className="h-[30px] gap-1.5 text-[13px]"
            title="Verify the file against flash"
          >
            <CheckCircle className="size-4" />
            <span data-toolbar-label>Verify</span>
          </Button>

          <Separator orientation="vertical" className="mx-1 h-5" />

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                disabled={!isConnected || busy || !canReadBack}
                className="h-[30px] gap-1.5 text-[13px]"
                title="Read back ESP flash to a tab"
              >
                <Download className="size-4" />
                <span data-toolbar-label>Read Back</span>
                <ChevronDown className="size-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={() => void doReadBackChip()}>Entire Chip</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setReadBackOpen(true)}>Range...</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Separator orientation="vertical" className="mx-1 h-5" />

          <Button
            variant="ghost"
            size="sm"
            disabled={!isConnected || busy}
            onClick={() => void doResetRun()}
            className="h-[30px] gap-1.5 text-[13px]"
            title="Reset and run the ESP target"
          >
            <Play className="size-4" />
            <span data-toolbar-label>Reset Run</span>
          </Button>

          <Separator orientation="vertical" className="mx-1 h-5" />

          <Button
            variant="ghost"
            size="sm"
            disabled={!isConnected || busy}
            onClick={() => void doReset()}
            className="h-[30px] gap-1.5 text-[13px]"
            title="Reset the ESP target"
          >
            <RotateCcw className="size-4" />
            <span data-toolbar-label>Reset</span>
          </Button>

          {busy && <Loader2 className="ml-2 size-4 animate-spin text-muted-foreground" />}
        </div>

        {/* 中间：文件 Tab + Hex 数据区 */}
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-border px-1 py-1">
            {tabs.map((tab, index) => (
              <div
                key={tab.id}
                title={tab.filePath ?? tab.title}
                onClick={() => selectTab(tab.id)}
                className={cn(
                  'group flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-1 text-xs transition-colors',
                  activeTabId === tab.id
                    ? 'border-primary bg-primary/10 font-medium text-primary'
                    : 'border-transparent text-muted-foreground hover:bg-muted/40 hover:text-foreground'
                )}
              >
                {tab.kind === 'device' ? <Cpu className="size-3 shrink-0" /> : tab.kind === 'compare' ? <GitCompare className="size-3 shrink-0" /> : <FileText className="size-3 shrink-0" />}
                <span>{tab.title}</span>
                {tab.loading && <span className="size-2 animate-pulse rounded-full bg-blue-500" />}
                {!(index === 0 && tab.kind === 'device') && (
                  <button
                    onClick={(e) => { e.stopPropagation(); closeTab(tab.id) }}
                    className="ml-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100"
                  >
                    <X className="size-3" />
                  </button>
                )}
              </div>
            ))}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 w-7 shrink-0 p-0"
                  title="打开文件或新建 Device Memory"
                >
                  <Plus className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" onCloseAutoFocus={(e) => e.preventDefault()}>
                <DropdownMenuItem onClick={() => void openFileTab()}>
                  <FileText className="mr-1.5 size-3.5" />
                  Open File...
                </DropdownMenuItem>
                <DropdownMenuItem onClick={addDeviceTab}>
                  <Cpu className="mr-1.5 size-3.5" />
                  New Device Memory
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {activeTab?.kind === 'compare' && activeTab.data && activeTab.rightData ? (
            <div className="min-h-0 flex-1 overflow-hidden">
              <CompareView
                leftBase64={activeTab.data}
                leftBaseAddress={activeTab.baseAddress}
                leftTitle={activeTab.leftTitle ?? 'Left'}
                rightBase64={activeTab.rightData}
                rightBaseAddress={activeTab.rightBaseAddress ?? activeTab.baseAddress}
                rightTitle={activeTab.rightTitle ?? 'Right'}
                windowStart={activeTab.windowStart}
                windowSize={activeTab.windowSize}
                initialAddress={activeTab.firstDiff ?? activeTab.windowStart}
              />
            </div>
          ) : activeTab && activeTab.data ? (
            <>
              <div className="relative flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-2 py-1.5">
                <HexToolbar
                  byteWidth={byteWidth}
                  onByteWidthChange={setByteWidth}
                  baseAddress={activeTab.baseAddress}
                  dataLength={activeTab.size}
                  jumpAddr={activeTab.jumpAddr ?? ''}
                  onJumpAddrChange={(v) => updateTab(activeTab.id, { jumpAddr: v })}
                />
                <div className="mx-0.5 h-5 w-px bg-border" />

                {activeTab.kind === 'file' && (
                  <>
                    <div className="flex items-center gap-2 text-xs">
                      <label className="flex items-center gap-1">
                        <span>擦除</span>
                        <select
                          value={activeTab.eraseMode}
                          disabled={busy}
                          onChange={(e) => setTabOption(activeTab.id, { eraseMode: e.target.value as 'sector' | 'chip' })}
                          className="h-5 rounded border border-border bg-background px-1 text-xs"
                          title="扇区：只擦除镜像覆盖的扇区；整片：烧录前擦除整片 Flash"
                        >
                          <option value="sector">扇区</option>
                          <option value="chip">整片</option>
                        </select>
                      </label>
                      <label className="flex cursor-pointer items-center gap-1">
                        <input
                          type="checkbox"
                          checked={activeTab.verifyAfter}
                          disabled={busy}
                          onChange={(e) => setTabOption(activeTab.id, { verifyAfter: e.target.checked })}
                          className="size-3 rounded border-border accent-primary"
                        />
                        <span>校验</span>
                      </label>
                      <label className="flex cursor-pointer items-center gap-1">
                        <input
                          type="checkbox"
                          checked={activeTab.resetAfter}
                          disabled={busy}
                          onChange={(e) => setTabOption(activeTab.id, { resetAfter: e.target.checked })}
                          className="size-3 rounded border-border accent-primary"
                        />
                        <span>复位和运行</span>
                      </label>
                    </div>
                    <div className="mx-0.5 h-5 w-px bg-border" />
                  </>
                )}

                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void saveTabAs(activeTab.id)}
                  className="h-6 gap-1 px-1.5 text-xs"
                >
                  <Save className="size-3" />
                  Save As
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => useEspFlashStore.getState().setShowCompareDialog(true)}
                  className="h-6 gap-1 px-1.5 text-xs"
                >
                  <GitCompare className="size-3" />
                  Compare
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={openFillDialog}
                  className="h-6 gap-1 px-1.5 text-xs"
                  title={busy ? '操作进行中，请稍候' : '填充内存'}
                >
                  <PaintBucket className="size-3" />
                  Fill Memory
                </Button>

                <div className="ml-auto text-[11px] text-muted-foreground">
                  <span className="font-medium uppercase">BIN</span>
                  <span className="mx-1">·</span>
                  {formatBytes(activeTab.size)}
                  <span className="mx-1">·</span>
                  {formatHex(activeTab.baseAddress)}
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-hidden">
                <HexViewer
                  base64Data={activeTab.data}
                  baseAddress={activeTab.baseAddress}
                  byteWidth={byteWidth}
                  highlightOffset={activeTab.highlightOffset ?? null}
                  onHighlightChange={(offset) => updateTab(activeTab.id, { highlightOffset: offset })}
                  persistedScrollTop={activeTab.scrollTop}
                  onScrollPersist={(scrollTop) => updateTab(activeTab.id, { scrollTop })}
                />
              </div>
            </>
          ) : activeTab && activeTab.loading ? (
            <div className="flex flex-1 items-center justify-center text-muted-foreground">
              <Loader2 className="mr-2 size-4 animate-spin" />
              加载中...
            </div>
          ) : activeTab?.kind === 'device' ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 text-muted-foreground">
              <Cpu className="size-8 opacity-40" />
              <p className="text-sm">{activeTab.title}</p>
              <p className="text-xs">点击 Read Back 读取设备 Flash 内容</p>
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 text-muted-foreground">
              <FileText className="size-8 opacity-40" />
              <p className="text-sm">点击 + 打开 .bin 文件</p>
            </div>
          )}
        </div>
      </div>

      {/* 右侧：ESP 设备/Flash 信息栏（未连接时为空） */}
      <ResizeHandle
        direction="horizontal"
        onResize={handleSidebarResize}
        onToggle={handleToggleSidebar}
        expanded={sidebarWidth > 0}
      />
      <div
        className={sidebarWidth > 0 ? 'flex shrink-0 flex-col overflow-hidden border-l border-border bg-card' : 'hidden'}
        style={sidebarWidth > 0 ? { width: sidebarWidth } : undefined}
      >
        <EspFlashInfoPanel />
      </div>

      <EspBinAddressDialog />
      <EspReadBackRangeDialog open={readBackOpen} onOpenChange={setReadBackOpen} />
      <EspCompareDialog />

      {/* 填充内存对话框 */}
      <Dialog open={fillOpen} onOpenChange={setFillOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle>填充内存</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs">起始偏移</Label>
              <Input
                className="font-mono text-sm"
                value={fillAddress}
                onChange={(e) => setFillAddress(e.target.value)}
                placeholder="0x00000000"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">大小 (字节)</Label>
              <Input
                className="font-mono text-sm"
                value={fillSize}
                onChange={(e) => setFillSize(e.target.value)}
                placeholder="4096"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">填充值</Label>
              <Input
                className="font-mono text-sm"
                value={fillValue}
                onChange={(e) => setFillValue(e.target.value)}
                placeholder="0xFF"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setFillOpen(false)}>取消</Button>
            <Button disabled={busy} onClick={submitFill}>填充</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
    </WorkbenchPage>
  )
}
