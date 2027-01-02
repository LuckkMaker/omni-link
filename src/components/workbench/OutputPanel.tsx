import { GlobalLogArea } from '@/components/GlobalLogConsole'

/** 底部多 tab 面板的“输出”页：全局只读日志的统一入口（数据来自全局 log store） */
export function OutputPanel() {
  return <GlobalLogArea />
}
