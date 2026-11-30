import { create } from 'zustand'
import {
  DEFAULT_TERMINAL_THEME_FAMILY,
  TERMINAL_THEME_FAMILIES,
  getStoredThemeFamilyId,
  getThemeForFamily,
  storeThemeFamilyId,
  type TerminalTheme,
  type TerminalThemeFamilyId,
} from '@/config/terminal-themes'

export type ThemeMode = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'
export type Language = 'zh-CN' | 'en'

const THEME_STORAGE_KEY = 'trae.ui.themeMode'
const LANGUAGE_STORAGE_KEY = 'trae.ui.language'
const SYSTEM_DARK_QUERY = '(prefers-color-scheme: dark)'

function systemPrefersDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia(SYSTEM_DARK_QUERY).matches
}

function readStoredThemeMode(): ThemeMode {
  try {
    const mode = localStorage.getItem(THEME_STORAGE_KEY)
    if (mode === 'light' || mode === 'dark' || mode === 'system') return mode
  } catch {
    // localStorage 不可用时忽略
  }
  return 'system'
}

function storeThemeMode(mode: ThemeMode): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode)
  } catch {
    // 忽略
  }
}

function readStoredLanguage(): Language {
  try {
    const language = localStorage.getItem(LANGUAGE_STORAGE_KEY)
    if (language === 'zh-CN' || language === 'en') return language
  } catch {
    // localStorage 不可用时忽略
  }
  return 'zh-CN'
}

function storeLanguage(language: Language): void {
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, language)
  } catch {
    // 忽略
  }
}

function applyDocumentLang(language: Language): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = language
  }
}

function resolveThemeMode(mode: ThemeMode): ResolvedTheme {
  if (mode === 'system') return systemPrefersDark() ? 'dark' : 'light'
  return mode
}

function applyThemeClass(resolved: ResolvedTheme): void {
  document.documentElement.classList.toggle('dark', resolved === 'dark')
}

/** 渲染前调用：把持久化的主题同步到 html 上，避免首屏闪烁 */
export function initUiTheme(): void {
  applyThemeClass(resolveThemeMode(readStoredThemeMode()))
}

/** 渲染前调用：把持久化语言同步到 <html lang> */
export function initUiLanguage(): void {
  applyDocumentLang(readStoredLanguage())
}

interface UiState {
  /** 用户选择的主题模式 */
  themeMode: ThemeMode
  /** 实际生效的明暗（system 解析后） */
  resolvedTheme: ResolvedTheme
  /** 终端色系 */
  terminalThemeFamily: TerminalThemeFamilyId
  /** 当前终端主题对象（由色系 + 明暗解析） */
  terminalTheme: TerminalTheme
  /** 界面语言 */
  language: Language
  setThemeMode: (mode: ThemeMode) => void
  setTerminalThemeFamily: (familyId: TerminalThemeFamilyId) => void
  setLanguage: (language: Language) => void
  /** 系统明暗变化时由监听器调用（仅 system 模式生效） */
  syncSystemTheme: (isDark: boolean) => void
}

const initialThemeMode = readStoredThemeMode()
const initialResolvedTheme = resolveThemeMode(initialThemeMode)
const initialTerminalThemeFamily = getStoredThemeFamilyId()
const initialLanguage = readStoredLanguage()

export const useUiStore = create<UiState>((set, get) => ({
  themeMode: initialThemeMode,
  resolvedTheme: initialResolvedTheme,
  terminalThemeFamily: initialTerminalThemeFamily,
  terminalTheme: getThemeForFamily(initialTerminalThemeFamily, initialResolvedTheme === 'dark'),
  language: initialLanguage,
  setThemeMode: (mode: ThemeMode) => {
    storeThemeMode(mode)
    const resolved = resolveThemeMode(mode)
    applyThemeClass(resolved)
    set({
      themeMode: mode,
      resolvedTheme: resolved,
      terminalTheme: getThemeForFamily(get().terminalThemeFamily, resolved === 'dark'),
    })
  },
  setTerminalThemeFamily: (familyId: TerminalThemeFamilyId) => {
    storeThemeFamilyId(familyId)
    set({
      terminalThemeFamily: familyId,
      terminalTheme: getThemeForFamily(familyId, get().resolvedTheme === 'dark'),
    })
  },
  setLanguage: (language: Language) => {
    storeLanguage(language)
    applyDocumentLang(language)
    set({ language })
  },
  syncSystemTheme: (isDark: boolean) => {
    if (get().themeMode !== 'system') return
    const resolved: ResolvedTheme = isDark ? 'dark' : 'light'
    applyThemeClass(resolved)
    set({
      resolvedTheme: resolved,
      terminalTheme: getThemeForFamily(get().terminalThemeFamily, isDark),
    })
  },
}))

/** 获取所有可用色系（供设置页渲染下拉） */
export { TERMINAL_THEME_FAMILIES, DEFAULT_TERMINAL_THEME_FAMILY }
