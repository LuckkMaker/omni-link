import { useCallback, useEffect, useRef } from 'react'
import { wsClient } from '@/services/ws'
import { useRttStore } from '@/stores/rtt.store'
import { useLogStore } from '@/stores/log.store'
import { useProbeStore } from '@/stores/probe.store'
import { useNotificationStore } from '@/stores/notification.store'
import { rttService } from '@/services/rtt.service'

/**
 * 全局 RTT 会话管理 Hook
 *
 * 在 MainLayout 层挂载，确保切换页面时 RTT 会话不会被停止。
 * - 订阅 rtt.started / rtt.stopped / rtt.error 事件（全局）
 * - 订阅 rtt.data 事件，按通道分发到对应 Tab 的数据缓冲
 * - 探针断开时停止 RTT 会话
 * - 应用退出时由后端 cleanup_all 处理
 */
export function useRttSession() {
  const setRunning = useRttStore((s) => s.setRunning)
  const appendTabData = useRttStore((s) => s.appendTabData)
  const addBytesReceived = useRttStore((s) => s.addBytesReceived)
  // RTT 会话状态日志进全局日志区（带 RTT 来源筛选）
  const logEvent = useLogStore((s) => s.addLog)

  // 当前选中的探针 UID
  const selectedUid = useProbeStore((s) => s.selectedUid)

  // 用 ref 保持最新的 tabs 和 uid，避免频繁重新订阅
  const tabsRef = useRef(useRttStore.getState().tabs)
  const uidRef = useRef(selectedUid)
  useEffect(() => {
    const unsub = useRttStore.subscribe((s) => {
      tabsRef.current = s.tabs
    })
    return unsub
  }, [])
  uidRef.current = selectedUid

  // 全局订阅 RTT 事件（不随页面卸载而取消）
  useEffect(() => {
    const unsubStarted = wsClient.on('rtt.started', (data: unknown) => {
      const payload = data as { uid: string }
      if (payload.uid !== uidRef.current) return
      setRunning(true)
      logEvent({ level: 'info', message: 'RTT 会话已启动', timestamp: new Date().toISOString(), source: 'rtt' })
    })

    const unsubStopped = wsClient.on('rtt.stopped', (data: unknown) => {
      const payload = data as { uid: string; reason: string }
      if (payload.uid !== uidRef.current) return
      setRunning(false)
      if (payload.reason === 'reset') {
        // 复位/固件切换后原控制块已失效：下次启动会重新扫描当前控制块
        logEvent({
          level: 'warning',
          message: '检测到目标复位或固件切换，RTT 会话已停止，请重新启动',
          timestamp: new Date().toISOString(),
          source: 'rtt',
        })
        useNotificationStore.getState().push({
          source: 'rtt',
          type: 'warning',
          title: 'RTT 会话已随复位停止',
          message: '目标复位或固件切换后控制块可能已变化，请重新启动 RTT',
          autoClose: true,
          autoCloseDelay: 6000,
        })
        return
      }
      logEvent({ level: 'info', message: `RTT 会话已停止 (${payload.reason})`, timestamp: new Date().toISOString(), source: 'rtt' })
    })

    const unsubError = wsClient.on('rtt.error', (data: unknown) => {
      const payload = data as { uid: string; error: string }
      if (payload.uid !== uidRef.current) return
      logEvent({ level: 'error', message: payload.error, timestamp: new Date().toISOString(), source: 'rtt' })
    })

    // 全局订阅 rtt.data，按通道分发到对应 Tab
    const unsubData = wsClient.on('rtt.data', (data: unknown) => {
      const payload = data as { uid: string; channel: number; data: string; size: number }
      if (payload.uid !== uidRef.current) return

      // base64 解码
      const binary = atob(payload.data)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i)
      }

      // 分发到匹配的 Tab
      const tabs = tabsRef.current
      for (const tab of tabs) {
        if (tab.mode === 'all') {
          // All Channel tab：追加所有通道数据（可加前缀，但为保持原始数据完整性，前缀在渲染时加）
          appendTabData(tab.id, bytes)
        } else if (tab.channel === payload.channel) {
          // 单通道 tab：只追加匹配通道的数据
          appendTabData(tab.id, bytes)
        }
      }

      // 累计字节统计
      addBytesReceived(bytes.length)
    })

    return () => {
      unsubStarted()
      unsubStopped()
      unsubError()
      unsubData()
    }
  }, [selectedUid, setRunning, logEvent, appendTabData, addBytesReceived])

  // 探针断开时停止 RTT（全局监听，不依赖页面挂载）
  const isConnected = useProbeStore((s) => {
    const uid = s.selectedUid
    return uid ? s.probes.find((p) => p.uid === uid)?.state === 'connected' : false
  })

  useEffect(() => {
    if (!isConnected && useRttStore.getState().running && selectedUid) {
      void rttService.stop(selectedUid).catch(() => {})
      setRunning(false)
      // 注意：断开时不清空 Tab 缓冲，保留已接收数据显示在终端上
    }
  }, [isConnected, selectedUid, setRunning])

  /**
   * 与后端对账 RTT 运行状态。
   *
   * `running` 只由 WS 事件置位，一旦漏掉一条 `rtt.stopped`（WS 重连、渲染进程
   * 重载、事件发送时 UI 尚未订阅），UI 会长期显示"运行中"而后端其实已停止。
   * 页面挂载 / WS 重连 / 探针重连时用 `/probes/{uid}/state` 校正一次。
   */
  const reconcile = useCallback(async (uid: string) => {
    // 启动请求进行中时以启动流程为准，避免扫描结果被对账覆盖
    if (useRttStore.getState().starting) return
    const snap = await rttService.getState(uid)
    if (!snap) {
      // 后端没有该探针的上下文（后端重启/已断开）：不可能存在 RTT 会话，
      // 清掉前端残留的"运行中"，否则会一直显示运行但没有任何数据。
      if (useRttStore.getState().running) {
        useRttStore.getState().setRunning(false)
        logEvent({
          level: 'warning',
          message: '已与后端同步：RTT 会话不存在（后端已重启或探针已断开）',
          timestamp: new Date().toISOString(),
          source: 'rtt',
        })
      }
      return
    }
    const st = useRttStore.getState()
    if (snap.rtt?.running) {
      if (st.running) return
      // 后端在跑但前端不知道：补齐通道信息（不重置 Tab，避免丢掉已收到的数据）
      // getChannels 失败会 reject，这里吞掉并按"状态未知"处理，避免未捕获的 Promise 异常
      const channels = await rttService.getChannels(uid).catch(() => null)
      if (!channels || !channels.success) return
      st.setChannels(channels.up_channels, channels.down_channels)
      st.setSelectedUpChannel(channels.up_channel)
      st.setSelectedDownChannel(channels.down_channel)
      st.setRunning(true)
      logEvent({
        level: 'info',
        message: '已与后端同步：RTT 会话正在运行',
        timestamp: new Date().toISOString(),
        source: 'rtt',
      })
    } else if (st.running) {
      st.setRunning(false)
      logEvent({
        level: 'warning',
        message: '已与后端同步：RTT 会话已停止',
        timestamp: new Date().toISOString(),
        source: 'rtt',
      })
    }
  }, [logEvent])

  // 探针连接/切换时对账（首次挂载也覆盖）
  useEffect(() => {
    if (!isConnected || !selectedUid) return
    void reconcile(selectedUid)
  }, [isConnected, selectedUid, reconcile])

  // WS 建链/重连成功后对账（断线期间可能错过状态事件）
  useEffect(() => {
    return wsClient.on('ws.connected', () => {
      const uid = uidRef.current
      if (uid) void reconcile(uid)
    })
  }, [reconcile])
}
