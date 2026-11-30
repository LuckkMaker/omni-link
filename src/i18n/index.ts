import { useUiStore, type Language } from '@/stores/ui.store'
import { settingsEn, settingsZh } from './messages/settings'
import { shellEn, shellZh } from './messages/shell'

/**
 * 轻量 i18n：扁平键 + 两个命名空间字典（shell / settings）。
 *
 * - `zh-CN` 是键的基准，`en` 用 `Record<keyof typeof zh, string>` 约束，漏翻会 typecheck 报错。
 * - 组件里用 `const t = useT()`（订阅语言，切换时重渲染）；store / service 等非 React
 *   代码直接调 `t()`（读取当前语言快照）。
 * - 新增页面：在 `messages/` 下加命名空间文件，并在下面合并。
 */
const zhCN = { ...shellZh, ...settingsZh }
const en: Record<keyof typeof zhCN, string> = { ...shellEn, ...settingsEn }

export type MessageKey = keyof typeof zhCN
export type { Language }

const DICTIONARIES: Record<Language, Record<MessageKey, string>> = {
  'zh-CN': zhCN,
  en,
}

/** 当前语言下的文案；支持 `{name}` 占位符 */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const language = useUiStore.getState().language
  let text = DICTIONARIES[language]?.[key] ?? zhCN[key] ?? key
  if (params) {
    for (const [name, value] of Object.entries(params)) {
      text = text.split(`{${name}}`).join(String(value))
    }
  }
  return text
}

/** React 组件用：语言变化时自动重渲染 */
export function useT(): typeof t {
  useUiStore((s) => s.language)
  return t
}
