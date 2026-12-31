import { useEffect, useState } from 'react'
import type { EspBackendStatus } from '@shared/types'

const OFFLINE: EspBackendStatus = { available: false, running: false, port: null, error: null }

/** Poll the ESP backend owned by this app; a missing bundle simply keeps ESP unavailable. */
export function useEspBackendStatus(): EspBackendStatus {
  const [status, setStatus] = useState<EspBackendStatus>(OFFLINE)

  useEffect(() => {
    let active = true
    const check = async (): Promise<void> => {
      try {
        const current = await window.electron?.getEspStatus?.()
        if (active && current) setStatus(current)
      } catch {
        if (active) setStatus(OFFLINE)
      }
    }
    void check()
    const timer = window.setInterval(() => void check(), 3000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [])

  return status
}
