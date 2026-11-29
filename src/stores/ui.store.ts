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

const THEME_STORAGE_KEY = 'trae.ui.themeMode'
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

interface UiState {
  /** 用户选择的主题模式 */
  themeMode: ThemeMode
  /** 实际生效的明暗（system 解析后） */
  resolvedTheme: ResolvedTheme
  /** 终端色系 */
  terminalThemeFamily: TerminalThemeFamilyId
  /** 当前终端主题对象（由色系 + 明暗解析） */
  terminalTheme: TerminalTheme
  setThemeMode: (mode: ThemeMode) => void
  setTerminalThemeFamily: (familyId: TerminalThemeFamilyId) => void
  /** 系统明暗变化时由监听器调用（仅 system 模式生效） */
  syncSystemTheme: (isDark: boolean) => void
}

const initialThemeMode = readStoredThemeMode()
const initialResolvedTheme = resolveThemeMode(initialThemeMode)
const initialTerminalThemeFamily = getStoredThemeFamilyId()

export const useUiStore = create<UiState>((set, get) => ({
  themeMode: initialThemeMode,
  resolvedTheme: initialResolvedTheme,
  terminalThemeFamily: initialTerminalThemeFamily,
  terminalTheme: getThemeForFamily(initialTerminalThemeFamily, initialResolvedTheme === 'dark'),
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
