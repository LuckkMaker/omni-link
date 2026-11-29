import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { useState } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import {
  useUiStore,
  TERMINAL_THEME_FAMILIES,
  type ThemeMode,
} from '@/stores/ui.store'
import type { TerminalThemeFamilyId } from '@/config/terminal-themes'
import { ChipManagement } from './ChipManagement'
import { cn } from '@/lib/utils'

type SettingsTab = 'appearance' | 'chips' | 'terminal'

const THEME_OPTIONS: { value: ThemeMode; label: string; desc: string; icon: typeof Sun }[] = [
  { value: 'light', label: '浅色', desc: '纸面分层', icon: Sun },
  { value: 'dark', label: '深色', desc: '中性分层', icon: Moon },
  { value: 'system', label: '跟随系统', desc: '随 Windows 明暗切换', icon: Monitor },
]

export default function SettingsPage() {
  const themeMode = useUiStore((s) => s.themeMode)
  const resolvedTheme = useUiStore((s) => s.resolvedTheme)
  const setThemeMode = useUiStore((s) => s.setThemeMode)
  const terminalThemeFamily = useUiStore((s) => s.terminalThemeFamily)
  const setTerminalThemeFamily = useUiStore((s) => s.setTerminalThemeFamily)
  const terminalTheme = useUiStore((s) => s.terminalTheme)
  const [activeTab, setActiveTab] = useState<SettingsTab>('appearance')

  const tabs: { key: SettingsTab; label: string }[] = [
    { key: 'appearance', label: '外观' },
    { key: 'chips', label: '芯片管理' },
    { key: 'terminal', label: '终端' },
  ]

  return (
    <div className="p-6">
      {/* Tab 切换 */}
      <div className="mb-4 flex gap-1 border-b border-border">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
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

      {/* 外观设置 */}
      {activeTab === 'appearance' && (
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-sm font-semibold">界面主题</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 p-4 pt-0">
            <div className="grid grid-cols-3 gap-2">
              {THEME_OPTIONS.map(({ value, label, desc, icon: Icon }) => {
                const active = themeMode === value
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setThemeMode(value)}
                    className={cn(
                      'flex flex-col items-start gap-1 rounded-md border p-3 text-left transition-colors',
                      active
                        ? 'border-primary bg-primary/5 text-primary'
                        : 'border-border text-foreground hover:bg-muted/40'
                    )}
                  >
                    <Icon className="size-4" />
                    <span className="text-sm font-medium">{label}</span>
                    <span
                      className={cn(
                        'text-xs',
                        active ? 'text-primary/80' : 'text-muted-foreground'
                      )}
                    >
                      {desc}
                    </span>
                  </button>
                )
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              当前实际：{resolvedTheme === 'dark' ? '深色' : '浅色'}
              {themeMode === 'system' ? '（跟随系统）' : ''}。仅影响应用界面，终端配色会按明暗自动匹配。
            </p>
          </CardContent>
        </Card>
      )}

      {/* 终端设置 */}
      {activeTab === 'terminal' && (
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-sm font-semibold">终端</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 p-4 pt-0">
            <div className="space-y-2">
              <Label className="text-sm font-medium">终端配色色系</Label>
              <Select
                value={terminalThemeFamily}
                onValueChange={(v) => setTerminalThemeFamily(v as TerminalThemeFamilyId)}
              >
                <SelectTrigger className="w-64">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TERMINAL_THEME_FAMILIES.map((f) => (
                    <SelectItem key={f.id} value={f.id}>
                      {f.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="flex items-center gap-3 pt-2">
                <span className="text-xs text-muted-foreground">预览：</span>
                <div
                  className="flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 font-mono text-xs"
                  style={{
                    backgroundColor: terminalTheme.theme.background,
                    color: terminalTheme.theme.foreground,
                  }}
                >
                  <span style={{ color: terminalTheme.theme.cyan }}>root@omni</span>
                  <span>:</span>
                  <span style={{ color: terminalTheme.theme.blue }}>~</span>
                  <span style={{ color: terminalTheme.theme.green }}>$</span>
                  <span>ls -la</span>
                </div>
              </div>
              <p className="text-xs text-muted-foreground pt-1">
                色系会随界面明暗自动切换到对应版本；Dracula、Monokai、Campbell 仅提供深色，浅色界面下回退为 Slate Light。
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 芯片管理 */}
      {activeTab === 'chips' && <ChipManagement />}
    </div>
  )
}
