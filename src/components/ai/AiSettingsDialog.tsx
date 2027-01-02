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
import {
  AI_CUSTOM_PROVIDER_ID,
  AI_CUSTOM_PROVIDER_LABEL,
  AI_PROVIDER_PRESETS,
  getAiProviderModelOptions,
  getAiProviderPreset,
  matchAiProviderPresetId,
  needsNewAiCredential,
  normalizeAiBaseUrl,
} from '@shared/ai-providers'
import { useAiStore } from '@/stores/ai.store'

const fieldClass = 'h-8 text-xs'
const iconButtonClass = 'h-7 gap-1 px-2 text-xs'
const selectClass =
  'h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus:border-primary'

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

  const [providerId, setProviderId] = useState(() =>
    matchAiProviderPresetId(useAiStore.getState().settings.baseUrl)
  )
  const [baseUrl, setBaseUrl] = useState(storedSettings.baseUrl)
  const [model, setModel] = useState(storedSettings.model)
  const [apiKeyInput, setApiKeyInput] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    const latest = useAiStore.getState()
    const nextProviderId = matchAiProviderPresetId(latest.settings.baseUrl)
    const nextPreset = getAiProviderPreset(nextProviderId)
    setProviderId(nextProviderId)
    setBaseUrl(nextPreset ? nextPreset.baseUrl : latest.settings.baseUrl)
    setModel(latest.settings.model || (nextPreset?.defaultModel ?? ''))
    setApiKeyInput('')
    setSaving(false)
    setError(null)
    setNotice(null)
  }, [open])

  const preset = getAiProviderPreset(providerId)
  const nextBaseUrl = preset ? preset.baseUrl : baseUrl.trim()
  const baseUrlChanged =
    normalizeAiBaseUrl(nextBaseUrl) !== normalizeAiBaseUrl(storedSettings.baseUrl)
  const usingFetchedModels =
    nextBaseUrl.length > 0 &&
    normalizeAiBaseUrl(nextBaseUrl) === normalizeAiBaseUrl(storedSettings.baseUrl) &&
    models.length > 0
  const modelOptions = usingFetchedModels
    ? models
    : getAiProviderModelOptions(providerId, [])
  const needsNewKey = needsNewAiCredential(
    storedSettings.baseUrl,
    nextBaseUrl,
    credential.configured,
    apiKeyInput.trim().length > 0
  )

  const credentialText = needsNewKey
    ? '接口地址已变更：请输入该接口的 API Key，保存后会替换原密钥（不会把旧密钥发送到新地址）'
    : credential.configured
      ? credential.storage === 'memory'
        ? '已配置（系统安全存储不可用，仅在本次会话内存中保存）'
        : '已配置（已通过系统安全存储加密保存）'
      : credential.storage === 'unavailable'
        ? '未配置；当前系统安全存储不可用，密钥只能保存在内存中'
        : '未配置'

  const handleProviderChange = (nextId: string): void => {
    setProviderId(nextId)
    setError(null)
    setNotice(null)
    setApiKeyInput('')
    const nextPreset = getAiProviderPreset(nextId)
    if (nextPreset) {
      setBaseUrl(nextPreset.baseUrl)
      setModel(nextPreset.defaultModel)
    } else if (!baseUrl.trim()) {
      setBaseUrl(storedSettings.baseUrl)
    }
  }

  const handleFetchModels = async (): Promise<void> => {
    setError(null)
    setNotice(null)
    if (needsNewKey) {
      setError('接口地址已变更，请先输入该接口的 API Key 再获取模型')
      return
    }
    if (!nextBaseUrl) {
      setError('请填写 Base URL')
      return
    }
    const resolvedModel = model.trim() || preset?.defaultModel || ''
    setSaving(true)
    const settingsError = await saveSettings({ baseUrl: nextBaseUrl, model: resolvedModel })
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
      setNotice(
        resolvedModel
          ? '未获取到模型列表，可继续使用当前模型'
          : '未获取到模型，请手动填写模型 ID'
      )
      return
    }
    if (!resolvedModel && result.models[0]) setModel(result.models[0])
    setNotice(`已获取 ${result.models.length} 个模型`)
  }

  const handleSave = async (): Promise<void> => {
    setError(null)
    if (!nextBaseUrl) {
      setError('请填写 Base URL')
      return
    }
    const resolvedModel = model.trim() || preset?.defaultModel || ''
    if (!resolvedModel) {
      setError('请选择或填写模型')
      return
    }
    if (needsNewKey) {
      setError('接口地址已变更，请输入该接口的 API Key 后再保存')
      return
    }
    setSaving(true)
    const settingsError = await saveSettings({ baseUrl: nextBaseUrl, model: resolvedModel })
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
            <Label htmlFor="ai-provider" className="text-xs">
              模型提供商
            </Label>
            <select
              id="ai-provider"
              className={selectClass}
              value={providerId}
              onChange={(event) => handleProviderChange(event.target.value)}
            >
              {AI_PROVIDER_PRESETS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
              <option value={AI_CUSTOM_PROVIDER_ID}>{AI_CUSTOM_PROVIDER_LABEL}</option>
            </select>
            {preset ? (
              <p className="text-[11px] text-muted-foreground">接口地址：{preset.baseUrl}</p>
            ) : null}
          </div>

          {preset ? null : (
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
          )}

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
                placeholder={
                  baseUrlChanged && credential.configured
                    ? '请输入新接口的 API Key'
                    : credential.configured
                      ? credential.masked ?? '已配置'
                      : '请输入 API Key'
                }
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
            {modelOptions.length > 0 && (
              <select
                id="ai-model"
                className={selectClass}
                value={model}
                onChange={(event) => {
                  setModel(event.target.value)
                  setError(null)
                  setNotice(null)
                }}
              >
                {!modelOptions.includes(model) && (
                  <option value={model}>{model || '选择模型'}</option>
                )}
                {modelOptions.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            )}
            {(!preset || modelOptions.length === 0) && (
              <Input
                id={modelOptions.length > 0 ? undefined : 'ai-model'}
                className={fieldClass}
                value={model}
                placeholder="例如 deepseek-chat，或从上方列表选择"
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => setModel(event.target.value)}
              />
            )}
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
