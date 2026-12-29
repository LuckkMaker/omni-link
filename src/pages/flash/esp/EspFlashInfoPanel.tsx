import { cn } from '@/lib/utils'
import { useEspStore } from '@/stores/esp.store'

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

function PanelSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-b border-border last:border-b-0">
      <div className="sticky top-0 z-10 border-b border-border bg-muted px-2 py-1.5 text-xs font-medium text-muted-foreground">
        {title}
      </div>
      <div className="space-y-0.5 px-2 pb-2 pt-1.5">{children}</div>
    </div>
  )
}

function chipName(chip: string | undefined): string {
  if (!chip) return 'ESP32-S3'
  return chip.toLowerCase() === 'esp32s3' ? 'ESP32-S3' : chip
}

/** Right-hand flash information for an ESP channel; empty until the channel is connected/identified. */
export function EspFlashInfoPanel() {
  const channels = useEspStore((s) => s.channels)
  const selectedUid = useEspStore((s) => s.selectedUid)
  const info = useEspStore((s) => s.info)
  const channel = channels.find((c) => c.uid === selectedUid) ?? null
  if (!info) return <div className="h-full" />

  const mac = (info.mac || channel?.serial || '').toUpperCase()
  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto text-xs">
      <PanelSection title="设备信息">
        <Row label="芯片" value={chipName(channel?.chip ?? info.chip)} />
        <Row label="端口" value={channel?.port ?? info.port} mono />
        <Row label="MAC" value={mac} mono />
        <Row label="USB 模式" value={info.usb_mode} />
        <Row label="厂商" value="Espressif" />
      </PanelSection>
      <PanelSection title="Flash 信息">
        <Row label="容量" value={info.flash_size} />
        <Row label="制造商" value={info.flash_manufacturer} mono />
        <Row label="型号" value={info.flash_device} mono />
      </PanelSection>
    </div>
  )
}
