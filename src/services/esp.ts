import axios, { type AxiosInstance, type AxiosRequestConfig } from 'axios'
import type { EspChannel, EspFlashResult, EspInfo } from '@shared/esp'

/** Cached by port: a restarted backend gets a new port and therefore a new client. */
let cached: { port: number; client: AxiosInstance } | null = null

async function configuredPort(): Promise<number> {
  let port: number | null = null
  if (window.electron?.getEspPort) {
    port = await window.electron.getEspPort()
  } else {
    const fallback = Number(import.meta.env.VITE_ESP_PORT ?? 0)
    port = Number.isFinite(fallback) && fallback > 0 ? fallback : null
  }
  if (!port) throw new Error('ESP 后端尚未启动，请确认已安装 esp backend bundle 并重新打开应用')
  return port
}

async function espClient(): Promise<AxiosInstance> {
  const port = await configuredPort()
  if (cached?.port === port) return cached.client
  const client = axios.create({
    baseURL: `http://127.0.0.1:${port}`,
    timeout: 30000
  })
  cached = { port, client }
  return client
}

export function resetEspClient(): void {
  cached = null
}

/** Generic ESP backend request with consistent detail/error handling. */
export async function espRequest<T>(
  method: 'get' | 'post' | 'delete',
  path: string,
  data?: unknown,
  config?: AxiosRequestConfig
): Promise<T> {
  try {
    const client = await espClient()
    const response = await client.request<T>({ method, url: path, data, ...config })
    return response.data
  } catch (err) {
    resetEspClient()
    throw new Error(errorText(err))
  }
}

function errorText(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const detail = err.response?.data?.detail
    if (typeof detail === 'string' && detail) return detail
    if (err.code === 'ERR_NETWORK') return '无法连接 ESP 后端，请重新打开应用或查看应用日志'
    return err.message
  }
  return err instanceof Error ? err.message : String(err)
}

export async function listEspChannels(): Promise<EspChannel[]> {
  try {
    const client = await espClient()
    const { data } = await client.get('/api/esp/channels')
    return (data as { channels?: EspChannel[] }).channels ?? []
  } catch (err) {
    resetEspClient()
    throw new Error(errorText(err))
  }
}

export async function identifyEspChannel(uid: string): Promise<EspInfo> {
  try {
    const client = await espClient()
    const { data } = await client.get(`/api/esp/${encodeURIComponent(uid)}/info`, {
      timeout: 60000
    })
    return data as EspInfo
  } catch (err) {
    resetEspClient()
    throw new Error(errorText(err))
  }
}

export interface EspProgramOptions {
  filePath: string
  baseAddress: number
  verify: boolean
  reset: boolean
  erase: 'sector' | 'chip'
}

export async function programEsp(uid: string, options: EspProgramOptions): Promise<EspFlashResult> {
  try {
    const client = await espClient()
    const { data } = await client.post(`/api/esp/${encodeURIComponent(uid)}/flash/program`, {
      file_path: options.filePath,
      base_address: options.baseAddress,
      verify: options.verify,
      reset: options.reset,
      erase: options.erase,
      transport: 'cdc'
    }, { timeout: 300000 })
    return data as EspFlashResult
  } catch (err) {
    resetEspClient()
    throw new Error(errorText(err))
  }
}

export async function verifyEsp(
  uid: string,
  filePath: string,
  baseAddress: number
): Promise<EspFlashResult> {
  try {
    const client = await espClient()
    const { data } = await client.post(`/api/esp/${encodeURIComponent(uid)}/flash/verify`, {
      file_path: filePath,
      base_address: baseAddress,
      transport: 'cdc'
    }, { timeout: 240000 })
    return data as EspFlashResult
  } catch (err) {
    resetEspClient()
    throw new Error(errorText(err))
  }
}

export async function eraseEspChip(uid: string): Promise<EspFlashResult> {
  try {
    const client = await espClient()
    const { data } = await client.post(`/api/esp/${encodeURIComponent(uid)}/flash/erase`, {
      type: 'chip',
      transport: 'cdc'
    }, { timeout: 300000 })
    return data as EspFlashResult
  } catch (err) {
    resetEspClient()
    throw new Error(errorText(err))
  }
}

export async function readEspFlash(
  uid: string,
  address: number,
  size: number
): Promise<EspFlashResult> {
  try {
    const client = await espClient()
    const { data } = await client.post(`/api/esp/${encodeURIComponent(uid)}/flash/read`, {
      address,
      size,
      output_path: '',
      transport: 'cdc'
    }, { timeout: 300000 })
    return data as EspFlashResult
  } catch (err) {
    resetEspClient()
    throw new Error(errorText(err))
  }
}

export async function resetEsp(uid: string, run: boolean): Promise<EspFlashResult> {
  try {
    const client = await espClient()
    const { data } = await client.post(`/api/esp/${encodeURIComponent(uid)}/reset`, {
      run,
      transport: 'cdc'
    }, { timeout: 60000 })
    return data as EspFlashResult
  } catch (err) {
    resetEspClient()
    throw new Error(errorText(err))
  }
}

/** Best-effort cleanup of an ESP USB-JTAG debug session on explicit disconnect. */
export async function stopEspDebugSession(uid: string): Promise<void> {
  await espRequest('delete', `/api/esp/${encodeURIComponent(uid)}/debug/session`)
}
