import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { AI_DEFAULT_BASE_URL, type AiProviderSettings } from '../../src/shared/ai'
import { AiAppError } from './errors'

export interface SettingsStoreLike {
  load(): AiProviderSettings
  save(settings: AiProviderSettings): AiProviderSettings
}

export function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '')
}

export function validateProviderSettings(input: unknown): AiProviderSettings {
  if (!input || typeof input !== 'object') {
    throw new AiAppError('invalid_settings', '设置格式无效')
  }
  const raw = input as Record<string, unknown>
  const baseUrl = typeof raw.baseUrl === 'string' ? normalizeBaseUrl(raw.baseUrl) : ''
  if (!baseUrl) {
    throw new AiAppError('invalid_settings', '请填写 provider 的 Base URL')
  }
  try {
    const parsed = new URL(baseUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new AiAppError('invalid_settings', 'Base URL 只支持 http/https')
    }
  } catch (err) {
    if (err instanceof AiAppError) throw err
    throw new AiAppError('invalid_settings', 'Base URL 格式无效')
  }
  const model = typeof raw.model === 'string' ? raw.model.trim() : ''
  return { baseUrl, model }
}

/** 非密 AI 设置（baseUrl / model）落盘；API key 单独在 CredentialVault 保存 */
export class FileSettingsStore implements SettingsStoreLike {
  constructor(private readonly filePath: string) {}

  load(): AiProviderSettings {
    try {
      if (!existsSync(this.filePath)) return { baseUrl: AI_DEFAULT_BASE_URL, model: '' }
      const parsed: unknown = JSON.parse(readFileSync(this.filePath, 'utf-8'))
      if (!parsed || typeof parsed !== 'object') {
        return { baseUrl: AI_DEFAULT_BASE_URL, model: '' }
      }
      const raw = parsed as Record<string, unknown>
      const baseUrl = typeof raw.baseUrl === 'string' ? normalizeBaseUrl(raw.baseUrl) : ''
      if (!baseUrl) return { baseUrl: AI_DEFAULT_BASE_URL, model: '' }
      try {
        const url = new URL(baseUrl)
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
          return { baseUrl: AI_DEFAULT_BASE_URL, model: '' }
        }
      } catch {
        return { baseUrl: AI_DEFAULT_BASE_URL, model: '' }
      }
      return { baseUrl, model: typeof raw.model === 'string' ? raw.model.trim() : '' }
    } catch {
      return { baseUrl: AI_DEFAULT_BASE_URL, model: '' }
    }
  }

  save(settings: AiProviderSettings): AiProviderSettings {
    const validated = validateProviderSettings(settings)
    mkdirSync(dirname(this.filePath), { recursive: true })
    writeFileSync(this.filePath, JSON.stringify(validated, null, 2), 'utf-8')
    return validated
  }
}
