import { describe, expect, it, vi } from 'vitest'
import { AiAppError } from './errors'
import {
  buildApiUrl,
  listProviderModels,
  streamChatCompletion,
  toOpenAiMessages,
  type FetchLike,
} from './provider'

function sseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder()
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
        controller.close()
      },
    }),
    { status, headers: { 'content-type': 'text/event-stream' } }
  )
}

describe('OpenAI-compatible provider', () => {
  it('normalizes API URLs and maps tool messages to OpenAI format', () => {
    expect(buildApiUrl('https://api.example.com/v1/', '/chat/completions')).toBe(
      'https://api.example.com/v1/chat/completions'
    )
    expect(
      toOpenAiMessages([
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'hi' },
        {
          role: 'assistant',
          content: '',
          toolCalls: [{ id: 'call_1', name: 'get_status', arguments: '{}' }],
        },
        { role: 'tool', content: '{"ok":true}', toolCallId: 'call_1' },
      ])
    ).toEqual([
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'hi' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          { id: 'call_1', type: 'function', function: { name: 'get_status', arguments: '{}' } },
        ],
      },
      { role: 'tool', tool_call_id: 'call_1', content: '{"ok":true}' },
    ])
  })

  it('streams text and tool-call deltas across chunk boundaries', async () => {
    const fetchImpl = vi.fn<FetchLike>(async () =>
      sseResponse([
        'data: {"choices":[{"delta":{"content":"你"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"好"}}]}\n',
        '\ndata: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"get_","arguments":"{\\"a\\""}}]}}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"status","arguments":":1}"}}]},"finish_reason":"tool_calls"}]}\n\n',
        'data: [DONE]\n\n',
      ])
    )
    const deltas: string[] = []
    const result = await streamChatCompletion({
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-secret',
      model: 'test-model',
      messages: [{ role: 'user', content: '你好' }],
      tools: [
        { name: 'get_status', description: 'status', risk: 'read', inputSchema: { type: 'object' } },
      ],
      fetchImpl,
      onText: (delta) => deltas.push(delta),
    })

    expect(deltas).toEqual(['你', '好'])
    expect(result).toEqual({
      content: '你好',
      toolCalls: [{ id: 'call_1', name: 'get_status', arguments: '{"a":1}' }],
      finishReason: 'tool_calls',
    })

    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe('https://api.example.com/v1/chat/completions')
    expect(init?.method).toBe('POST')
    expect((init?.headers as Record<string, string>).authorization).toBe('Bearer sk-secret')
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>
    expect(body).toMatchObject({ model: 'test-model', stream: true })
    expect(Array.isArray(body.tools)).toBe(true)
  })

  it('maps HTTP auth, rate limit and provider errors without leaking the request key', async () => {
    const authFetch: FetchLike = async () =>
      new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401 })
    await expect(
      streamChatCompletion({
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'sk-secret',
        model: 'm',
        messages: [{ role: 'user', content: 'hi' }],
        fetchImpl: authFetch,
      })
    ).rejects.toMatchObject({ info: { code: 'auth', status: 401 } })

    const rateFetch: FetchLike = async () => new Response('rate limited', { status: 429 })
    await expect(
      listProviderModels({
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'sk-secret',
        fetchImpl: rateFetch,
      })
    ).rejects.toMatchObject({ info: { code: 'rate_limit', status: 429 } })

    const netFetch: FetchLike = async () => {
      throw new Error('ECONNREFUSED')
    }
    try {
      await streamChatCompletion({
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'sk-secret',
        model: 'm',
        messages: [{ role: 'user', content: 'hi' }],
        fetchImpl: netFetch,
      })
      throw new Error('expected failure')
    } catch (error) {
      expect(error).toBeInstanceOf(AiAppError)
      const info = (error as AiAppError).info
      expect(info.code).toBe('network')
      expect(info.message).not.toContain('sk-secret')
    }
  })

  it('maps timeout and external cancellation to distinct error codes', async () => {
    const hangingFetch: FetchLike = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError'))
        )
      })

    await expect(
      streamChatCompletion({
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'sk',
        model: 'm',
        messages: [],
        fetchImpl: hangingFetch,
        timeoutMs: 5,
      })
    ).rejects.toMatchObject({ info: { code: 'timeout' } })

    const controller = new AbortController()
    const pending = streamChatCompletion({
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk',
      model: 'm',
      messages: [],
      fetchImpl: hangingFetch,
      signal: controller.signal,
      timeoutMs: 5000,
    })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ info: { code: 'cancelled' } })
  })

  it('lists models from the /models endpoint', async () => {
    const fetchImpl = vi.fn<FetchLike>(async () =>
      new Response(JSON.stringify({ data: [{ id: 'b-model' }, { id: 'a-model' }, { id: 'a-model' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    )
    const models = await listProviderModels({
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk',
      fetchImpl,
    })
    expect(models).toEqual(['a-model', 'b-model'])
    expect(fetchImpl.mock.calls[0][0]).toBe('https://api.example.com/v1/models')
  })

  it('filters non-chat models from the OpenCode Go model list', async () => {
    const fetchImpl = vi.fn<FetchLike>(async () =>
      new Response(
        JSON.stringify({
          data: [
            { id: 'glm-5.3-flash', type: 'chat' },
            { id: 'text-embedding-3-small', type: 'embedding' },
            { id: 'jev-1.14', type: 'decision' },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    )
    const models = await listProviderModels({
      baseUrl: 'https://opencode.ai/inference/go/openai/v1',
      apiKey: 'oc_sk_test',
      fetchImpl,
    })
    expect(models).toEqual(['glm-5.3-flash'])
  })

  it('sends OpenCode Go the stable session header and identifies this client', async () => {
    const fetchImpl = vi.fn<FetchLike>(async () =>
      sseResponse(['data: {"choices":[{"delta":{"content":"ok"}}]}\n\n', 'data: [DONE]\n\n'])
    )
    await streamChatCompletion({
      baseUrl: 'https://opencode.ai/inference/go/openai/v1',
      apiKey: 'oc_sk_test',
      model: 'glm-5.3-flash',
      sessionId: 'session-1',
      messages: [{ role: 'user', content: 'hi' }],
      fetchImpl,
    })
    const headers = fetchImpl.mock.calls[0][1]?.headers as Record<string, string>
    expect(headers['x-opencode-session']).toBe('session-1')
    expect(headers['user-agent']).toBe('omni-link-ai/1.0')
    expect(headers.authorization).toBe('Bearer oc_sk_test')
  })

  it('does not send the OpenCode session header to other providers', async () => {
    const fetchImpl = vi.fn<FetchLike>(async () =>
      sseResponse(['data: {"choices":[{"delta":{"content":"ok"}}]}\n\n', 'data: [DONE]\n\n'])
    )
    await streamChatCompletion({
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-test',
      model: 'gpt-4o-mini',
      sessionId: 'session-1',
      messages: [{ role: 'user', content: 'hi' }],
      fetchImpl,
    })
    const headers = fetchImpl.mock.calls[0][1]?.headers as Record<string, string>
    expect(headers['x-opencode-session']).toBeUndefined()
  })
})
