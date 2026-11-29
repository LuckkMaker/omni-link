import { useCallback, useEffect, useState } from 'react'
import { resetApiClient } from '@/services/api'
import { wsClient } from '@/services/ws'
import type { PythonStatus } from '@shared/types'

/**
 * 获取 Python 后端运行状态和端口。
 * 通过 Electron preload 暴露的 IPC API 获取。
 */
export function useBackendStatus() {
  const [status, setStatus] = useState<boolean>(false)
  const [port, setPort] = useState<number | null>(null)
  // 每次手动重启后端递增，供依赖后端实例的副作用（重新拉取数据）感知变化
  const [epoch, setEpoch] = useState(0)

  useEffect(() => {
    const check = async () => {
      if (window.electron) {
        const s = await window.electron.getPythonStatus()
        setStatus(s.running)
        setPort(s.port)
      }
    }
    check()
    const timer = setInterval(check, 3000)
    return () => clearInterval(timer)
  }, [])

  /** 重启后端：等待旧进程退出后重新拉起，并切换到新端口 */
  const restart = useCallback(async (): Promise<PythonStatus> => {
    resetApiClient()
    const result = await window.electron.restartPython()
    setStatus(result.running)
    setPort(result.port)
    if (result.running && result.port) {
      // 端口可能不变（开发态固定端口），必须显式重连 WebSocket
      wsClient.disconnect()
      wsClient.connect(result.port)
      setEpoch((n) => n + 1)
    }
    return result
  }, [])

  return { status, port, epoch, restart }
}
