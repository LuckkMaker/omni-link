import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import type { AiEvent, AiToolCall } from '../../src/shared/ai'
import type {
  AgentToolCallResult,
  AgentToolDefinition,
  AgentToolPrepareResult,
  AgentToolkit,
} from './agent-tools'
import type { AiAuditRecord, AiAuditSink } from './audit'
import { CredentialVault, type SafeStorageAdapter } from './credential-vault'
import type { FetchLike } from './provider'
import { AiRuntime } from './runtime'
import { SessionStore } from './session-store'
import { FileSettingsStore } from './settings-store'
import { toolJsonSchema, type HostToolDefinition, HostToolRegistry } from './tools/tool-registry'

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

function sseFromData(items: unknown[]): Response {
  const encoder = new TextEncoder()
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const item of items) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(item)}\n\n`))
        }
        controller.enqueue(encoder.encode('data: [DONE]\n\n'))
        controller.close()
      },
    }),
    { status: 200, headers: { 'content-type': 'text/event-stream' } }
  )
}

const textResponse = (text: string): Response =>
  sseFromData([{ choices: [{ delta: { content: text } }] }])

function toolCallResponse(calls: Array<{ id: string; name: string; args: Record<string, unknown> }>): Response {
  return sseFromData([
    {
      choices: [
        {
          delta: {
            tool_calls: calls.map((call, index) => ({
              index,
              id: call.id,
              function: { name: call.name, arguments: JSON.stringify(call.args) },
            })),
          },
        },
      ],
    },
  ])
}

class RegistryToolkit implements AgentToolkit {
  constructor(
    private readonly registry: HostToolRegistry,
    private readonly exposed: string[]
  ) {}

  async listTools(): Promise<AgentToolDefinition[]> {
    return this.exposed.map((name) => {
      const tool = this.registry.get(name)!
      return {
        name: tool.name,
        title: tool.title,
        description: tool.description,
        risk: tool.risk,
        inputSchema: toolJsonSchema(tool.schema),
      }
    })
  }

  prepare(name: string, rawArgs: unknown): AgentToolPrepareResult {
    const parsed = this.registry.parse(name, rawArgs)
    if (!parsed.ok) return { ok: false, code: parsed.code, message: parsed.message }
    return { ok: true, toolName: name, args: parsed.args }
  }

  riskOf(name: string) {
    return this.registry.get(name)?.risk ?? null
  }

  titleOf(name: string): string {
    return this.registry.get(name)?.title ?? name
  }

  summarize(name: string, args: Record<string, unknown>): string {
    return this.registry.get(name)?.summarize(args) ?? name
  }

  target(name: string, args: Record<string, unknown>): string {
    return this.registry.get(name)?.target(args) ?? name
  }

  issueApproval(name: string, args: Record<string, unknown>): void {
    this.registry.issueApproval(name, args)
  }

  revokeApprovals(): void {
    this.registry.revokeApprovals()
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<AgentToolCallResult> {
    const outcome = await this.registry.invoke(name, args)
    if (!outcome.ok) return { ok: false, code: outcome.code, message: outcome.message }
    return { ok: true, text: JSON.stringify(outcome.data ?? null) }
  }

  async dispose(): Promise<void> {
    // no-op
  }
}

interface SetupOptions {
  responses: Array<() => Response>;
  confirmationTimeoutMs?: number;
  isUiAvailable?: () => boolean;
  exposed?: string[];
}

interface Setup {
  runtime: AiRuntime;
  events: AiEvent[];
  audit: AiAuditRecord[];
  requests: Array<Record<string, unknown>>;
  executePing: ReturnType<typeof vi.fn>;
  executeDanger: ReturnType<typeof vi.fn>;
  waitFor: (predicate: (event: AiEvent) => boolean) => Promise<AiEvent>;
  dataDir: string;
  toolkit: AgentToolkit;
}

const tempDirs: string[] = []

function createSetup(options: SetupOptions): Setup {
  const dataDir = mkdtempSync(join(tmpdir(), 'omni-link-ai-agent-'))
  tempDirs.push(dataDir)
  const executePing = vi.fn(async (args: Record<string, unknown>) => ({
    echo: String(args.value ?? ''),
  }))
  const executeDanger = vi.fn(async (args: Record<string, unknown>) => ({
    done: String(args.uid ?? ''),
  }))
  const registry = new HostToolRegistry(
    [
      {
        name: 'ping',
        title: 'Ping',
        description: 'read-only echo',
        risk: 'read',
        schema: z.strictObject({ value: z.string() }),
        summarize: (args) => `ping ${String(args.value)}`,
        target: (args) => String(args.value),
        execute: executePing,
      } satisfies HostToolDefinition,
      {
        name: 'danger',
        title: 'Dangerous reset',
        description: 'destructive reset',
        risk: 'destructive',
        schema: z.strictObject({ uid: z.string().min(1) }),
        summarize: (args) => `reset ${String(args.uid)}`,
        target: (args) => `uid:${String(args.uid)}`,
        execute: executeDanger,
      } satisfies HostToolDefinition,
    ],
    () => Date.now()
  )
  const toolkit = new RegistryToolkit(registry, options.exposed ?? ['ping', 'danger'])
  const events: AiEvent[] = []
  const waiters: Array<(event: AiEvent) => void> = []
  const audit: AiAuditRecord[] = []
  const requests: Array<Record<string, unknown>> = []
  let responseIndex = 0
  const fetchImpl: FetchLike = async (_url, init) => {
    requests.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
    const next = options.responses[responseIndex]
    responseIndex += 1
    if (!next) throw new Error('unexpected extra provider call')
    return next()
  }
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
    tools: toolkit,
    audit: { append: (record) => audit.push(record) } satisfies AiAuditSink,
    confirmationTimeoutMs: options.confirmationTimeoutMs,
    isUiAvailable: options.isUiAvailable,
  })
  return {
    runtime,
    events,
    audit,
    requests,
    executePing,
    executeDanger,
    dataDir,
    toolkit,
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

describe('AiRuntime agent loop', () => {
  it('executes a read-only tool through the tool surface and feeds the result back', async () => {
    const setup = createSetup({
      responses: [
        () => toolCallResponse([{ id: 'call_1', name: 'ping', args: { value: 'hi' } }]),
        () => textResponse('结果已收到'),
      ],
    })
    await configure(setup.runtime)
    const done = setup.waitFor((event) => event.type === 'run' && event.status === 'done')
    const result = await setup.runtime.sendMessage({ sessionId: null, text: '请 ping 一下' })
    expect(result.ok).toBe(true)
    await done

    expect(setup.executePing).toHaveBeenCalledWith({ value: 'hi' })
    expect(setup.executeDanger).not.toHaveBeenCalled()
    expect(setup.requests).toHaveLength(2)
    const firstTools = setup.requests[0].tools as Array<{ function: { name: string } }>
    expect(firstTools.map((tool) => tool.function.name).sort()).toEqual(['danger', 'ping'])
    const secondMessages = setup.requests[1].messages as Array<Record<string, unknown>>
    expect(secondMessages.some((message) => message.role === 'assistant' && message.tool_calls)).toBe(true)
    expect(
      secondMessages.some(
        (message) => message.role === 'tool' && message.tool_call_id === 'call_1'
      )
    ).toBe(true)

    const session = setup.runtime.getSessions()[0]
    expect(session.messages.map((message) => message.role)).toEqual([
      'user',
      'assistant',
      'tool',
      'assistant',
    ])
    expect(session.messages[1]).toMatchObject({ status: 'done', toolCalls: [{ id: 'call_1' }] })
    expect(session.messages[2]).toMatchObject({
      toolStatus: 'success',
      toolCallId: 'call_1',
      toolName: 'ping',
    })
    expect(session.messages[3]).toMatchObject({ status: 'done', content: '结果已收到' })
    expect(setup.events.some((event) => event.type === 'run' && event.status === 'waiting_tool')).toBe(true)
    expect(setup.audit).toEqual([
      expect.objectContaining({ toolName: 'ping', risk: 'read', decision: 'executed' }),
    ])
  })

  it('waits for host confirmation before a destructive tool and does not execute when denied', async () => {
    const setup = createSetup({
      responses: [
        () => toolCallResponse([{ id: 'call_1', name: 'danger', args: { uid: 'u1' } }]),
        () => textResponse('好的，已取消操作'),
      ],
    })
    await configure(setup.runtime)
    const confirm = setup.waitFor((event) => event.type === 'confirm-request')
    const done = setup.waitFor((event) => event.type === 'run' && event.status === 'done')
    const result = await setup.runtime.sendMessage({ sessionId: null, text: '帮我复位 u1' })
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('send failed')
    const confirmEvent = await confirm
    if (confirmEvent.type !== 'confirm-request') throw new Error('missing confirmation event')
    expect(confirmEvent.request).toMatchObject({
      toolName: 'danger',
      title: 'Dangerous reset',
      risk: 'destructive',
      arguments: { uid: 'u1' },
      summary: 'reset u1',
      runId: result.runId,
    })
    expect(setup.executeDanger).not.toHaveBeenCalled()

    expect(
      setup.runtime.respondConfirmation({
        requestId: confirmEvent.request.requestId,
        approved: false,
      })
    ).toBe(true)
    await done

    expect(setup.executeDanger).not.toHaveBeenCalled()
    expect(setup.runtime.respondConfirmation({ requestId: 'late', approved: true })).toBe(false)
    const session = setup.runtime.getSessions()[0]
    const toolMessage = session.messages.find((message) => message.role === 'tool')
    expect(toolMessage).toMatchObject({ toolStatus: 'denied' })
    expect(toolMessage?.content).toContain('拒绝')
    expect(session.messages[session.messages.length - 1]).toMatchObject({
      role: 'assistant',
      content: '好的，已取消操作',
    })
    expect(setup.audit[0]).toMatchObject({ toolName: 'danger', decision: 'denied' })
    expect(setup.events.some((event) => event.type === 'confirm-resolved' && event.resolution === 'denied')).toBe(true)
  })

  it('executes a destructive tool once after approval and audits the result', async () => {
    const setup = createSetup({
      responses: [
        () => toolCallResponse([{ id: 'call_1', name: 'danger', args: { uid: 'u2' } }]),
        () => textResponse('已完成复位'),
      ],
    })
    await configure(setup.runtime)
    const confirm = setup.waitFor((event) => event.type === 'confirm-request')
    const done = setup.waitFor((event) => event.type === 'run' && event.status === 'done')
    const result = await setup.runtime.sendMessage({ sessionId: null, text: '复位 u2' })
    expect(result.ok).toBe(true)
    const confirmEvent = await confirm
    if (confirmEvent.type !== 'confirm-request') throw new Error('missing confirmation event')
    expect(
      setup.runtime.respondConfirmation({
        requestId: confirmEvent.request.requestId,
        approved: true,
      })
    ).toBe(true)
    await done

    expect(setup.executeDanger).toHaveBeenCalledTimes(1)
    expect(setup.executeDanger).toHaveBeenCalledWith({ uid: 'u2' })
    const session = setup.runtime.getSessions()[0]
    expect(session.messages.find((message) => message.role === 'tool')).toMatchObject({
      toolStatus: 'success',
      content: JSON.stringify({ done: 'u2' }),
    })
    expect(setup.audit[0]).toMatchObject({ toolName: 'danger', decision: 'executed' })
  })

  it('rejects a destructive tool when confirmation expires without user response', async () => {
    const setup = createSetup({
      responses: [
        () => toolCallResponse([{ id: 'call_1', name: 'danger', args: { uid: 'u3' } }]),
        () => textResponse('确认已过期，未执行'),
      ],
      confirmationTimeoutMs: 15,
    })
    await configure(setup.runtime)
    const done = setup.waitFor((event) => event.type === 'run' && event.status === 'done')
    const result = await setup.runtime.sendMessage({ sessionId: null, text: '复位 u3' })
    expect(result.ok).toBe(true)
    await done

    expect(setup.executeDanger).not.toHaveBeenCalled()
    const toolMessage = setup.runtime.getSessions()[0].messages.find((message) => message.role === 'tool')
    expect(toolMessage).toMatchObject({ toolStatus: 'denied' })
    expect(toolMessage?.content).toContain('过期')
    expect(setup.audit[0]).toMatchObject({ decision: 'expired' })
    expect(setup.events.some((event) => event.type === 'confirm-resolved' && event.resolution === 'expired')).toBe(true)
  })

  it('rejects a destructive tool when no confirmation UI is available', async () => {
    const setup = createSetup({
      responses: [
        () => toolCallResponse([{ id: 'call_1', name: 'danger', args: { uid: 'u4' } }]),
        () => textResponse('无法确认'),
      ],
      isUiAvailable: () => false,
    })
    await configure(setup.runtime)
    const done = setup.waitFor((event) => event.type === 'run' && event.status === 'done')
    await setup.runtime.sendMessage({ sessionId: null, text: '复位 u4' })
    await done

    expect(setup.events.some((event) => event.type === 'confirm-request')).toBe(false)
    expect(setup.executeDanger).not.toHaveBeenCalled()
    const toolMessage = setup.runtime.getSessions()[0].messages.find((message) => message.role === 'tool')
    expect(toolMessage?.content).toContain('不可用')
    expect(setup.audit[0]).toMatchObject({ decision: 'unavailable' })
  })

  it('cancels while awaiting confirmation, leaving a cancelled marker and no execution', async () => {
    const setup = createSetup({
      responses: [
        () => toolCallResponse([{ id: 'call_1', name: 'danger', args: { uid: 'u5' } }]),
        () => textResponse('should not be called'),
      ],
    })
    await configure(setup.runtime)
    const confirm = setup.waitFor((event) => event.type === 'confirm-request')
    const result = await setup.runtime.sendMessage({ sessionId: null, text: '复位 u5' })
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('send failed')
    await confirm
    const cancelled = setup.waitFor((event) => event.type === 'run' && event.status === 'cancelled')
    expect(setup.runtime.cancelRun(result.runId)).toBe(true)
    await cancelled

    expect(setup.executeDanger).not.toHaveBeenCalled()
    expect(setup.requests).toHaveLength(1)
    const session = setup.runtime.getSessions()[0]
    expect(session.messages.find((message) => message.role === 'tool')).toMatchObject({
      toolStatus: 'denied',
    })
    expect(session.messages[session.messages.length - 1]).toMatchObject({
      role: 'assistant',
      status: 'cancelled',
    })
    expect(setup.audit[0]).toMatchObject({ decision: 'cancelled' })
  })

  it('rejects invalid tool arguments without calling the tool and feeds the error back', async () => {
    const setup = createSetup({
      responses: [
        () => toolCallResponse([{ id: 'call_1', name: 'ping', args: { value: 5 } }]),
        () => textResponse('参数有误'),
      ],
    })
    await configure(setup.runtime)
    const done = setup.waitFor((event) => event.type === 'run' && event.status === 'done')
    await setup.runtime.sendMessage({ sessionId: null, text: 'ping' })
    await done

    expect(setup.executePing).not.toHaveBeenCalled()
    const toolMessage = setup.runtime.getSessions()[0].messages.find((message) => message.role === 'tool')
    expect(toolMessage).toMatchObject({ toolStatus: 'error' })
    expect(toolMessage?.content).toContain('参数无效')
    expect(setup.audit[0]).toMatchObject({ decision: 'invalid' })
  })

  it('stops the tool loop at the configured maximum number of steps', async () => {
    const setup = createSetup({
      responses: Array.from({ length: 8 }, (_, index) => () =>
        toolCallResponse([{ id: `call_${index}`, name: 'ping', args: { value: `v${index}` } }])
      ),
    })
    await configure(setup.runtime)
    const failed = setup.waitFor((event) => event.type === 'run' && event.status === 'failed')
    const result = await setup.runtime.sendMessage({ sessionId: null, text: 'loop' })
    expect(result.ok).toBe(true)
    const failedEvent = await failed
    expect(failedEvent).toMatchObject({ status: 'failed', error: { code: 'tool_failed' } })
    expect(setup.executePing).toHaveBeenCalledTimes(8)
    const session = setup.runtime.getSessions()[0]
    expect(session.messages[session.messages.length - 1]).toMatchObject({
      role: 'assistant',
      status: 'failed',
    })
  })
})
