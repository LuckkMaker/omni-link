import { create } from 'zustand'
import type { EspChannel, EspInfo } from '@shared/esp'
import { identifyEspChannel, listEspChannels } from '@/services/esp'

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
    set({ identifying: true, error: null })
    try {
      const info = await identifyEspChannel(uid)
      if (get().selectedUid === uid) set({ info, identifying: false })
      else set({ identifying: false })
      return true
    } catch (err) {
      set({
        identifying: false,
        error: err instanceof Error ? err.message : String(err)
      })
      return false
    }
  },

  disconnect: () => set({ info: null, error: null })
}))

export function selectedEspChannel(): EspChannel | null {
  const { channels, selectedUid } = useEspStore.getState()
  return channels.find((c) => c.uid === selectedUid) ?? null
}
