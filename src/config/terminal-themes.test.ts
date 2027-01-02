import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_TERMINAL_THEME_FAMILY,
  getFamilyIdForTheme,
  getStoredThemeFamilyId,
  getThemeById,
  getThemeForFamily,
  storeThemeFamilyId,
} from './terminal-themes'

function stubStorage(initial: Record<string, string> = {}): Record<string, string> {
  const store = { ...initial }
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => {
      store[key] = value
    },
    removeItem: (key: string) => {
      delete store[key]
    },
    clear: () => {
      for (const key of Object.keys(store)) delete store[key]
    },
  })
  return store
}

describe('terminal themes', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('defaults to the One color family and resolves its light/dark variants', () => {
    stubStorage()
    expect(DEFAULT_TERMINAL_THEME_FAMILY).toBe('one')
    expect(getStoredThemeFamilyId()).toBe('one')
    expect(getThemeForFamily('one', true).id).toBe('one-dark')
    expect(getThemeForFamily('one', false).id).toBe('one-light')
  })

  it('ignores the legacy slate-light default but preserves other legacy picks', () => {
    stubStorage({ 'trae.terminalThemeId': 'slate-light' })
    expect(getStoredThemeFamilyId()).toBe('one')

    stubStorage({ 'trae.terminalThemeId': 'monokai' })
    expect(getStoredThemeFamilyId()).toBe('monokai')

    stubStorage({ 'trae.terminalThemeFamily': 'slate' })
    expect(getStoredThemeFamilyId()).toBe('slate')
  })

  it('stores family selections and falls back to default values for unknown ids', () => {
    const store = stubStorage()
    storeThemeFamilyId('dracula')
    expect(store['trae.terminalThemeFamily']).toBe('dracula')
    expect(getStoredThemeFamilyId()).toBe('dracula')
    expect(getFamilyIdForTheme('one-dark')).toBe('one')
    expect(getFamilyIdForTheme('unknown')).toBe('one')
    expect(getThemeById('unknown').id).toBe('one-light')
  })
})
