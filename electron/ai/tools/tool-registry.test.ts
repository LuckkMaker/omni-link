import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { AI_CONFIRM_TICKET_TTL_MS } from '../../../src/shared/ai'
import { createHostTools, type HostBridgeAccess } from './host-tools'
import { HostToolRegistry, stableArgumentsJson } from './tool-registry'

function createDemoRegistry() {
  let now = 1000
  const executeRead = vi.fn(async () => ({ ok: true }))
  const executeReset = vi.fn(async () => ({ reset: true }))
  const registry = new HostToolRegistry(
    [
      {
        name: 'read_thing',
        title: 'Read thing',
        description: 'read only',
        risk: 'read',
        schema: z.strictObject({ id: z.string().min(1) }),
        summarize: () => 'read',
        target: (args) => String(args.id),
        execute: executeRead,
      },
      {
        name: 'reset_thing',
        title: 'Reset thing',
        description: 'destructive',
        risk: 'destructive',
        schema: z.strictObject({ id: z.string().min(1), run: z.boolean().optional() }),
        summarize: (args) => `reset ${String(args.id)}`,
        target: (args) => String(args.id),
        execute: executeReset,
      },
    ],
    () => now
  )
  return {
    registry,
    executeRead,
    executeReset,
    advance: (ms: number) => {
      now += ms
    },
  }
}

describe('HostToolRegistry', () => {
  it('invokes read-only tools but rejects invalid args and unknown tools', async () => {
    const demo = createDemoRegistry()
    const ok = await demo.registry.invoke('read_thing', { id: 'abc' })
    expect(ok).toEqual({ ok: true, data: { ok: true } })
    expect(demo.executeRead).toHaveBeenCalledWith({ id: 'abc' })

    const invalid = await demo.registry.invoke('read_thing', { id: '' })
    expect(invalid).toMatchObject({ ok: false, code: 'invalid_args' })
    const unknown = await demo.registry.invoke('nope', {})
    expect(unknown).toMatchObject({ ok: false, code: 'unknown_tool' })
    expect(demo.executeRead).toHaveBeenCalledTimes(1)
  })

  it('requires a one-time, argument-bound, unexpired ticket for destructive tools', async () => {
    const demo = createDemoRegistry()
    const args = { id: 'abc', run: true }
    expect(await demo.registry.invoke('reset_thing', args)).toMatchObject({
      ok: false,
      code: 'approval_required',
    })
    expect(demo.executeReset).not.toHaveBeenCalled()

    demo.registry.issueApproval('reset_thing', args)
    // 不同参数不能复用票据
    expect(await demo.registry.invoke('reset_thing', { id: 'abc', run: false })).toMatchObject({
      ok: false,
      code: 'approval_required',
    })
    expect(await demo.registry.invoke('reset_thing', args)).toEqual({
      ok: true,
      data: { reset: true },
    })
    expect(demo.executeReset).toHaveBeenCalledTimes(1)
    // 一次性
    expect(await demo.registry.invoke('reset_thing', args)).toMatchObject({
      ok: false,
      code: 'approval_required',
    })

    demo.registry.issueApproval('reset_thing', args)
    demo.advance(AI_CONFIRM_TICKET_TTL_MS + 1)
    expect(await demo.registry.invoke('reset_thing', args)).toMatchObject({
      ok: false,
      code: 'approval_required',
    })
    expect(demo.executeReset).toHaveBeenCalledTimes(1)
  })

  it('canonicalizes argument key order for ticket matching', () => {
    expect(stableArgumentsJson({ b: 1, a: { d: 2, c: 3 } })).toBe(
      stableArgumentsJson({ a: { c: 3, d: 2 }, b: 1 })
    )
  })
})

function createFetchMock() {
  return vi.fn(async (input: string, init?: RequestInit) => {
    void input
    const method = init?.method ?? 'GET'
    if (input.endsWith('/api/health')) {
      return new Response(JSON.stringify({ status: 'ok', service: 'test' }), { status: 200 })
    }
    if (input.includes('/api/probes?')) {
      return new Response(JSON.stringify({ probes: [{ uid: 'probe-1' }] }), { status: 200 })
    }
    if (input.endsWith('/api/esp/channels')) {
      return new Response(JSON.stringify({ channels: [{ uid: 'esp-1' }] }), { status: 200 })
    }
    if (method === 'POST' && input.endsWith('/reset')) {
      return new Response(JSON.stringify({ success: true }), { status: 200 })
    }
    return new Response(JSON.stringify({ detail: 'not found' }), { status: 404 })
  })
}

function createHostAccess(fetchImpl: HostBridgeAccess['fetchImpl']): HostBridgeAccess {
  return {
    getLinkStatus: () => ({ running: true, port: 5101 }),
    getEspStatus: () => ({ available: true, running: true, port: 5102, error: null }),
    fetchImpl,
  }
}

describe('host tools', () => {
  it('exposes read-only status/probe/channel tools through the registry', async () => {
    const fetchMock = createFetchMock()
    const registry = new HostToolRegistry(createHostTools(createHostAccess(fetchMock)))
    expect(registry.list().map((tool) => tool.name)).toEqual([
      'get_backend_status',
      'list_link_probes',
      'list_esp_channels',
      'reset_target',
    ])
    expect(registry.get('reset_target')?.risk).toBe('destructive')

    const status = await registry.invoke('get_backend_status', {})
    expect(status.ok).toBe(true)
    if (status.ok) {
      expect(status.data).toMatchObject({
        link: { running: true, port: 5101 },
        esp: { running: true, port: 5102 },
        linkHealth: { status: 'ok' },
        espHealth: { status: 'ok' },
      })
    }

    const probes = await registry.invoke('list_link_probes', { refresh: true })
    expect(probes).toEqual({ ok: true, data: { probes: [{ uid: 'probe-1' }] } })
    const channels = await registry.invoke('list_esp_channels', {})
    expect(channels).toEqual({ ok: true, data: { channels: [{ uid: 'esp-1' }] } })
    const channelCall = fetchMock.mock.calls.find((call) =>
      String(call[0]).includes('/api/esp/channels')
    )
    expect(channelCall?.[0]).toBe('http://127.0.0.1:5102/api/esp/channels')
  })

  it('maps reset_target to the existing link/esp reset APIs only after approval', async () => {
    const fetchMock = createFetchMock()
    const registry = new HostToolRegistry(createHostTools(createHostAccess(fetchMock)))
    const linkArgs = { backend: 'link', uid: 'probe/galaxy', run: false }
    expect(await registry.invoke('reset_target', linkArgs)).toMatchObject({
      ok: false,
      code: 'approval_required',
    })
    registry.issueApproval('reset_target', linkArgs)
    const linkResult = await registry.invoke('reset_target', linkArgs)
    expect(linkResult).toEqual({ ok: true, data: { success: true } })
    const linkCall = fetchMock.mock.calls.find((call) =>
      String(call[0]).includes('/api/probes/probe%2Fgalaxy/reset')
    )
    expect(linkCall?.[0]).toBe('http://127.0.0.1:5101/api/probes/probe%2Fgalaxy/reset')
    expect(JSON.parse(String(linkCall?.[1]?.body))).toEqual({ type: 'hw', run: false })

    const espArgs = { backend: 'esp', uid: 'esp-u1', transport: 'jtag' }
    registry.issueApproval('reset_target', espArgs)
    const espResult = await registry.invoke('reset_target', espArgs)
    expect(espResult).toEqual({ ok: true, data: { success: true } })
    const espCall = fetchMock.mock.calls.find((call) =>
      String(call[0]).includes('/api/esp/esp-u1/reset')
    )
    expect(espCall?.[0]).toBe('http://127.0.0.1:5102/api/esp/esp-u1/reset')
    expect(JSON.parse(String(espCall?.[1]?.body))).toEqual({ run: true, transport: 'jtag' })
  })

  it('reports tool errors when the target backend is not running', async () => {
    const fetchMock = createFetchMock()
    const registry = new HostToolRegistry(
      createHostTools({
        getLinkStatus: () => ({ running: false, port: null }),
        getEspStatus: () => ({ available: false, running: false, port: null, error: 'missing' }),
        fetchImpl: fetchMock,
      })
    )
    const probes = await registry.invoke('list_link_probes', {})
    expect(probes).toMatchObject({ ok: false, code: 'tool_failed' })
    if (!probes.ok) expect(probes.message).toContain('link 后端未运行')
    const channels = await registry.invoke('list_esp_channels', {})
    expect(channels).toMatchObject({ ok: false, code: 'tool_failed' })
    if (!channels.ok) expect(channels.message).toContain('ESP 后端未运行')
  })
})
