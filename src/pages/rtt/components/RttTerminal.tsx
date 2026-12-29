import { useEffect, useRef, useImperativeHandle, forwardRef, useCallback } from 'react'
import { Terminal as XTerm } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import '@xterm/xterm/css/xterm.css'
import { wsClient } from '@/services/ws'
import { useRttStore } from '@/stores/rtt.store'
import { useUiStore } from '@/stores/ui.store'
import { useNotificationStore } from '@/stores/notification.store'
import { rttService } from '@/services/rtt.service'
import { writeClipboard } from '@/lib/clipboard'
import { formatTimestamp } from '@/utils/timestamp'

/** 终端对外暴露的 API */
export interface RttTerminalApi {
  /** 清屏 */
  clear: () => void
  /** 获取当前 Tab 所有接收到的原始数据（用于保存到文件） */
  getData: () => Uint8Array
  /** 清空当前 Tab 的数据缓冲 */
  clearData: () => void
  /** 聚焦终端 */
  focus: () => void
  /** 字体缩放 */
  zoom: (delta: number) => void
  /** 复制选中内容；无选中时全选后复制，返回是否成功 */
  copy: () => Promise<boolean>
}

interface RttTerminalProps {
  /** 当前探针 UID */
  uid: string | null
  /** 是否正在运行 */
  running: boolean
  /** Tab ID（用于从 store 读取对应 Tab 的数据） */
  tabId: string
  /** 输入模式：bar=InputBar 发送，terminal=终端直接输入（支持 Tab/方向键/Ctrl 组合键等） */
  inputMode: 'bar' | 'terminal'
  /** 本地回显开关（仅 terminal 输入模式生效；下位机不回显时开启） */
  localEcho: boolean
}

const COLOR = {
  green: '\x1b[32m',
  cyan: '\x1b[36m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  dim: '\x1b[2m',
  reset: '\x1b[0m',
  bold: '\x1b[1m',
}

/** 将字节数组格式化为 hex dump 文本 */
function formatHexDump(data: Uint8Array, offset = 0): string {
  let result = ''
  let pos = offset
  while (pos < data.length) {
    const chunk = data.slice(pos, pos + 16)
    const hexPart = Array.from(chunk)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join(' ')
    const asciiPart = Array.from(chunk)
      .map((b) => (b >= 32 && b < 127) ? String.fromCharCode(b) : '.')
      .join('')
    const addr = (pos).toString(16).padStart(8, '0')
    result += `${COLOR.dim}${addr}${COLOR.reset}  ${hexPart.padEnd(47)}  ${asciiPart}\r\n`
    pos += 16
  }
  return result
}

/**
 * 写入接收文本；开启时间戳时在每行行首追加 `[HH:mm:ss.SSS] `。
 * 通过 lineStartRef 跨数据块记录是否处于行首，保证被拆分的半行只打一次时间戳。
 */
function writeReceivedText(
  term: XTerm,
  text: string,
  withTimestamp: boolean,
  lineStartRef: React.MutableRefObject<boolean>,
): void {
  if (!withTimestamp) {
    term.write(text)
    if (text) lineStartRef.current = /[\r\n]$/.test(text)
    return
  }
  const segs = text.split('\n')
  let out = ''
  for (let i = 0; i < segs.length; i++) {
    let seg = segs[i]
    const isLast = i === segs.length - 1
    if (!isLast) {
      // 完整行：去掉 CRLF 的 \r，统一补 \n
      if (seg.endsWith('\r')) seg = seg.slice(0, -1)
      if (lineStartRef.current && seg) out += `${COLOR.dim}[${formatTimestamp()}]${COLOR.reset} `
      out += `${seg}\n`
      lineStartRef.current = true
    } else if (seg) {
      if (lineStartRef.current) out += `${COLOR.dim}[${formatTimestamp()}]${COLOR.reset} `
      out += seg
      // 仅以 \r 结尾（旧 Mac 换行）时视作已完成一行
      lineStartRef.current = seg.endsWith('\r')
    }
  }
  if (out) term.write(out)
}

export const RttTerminal = forwardRef<RttTerminalApi, RttTerminalProps>(
  function RttTerminal({ uid, running, tabId, inputMode, localEcho }, ref) {
    const containerRef = useRef<HTMLDivElement>(null)
    const termRef = useRef<XTerm | null>(null)
    const fitRef = useRef<FitAddon | null>(null)
    const fontSize = useRef(13)

    // 已写入终端的数据缓冲长度（用于增量写入）
    const writtenBufferCountRef = useRef(0)
    const writtenBytesRef = useRef(0)

    // 同步 store 状态
    const displayMode = useRttStore((s) => s.displayMode)
    const displayModeRef = useRef(displayMode)
    displayModeRef.current = displayMode

    // 接收时间戳开关（ref 供增量写入闭包读取）
    const receiveTimestamp = useRttStore((s) => s.receiveTimestamp)
    const receiveTimestampRef = useRef(receiveTimestamp)
    receiveTimestampRef.current = receiveTimestamp
    /** 接收文本是否处于行首（跨数据块保持） */
    const lineStartRef = useRef(true)

    // 当前 Tab 的数据缓冲（订阅更新）
    const tabDataBuffer = useRttStore((s) => {
      const tab = s.tabs.find((t) => t.id === tabId)
      return tab ? tab.dataBuffer : []
    })
    const uidRef = useRef<string | null>(uid)
    uidRef.current = uid

    // 输入模式与本地回显同步到 ref（供 onData 闭包访问最新值）
    const inputModeRef = useRef(inputMode)
    inputModeRef.current = inputMode
    const localEchoRef = useRef(localEcho)
    localEchoRef.current = localEcho
    const runningRef = useRef(running)
    runningRef.current = running

    // 发送通道：单通道 Tab 用 tab.channel，All Channel Tab 用 selectedDownChannel
    const selectedDownChannel = useRttStore((s) => s.selectedDownChannel)
    const activeTab = useRttStore((s) => s.tabs.find((t) => t.id === tabId))
    const sendChannelRef = useRef<number>(
      activeTab?.mode === 'single' && activeTab.channel !== undefined
        ? activeTab.channel
        : selectedDownChannel
    )
    sendChannelRef.current = activeTab?.mode === 'single' && activeTab.channel !== undefined
      ? activeTab.channel
      : selectedDownChannel

    // 复制文本到剪贴板并给出成功/失败提示
    const notifyCopy = useCallback(async (text: string): Promise<boolean> => {
      if (!text) return false
      const ok = await writeClipboard(text)
      useNotificationStore.getState().push({
        source: 'rtt',
        type: ok ? 'success' : 'error',
        title: ok ? '已复制' : '复制失败',
        message: ok ? `已复制 ${text.length} 字符到剪贴板` : '无法访问系统剪贴板',
        autoClose: true,
        autoCloseDelay: ok ? 1500 : 3000,
      })
      return ok
    }, [])

    // 复制当前选中；无选中时全选后复制，随后清除选区
    const copyTermSelection = useCallback(async (): Promise<boolean> => {
      const term = termRef.current
      if (!term) return false
      let text = term.getSelection()
      if (!text) {
        term.selectAll()
        text = term.getSelection()
        term.clearSelection()
      }
      return notifyCopy(text)
    }, [notifyCopy])

    // 暴露 API
    useImperativeHandle(ref, () => ({
      clear: () => {
        termRef.current?.clear()
      },
      getData: () => useRttStore.getState().getTabData(tabId),
      clearData: () => {
        useRttStore.getState().clearTabData(tabId)
        writtenBufferCountRef.current = 0
        writtenBytesRef.current = 0
        lineStartRef.current = true
        termRef.current?.clear()
      },
      focus: () => termRef.current?.focus(),
      zoom: (delta: number) => {
        const term = termRef.current
        const fit = fitRef.current
        if (!term || !fit) return
        fontSize.current = Math.max(8, Math.min(24, fontSize.current + delta))
        term.options.fontSize = fontSize.current
        requestAnimationFrame(() => {
          try { fit.fit() } catch { /* ignore */ }
        })
      },
      copy: () => copyTermSelection(),
    }), [tabId])

    // 初始化终端
    useEffect(() => {
      if (!containerRef.current) return

      const term = new XTerm({
        cursorBlink: inputModeRef.current === 'terminal',
        fontSize: fontSize.current,
        fontFamily: '"Cascadia Code", "Fira Code", "Consolas", monospace',
        convertEol: true,
        scrollback: 10000,
        // 右键单击选中单词，便于快速复制
        rightClickSelectsWord: true,
        // terminal 模式启用输入，bar 模式禁用（由 InputBar 处理）
        disableStdin: inputModeRef.current !== 'terminal',
        allowProposedApi: true,
        theme: useUiStore.getState().terminalTheme.theme,
      })

      const fit = new FitAddon()
      term.loadAddon(fit)
      term.loadAddon(new WebLinksAddon())
      term.open(containerRef.current)

      termRef.current = term
      fitRef.current = fit

      // 欢迎信息（仅在未运行时显示；已运行时跳过，避免残留）
      if (!runningRef.current) {
        term.write(`${COLOR.dim}等待 RTT 会话启动...${COLOR.reset}\r\n`)
      }

      // 复制支持 + Ctrl+A 全选
      // 影响评估：
      // - 终端模式：Ctrl+A 原是 readline "行首" 快捷键，但 RTT shell 场景极少用，
      //   全选更实用；若下位机 shell 需要 Ctrl+A，可在 InputBar 模式输入 \x01 发送。
      // - 输入栏模式：无影响（焦点在 InputBar 时 Ctrl+A 选中文本框内容）。
      term.attachCustomKeyEventHandler((event: KeyboardEvent) => {
        // Ctrl+Shift+C 复制选中（跨平台标准）
        if (event.ctrlKey && event.shiftKey && !event.altKey && event.code === 'KeyC') {
          const selection = term.getSelection()
          if (selection) {
            notifyCopy(selection)
            event.preventDefault()
            return false
          }
        }
        // Ctrl+C：有选区时复制（终端惯例），否则透传下位机（SIGINT）
        if (event.ctrlKey && !event.shiftKey && !event.altKey && event.code === 'KeyC') {
          if (term.hasSelection()) {
            notifyCopy(term.getSelection())
            event.preventDefault()
            return false
          }
        }
        // Ctrl+A 全选（仅在终端有焦点时生效）
        if (event.ctrlKey && !event.shiftKey && !event.altKey && event.code === 'KeyA') {
          term.selectAll()
          event.preventDefault()
          return false
        }
        return true
      })

      // 右键复制：右键单击已选中文字时将其复制（PuTTY 风格），并阻止默认菜单
      const onContextMenu = (e: MouseEvent) => {
        e.preventDefault()
        if (term.hasSelection()) {
          notifyCopy(term.getSelection())
        }
      }
      containerRef.current.addEventListener('contextmenu', onContextMenu)

      // 终端输入处理（仅 terminal 输入模式生效）
      // onData 收到的 data 是原始输入序列：可见字符、Tab(\t)、Enter(\r)、
      // 方向键转义序列(\x1b[A 等)、Ctrl 组合键(\x03 等) 等。
      // UTF-8 编码后发送到下位机 down channel，下位机 shell 可识别。
      const onDataDisposable = term.onData((data: string) => {
        // bar 模式不处理（由 InputBar 发送）
        if (inputModeRef.current !== 'terminal') return
        // 未启动会话不处理
        if (!runningRef.current) return
        const uid = uidRef.current
        if (!uid) return

        // 本地回显：把输入写回终端（下位机不回显时使用；hex 显示模式强制关闭避免破坏 dump）
        if (localEchoRef.current && displayModeRef.current !== 'hex') {
          term.write(data)
        }

        // 发送原始字节到 down channel
        const bytes = new TextEncoder().encode(data)
        // 不 await：onData 同步触发，发送异步进行
        rttService.send(uid, bytes, sendChannelRef.current)
          .then((result) => {
            if (result.success) {
              useRttStore.getState().addBytesSent(result.bytes_written)
            }
          })
          .catch(() => { /* 忽略发送错误，避免阻塞后续输入 */ })
      })

      // 响应式调整
      const fitNow = () => { try { fit.fit() } catch { /* ignore */ } }
      requestAnimationFrame(() => { fitNow(); setTimeout(fitNow, 100) })

      const ro = new ResizeObserver(fitNow)
      ro.observe(containerRef.current)
      window.addEventListener('resize', fitNow)

      return () => {
        ro.disconnect()
        window.removeEventListener('resize', fitNow)
        containerRef.current?.removeEventListener('contextmenu', onContextMenu)
        onDataDisposable.dispose()
        term.dispose()
        termRef.current = null
        fitRef.current = null
      }
    }, [])

    // 响应终端主题切换
    const terminalTheme = useUiStore((s) => s.terminalTheme)
    useEffect(() => {
      if (termRef.current) {
        termRef.current.options.theme = terminalTheme.theme
      }
    }, [terminalTheme])

    // 响应输入模式切换：动态更新 disableStdin/cursorBlink 并 focus
    // bar → terminal：启用输入、光标闪烁、聚焦终端
    // terminal → bar：禁用输入、光标不闪烁
    useEffect(() => {
      const term = termRef.current
      if (!term) return
      const isTerminal = inputMode === 'terminal'
      term.options.disableStdin = !isTerminal
      term.options.cursorBlink = isTerminal
      if (isTerminal) {
        // 切到终端模式后聚焦，便于直接输入
        try { term.focus() } catch { /* ignore */ }
      }
    }, [inputMode])

    // 运行状态变化：启动时清除欢迎文字（通知已由 ConfigPanel 发出）
    const isFirstMount = useRef(true)
    useEffect(() => {
      if (isFirstMount.current) {
        isFirstMount.current = false
        return
      }
      if (running) {
        // 清除"等待启动 RTT 会话"等欢迎文字，让接收数据干净显示
        termRef.current?.clear()
      }
    }, [running])

    // 增量写入：当 tabDataBuffer 增加新数据时，写入终端
    useEffect(() => {
      const term = termRef.current
      if (!term) return

      // 数据缓冲被清空（停止/重新启动会话会整表重建为空缓冲）时，
      // 增量写入游标也必须复位，否则旧会话的游标会静默跳过新会话前 N 个数据块。
      if (tabDataBuffer.length === 0 && writtenBufferCountRef.current > 0) {
        writtenBufferCountRef.current = 0
        writtenBytesRef.current = 0
      }

      // 从上次写入位置开始，写入新增的缓冲块
      while (writtenBufferCountRef.current < tabDataBuffer.length) {
        const buf = tabDataBuffer[writtenBufferCountRef.current]
        if (displayModeRef.current === 'hex') {
          term.write(formatHexDump(buf, writtenBytesRef.current))
        } else {
          const text = new TextDecoder('utf-8', { fatal: false }).decode(buf)
          writeReceivedText(term, text, receiveTimestampRef.current, lineStartRef)
        }
        writtenBytesRef.current += buf.length
        writtenBufferCountRef.current++
      }
    }, [tabDataBuffer])

    // rtt.error 错误提示（全局错误仍显示）
    useEffect(() => {
      const unsubError = wsClient.on('rtt.error', (data: unknown) => {
        const payload = data as { uid: string; error: string }
        if (payload.uid !== uidRef.current) return
        const term = termRef.current
        if (!term) return
        term.write(`\r\n${COLOR.red}[RTT 错误] ${payload.error}${COLOR.reset}\r\n`)
      })
      return unsubError
    }, [])

    // 显示模式切换：通过全局通知提示
    const prevMode = useRef(displayMode)
    useEffect(() => {
      if (prevMode.current !== displayMode) {
        prevMode.current = displayMode
        useNotificationStore.getState().push({
          source: 'rtt',
          type: 'info',
          title: '显示模式已切换',
          message: displayMode === 'text' ? '文本' : '十六进制',
        })
      }
    }, [displayMode])

    // Tab 切换或清空时重置写入位置
    useEffect(() => {
      writtenBufferCountRef.current = 0
      writtenBytesRef.current = 0
      lineStartRef.current = true
      termRef.current?.clear()
    }, [tabId])

    return <div ref={containerRef} className="h-full w-full overflow-hidden" />
  }
)
