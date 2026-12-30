import { api } from './api'
import { confirmAction } from './confirm.service'
import type { ProbeWithState, TargetInfo } from '@shared/types'

/** 后端返回的「探针被占用」结构化信息（HTTP 409，与 detail 同级） */
export interface ProbeBusyInfo {
  code: 'probe_busy' | 'probe_external_busy' | string
  /** 用户可读的错误说明（后端 detail 字段） */
  message: string
  owner?: {
    pid: number
    port: number
    version?: string
    responsive?: boolean
    busy?: boolean
    activity?: string | null
  }
  takeover_available: boolean
}

/** 从 Axios 错误响应里取出结构化占用信息 */
function readBusyInfo(err: unknown): ProbeBusyInfo | null {
  const data = (err as { response?: { data?: unknown } })?.response?.data
  if (!data || typeof data !== 'object') return null
  const body = data as {
    detail?: unknown
    code?: unknown
    owner?: unknown
    takeover_available?: unknown
  }
  if (typeof body.code !== 'string' || typeof body.detail !== 'string') return null
  return {
    code: body.code,
    message: body.detail,
    owner: body.owner as ProbeBusyInfo['owner'],
    takeover_available: body.takeover_available === true,
  }
}

/** 列出所有仿真器（含连接状态和目标信息） */
export async function listProbes(): Promise<ProbeWithState[]> {
  const client = await api()
  const { data } = await client.get('/api/probes')
  return data.probes as ProbeWithState[]
}

/** 手动触发仿真器列表刷新 */
export async function refreshProbes(): Promise<ProbeWithState[]> {
  const client = await api()
  const { data } = await client.post('/api/probes/refresh')
  return data.probes as ProbeWithState[]
}

/** 连接模式 */
export type ConnectMode = 'attach' | 'halt' | 'pre-reset' | 'under-reset'

/** 连接参数 */
export interface ConnectOptions {
  target?: string
  interface?: string
  speed?: number
  connect_mode?: ConnectMode
  /** 为 True 时即使已连接也按新 connect_mode 强制重连 */
  force?: boolean
  /** J-Link 目标设备名（如 G32F463XC）：J-Link 探针必须设置才能建立目标连接 */
  jlink_device?: string
  /** 用户确认后强制接管被其他 OMNI 后端占用的探针 */
  takeover?: boolean
}

/** 用户取消强制接管：不是连接故障，调用方不应按"连接失败"提示 */
export class ProbeConnectCancelled extends Error {
  constructor(message = '已取消接管探针，连接未建立') {
    super(message)
    this.name = 'ProbeConnectCancelled'
  }
}

export function isConnectCancelled(err: unknown): boolean {
  return err instanceof ProbeConnectCancelled
}

/** 连接指定仿真器 */
export async function connectProbe(
  uid: string,
  options?: ConnectOptions
): Promise<{ connected: boolean; uid: string; target: TargetInfo | null }> {
  try {
    return await requestConnect(uid, options)
  } catch (err) {
    const info = readBusyInfo(err)
    if (!info) throw err

    // 外部工具（Keil/Ozone/J-Link）占用：无法安全抢占，直接展示后端提示
    if (!info.takeover_available) {
      throw new Error(info.message)
    }

    // 另一个 OMNI 后端正在操作该探针：必须由用户确认后再强制接管
    const confirmed = await confirmAction({
      title: '探针被占用',
      message: `${info.message}\n\n是否强制断开占用者并接管探针？`,
      confirmLabel: '强制接管',
      danger: true,
    })
    if (!confirmed) {
      throw new ProbeConnectCancelled()
    }

    try {
      return await requestConnect(uid, { ...options, takeover: true })
    } catch (retryErr) {
      const retryInfo = readBusyInfo(retryErr)
      if (retryInfo) throw new Error(retryInfo.message)
      throw retryErr
    }
  }
}

/** 实际发起连接请求（重试时复用） */
async function requestConnect(
  uid: string,
  options?: ConnectOptions
): Promise<{ connected: boolean; uid: string; target: TargetInfo | null }> {
  const client = await api()
  const { data } = await client.post(`/api/probes/${uid}/connect`, options ?? {}, {
    // 30s：后端连接超时 15s + HTTP 兜底 20s，前端必须比后端更晚超时，
    // 否则 axios 默认 10s 会先把请求判死（日志里 "timeout of 10000ms exceeded"），
    // 而后端的连接线程仍在跑；用户再点一次就连锁堆积卡死的连接线程。
    timeout: 30000,
  })
  return data
}

/** 断开指定仿真器 */
export async function disconnectProbe(uid: string): Promise<void> {
  const client = await api()
  await client.post(`/api/probes/${uid}/disconnect`)
}

/** 获取当前连接的目标信息 */
export async function getTarget(uid: string): Promise<TargetInfo> {
  const client = await api()
  const { data } = await client.get(`/api/probes/${uid}/target`)
  return data as TargetInfo
}

/** 手动设置目标芯片型号 */
export async function setTarget(
  uid: string,
  partNumber: string
): Promise<{ success: boolean; uid: string; target: TargetInfo | null }> {
  const client = await api()
  const { data } = await client.post(`/api/probes/${uid}/target`, {
    part_number: partNumber,
  })
  return data
}
