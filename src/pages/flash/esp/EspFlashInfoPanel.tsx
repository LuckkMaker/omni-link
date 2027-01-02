import { useEffect } from 'react'
import { cn } from '@/lib/utils'
import { useEspStore } from '@/stores/esp.store'
import { useEspFlashStore } from '@/stores/espFlash.store'

function Row({ label, value, mono }: { label: string; value?: string | null; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-2 py-0.5 text-xs leading-tight">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className={cn('truncate text-right', mono && 'font-mono')} title={value ?? undefined}>
        {value || '-'}
      </span>
    </div>
  )
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

function formatOffset(addr: number): string {
  return `0x${addr.toString(16).toUpperCase().padStart(8, '0')}`
}

const PARTITION_COLORS = [
  'bg-blue-500/80 dark:bg-blue-400/80',
  'bg-emerald-500/80 dark:bg-emerald-400/80',
  'bg-amber-500/80 dark:bg-amber-400/80',
  'bg-violet-500/80 dark:bg-violet-400/80',
  'bg-rose-500/80 dark:bg-rose-400/80',
  'bg-cyan-500/80 dark:bg-cyan-400/80',
  'bg-orange-500/80 dark:bg-orange-400/80',
  'bg-teal-500/80 dark:bg-teal-400/80'
]

function partitionColor(index: number): string {
  return PARTITION_COLORS[index % PARTITION_COLORS.length]
}

function chipName(chip: string | undefined): string {
  if (!chip) return 'ESP32-S3'
  return chip.toLowerCase() === 'esp32s3' ? 'ESP32-S3' : chip
}

/** ESP Flash 左侧视图的设备/Flash/分区数据；页面调用一次后传给各分组内容 */
export function useEspFlashInfo() {
  const channels = useEspStore((s) => s.channels)
  const selectedUid = useEspStore((s) => s.selectedUid)
  const info = useEspStore((s) => s.info)
  const partitions = useEspFlashStore((s) => s.partitions)
  const partitionsUid = useEspFlashStore((s) => s.partitionsUid)
  const partitionsLoading = useEspFlashStore((s) => s.partitionsLoading)
  const partitionsError = useEspFlashStore((s) => s.partitionsError)
  const partitionsAbsent = useEspFlashStore((s) => s.partitionsAbsent)
  const readPartitions = useEspFlashStore((s) => s.readPartitions)
  const clearPartitions = useEspFlashStore((s) => s.clearPartitions)
  const channel = channels.find((c) => c.uid === selectedUid) ?? null

  useEffect(() => {
    if (!info || !selectedUid) {
      clearPartitions()
      return
    }
    const flash = useEspFlashStore.getState()
    if (flash.partitionsUid === selectedUid && (flash.partitions.length > 0 || flash.partitionsError !== null)) return
    if (flash.partitionsLoading || flash.busy) return
    void readPartitions()
  }, [info, selectedUid, readPartitions, clearPartitions])

  const mac = info ? (info.mac || channel?.serial || '').toUpperCase() : ''
  const visiblePartitions = partitionsUid === selectedUid ? partitions : []
  const sortedPartitions = [...visiblePartitions].sort((a, b) => a.offset - b.offset)
  const layoutEnd = sortedPartitions.reduce((max, partition) => Math.max(max, partition.offset + partition.size), 0)

  return {
    info,
    channel,
    mac,
    sortedPartitions,
    layoutEnd,
    partitionsLoading,
    partitionsError,
    partitionsAbsent,
  }
}

export type EspFlashInfo = ReturnType<typeof useEspFlashInfo>

export function EspDeviceInfoContent({ data }: { data: EspFlashInfo }) {
  const { info, channel, mac } = data
  if (!info) return <div className="px-2 py-2 text-xs text-muted-foreground">未连接 ESP 设备</div>
  return (
    <div className="space-y-0.5 px-2 pb-2 pt-1.5">
      <Row label="芯片" value={chipName(channel?.chip ?? info.chip)} />
      <Row label="端口" value={channel?.port ?? info.port} mono />
      <Row label="MAC" value={mac} mono />
      <Row label="USB 模式" value={info.usb_mode} />
      <Row label="厂商" value="Espressif" />
    </div>
  )
}

export function EspFlashInfoContent({ data }: { data: EspFlashInfo }) {
  const { info } = data
  if (!info) return <div className="px-2 py-2 text-xs text-muted-foreground">未连接 ESP 设备</div>
  return (
    <div className="space-y-0.5 px-2 pb-2 pt-1.5">
      <Row label="容量" value={info.flash_size} />
      <Row label="制造商" value={info.flash_manufacturer} mono />
      <Row label="型号" value={info.flash_device} mono />
    </div>
  )
}

export function EspPartitionsContent({ data }: { data: EspFlashInfo }) {
  const { info, sortedPartitions, layoutEnd, partitionsLoading, partitionsError, partitionsAbsent } = data
  if (!info) return <div className="px-2 py-2 text-xs text-muted-foreground">未连接 ESP 设备</div>
  return (
    <div className="space-y-0.5 px-2 pb-2 pt-1.5">
      {sortedPartitions.length > 0 && layoutEnd > 0 ? (
        <>
          <div className="pb-1.5">
            <div className="relative h-2 w-full overflow-hidden rounded-sm bg-muted">
              {sortedPartitions.map((partition, index) => (
                <div
                  key={`${partition.offset}-${partition.label}-bar`}
                  className={cn('absolute top-0 h-full', partitionColor(index))}
                  style={{
                    left: `${(partition.offset / layoutEnd) * 100}%`,
                    width: `${(partition.size / layoutEnd) * 100}%`,
                    minWidth: partition.size > 0 ? 2 : 0
                  }}
                  title={`${partition.label} · ${formatOffset(partition.offset)} · ${formatBytes(partition.size)}`}
                />
              ))}
            </div>
            <div className="mt-1 flex justify-between font-mono text-[10px] text-muted-foreground">
              <span>0x00000000</span>
              <span>{formatOffset(layoutEnd)}</span>
            </div>
          </div>
          {sortedPartitions.map((partition, index) => (
            <div key={`${partition.offset}-${partition.label}`} className="flex items-start justify-between gap-2 py-0.5 leading-tight">
              <div className="flex min-w-0 items-start gap-1.5">
                <span className={cn('mt-1 size-2 shrink-0 rounded-sm', partitionColor(index))} />
                <div className="min-w-0">
                  <div className="truncate font-medium" title={partition.label}>{partition.label}</div>
                  <div className="truncate font-mono text-[10px] text-muted-foreground" title={partition.subtypeName}>
                    {partition.typeName}/{partition.subtypeName}
                    {partition.encrypted && ' · 加密'}
                    {partition.readonly && ' · 只读'}
                  </div>
                </div>
              </div>
              <div className="shrink-0 text-right font-mono text-[10px] text-muted-foreground">
                <div title="偏移">{formatOffset(partition.offset)}</div>
                <div title="大小">{formatBytes(partition.size)}</div>
              </div>
            </div>
          ))}
        </>
      ) : partitionsLoading ? (
        <div className="py-1 text-xs text-muted-foreground">正在读取分区表...</div>
      ) : partitionsError ? (
        <div className={cn('break-words py-1 text-xs', partitionsAbsent ? 'text-muted-foreground' : 'text-destructive')}>
          {partitionsError}
        </div>
      ) : (
        <div className="py-1 text-xs text-muted-foreground">等待读取分区表</div>
      )}
    </div>
  )
}
