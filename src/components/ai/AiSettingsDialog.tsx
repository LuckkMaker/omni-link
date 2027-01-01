import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAiStore } from '@/stores/ai.store'

const fieldClass = 'h-8 text-xs'
const iconButtonClass = 'h-7 gap-1 px-2 text-xs'

export function AiSettingsDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const storedSettings = useAiStore((s) => s.settings)
  const credential = useAiStore((s) => s.credential)
  const models = useAiStore((s) => s.models)
  const modelsLoading = useAiStore((s) => s.modelsLoading)
  const saveSettings = useAiStore((s) => s.saveSettings)
  const setApiKey = useAiStore((s) => s.setApiKey)
  const clearApiKey = useAiStore((s) => s.clearApiKey)
  const refreshModels = useAiStore((s) => s.refreshModels)

  const [baseUrl, setBaseUrl] = useState(storedSettings.baseUrl)
  const [model, setModel] = useState(storedSettings.model)
  const [apiKeyInput, setApiKeyInput] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    const latest = useAiStore.getState()
    setBaseUrl(latest.settings.baseUrl)
    setModel(latest.settings.model)
    setApiKeyInput('')
    setSaving(false)
    setError(null)
    setNotice(null)
  }, [open])

  const credentialText = credential.configured
    ? credential.storage === 'memory'
      ? '已配置（系统安全存储不可用，仅在本次会话内存中保存）'
      : '已配置（已通过系统安全存储加密保存）'
    : credential.storage === 'unavailable'
      ? '未配置；当前系统安全存储不可用，密钥只能保存在内存中'
      : '未配置'

  const handleFetchModels = async (): Promise<void> => {
    setError(null)
    setNotice(null)
    setSaving(true)
    const settingsError = await saveSettings({ baseUrl: baseUrl.trim(), model: model.trim() })
    if (settingsError) {
      setError(settingsError.message)
      setSaving(false)
      return
    }
    if (apiKeyInput.trim()) {
      const keyError = await setApiKey(apiKeyInput.trim())
      if (keyError) {
        setError(keyError.message)
        setSaving(false)
        return
      }
      setApiKeyInput('')
    }
    const result = await refreshModels()
    setSaving(false)
    if (!result.ok) {
      setError(result.error.message)
      return
    }
    if (result.models.length === 0) {
      setNotice('未获取到模型，请手动填写模型 ID')
      return
    }
    if (!model.trim() && result.models[0]) setModel(result.models[0])
    setNotice(`已获取 ${result.models.length} 个模型`)
  }

  const handleSave = async (): Promise<void> => {
    setError(null)
    setSaving(true)
    const settingsError = await saveSettings({ baseUrl: baseUrl.trim(), model: model.trim() })
    if (settingsError) {
      setError(settingsError.message)
      setSaving(false)
      return
    }
    if (apiKeyInput.trim()) {
      const keyError = await setApiKey(apiKeyInput.trim())
      if (keyError) {
        setError(keyError.message)
        setSaving(false)
        return
      }
      setApiKeyInput('')
    }
    setSaving(false)
    onOpenChange(false)
  }

  const handleClearKey = async (): Promise<void> => {
    setError(null)
    setNotice(null)
    const keyError = await clearApiKey()
    if (keyError) setError(keyError.message)
    else setNotice('已清除 API Key')
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>AI 设置</DialogTitle>
          <DialogDescription>
            API Key 只在主进程保存和使用，不会写入页面状态、会话文件或日志。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="ai-base-url" className="text-xs">
              Base URL
            </Label>
            <Input
              id="ai-base-url"
              className={fieldClass}
              value={baseUrl}
              placeholder="https://api.openai.com/v1"
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => setBaseUrl(event.target.value)}
            />
            <p className="text-[11px] text-muted-foreground">
              填写 OpenAI-compatible API 的基础地址（含 /v1）。
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ai-api-key" className="text-xs">
              API Key
            </Label>
            <div className="flex gap-1.5">
              <Input
                id="ai-api-key"
                type="password"
                className={fieldClass}
                value={apiKeyInput}
                placeholder={credential.configured ? credential.masked ?? '已配置' : '请输入 API Key'}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setApiKeyInput(event.target.value)}
              />
              {credential.configured && (
                <Button
                  type="button"
                  variant="outline"
                  className={iconButtonClass}
                  disabled={saving}
                  onClick={() => void handleClearKey()}
                >
                  清除
                </Button>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground">{credentialText}</p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="ai-model" className="text-xs">
                模型
              </Label>
              <Button
                type="button"
                variant="ghost"
                className={iconButtonClass}
                disabled={saving || modelsLoading}
                onClick={() => void handleFetchModels()}
              >
                {modelsLoading && <Loader2 className="size-3 animate-spin" />}
                {modelsLoading ? '获取中…' : '获取模型'}
              </Button>
            </div>
            {models.length > 0 && (
              <select
                value={models.includes(model) ? model : ''}
                onChange={(event) => setModel(event.target.value)}
                className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus:border-primary"
              >
                <option value="">
                  {model && !models.includes(model) ? `当前：${model}` : '从列表选择模型'}
                </option>
                {models.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            )}
            <Input
              id="ai-model"
              className={fieldClass}
              value={model}
              placeholder="例如 deepseek-chat，或从上方列表选择"
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => setModel(event.target.value)}
            />
          </div>

          {error && <p className="text-xs text-destructive">{error}</p>}
          {notice && <p className="text-xs text-muted-foreground">{notice}</p>}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className={iconButtonClass}
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button
            type="button"
            className={iconButtonClass}
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving && <Loader2 className="size-3 animate-spin" />}
            保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
