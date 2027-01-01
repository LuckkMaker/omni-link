import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AiEvent, AiSession } from '../../src/shared/ai'
import { CredentialVault, type SafeStorageAdapter } from './credential-vault'
import type { FetchLike } from './provider'
import { AiRuntime, buildChatContext } from './runtime'
import { SessionStore } from './session-store'
import { FileSettingsStore } from './settings-store'

class FakeSafeStorage implements SafeStorageAdapter {
  async encryptStringAsync(plainText: string): Promise<Buffer> {
    return Buffer.from(`enc:${plainText}`, 'utf-8')
  }
  async decryptStringAsync(encrypted: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }> {
    return { result: encrypted.toString('utf-8').slice(4), shouldReEncrypt: false }
  }
  async isAsyncEncryptionAvailable(): Promise<boolean> {
    return true
  }
}

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder()
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
        controller.close()
      },
    }),
    { status: 200, headers: { 'content-type': 'text/event-stream' } }
  )
}

function hangingSseResponse(chunks: string[], signal?: AbortSignal | null): Response {
  const encoder = new TextEncoder()
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
        if (signal) {
          const abort = (): void => {
            try {
              controller.error(new DOMException('Aborted', 'AbortError'))
            } catch {
              // stream may already be closed
            }
          }
          if (signal.aborted) abort()
          else signal.addEventListener('abort', abort, { once: true })
        }
      },
    }),
    { status: 200, headers: { 'content-type': 'text/event-stream' } }
  )
}

interface Setup {
  runtime: AiRuntime
  events: AiEvent[]
  waitFor: (predicate: (event: AiEvent) => boolean) => Promise<AiEvent>
  dataDir: string
}

const tempDirs: string[] = []

function createRuntime(fetchImpl: FetchLike): Setup {
  const dataDir = mkdtempSync(join(tmpdir(), 'omni-link-ai-runtime-'))
  tempDirs.push(dataDir)
  const events: AiEvent[] = []
  const waiters: Array<(event: AiEvent) => void> = []
  let clock = 1000
  const runtime = new AiRuntime({
    settingsStore: new FileSettingsStore(join(dataDir, 'settings.json')),
    credentialVault: new CredentialVault({
      filePath: join(dataDir, 'credentials.json'),
      safeStorage: new FakeSafeStorage(),
    }),
    sessionStore: new SessionStore(join(dataDir, 'sessions.json')),
    emit: (event) => {
      events.push(event)
      for (const waiter of [...waiters]) waiter(event)
    },
    fetchImpl,
    now: () => {
      clock += 1
      return clock
    },
  })
  return {
    runtime,
    events,
    dataDir,
    waitFor: (predicate) =>
      new Promise((resolve) => {
        const existing = events.find(predicate)
        if (existing) {
          resolve(existing)
          return
        }
        const listener = (event: AiEvent): void => {
          if (!predicate(event)) return
          waiters.splice(waiters.indexOf(listener), 1)
          resolve(event)
        }
        waiters.push(listener)
      }),
  }
}

async function configure(runtime: AiRuntime): Promise<void> {
  await runtime.saveSettings({ baseUrl: 'https://api.example.com/v1', model: 'test-model' })
  await runtime.setApiKey('sk-test-secret')
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe('AiRuntime plain chat', () => {
  it('requires model and API key before sending', async () => {
    const setup = createRuntime(async () => sseResponse([]))
    let result = await setup.runtime.sendMessage({ sessionId: null, text: 'hello' })
    expect(result).toMatchObject({ ok: false, error: { code: 'invalid_settings' } })
    await setup.runtime.saveSettings({ baseUrl: 'https://api.example.com/v1', model: 'm' })
    result = await setup.runtime.sendMessage({ sessionId: null, text: 'hello' })
    expect(result).toMatchObject({ ok: false, error: { code: 'not_configured' } })
    expect(setup.runtime.getSessions()).toHaveLength(0)
  })

  it('streams, persists without the API key, and emits a final session snapshot', async () => {
    const requestBodies: Array<Record<string, unknown>> = []
    const fetchImpl: FetchLike = async (_url, init) => {
      requestBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
      return sseResponse([
        'data: {"choices":[{"delta":{"content":"你好"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"！"}}]}\n\n',
        'data: [DONE]\n\n',
      ])
    }
    const setup = createRuntime(fetchImpl)
    await configure(setup.runtime)
    const terminal = setup.waitFor((event) => event.type === 'run' && event.status === 'done')
    const result = await setup.runtime.sendMessage({ sessionId: null, text: '  你是谁  ' })
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('send failed')
    await terminal

    const sessions = setup.runtime.getSessions()
    expect(sessions).toHaveLength(1)
    expect(sessions[0].title).toBe('你是谁')
    expect(sessions[0].messages.map((message) => message.role)).toEqual(['user', 'assistant'])
    expect(sessions[0].messages[1]).toMatchObject({
      status: 'done',
      content: '你好！',
    })
    expect(setup.events.some((event) => event.type === 'delta' && event.delta === '你好')).toBe(true)

    const body = requestBodies[0]
    expect(body).toMatchObject({ model: 'test-model', stream: true })
    const messages = body.messages as Array<{ role: string; content: string }>
    expect(messages[0].role).toBe('system')
    expect(messages[1]).toMatchObject({ role: 'user', content: '你是谁' })

    const persisted = readFileSync(join(setup.dataDir, 'sessions.json'), 'utf-8')
    expect(persisted).not.toContain('sk-test-secret')
    expect(readFileSync(join(setup.dataDir, 'settings.json'), 'utf-8')).not.toContain(
      'sk-test-secret'
    )
  })

  it('marks failed runs and retries after removing the failed assistant message', async () => {
    let fail = true
    const fetchImpl: FetchLike = async () => {
      if (fail) {
        return new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401 })
      }
      return sseResponse(['data: {"choices":[{"delta":{"content":"好的"}}]}\n\n', 'data: [DONE]\n\n'])
    }
    const setup = createRuntime(fetchImpl)
    await configure(setup.runtime)

    const failed = setup.waitFor((event) => event.type === 'run' && event.status === 'failed')
    const result = await setup.runtime.sendMessage({ sessionId: null, text: '问题' })
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('send failed')
    const failedEvent = await failed
    expect(failedEvent).toMatchObject({ status: 'failed', error: { code: 'auth' } })

    let session = setup.runtime.getSessions()[0]
    expect(session.messages[1]).toMatchObject({ status: 'failed' })
    expect(session.messages[1].error).toContain('API Key 无效')

    fail = false
    const done = setup.waitFor((event) => event.type === 'run' && event.status === 'done')
    const retryResult = await setup.runtime.retry({ sessionId: session.id })
    expect(retryResult).toMatchObject({ ok: true, sessionId: session.id })
    await done
    session = setup.runtime.getSessions()[0]
    expect(session.messages.map((message) => message.role)).toEqual(['user', 'assistant'])
    expect(session.messages[1]).toMatchObject({ status: 'done', content: '好的' })
  })

  it('cancels an in-flight run, preserves partial content and rejects concurrent sends', async () => {
    const setup = createRuntime((_url, init) =>
      Promise.resolve(
        hangingSseResponse(
          ['data: {"choices":[{"delta":{"content":"部分"}}]}\n\n'],
          init?.signal
        )
      )
    )
    await configure(setup.runtime)
    const firstDelta = setup.waitFor((event) => event.type === 'delta')
    const result = await setup.runtime.sendMessage({ sessionId: null, text: '长回答' })
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('send failed')
    await firstDelta

    const busy = await setup.runtime.sendMessage({ sessionId: null, text: '再来一条' })
    expect(busy).toMatchObject({ ok: false, error: { code: 'busy' } })
    expect(setup.runtime.cancelRun('wrong-run')).toBe(false)

    const cancelled = setup.waitFor((event) => event.type === 'run' && event.status === 'cancelled')
    expect(setup.runtime.cancelRun(result.runId)).toBe(true)
    await cancelled

    const session = setup.runtime.getSessions()[0]
    expect(session.messages[1]).toMatchObject({ status: 'cancelled', content: '部分' })
    expect(session.messages[1].error).toBeUndefined()
  })
})

describe('buildChatContext', () => {
  it('keeps only recent completed history under the message and char budgets', () => {
    const messages: AiSession['messages'] = []
    for (let i = 0; i < 30; i += 1) {
      messages.push({
        id: `u${i}`,
        role: 'user',
        content: `user-${i}`,
        createdAt: i,
        status: 'done',
      })
      messages.push({
        id: `a${i}`,
        role: 'assistant',
        content: `assistant-${i}`,
        createdAt: i,
        status: 'done',
      })
    }
    messages.push({
      id: 'streaming',
      role: 'assistant',
      content: 'partial',
      createdAt: 99,
      status: 'streaming',
    })
    const session: AiSession = {
      id: 's',
      title: 't',
      createdAt: 0,
      updatedAt: 99,
      messages,
    }
    const context = buildChatContext(session)
    expect(context[0].role).toBe('system')
    expect(context.length).toBeLessThanOrEqual(1 + 40)
    expect(context[context.length - 1]).toMatchObject({ role: 'assistant', content: 'assistant-29' })
    expect(context.some((message) => message.content === 'partial')).toBe(false)
  })
})
