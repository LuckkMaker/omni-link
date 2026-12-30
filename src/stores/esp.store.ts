import { create } from 'zustand'
import type { EspChannel, EspInfo } from '@shared/esp'
import { identifyEspChannel, listEspChannels } from '@/services/esp'
import { espLog } from './espLog'

interface EspStore {
  channels: EspChannel[]
  selectedUid: string | null
  info: EspInfo | null
  loading: boolean
  identifying: boolean
  error: string | null
  refresh: () => Promise<void>
  select: (uid: string) => void
  connect: () => Promise<boolean>
  disconnect: () => void
}

export const useEspStore = create<EspStore>((set, get) => ({
  channels: [],
  selectedUid: null,
  info: null,
  loading: false,
  identifying: false,
  error: null,

  refresh: async () => {
    set({ loading: true, error: null })
    try {
      const channels = await listEspChannels()
      const current = get().selectedUid
      const selectedUid = channels.some((c) => c.uid === current)
        ? current
        : (channels[0]?.uid ?? null)
      set({ channels, selectedUid, loading: false })
      if (selectedUid !== current) set({ info: null })
    } catch (err) {
      set({
        loading: false,
        error: err instanceof Error ? err.message : String(err)
      })
    }
  },

  select: (uid) => {
    if (get().selectedUid === uid) return
    set({ selectedUid: uid, info: null, error: null })
  },

  connect: async () => {
    const uid = get().selectedUid
    if (!uid) return false
    const channel = get().channels.find((c) => c.uid === uid)
    const port = channel?.port || uid
    set({ identifying: true, error: null })
    espLog('info', 'system', `正在连接（${port}）：esptool 识别`)
    try {
      const info = await identifyEspChannel(uid)
      if (get().selectedUid === uid) set({ info, identifying: false })
      else set({ identifying: false })
      espLog('info', 'system', `连接成功（${port}）：${info.chip_type || info.chip || 'ESP32'}`)
      return true
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      set({
        identifying: false,
        error: message
      })
      espLog('error', 'system', `连接失败（${port}）：${message}`)
      return false
    }
  },

  disconnect: () => {
    const { info, selectedUid, channels } = get()
    const port = channels.find((c) => c.uid === selectedUid)?.port || info?.port || selectedUid
    set({ info: null, error: null })
    if (info) espLog('info', 'system', `已断开（${port}）`)
  }
}))

export function selectedEspChannel(): EspChannel | null {
  const { channels, selectedUid } = useEspStore.getState()
  return channels.find((c) => c.uid === selectedUid) ?? null
}
