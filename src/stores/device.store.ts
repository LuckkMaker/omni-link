import { create } from 'zustand'

/** Active device family for the single OMNI Link UI. */
export type ActiveDeviceKind = 'arm' | 'esp'

interface DeviceSelectionState {
  activeKind: ActiveDeviceKind
  setActiveKind: (kind: ActiveDeviceKind) => void
}

export const useDeviceSelection = create<DeviceSelectionState>((set) => ({
  activeKind: 'arm',
  setActiveKind: (activeKind) => set({ activeKind })
}))
