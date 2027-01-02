import { useEffect, useRef, useCallback, useState } from 'react'
import { Terminal, type TerminalApi } from './components/Terminal'
import { CommandSidebar } from './components/CommandSidebar'
import { ResizeHandle } from '@/components/LogConsole'
import { WorkbenchPage } from '@/components/workbench/WorkbenchPage'
import { useDeviceSelection } from '@/stores/device.store'
import { useProbeStore } from '@/stores/probe.store'
import { useEspStore } from '@/stores/esp.store'
import { useCommanderStore } from '@/stores/commander.store'
import { useUiStore } from '@/stores/ui.store'
import { resetContext } from '@/services/commander.service'
import { stopEspDebugSession } from '@/services/espDebug.service'

const SIDEBAR_MAX_RATIO = 0.25 // 最大尺寸 = 窗口宽度 1/4
const SIDEBAR_DEFAULT_WIDTH = 288 // w-72

function getSidebarMaxWidth(): number {
  return Math.floor((window.innerWidth ?? 1280) * SIDEBAR_MAX_RATIO)
}

export default function CommanderPage({ active = true }: { active?: boolean }) {
  const terminalApiRef = useRef<TerminalApi | null>(null)

  // 侧边栏宽度状态：0 = 完全隐藏；>0 = 展开宽度（上限 = 窗口 1/4）
  const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_DEFAULT_WIDTH)

  // 终端主题：用于让终端容器背景跟随主题即时切换
  const terminalTheme = useUiStore((s) => s.terminalTheme)

  const activeKind = useDeviceSelection((s) => s.activeKind)
  const targetKind = activeKind === 'esp' ? 'esp' : 'arm'
  const isEsp = targetKind === 'esp'

  const selectedProbe = useProbeStore((s) => {
    const uid = s.selectedUid
    return uid ? s.probes.find((p) => p.uid === uid) ?? null : null
  })
  const selectedEspUid = useEspStore((s) => s.selectedUid)
  const espChannels = useEspStore((s) => s.channels)
  const espInfo = useEspStore((s) => s.info)

  const uid = isEsp ? selectedEspUid : selectedProbe?.uid ?? null
  const espChannel = isEsp ? espChannels.find((c) => c.uid === selectedEspUid) ?? null : null
  const espJtag = espChannel?.transports?.find((t) => t.kind === 'usb-jtag')
  // ESP 未识别时不暴露 JTAG 错误，只在确实连接后检查 USB-JTAG 可用性
  const espJtagAvailable = isEsp ? Boolean(espJtag?.available) : true
  const isConnected = isEsp
    ? Boolean(selectedEspUid && espInfo)
    : selectedProbe?.state === 'connected'
  const canExecute = isConnected && espJtagAvailable
  const unavailableReason = !isConnected
    ? 'Error: ESP 调试器尚未连接'
    : `Error: ESP USB-JTAG 不可用：${espJtag?.reason || '当前通道未提供 USB-JTAG 调试传输'}`
  const targetKey = `${targetKind}:${uid ?? ''}`

  const commands = useCommanderStore((s) => s.commands)
  const commandsLoaded = useCommanderStore((s) => s.commandsLoaded)
  const fetchCommands = useCommanderStore((s) => s.fetchCommands)

  // ESP Commander 会话清理：只在显式断开/切换 ESP 通道时清理，切到 ARM 视图不等于断开
  const espDebugUsedRef = useRef<string | null>(null)
  const prevEspRef = useRef({ uid: selectedEspUid, hasInfo: Boolean(espInfo) })
  useEffect(() => {
    const prev = prevEspRef.current
    if (
      prev.hasInfo &&
      prev.uid &&
      (!espInfo || selectedEspUid !== prev.uid) &&
      espDebugUsedRef.current === prev.uid
    ) {
      const oldUid = prev.uid
      espDebugUsedRef.current = null
      void stopEspDebugSession(oldUid).catch(() => {
        // best-effort cleanup; the user-visible disconnect still completes
      })
    }
    prevEspRef.current = { uid: selectedEspUid, hasInfo: Boolean(espInfo) }
  }, [selectedEspUid, espInfo])

  // 切换 ARM/ESP 或通道时清空旧终端与旧命令列表，避免 keep-alive 页面串台
  const prevTargetRef = useRef<string | null>(null)
  useEffect(() => {
    const previous = prevTargetRef.current
    prevTargetRef.current = targetKey
    if (previous === targetKey) return
    useCommanderStore.setState({
      commands: [],
      commandsLoaded: false,
      commandsKey: null,
      error: null,
    })
    terminalApiRef.current?.clear()
    if (previous !== null) {
      terminalApiRef.current?.writeLog?.(
        isEsp
          ? "ESP USB-JTAG Commander (OpenOCD + GDB-backed). Type 'help' for commands."
          : "Type 'help' for commands, Tab to complete, Ctrl+R to search history"
      )
    }
  }, [targetKey, isEsp])

  // 加载当前目标的命令目录（ARM 连接后按探针；ESP 使用 esp 后端静态目录）
  useEffect(() => {
    if (isEsp) {
      void fetchCommands(uid, 'esp')
    } else if (isConnected && uid) {
      void fetchCommands(uid, 'arm')
    } else if (!commandsLoaded) {
      void fetchCommands(null, 'arm')
    }
  }, [isEsp, isConnected, uid, commandsLoaded, fetchCommands])

  // ARM 断开时重置 commandsLoaded（沿用原行为）；ESP 目录不依赖连接态
  useEffect(() => {
    if (!isEsp && !isConnected) {
      useCommanderStore.setState({ commandsLoaded: false })
    }
  }, [isEsp, isConnected])

  /** 侧边栏命令点击处理 */
  const handleSidebarCommand = useCallback((cmd: string) => {
    if (!terminalApiRef.current) return
    if (cmd.endsWith(' ')) {
      terminalApiRef.current.insertText(cmd)
    } else {
      terminalApiRef.current.runCommand(cmd)
    }
    terminalApiRef.current.focus()
  }, [])

  /** 清屏 */
  const handleClear = useCallback(() => {
    terminalApiRef.current?.clear()
  }, [])

  /** 重置命令上下文（仅 ARM） */
  const handleResetContext = useCallback(async () => {
    if (!uid || isEsp) return
    try {
      await resetContext(uid)
      await fetchCommands(uid, 'arm')
      terminalApiRef.current?.runCommand('status')
    } catch {
      // 忽略
    }
  }, [uid, isEsp, fetchCommands])

  /** 命令执行前拦截：list 始终由界面提供；ESP 未连接/无 USB-JTAG 时给出明确错误 */
  const handleBeforeCommand = useCallback(async (cmdUid: string, cmd: string): Promise<boolean> => {
    const first = cmd.trim().split(/\s+/)[0]?.toLowerCase()
    if (first === 'list') {
      terminalApiRef.current?.writeLog?.(
        isEsp
          ? '命令「list」不可用：应用已提供 device 选择'
          : '命令「list」不可用：应用已提供 probe 连接与目标配置'
      )
      return true
    }
    if (isEsp) {
      if (!canExecute) {
        terminalApiRef.current?.writeLog?.(unavailableReason)
        return true
      }
      // help 是本地目录帮助，不需要开启调试会话；之后的清理由 stop/显式断开负责
      if (first !== 'help') {
        espDebugUsedRef.current = cmdUid
      }
    }
    return false
  }, [isEsp, canExecute, unavailableReason])

  /** 拖拽调整侧边栏宽度
   *  右侧边栏：鼠标向左拖（delta<0）应扩大宽度，向右拖（delta>0）应缩小宽度 */
  const handleSidebarResize = useCallback((delta: number) => {
    setSidebarWidth((w) => {
      const next = Math.max(0, Math.min(getSidebarMaxWidth(), w - delta))
      return next
    })
  }, [])

  /** 双击在[完全隐藏(0)]和[最大尺寸(窗口1/4)]之间切换 */
  const handleToggleSidebar = useCallback(() => {
    setSidebarWidth((w) => (w > 0 ? 0 : getSidebarMaxWidth()))
  }, [])

  /** 侧边栏宽度变化后触发 resize，让 xterm.js FitAddon 重新计算尺寸 */
  useEffect(() => {
    const timer = setTimeout(() => {
      window.dispatchEvent(new Event('resize'))
    }, 50)
    return () => clearTimeout(timer)
  }, [sidebarWidth])

  return (
    <WorkbenchPage pageId="commander" active={active}>
    <div className="flex h-full min-h-0">
      {/* 终端区：容器背景跟随当前终端主题 */}
      <div
        className="relative min-w-0 flex-1"
        style={{ backgroundColor: terminalTheme.theme.background }}
      >
        <Terminal
          uid={uid}
          connected={canExecute}
          commands={commands}
          apiRef={terminalApiRef}
          onBeforeCommand={handleBeforeCommand}
          targetKind={targetKind}
          emptyTargetMessage={isEsp ? 'Error: ESP 调试器尚未连接' : undefined}
          cancelUnsupportedMessage={
            isEsp ? 'ESP Commander 不支持中途取消命令；请等待完成或使用 stop' : undefined
          }
          banner={
            isEsp
              ? [
                  'ESP USB-JTAG Commander (OpenOCD + GDB-backed)',
                  "Type 'help' for commands, Tab to complete, Ctrl+R to search history",
                  'Copy: Ctrl+Shift+C or right-click | Paste: Ctrl+Shift+V or right-click',
                ]
              : undefined
          }
        />
      </div>

      {/* 水平拖拽分隔条（双击在[完全隐藏]与[最大尺寸]之间切换） */}
      <ResizeHandle
        direction="horizontal"
        onResize={handleSidebarResize}
        onToggle={handleToggleSidebar}
        expanded={sidebarWidth > 0}
      />

      {/* 侧边命令面板（宽度为 0 时完全隐藏，避免残留 border） */}
      <div
        className={sidebarWidth > 0 ? 'shrink-0 overflow-hidden border-l border-border bg-card' : 'hidden'}
        style={sidebarWidth > 0 ? { width: sidebarWidth } : undefined}
      >
        <CommandSidebar
          onRunCommand={handleSidebarCommand}
          commands={commands}
          connected={canExecute}
          profile={targetKind}
          onClear={handleClear}
          onResetContext={handleResetContext}
        />
      </div>
    </div>
    </WorkbenchPage>
  )
}
