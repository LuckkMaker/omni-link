import { z } from 'zod'
import type { FetchLike } from '../provider'
import type { HostToolDefinition } from './tool-registry'

export interface HostBridgeAccess {
  getLinkStatus: () => { running: boolean; port: number | null }
  getEspStatus: () => {
    available: boolean
    running: boolean
    port: number | null
    error: string | null
  }
  fetchImpl?: FetchLike
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

async function requestJson(
  baseUrl: string,
  path: string,
  init: RequestInit,
  fetchImpl: FetchLike,
  timeoutMs: number
): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(`${baseUrl}${path}`, {
      ...init,
      signal: controller.signal,
    })
    const text = await response.text()
    let parsed: unknown = null
    if (text) {
      try {
        parsed = JSON.parse(text)
      } catch {
        parsed = text
      }
    }
    if (!response.ok) {
      let detail = ''
      if (isRecord(parsed)) {
        if (typeof parsed.detail === 'string') detail = parsed.detail
        else if (typeof parsed.message === 'string') detail = parsed.message
      } else if (typeof parsed === 'string') {
        detail = parsed
      }
      throw new Error(detail || `后端返回 HTTP ${response.status}`)
    }
    return parsed
  } catch (error) {
    if (controller.signal.aborted) throw new Error('后端请求超时')
    throw new Error(errorMessage(error))
  } finally {
    clearTimeout(timer)
  }
}

function linkBaseUrl(access: HostBridgeAccess): string {
  const status = access.getLinkStatus()
  if (!status.running || !status.port) throw new Error('link 后端未运行，无法执行该操作')
  return `http://127.0.0.1:${status.port}`
}

function espBaseUrl(access: HostBridgeAccess): string {
  const status = access.getEspStatus()
  if (!status.running || !status.port) throw new Error('ESP 后端未运行，无法执行该操作')
  return `http://127.0.0.1:${status.port}`
}

const emptySchema = z.strictObject({})
const listProbesSchema = z.strictObject({
  refresh: z.boolean().optional().describe('是否强制重新枚举探针（可能较慢，默认 false）'),
})
const resetSchema = z.strictObject({
  backend: z.enum(['link', 'esp']).describe('目标设备所属后端'),
  uid: z.string().min(1).max(200).describe('探针或设备 uid（建议先通过只读列表工具获取）'),
  run: z.boolean().optional().describe('复位后是否运行目标，默认 true'),
  transport: z
    .enum(['cdc', 'jtag'])
    .optional()
    .describe('仅 ESP 有效：复位传输方式，默认 cdc'),
})

/**
 * 首批宿主工具（仅使用现有 link / esp HTTP API 与主进程桥接状态，不改后端）：
 * - 只读：get_backend_status / list_link_probes / list_esp_channels
 * - 破坏性：reset_target（需宿主确认票据）
 */
export function createHostTools(access: HostBridgeAccess): HostToolDefinition[] {
  const fetchImpl: FetchLike = access.fetchImpl ?? ((input, init) => fetch(input, init))

  return [
    {
      name: 'get_backend_status',
      title: '读取后端状态',
      description: '读取 link / esp 后端是否运行、端口、健康信息与版本（只读）。',
      risk: 'read',
      schema: emptySchema,
      summarize: () => '读取 link / esp 后端状态与健康信息',
      target: () => 'backend:link,esp',
      execute: async () => {
        const link = access.getLinkStatus()
        const esp = access.getEspStatus()
        const result: Record<string, unknown> = { link, esp }
        if (link.running && link.port) {
          try {
            result.linkHealth = await requestJson(
              `http://127.0.0.1:${link.port}`,
              '/api/health',
              { method: 'GET' },
              fetchImpl,
              5000
            )
          } catch (error) {
            result.linkHealthError = errorMessage(error)
          }
        }
        if (esp.running && esp.port) {
          try {
            result.espHealth = await requestJson(
              `http://127.0.0.1:${esp.port}`,
              '/api/health',
              { method: 'GET' },
              fetchImpl,
              5000
            )
          } catch (error) {
            result.espHealthError = errorMessage(error)
          }
        }
        return result
      },
    },
    {
      name: 'list_link_probes',
      title: '列出 ARM 探针',
      description: '读取 link 后端的探针列表与连接状态（只读）。',
      risk: 'read',
      schema: listProbesSchema,
      summarize: () => '读取 link 探针列表',
      target: () => 'link:probes',
      execute: async (args) => {
        const base = linkBaseUrl(access)
        const query = args.refresh === true ? '?refresh=true' : ''
        return requestJson(base, `/api/probes${query}`, { method: 'GET' }, fetchImpl, 30000)
      },
    },
    {
      name: 'list_esp_channels',
      title: '列出 ESP 通道',
      description: '读取 esp 后端的 ESP 通道列表与能力（只读）。',
      risk: 'read',
      schema: emptySchema,
      summarize: () => '读取 ESP 通道列表',
      target: () => 'esp:channels',
      execute: async () => {
        const base = espBaseUrl(access)
        return requestJson(base, '/api/esp/channels', { method: 'GET' }, fetchImpl, 15000)
      },
    },
    {
      name: 'reset_target',
      title: '复位目标设备（需要确认）',
      description:
        '通过 link 或 esp 后端复位目标设备。属于破坏性操作：执行前必须由宿主确认，且复位会中断当前调试/运行状态。',
      risk: 'destructive',
      schema: resetSchema,
      summarize: (args) => {
        const backend = String(args.backend ?? '')
        const uid = String(args.uid ?? '')
        const run = args.run !== false
        if (backend === 'esp') {
          const transport = typeof args.transport === 'string' ? args.transport : 'cdc'
          return `通过 esp 重置设备 ${uid}（transport=${transport}，run=${run}）`
        }
        return `通过 link 复位探针 ${uid}（run=${run}）`
      },
      target: (args) => `${String(args.backend ?? '')}:${String(args.uid ?? '')}`,
      execute: async (args) => {
        const backend = args.backend === 'esp' ? 'esp' : 'link'
        const uid = String(args.uid)
        const run = args.run !== false
        if (backend === 'link') {
          const base = linkBaseUrl(access)
          return requestJson(
            base,
            `/api/probes/${encodeURIComponent(uid)}/reset`,
            {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ type: 'hw', run }),
            },
            fetchImpl,
            60000
          )
        }
        const base = espBaseUrl(access)
        const transport = args.transport === 'jtag' ? 'jtag' : 'cdc'
        return requestJson(
          base,
          `/api/esp/${encodeURIComponent(uid)}/reset`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ run, transport }),
          },
          fetchImpl,
          60000
        )
      },
    },
  ]
}
