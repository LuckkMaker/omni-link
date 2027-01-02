import { describe, expect, it } from 'vitest'
import {
  AI_CUSTOM_PROVIDER_ID,
  AI_PROVIDER_PRESETS,
  getAiProviderModelOptions,
  getAiProviderPreset,
  isOpenCodeGoBaseUrl,
  matchAiProviderPresetId,
  needsNewAiCredential,
  normalizeAiBaseUrl,
} from './ai-providers'

describe('AI provider presets', () => {
  it('每个预设都有唯一的 id、https 接口地址和包含在候选里的默认模型', () => {
    const ids = AI_PROVIDER_PRESETS.map((preset) => preset.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const preset of AI_PROVIDER_PRESETS) {
      expect(preset.id).not.toBe(AI_CUSTOM_PROVIDER_ID)
      expect(preset.label.length).toBeGreaterThan(0)
      expect(preset.baseUrl).toMatch(/^https:\/\//)
      expect(preset.models).toContain(preset.defaultModel)
      expect(getAiProviderPreset(preset.id)).toEqual(preset)
    }
  })

  it('按 Base URL 匹配预设，忽略末尾斜杠与大小写', () => {
    expect(matchAiProviderPresetId('https://api.deepseek.com/v1/')).toBe('deepseek')
    expect(matchAiProviderPresetId('  HTTPS://API.OPENAI.COM/v1  ')).toBe('openai')
    expect(matchAiProviderPresetId('https://openrouter.ai/api/v1')).toBe('openrouter')
    expect(matchAiProviderPresetId('https://api.moonshot.cn/v1')).toBe('moonshot')
    expect(matchAiProviderPresetId('https://open.bigmodel.cn/api/paas/v4')).toBe('zhipu')
    expect(matchAiProviderPresetId('https://opencode.ai/inference/go/openai/v1/')).toBe(
      'opencode-go'
    )
  })

  it('未知地址回退到自定义，未知 id 没有预设', () => {
    expect(matchAiProviderPresetId('https://gateway.example.com/v1')).toBe(AI_CUSTOM_PROVIDER_ID)
    expect(matchAiProviderPresetId('')).toBe(AI_CUSTOM_PROVIDER_ID)
    expect(getAiProviderPreset(AI_CUSTOM_PROVIDER_ID)).toBeNull()
    expect(getAiProviderPreset('missing')).toBeNull()
  })

  it('模型选项优先使用已获取列表，否则回退到预设推荐列表', () => {
    expect(getAiProviderModelOptions('deepseek', [])).toEqual([
      'deepseek-chat',
      'deepseek-reasoner',
    ])
    expect(getAiProviderModelOptions('deepseek', ['deepseek-chat', 'deepseek-v4'])).toEqual([
      'deepseek-chat',
      'deepseek-v4',
    ])
    expect(getAiProviderModelOptions(AI_CUSTOM_PROVIDER_ID, [])).toEqual([])
    expect(getAiProviderModelOptions(AI_CUSTOM_PROVIDER_ID, ['my-model'])).toEqual(['my-model'])
  })

  it('规范化 Base URL 时只去掉首尾空白和末尾斜杠', () => {
    expect(normalizeAiBaseUrl(' https://api.example.com/v1/// ')).toBe(
      'https://api.example.com/v1'
    )
  })

  it('接口地址变更时必须重新输入密钥，避免旧密钥发往新地址', () => {
    const previous = 'https://api.openai.com/v1'
    const next = 'https://api.deepseek.com/v1'
    expect(needsNewAiCredential(previous, next, true, false)).toBe(true)
    expect(needsNewAiCredential(previous, next, true, true)).toBe(false)
    expect(needsNewAiCredential(previous, next, false, false)).toBe(false)
    expect(needsNewAiCredential(previous, `${previous}/`, true, false)).toBe(false)
    expect(needsNewAiCredential(previous, previous, true, false)).toBe(false)
  })

  it('只为 OpenCode Go 的推理路径启用会话请求头', () => {
    expect(isOpenCodeGoBaseUrl('https://opencode.ai/inference/go/openai/v1')).toBe(true)
    expect(isOpenCodeGoBaseUrl('https://opencode.ai/inference/go/v1')).toBe(true)
    expect(isOpenCodeGoBaseUrl('https://opencode.ai/zen/go/v1')).toBe(true)
    expect(isOpenCodeGoBaseUrl('https://opencode.ai/inference/openai/v1')).toBe(false)
    expect(isOpenCodeGoBaseUrl('https://api.openai.com/v1')).toBe(false)
    expect(isOpenCodeGoBaseUrl('not a url')).toBe(false)
  })
})
