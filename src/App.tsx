import { Component, useEffect, type ReactNode } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import MainLayout from './layouts/MainLayout'
import FlashPage from './pages/flash'
import RttPage from './pages/rtt'
import MonitorPage from './pages/monitor'
import SettingsPage from './pages/settings'
import OmniToolLayout from './pages/omni-tool/layout'
import OmniToolIndexPage from './pages/omni-tool'
import BootPage from './pages/omni-tool/boot'
import FlasherPage from './pages/omni-tool/flasher'
import ToolsLayout from './pages/tools'
import FaultAnalyzer from './pages/tools/fault-analyzer'
import MapAnalyzer from './pages/tools/map-analyzer'
import NumberConverter from './pages/tools/number-converter'
import FileChecksum from './pages/tools/file-checksum'
import { GlobalConfirmDialog } from './components/GlobalConfirmDialog'
import { ENABLE_OMNI_TOOL } from './lib/features'

/** 临时错误边界：捕获渲染错误并显示，避免白屏无法诊断（定位后移除） */
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error, info: unknown) {
    console.error('[ErrorBoundary]', error, info)
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 24, fontFamily: 'monospace', fontSize: 12, whiteSpace: 'pre-wrap' }}>
          <h2 style={{ color: '#c0392b' }}>渲染错误</h2>
          <pre>{this.state.error.stack ?? String(this.state.error)}</pre>
        </div>
      )
    }
    return this.props.children
  }
}

/** 主界面首帧绘制后通知主进程关闭启动窗口，避免露出空白应用页 */
function AppReadySignal() {
  useEffect(() => {
    let first = 0
    let second = 0
    let timer = 0
    let cancelled = false
    first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        // 留出一帧给初始路由重定向（/ → /zone）与首屏内容落位
        timer = window.setTimeout(() => {
          if (!cancelled) window.electron?.notifyAppReady?.()
        }, 120)
      })
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
      window.clearTimeout(timer)
    }
  }, [])
  return null
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppReadySignal />
      <GlobalConfirmDialog />
      <Routes>
        <Route element={<MainLayout />}>
          <Route path="/" element={<Navigate to="/zone" replace />} />
          <Route path="/flash" element={<FlashPage />} />
          {/* Commander 页面由 MainLayout 通过 keep-alive 常驻渲染。
              此占位路由让父布局能匹配 /commander 路径（element 为 null，Outlet 渲染空），
              实际内容由 MainLayout 内的 CommanderPage 承载。 */}
          <Route path="/commander" element={null} />
          <Route path="/rtt" element={<RttPage />} />
          <Route path="/monitor" element={<MonitorPage />} />
          {/* OMNI Tool：仅开发环境保留（生产构建隐藏入口，见 lib/features.ts）。
              布局页承载两个子功能（Boot 自身升级 / Flasher 在线烧录）。 */}
          {ENABLE_OMNI_TOOL ? (
            <Route path="/omni-tool" element={<OmniToolLayout />}>
              <Route index element={<OmniToolIndexPage />} />
              <Route path="boot" element={<BootPage />} />
              <Route path="flasher" element={<FlasherPage />} />
            </Route>
          ) : (
            /* 直接访问旧路径时回到 Zone，避免白屏 */
            <Route path="/omni-tool/*" element={<Navigate to="/zone" replace />} />
          )}
          {/* Zone 页面由 MainLayout 通过 keep-alive 常驻渲染（切换页面不丢失内容与 UI 状态）。
              此占位路由让父布局能匹配 /zone 路径（element 为 null，Outlet 渲染空），
              实际内容由 MainLayout 内的 ZonePage 承载。 */}
          <Route path="/zone" element={null} />
          <Route path="/tools" element={<ToolsLayout />}>
            <Route index element={<Navigate to="/tools/fault" replace />} />
            <Route path="fault" element={<FaultAnalyzer />} />
            <Route path="map" element={<MapAnalyzer />} />
            <Route path="number" element={<NumberConverter />} />
            <Route path="checksum" element={<FileChecksum />} />
          </Route>
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
      </Routes>
    </ErrorBoundary>
  )
}
