/**
 * AI 模型提供商预设：设置界面只需选择提供商并填写 API Key，
 * 接口地址与默认模型由预设自动带出。仅包含 OpenAI-compatible 端点。
 */

export interface AiProviderPreset {
  id: string
  label: string
  baseUrl: string
  defaultModel: string
  /** 未获取 /models 或获取失败时仍可选择的推荐模型 */
  models: readonly string[]
}

export const AI_CUSTOM_PROVIDER_ID = 'custom'
export const AI_CUSTOM_PROVIDER_LABEL = '自定义（OpenAI 兼容）'

export const AI_PROVIDER_PRESETS: readonly AiProviderPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4o'],
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    models: ['openai/gpt-4o-mini'],
  },
  {
    id: 'moonshot',
    label: 'Moonshot (Kimi)',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'moonshot-v1-8k',
    models: ['moonshot-v1-8k', 'moonshot-v1-32k'],
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-plus',
    models: ['glm-4-plus', 'glm-4-flash'],
  },
  {
    id: 'opencode-go',
    label: 'OpenCode Go',
    baseUrl: 'https://opencode.ai/inference/go/openai/v1',
    defaultModel: 'glm-5.3-flash',
    models: [
      'glm-5.3-flash',
      'glm-5.3',
      'kimi-k3',
      'deepseek-v4.1-flash',
      'qwen3.8-max',
      'claude-haiku-5-5',
      'gpt-5.6-luna',
      'minimax-m3',
    ],
  },
]

export function normalizeAiBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '')
}

export function getAiProviderPreset(id: string): AiProviderPreset | null {
  return AI_PROVIDER_PRESETS.find((preset) => preset.id === id) ?? null
}

/** 由已保存的 Base URL 反推提供商；不匹配任何预设时返回自定义。 */
export function matchAiProviderPresetId(baseUrl: string): string {
  const normalized = normalizeAiBaseUrl(baseUrl).toLowerCase()
  const preset = AI_PROVIDER_PRESETS.find(
    (candidate) => candidate.baseUrl.toLowerCase() === normalized
  )
  return preset?.id ?? AI_CUSTOM_PROVIDER_ID
}

/** 模型下拉选项：已获取的真实列表优先，否则用预设推荐列表。 */
export function getAiProviderModelOptions(
  presetId: string,
  fetchedModels: readonly string[]
): string[] {
  if (fetchedModels.length > 0) return [...fetchedModels]
  return [...(getAiProviderPreset(presetId)?.models ?? [])]
}

/**
 * 接口地址变更且已存有旧密钥时，必须先输入新密钥才能保存或获取模型，
 * 防止把旧提供商的密钥发送到新地址。
 */
export function needsNewAiCredential(
  previousBaseUrl: string,
  nextBaseUrl: string,
  hasConfiguredKey: boolean,
  hasNewKeyInput: boolean
): boolean {
  if (!hasConfiguredKey || hasNewKeyInput) return false
  return normalizeAiBaseUrl(previousBaseUrl) !== normalizeAiBaseUrl(nextBaseUrl)
}

/**
 * OpenCode Go 的推理接口要求每个会话带稳定的 x-opencode-session 请求头，
 * 否则请求会被拒绝。兼容新的 /inference/go 路径与旧 /zen/go 别名。
 */
export function isOpenCodeGoBaseUrl(baseUrl: string): boolean {
  try {
    const url = new URL(normalizeAiBaseUrl(baseUrl))
    if (url.hostname.toLowerCase() !== 'opencode.ai') return false
    const path = url.pathname.replace(/\/+$/, '').toLowerCase()
    return path.startsWith('/inference/go/') || path.startsWith('/zen/go/')
  } catch {
    return false
  }
}
