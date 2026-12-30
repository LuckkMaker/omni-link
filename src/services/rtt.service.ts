import { api } from './api'

export interface RttChannel {
  index: number
  name: string
  size: number
}

export interface RttStartResult {
  success: boolean
  up_channels: RttChannel[]
  down_channels: RttChannel[]
  up_channel: number
  down_channel: number
  error?: string
}

export interface RttSendResult {
  success: boolean
  bytes_written: number
  error?: string
}

export interface RttStatus {
  running: boolean
  connected: boolean
}

export interface RttStartOptions {
  address?: number
  size?: number
  up_channel?: number
  down_channel?: number
}

/** attach 的稳定错误码（前端不解析错误文案） */
export type RttAttachErrorCode =
  | 'not_connected'
  | 'multiple_candidates'
  | 'no_control_block'
  | 'busy'
  | 'timeout'
  | 'cancelled'
  | 'internal'

export interface RttAttachResult extends RttStartResult {
  /** 是否已成功建立会话（multiple_candidates 时为 false） */
  started?: boolean
  error_code?: RttAttachErrorCode | null
  /** multiple_candidates 时返回的候选列表 */
  candidates?: RttCandidate[]
  /** 实际使用的控制块地址（扫描命中或用户指定） */
  address?: number
}

/** 探针生命周期快照（/api/probes/{uid}/state） */
export interface RttProbeState {
  uid: string
  state: 'connecting' | 'connected' | 'error' | 'disconnected' | string
  /** 固件代际号：每次连接/复位 +1 */
  generation: number
  connected: boolean
  rtt: { running: boolean; cb_address: number | null } | null
  monitor?: { running: boolean } | null
  activity?: string | null
  error?: string | null
}

/** 扫描到的 RTT 控制块候选（boot+app 双固件时 RAM 中会有多个） */
export interface RttCandidate {
  /** 控制块地址 */
  address: number
  up_channels: RttChannel[]
  down_channels: RttChannel[]
  /** 与当前 ELF 的 _SEGGER_RTT 符号地址一致（仅提示，不代表正在运行的固件） */
  matches_elf: boolean
}

export interface RttScanResult {
  success: boolean
  candidates: RttCandidate[]
  error?: string
}

/** RTT Viewer API 服务 */
export const rttService = {
  /** 查询 RTT 状态 */
  async status(uid: string): Promise<RttStatus> {
    const client = await api()
    const { data } = await client.get(`/api/probes/${uid}/rtt/status`)
    return data
  },

  /** 启动 RTT 会话 */
  async start(uid: string, opts: RttStartOptions): Promise<RttStartResult> {
    const client = await api()
    const { data } = await client.post(`/api/probes/${uid}/rtt/start`, opts, {
      // 45 秒超时（后端 RTT_START_TIMEOUT=30s + 15s 余量）：
      // 后端最坏路径 = 16KB 探测 + 两次(复位运行 + 全 RAM 扫描)，实测约 16s，
      // 后端只有真挂起时才会在 30s 返回 408。前端超时必须大于后端，
      // 否则会把后端仍在正常进行的启动误判为失败（日志显示已找到/已启动，
      // 前端却弹"启动失败"）。
      // 正常路径（ELF 符号 _SEGGER_RTT 命中，或控制块在 .bss 前部）是亚秒级。
      timeout: 45000,
    })
    return data
  },

  /**
   * 扫描目标 RAM 中的 RTT 控制块候选（不启动会话）。
   * 需要 halt 目标读取内存，后端扫描结束会恢复原运行状态。
   * 超时 35s：后端 RTT_SCAN_TIMEOUT=25s，前端必须大于后端，
   * 否则后端仍在正常扫描时前端先报 "Network Error"。
   */
  async scan(uid: string): Promise<RttScanResult> {
    const client = await api()
    const { data } = await client.post(`/api/probes/${uid}/rtt/scan`, {}, {
      timeout: 35000,
    })
    return data
  },

  /**
   * 扫描控制块并启动会话（一次请求完成）。
   *
   * 自动模式（不传 address）：0 个候选走后端兜底、1 个直接启动、
   * 多个返回 error_code=multiple_candidates + candidates 供用户选择。
   * 超时需覆盖后端扫描（25s）+ 启动（30s）。
   */
  async attach(uid: string, opts: RttStartOptions): Promise<RttAttachResult> {
    const client = await api()
    const { data } = await client.post(`/api/probes/${uid}/rtt/attach`, opts, {
      timeout: 60000,
    })
    return data
  },

  /** 停止 RTT 会话 */
  async stop(uid: string): Promise<{ success: boolean }> {
    const client = await api()
    const { data } = await client.post(`/api/probes/${uid}/rtt/stop`)
    return data
  },

  /**
   * 获取探针生命周期快照（连接态 + 固件代际 + RTT/Monitor 状态）。
   * 用于页面挂载 / WS 重连 / 探针重连时与后端对账，避免漏事件导致 UI 状态漂移。
   */
  async getState(uid: string): Promise<RttProbeState | null> {
    const client = await api()
    try {
      const { data } = await client.get(`/api/probes/${uid}/state`)
      return data
    } catch {
      // 探针已断开/上下文已移除（404）或后端重启中：交由调用方忽略
      return null
    }
  },

  /** 获取通道信息 */
  async getChannels(uid: string): Promise<RttStartResult> {
    const client = await api()
    const { data } = await client.get(`/api/probes/${uid}/rtt/channels`)
    return data
  },

  /** 发送文本数据 */
  async sendText(
    uid: string,
    text: string,
    channel?: number,
    appendNewline = true
  ): Promise<RttSendResult> {
    const client = await api()
    const { data } = await client.post(`/api/probes/${uid}/rtt/send-text`, {
      text,
      channel,
      append_newline: appendNewline,
    })
    return data
  },

  /** 发送二进制数据（base64 编码） */
  async send(uid: string, dataBytes: Uint8Array, channel?: number): Promise<RttSendResult> {
    // 手动 base64 编码，避免展开大数组
    let binary = ''
    for (let i = 0; i < dataBytes.length; i++) {
      binary += String.fromCharCode(dataBytes[i])
    }
    const base64 = btoa(binary)
    const client = await api()
    const { data } = await client.post(`/api/probes/${uid}/rtt/send`, {
      data: base64,
      channel,
    })
    return data
  },

  /** 运行目标内核（resume） */
  async deviceRun(uid: string): Promise<{ success: boolean; state: string }> {
    const client = await api()
    const { data } = await client.post(`/api/probes/${uid}/rtt/device/run`)
    return data
  },

  /** 暂停目标内核（halt） */
  async deviceHalt(uid: string): Promise<{ success: boolean; state: string }> {
    const client = await api()
    const { data } = await client.post(`/api/probes/${uid}/rtt/device/halt`)
    return data
  },

  /** 复位目标芯片（仅芯片复位，可指定复位后运行） */
  async deviceReset(uid: string, run: boolean = true): Promise<{ success: boolean; state: string }> {
    const client = await api()
    const { data } = await client.post(`/api/probes/${uid}/rtt/device/reset`, { run }, {
      // 20 秒超时：后端 rtt_device_reset 已有 RTT_DEVICE_RESET_TIMEOUT=12s 的
      // wait_for 保护，前端超时须大于后端，否则会先于后端拿到无响应的
      // "Network Error" 而非收到明确错误。
      timeout: 20000,
    })
    return data
  },

  /** 查询目标内核状态 */
  async deviceState(uid: string): Promise<{ success: boolean; state: string; error?: string }> {
    const client = await api()
    const { data } = await client.get(`/api/probes/${uid}/rtt/device/state`)
    return data
  },
}
