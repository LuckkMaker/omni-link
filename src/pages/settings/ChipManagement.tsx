import { useState, useEffect, useCallback } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Loader2, Package, Cpu, Trash2, Pencil } from 'lucide-react'
import { listDevices, getSourceSummary } from '@/services/device.service'
import { listPacks, removePack } from '@/services/pack.service'
import { useProbeStore } from '@/stores/probe.store'
import { useNotificationStore } from '@/stores/notification.store'
import { DeviceTable } from '@/components/DeviceTable'
import { useT } from '@/i18n'
import type { PackInfo, SourceSummary } from '@shared/types'
import { CustomChipDialog } from './CustomChipDialog'
import { PackDeviceSelectDialog } from './PackDeviceSelectDialog'

export function ChipManagement() {
  // ── 设备支持列表 ──
  // 设备目录与连接弹窗共用 probe store：同一份大列表只拉一次，
  // 导入/卸载/新建芯片后再刷新，不在每次挂载时重复请求。
  const devices = useProbeStore((s) => s.deviceList)
  const setDeviceList = useProbeStore((s) => s.setDeviceList)
  const notify = useNotificationStore((s) => s.push)
  const t = useT()

  const [summary, setSummary] = useState<SourceSummary | null>(null)
  const [devicesLoading, setDevicesLoading] = useState(devices.length === 0)
  const [customDialogOpen, setCustomDialogOpen] = useState(false)

  // ── Pack 设备选择对话框 ──
  const [packDialogOpen, setPackDialogOpen] = useState(false)
  const [packDialogMode, setPackDialogMode] = useState<'import' | 'edit'>('import')
  const [packDialogTarget, setPackDialogTarget] = useState('')

  /** 拉取设备目录 + 来源统计；silent 时保留现有数据静默刷新 */
  const refreshDevices = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!options?.silent) setDevicesLoading(true)
      try {
        const [list, s] = await Promise.all([listDevices(), getSourceSummary()])
        setDeviceList(list)
        setSummary(s)
      } catch (e) {
        notify({ source: 'settings', type: 'error', title: t('chips.notify.loadDevicesFailed'), message: e instanceof Error ? e.message : String(e) })
      } finally {
        setDevicesLoading(false)
      }
    },
    [notify, setDeviceList, t]
  )

  // 只在首次挂载时拉取：切换设置页 tab 不会卸载本组件（见 settings/index.tsx）
  useEffect(() => {
    void refreshDevices({ silent: devices.length > 0 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── CMSIS-Pack 管理 ──
  const [packs, setPacks] = useState<PackInfo[]>([])
  const [packsLoading, setPacksLoading] = useState(true)

  const refreshPacks = useCallback(async () => {
    setPacksLoading(true)
    try {
      const list = await listPacks()
      setPacks(list)
    } catch {
      // ignore
    } finally {
      setPacksLoading(false)
    }
  }, [])

  useEffect(() => { refreshPacks() }, [refreshPacks])

  const handleImportPack = async () => {
    const path = await window.electron.openFileDialog({
      extensions: ['pack'],
      title: t('chips.dialog.selectPack'),
      pathKey: 'pack',
    })
    if (!path) return
    // 打开设备选择对话框
    setPackDialogMode('import')
    setPackDialogTarget(path)
    setPackDialogOpen(true)
  }

  const handleEditPackDevices = (packName: string) => {
    setPackDialogMode('edit')
    setPackDialogTarget(packName)
    setPackDialogOpen(true)
  }

  const handleRemovePack = async (packName: string) => {
    try {
      await removePack(packName)
      notify({ source: 'settings', type: 'success', title: t('chips.notify.packRemoved', { name: packName }) })
      await Promise.all([refreshPacks(), refreshDevices()])
    } catch (e) {
      notify({ source: 'settings', type: 'error', title: t('chips.notify.packRemoveFailed'), message: e instanceof Error ? e.message : String(e) })
    }
  }

  return (
    <div className="space-y-4">
      {/* 设备支持列表 */}
      <Card>
        <CardHeader className="p-4 pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Cpu className="size-4" />
              {t('chips.devices.title')}
            </CardTitle>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                className="h-8"
                onClick={handleImportPack}
              >
                {t('chips.devices.importPack')}
              </Button>
              <Button
                size="sm"
                className="h-8"
                onClick={() => setCustomDialogOpen(true)}
              >
                {t('chips.devices.customChip')}
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          {/* 统计 */}
          <div className="mb-4 flex gap-6">
            <div>
              <p className="text-xs text-muted-foreground">{t('chips.stats.total')}</p>
              <p className="text-lg font-semibold tabular-nums">{summary?.total ?? devices.length}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t('chips.stats.builtin')}</p>
              <p className="text-lg font-semibold tabular-nums">{summary?.builtin ?? 0}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t('chips.stats.pack')}</p>
              <p className="text-lg font-semibold tabular-nums">{summary?.pack ?? 0}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t('chips.stats.flm')}</p>
              <p className="text-lg font-semibold tabular-nums">{summary?.flm ?? 0}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t('chips.stats.custom')}</p>
              <p className="text-lg font-semibold tabular-nums">{summary?.custom ?? 0}</p>
            </div>
          </div>

          {/* 复用 DeviceTable 组件（只读模式） */}
          <DeviceTable
            devices={devices}
            loading={devicesLoading}
            maxHeight="max-h-[460px]"
          />
        </CardContent>
      </Card>

      {/* CMSIS-Pack 管理 */}
      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <Package className="size-4" />
            {t('chips.packs.title')}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          {packsLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              {t('chips.packs.loading')}
            </div>
          ) : packs.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border py-8 text-muted-foreground">
              <Package className="size-8 opacity-40" />
              <span className="text-xs">{t('chips.packs.empty')}</span>
            </div>
          ) : (
            <div className="space-y-2">
              {packs.map((pack) => (
                <div key={pack.name} className="flex items-center justify-between rounded-md border border-border px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">{pack.name}</span>
                      <span className="text-xs text-muted-foreground">v{pack.version}</span>
                      {pack.device_count > 0 && (
                        <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                          {t('chips.packs.deviceCount', { count: pack.device_count })}
                        </span>
                      )}
                      {!pack.file_exists && (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-700 dark:bg-red-950 dark:text-red-300">
                          {t('chips.packs.fileMissing')}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 gap-1 px-2 text-xs"
                      onClick={() => handleEditPackDevices(pack.name)}
                      disabled={!pack.file_exists}
                    >
                      <Pencil className="size-3.5" />
                      {t('chips.packs.edit')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleRemovePack(pack.name)}
                      className="h-7 gap-1 px-2 text-xs text-red-500 hover:text-red-600"
                    >
                      <Trash2 className="size-3.5" />
                      {t('chips.packs.remove')}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 自定义芯片弹窗 */}
      <CustomChipDialog
        open={customDialogOpen}
        onOpenChange={setCustomDialogOpen}
        onSuccess={() => refreshDevices()}
      />

      {/* Pack 设备选择弹窗（导入/编辑共用） */}
      <PackDeviceSelectDialog
        open={packDialogOpen}
        onOpenChange={setPackDialogOpen}
        onSuccess={() => Promise.all([refreshPacks(), refreshDevices()])}
        mode={packDialogMode}
        target={packDialogTarget}
      />
    </div>
  )
}
