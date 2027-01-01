import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AI_DEFAULT_BASE_URL } from '../../src/shared/ai'
import { CredentialVault, type SafeStorageAdapter } from './credential-vault'
import { AiAppError } from './errors'
import { SessionStore } from './session-store'
import { FileSettingsStore } from './settings-store'

let tempDir: string

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'omni-link-ai-'))
})

afterEach(() => {
  rmSync(tempDir, { recursive: true, force: true })
})

class FakeSafeStorage implements SafeStorageAdapter {
  available = true
  async encryptStringAsync(plainText: string): Promise<Buffer> {
    return Buffer.from(`enc:${plainText}`, 'utf-8')
  }
  async decryptStringAsync(encrypted: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }> {
    const text = encrypted.toString('utf-8')
    if (!text.startsWith('enc:')) throw new Error('bad ciphertext')
    return { result: text.slice(4), shouldReEncrypt: false }
  }
  async isAsyncEncryptionAvailable(): Promise<boolean> {
    return this.available
  }
}

describe('FileSettingsStore', () => {
  it('loads defaults and persists normalized non-secret settings', () => {
    const store = new FileSettingsStore(join(tempDir, 'settings.json'))
    expect(store.load()).toEqual({ baseUrl: AI_DEFAULT_BASE_URL, model: '' })

    expect(store.save({ baseUrl: ' https://api.example.com/v1/ ', model: ' my-model ' })).toEqual({
      baseUrl: 'https://api.example.com/v1',
      model: 'my-model',
    })
    expect(store.load()).toEqual({ baseUrl: 'https://api.example.com/v1', model: 'my-model' })
    expect(readFileSync(join(tempDir, 'settings.json'), 'utf-8')).not.toContain('apiKey')
  })

  it('rejects invalid base URLs and corrupt settings files fall back to defaults', () => {
    const store = new FileSettingsStore(join(tempDir, 'settings.json'))
    expect(() => store.save({ baseUrl: 'ftp://bad', model: '' })).toThrow(AiAppError)
    expect(() => store.save({ baseUrl: 'not a url', model: '' })).toThrow(AiAppError)
    writeFileSync(join(tempDir, 'settings.json'), '{bad json', 'utf-8')
    expect(store.load()).toEqual({ baseUrl: AI_DEFAULT_BASE_URL, model: '' })
  })
})

describe('CredentialVault', () => {
  it('encrypts with safeStorage and never writes or masks the plaintext key', async () => {
    const filePath = join(tempDir, 'credentials.json')
    const safeStorage = new FakeSafeStorage()
    const vault = new CredentialVault({ filePath, safeStorage })
    expect(await vault.getStatus()).toMatchObject({ configured: false, masked: null, storage: 'none' })

    const status = await vault.setKey(' sk-secret-123 ')
    expect(status).toEqual({ configured: true, masked: '••••••••', storage: 'encrypted' })
    expect(status.masked).not.toContain('sk-secret')
    const disk = readFileSync(filePath, 'utf-8')
    expect(disk).not.toContain('sk-secret')
    expect(await vault.getKey()).toBe('sk-secret-123')

    const reloaded = new CredentialVault({ filePath, safeStorage })
    expect(await reloaded.getKey()).toBe('sk-secret-123')
    expect(await reloaded.getStatus()).toMatchObject({ configured: true, storage: 'encrypted' })

    const cleared = await reloaded.clearKey()
    expect(cleared).toMatchObject({ configured: false, storage: 'none' })
    expect(existsSync(filePath)).toBe(false)
    expect(await reloaded.getKey()).toBeNull()
  })

  it('keeps the key in memory only when encryption is unavailable', async () => {
    const filePath = join(tempDir, 'credentials.json')
    const safeStorage = new FakeSafeStorage()
    safeStorage.available = false
    const vault = new CredentialVault({ filePath, safeStorage })
    const status = await vault.setKey('sk-memory-secret')
    expect(status).toMatchObject({ configured: true, storage: 'memory' })
    expect(existsSync(filePath)).toBe(false)
    expect(await vault.getKey()).toBe('sk-memory-secret')

    const restarted = new CredentialVault({ filePath, safeStorage })
    expect(await restarted.getKey()).toBeNull()
    expect(await restarted.getStatus()).toMatchObject({ configured: false, storage: 'unavailable' })
  })
})

describe('SessionStore', () => {
  it('sanitizes interrupted streaming messages and caps retained sessions', () => {
    const filePath = join(tempDir, 'sessions.json')
    writeFileSync(
      filePath,
      JSON.stringify([
        {
          id: 's1',
          title: 't1',
          createdAt: 1,
          updatedAt: 2,
          messages: [
            { id: 'm1', role: 'assistant', content: 'partial', createdAt: 1, status: 'streaming' },
          ],
        },
      ]),
      'utf-8'
    )
    const store = new SessionStore(filePath)
    expect(store.list()[0].messages[0]).toMatchObject({ status: 'failed', error: '生成已中断' })

    for (let i = 0; i < 55; i += 1) {
      store.upsert({
        id: `session-${i}`,
        title: `t${i}`,
        createdAt: i,
        updatedAt: i,
        messages: [],
      })
    }
    const sessions = store.list()
    expect(sessions).toHaveLength(50)
    expect(sessions[0].id).toBe('session-54')
    expect(sessions.some((session) => session.id === 's1')).toBe(false)
    expect(store.delete('session-54')).toBe(true)
    expect(store.delete('session-54')).toBe(false)
  })
})
