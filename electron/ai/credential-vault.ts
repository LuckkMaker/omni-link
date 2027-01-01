import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { AiCredentialStatus } from '../../src/shared/ai'

export interface SafeStorageAdapter {
  isAsyncEncryptionAvailable(): Promise<boolean>
  encryptStringAsync(plainText: string): Promise<Buffer>
  decryptStringAsync(encrypted: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>
}

export interface CredentialVaultLike {
  getKey(): Promise<string | null>
  getStatus(): Promise<AiCredentialStatus>
  setKey(apiKey: string): Promise<AiCredentialStatus>
  clearKey(): Promise<AiCredentialStatus>
}

const CREDENTIAL_MASK = '••••••••'

interface StoredCredential {
  version: number
  data: string
}

/**
 * API Key 保险库：
 * - 优先用 Electron safeStorage 的异步 API 加密后写入私有文件
 *   （Electron 45 的同步 safeStorage API 已弃用，实测同步解密会阻塞主进程）；
 * - 系统安全存储不可用或加密失败时绝不落盘明文，仅在内存中保留本次会话的 key。
 */
export class CredentialVault implements CredentialVaultLike {
  private memoryKey: string | null = null

  constructor(
    private readonly options: {
      filePath: string
      safeStorage: SafeStorageAdapter | null
    }
  ) {}

  private async canEncrypt(): Promise<boolean> {
    try {
      return (await this.options.safeStorage?.isAsyncEncryptionAvailable()) === true
    } catch {
      return false
    }
  }

  private async readStoredKey(): Promise<string | null> {
    const safeStorage = this.options.safeStorage
    if (!safeStorage) return null
    try {
      if (!existsSync(this.options.filePath)) return null
      const parsed: unknown = JSON.parse(readFileSync(this.options.filePath, 'utf-8'))
      if (!parsed || typeof parsed !== 'object') return null
      const data = parsed as Partial<StoredCredential>
      if (data.version !== 1 || typeof data.data !== 'string' || !data.data) return null
      const decrypted = await safeStorage.decryptStringAsync(Buffer.from(data.data, 'base64'))
      return decrypted.result || null
    } catch {
      return null
    }
  }

  private async writeStoredKey(plainText: string): Promise<void> {
    const safeStorage = this.options.safeStorage
    if (!safeStorage) throw new Error('safeStorage unavailable')
    const encrypted = await safeStorage.encryptStringAsync(plainText)
    mkdirSync(dirname(this.options.filePath), { recursive: true })
    const payload: StoredCredential = { version: 1, data: encrypted.toString('base64') }
    writeFileSync(this.options.filePath, JSON.stringify(payload), 'utf-8')
  }

  private removeStoredKey(): void {
    try {
      if (existsSync(this.options.filePath)) unlinkSync(this.options.filePath)
    } catch {
      // 忽略清理失败
    }
  }

  async getKey(): Promise<string | null> {
    if (this.memoryKey) return this.memoryKey
    if (!(await this.canEncrypt())) return null
    return this.readStoredKey()
  }

  async getStatus(): Promise<AiCredentialStatus> {
    const encryptionAvailable = await this.canEncrypt()
    const key = encryptionAvailable ? await this.getKey() : this.memoryKey
    if (key) {
      return {
        configured: true,
        masked: CREDENTIAL_MASK,
        storage: this.memoryKey ? 'memory' : 'encrypted',
      }
    }
    return {
      configured: false,
      masked: null,
      storage: encryptionAvailable ? 'none' : 'unavailable',
    }
  }

  async setKey(apiKey: string): Promise<AiCredentialStatus> {
    const trimmed = typeof apiKey === 'string' ? apiKey.trim() : ''
    if (!trimmed) return this.clearKey()

    if (await this.canEncrypt()) {
      try {
        await this.writeStoredKey(trimmed)
        this.memoryKey = null
        return { configured: true, masked: CREDENTIAL_MASK, storage: 'encrypted' }
      } catch {
        // 加密/写盘失败时退化为仅内存保存，不写明文
      }
    }

    this.memoryKey = trimmed
    return { configured: true, masked: CREDENTIAL_MASK, storage: 'memory' }
  }

  async clearKey(): Promise<AiCredentialStatus> {
    this.memoryKey = null
    this.removeStoredKey()
    return {
      configured: false,
      masked: null,
      storage: (await this.canEncrypt()) ? 'none' : 'unavailable',
    }
  }
}
