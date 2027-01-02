import { useState, type ReactNode } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { WorkbenchPage } from '@/components/workbench/WorkbenchPage'
import {
  useUiStore,
  TERMINAL_THEME_FAMILIES,
  type Language,
  type ThemeMode,
} from '@/stores/ui.store'
import type { TerminalThemeFamilyId } from '@/config/terminal-themes'
import { useT, type MessageKey } from '@/i18n'
import { ChipManagement } from './ChipManagement'
import { cn } from '@/lib/utils'

type SettingsTab = 'general' | 'chips'

const THEME_OPTIONS: { value: ThemeMode; labelKey: MessageKey }[] = [
  { value: 'light', labelKey: 'settings.theme.light' },
  { value: 'dark', labelKey: 'settings.theme.dark' },
  { value: 'system', labelKey: 'settings.theme.system' },
]

const LANGUAGE_OPTIONS: { value: Language; labelKey: MessageKey }[] = [
  { value: 'zh-CN', labelKey: 'settings.language.zh' },
  { value: 'en', labelKey: 'settings.language.en' },
]

/** 通用设置的一行：左侧标签、右侧下拉 */
function SettingRow({
  label,
  htmlFor,
  children,
}: {
  label: string
  htmlFor: string
  children: ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-6 px-3 py-2">
      <Label htmlFor={htmlFor} className="text-sm font-medium">
        {label}
      </Label>
      {children}
    </div>
  )
}

export default function SettingsPage() {
  const t = useT()
  const themeMode = useUiStore((s) => s.themeMode)
  const setThemeMode = useUiStore((s) => s.setThemeMode)
  const terminalThemeFamily = useUiStore((s) => s.terminalThemeFamily)
  const setTerminalThemeFamily = useUiStore((s) => s.setTerminalThemeFamily)
  const language = useUiStore((s) => s.language)
  const setLanguage = useUiStore((s) => s.setLanguage)
  const [activeTab, setActiveTab] = useState<SettingsTab>('general')
  // 芯片管理首次打开后保持挂载：切 tab 只是隐藏，不再重新拉设备列表
  // （Pack 导入上千条芯片时，每次重挂载都要重拉一遍，非常慢）
  const [mountedTabs, setMountedTabs] = useState<SettingsTab[]>(['general'])

  const tabs: { key: SettingsTab; label: string }[] = [
    { key: 'general', label: t('settings.tabs.general') },
    { key: 'chips', label: t('settings.tabs.chips') },
  ]

  const switchTab = (key: SettingsTab) => {
    setActiveTab(key)
    setMountedTabs((prev) => (prev.includes(key) ? prev : [...prev, key]))
  }

  return (
    <WorkbenchPage pageId="settings">
    <div className="p-6">
      {/* Tab 切换 */}
      <div className="mb-4 flex gap-1 border-b border-border">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            onClick={() => switchTab(tab.key)}
            className={cn(
              'border-b-2 px-3 py-1.5 text-xs font-medium transition-colors',
              activeTab === tab.key
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-transparent text-muted-foreground hover:bg-muted/40 hover:text-foreground'
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 通用设置 */}
      {activeTab === 'general' && (
        <Card>
          <CardContent className="divide-y divide-border p-0">
            <SettingRow label={t('settings.theme.label')} htmlFor="settings-theme">
              <Select value={themeMode} onValueChange={(v) => setThemeMode(v as ThemeMode)}>
                <SelectTrigger id="settings-theme" className="h-8 w-48 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {THEME_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {t(option.labelKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingRow>

            <SettingRow label={t('settings.terminal.label')} htmlFor="settings-terminal-theme">
              <Select
                value={terminalThemeFamily}
                onValueChange={(v) => setTerminalThemeFamily(v as TerminalThemeFamilyId)}
              >
                <SelectTrigger id="settings-terminal-theme" className="h-8 w-48 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TERMINAL_THEME_FAMILIES.map((family) => (
                    <SelectItem key={family.id} value={family.id}>
                      {family.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingRow>

            <SettingRow label={t('settings.language.label')} htmlFor="settings-language">
              <Select value={language} onValueChange={(v) => setLanguage(v as Language)}>
                <SelectTrigger id="settings-language" className="h-8 w-48 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LANGUAGE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {t(option.labelKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingRow>
          </CardContent>
        </Card>
      )}

      {/* 芯片管理（打开过就一直挂载，切走只隐藏，避免重复加载） */}
      {mountedTabs.includes('chips') && (
        <div className={cn(activeTab !== 'chips' && 'hidden')}>
          <ChipManagement />
        </div>
      )}
    </div>
    </WorkbenchPage>
  )
}
