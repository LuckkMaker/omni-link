import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { useProbeStore } from '@/stores/probe.store'
import { getFlashRegions, getSectors, formatHex, formatSize } from '../utils/sectors'
import type { DeviceInfo, RamRegionInfo, TargetInfo } from '@shared/types'

/** 统一的信息行：标签左、值右（等宽可选） */
function Row({
  label,
  value,
  mono,
}: {
  label: string
  value: string | null | undefined
  mono?: boolean
}) {
  return (
    <div className="flex justify-between gap-2 py-0.5 text-xs leading-tight">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className={cn('truncate text-right', mono && 'font-mono')}>{value ?? '-'}</span>
    </div>
  )
}

/** 右侧栏分区：吸顶的 muted 标题条 + 内容，与其它页面右栏一致 */
function PanelSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-b border-border last:border-b-0">
      <div className="sticky top-0 z-10 border-b border-border bg-muted px-2 py-1.5 text-xs font-medium text-muted-foreground">
        {title}
      </div>
      <div className="space-y-0.5 px-2 pt-1.5 pb-2">{children}</div>
    </div>
  )
}

/** 规范化为运行时 RAM 区域列表（优先 target.ram_regions，否则 deviceInfo.ram_regions，最后合成单个） */
function resolveRamRegions(
  target: TargetInfo | null,
  deviceInfo?: DeviceInfo
): { start: number; length: number; is_default: boolean }[] {
  if (target?.ram_regions && target.ram_regions.length > 0) {
    return target.ram_regions.map((r: RamRegionInfo) => ({
      start: r.start,
      length: r.length,
      is_default: r.is_default,
    }))
  }
  if (deviceInfo?.ram_regions && deviceInfo.ram_regions.length > 0) {
    return deviceInfo.ram_regions.map((r) => ({
      start: parseInt(r.start, 16) || 0,
      length: parseInt(r.length, 16) || 0,
      is_default: r.is_default,
    }))
  }
  // 无任何设备数据时不合成区域，避免展示伪造的 0x00000000
  if (!target && !deviceInfo) return []
  const ramStart =
    target?.ram_start ?? (deviceInfo?.ram_base_address ? parseInt(deviceInfo.ram_base_address, 16) : 0)
  const ramBytes = target?.ram_size ?? (deviceInfo ? deviceInfo.ram_size * 1024 : 0)
  return [{ start: ramStart, length: ramBytes, is_default: true }]
}

/** 合并连续扇区为地址范围 */
function mergeRanges(
  sectors: { address: number; size: number }[]
): { start: number; end: number }[] {
  const sorted = [...sectors].sort((a, b) => a.address - b.address)
  const ranges: { start: number; end: number }[] = []
  let current: { start: number; end: number } | null = null
  for (const s of sorted) {
    const end = s.address + s.size - 1
    if (current && s.address === current.end + 1) {
      current.end = end
    } else {
      if (current) ranges.push(current)
      current = { start: s.address, end }
    }
  }
  if (current) ranges.push(current)
  return ranges
}

export function InfoPanel() {
  const {
    getSelectedTarget,
    getDeviceInfo,
    selectedSectorIndices,
    setSelectedSectorIndices,
  } = useProbeStore()

  const target = getSelectedTarget()
  const deviceInfo = target ? getDeviceInfo(target.part_number) : undefined

  // ── 设备信息 ──
  const partNumber = target?.part_number ?? deviceInfo?.part_number ?? 'Unknown'
  const vendor = deviceInfo?.vendor ?? '-'
  const core = deviceInfo?.core ?? target?.core ?? '-'
  const endian = target?.endian ?? 'Little'
  const ramRegions = resolveRamRegions(target, deviceInfo)
  const ramTotalBytes = ramRegions.reduce((sum, r) => sum + r.length, 0)

  // ── Flash 信息 ──
  const regions = getFlashRegions(target, deviceInfo)
  const sectors = getSectors(target, deviceInfo)
  const totalFlash = regions.reduce((sum, r) => sum + r.length, 0)
  const selectedCount = sectors.filter((s) => selectedSectorIndices.has(s.index)).length
  const selectedRanges = mergeRanges(sectors.filter((s) => selectedSectorIndices.has(s.index)))

  const toggleSector = (index: number): void => {
    const next = new Set(selectedSectorIndices)
    if (next.has(index)) next.delete(index)
    else next.add(index)
    setSelectedSectorIndices(next)
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto text-xs">
      {/* 设备信息：字段排列与设备配置弹窗一致 */}
      <PanelSection title="设备信息">
        <Row label="厂商" value={vendor} />
        <Row label="设备" value={partNumber} mono />
        <Row label="内核" value={core} />
        <Row label="大小端" value={endian === 'Little' ? 'Little Endian' : 'Big Endian'} />
        <Row label="Core ID" value={target?.core_id} mono />
        <Row label="Device ID" value={target?.device_id} mono />
        <Row label="Revision ID" value={target?.revision_id} mono />

        <div className="pt-2 text-xs font-medium text-muted-foreground">目标 RAM</div>
        {ramRegions.length > 1 ? (
          <>
            <Row label="总计" value={ramTotalBytes ? formatSize(ramTotalBytes) : '-'} />
            {ramRegions.map((r, i) => (
              <Row
                key={i}
                label={`RAM${i + 1}${r.is_default ? ' (默认)' : ''}`}
                value={`${formatHex(r.start)} · ${formatSize(r.length)}`}
                mono
              />
            ))}
          </>
        ) : (
          <>
            <Row
              label="基地址"
              value={
                ramRegions[0] && (ramRegions[0].start || ramRegions[0].length)
                  ? formatHex(ramRegions[0].start)
                  : null
              }
              mono
            />
            <Row label="大小" value={ramRegions[0]?.length ? formatSize(ramRegions[0].length) : '-'} />
          </>
        )}

        {!target && !deviceInfo && (
          <div className="py-2 text-center text-xs text-muted-foreground">
            暂无设备信息，连接仿真器后可加载实时数据
          </div>
        )}
      </PanelSection>

      {/* Flash 信息：概览 + 扇区网格（点击切换选中） */}
      <PanelSection title="Flash 信息">
        <Row label="基地址" value={regions[0] ? formatHex(regions[0].start) : null} mono />
        <Row label="大小" value={totalFlash ? formatSize(totalFlash) : null} />
        <Row label="扇区数" value={sectors.length ? `${sectors.length}` : null} />

        {sectors.length === 0 ? (
          <div className="py-2 text-center text-xs text-muted-foreground">
            连接芯片后可配置扇区
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-1 pt-2">
              <span className="text-xs font-medium text-muted-foreground">
                扇区（已选 {selectedCount}/{sectors.length}）
              </span>
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-6 px-1.5 text-xs"
                  onClick={() => setSelectedSectorIndices(new Set(sectors.map((s) => s.index)))}
                >
                  全选
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-6 px-1.5 text-xs"
                  onClick={() => setSelectedSectorIndices(new Set())}
                >
                  清空
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-6 px-1.5 text-xs"
                  onClick={() =>
                    setSelectedSectorIndices(
                      new Set(
                        sectors.filter((s) => !selectedSectorIndices.has(s.index)).map((s) => s.index)
                      )
                    )
                  }
                >
                  反选
                </Button>
              </div>
            </div>

            {/* 扇区表格：与配置弹窗一致的可勾选列表 */}
            <div className="max-h-64 overflow-auto rounded-md border border-border">
              <table className="w-full text-[11px]">
                <thead className="sticky top-0 z-10 bg-muted/90 backdrop-blur">
                  <tr>
                    <th className="w-6 px-1.5 py-1">
                      <input
                        type="checkbox"
                        className="size-3 cursor-pointer accent-primary"
                        checked={sectors.length > 0 && selectedCount === sectors.length}
                        ref={(el) => {
                          if (el) {
                            el.indeterminate = selectedCount > 0 && selectedCount < sectors.length
                          }
                        }}
                        onChange={(e) =>
                          setSelectedSectorIndices(
                            e.target.checked ? new Set(sectors.map((s) => s.index)) : new Set()
                          )
                        }
                      />
                    </th>
                    <th className="px-1 py-1 text-left font-medium">扇区</th>
                    <th className="px-1 py-1 text-left font-medium">范围</th>
                    <th className="px-1.5 py-1 text-right font-medium">大小</th>
                  </tr>
                </thead>
                <tbody>
                  {sectors.map((s) => {
                    const checked = selectedSectorIndices.has(s.index)
                    return (
                      <tr
                        key={s.index}
                        onClick={() => toggleSector(s.index)}
                        className={cn(
                          'cursor-pointer border-t border-border/50 transition-colors',
                          checked ? 'bg-primary/10' : 'hover:bg-muted/40'
                        )}
                      >
                        <td className="px-1.5 py-0.5">
                          <input
                            type="checkbox"
                            className="size-3 cursor-pointer accent-primary"
                            checked={checked}
                            onChange={() => toggleSector(s.index)}
                            onClick={(e) => e.stopPropagation()}
                          />
                        </td>
                        <td className="px-1 py-0.5 text-muted-foreground">{s.index}</td>
                        <td className="whitespace-nowrap px-1 py-0.5 font-mono text-[10px]">
                          {formatHex(s.address)} - {formatHex(s.address + s.size - 1)}
                        </td>
                        <td className="px-1.5 py-0.5 text-right text-muted-foreground">
                          {formatSize(s.size)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className="max-h-24 overflow-y-auto rounded-md border border-border bg-muted/20 px-2 py-1.5 font-mono text-[11px]">
              {selectedCount > 0 ? (
                <div className="space-y-0.5">
                  <div>
                    {selectedCount} 个扇区 · {selectedRanges.length} 段
                  </div>
                  {selectedRanges.map((r, i) => (
                    <div key={i}>
                      {formatHex(r.start)} - {formatHex(r.end)}
                    </div>
                  ))}
                </div>
              ) : (
                <span className="text-muted-foreground">未选择扇区</span>
              )}
            </div>
          </>
        )}
      </PanelSection>
    </div>
  )
}
