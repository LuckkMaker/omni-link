import { request } from 'node:http'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { startAiMcpServer, type McpServerHandle } from './mcp-server'
import { HostToolRegistry } from './tools/tool-registry'

let handle: McpServerHandle | null = null

afterEach(async () => {
  if (handle) await handle.close().catch(() => undefined)
  handle = null
})

function createRegistry() {
  const readSpy = vi.fn(async (args: Record<string, unknown>) => ({ id: args.id, ok: true }))
  const resetSpy = vi.fn(async (args: Record<string, unknown>) => ({ reset: args.uid }))
  const registry = new HostToolRegistry([
    {
      name: 'read_thing',
      title: 'Read thing',
      description: 'read only',
      risk: 'read',
      schema: z.strictObject({ id: z.string().min(1) }),
      summarize: () => 'read',
      target: (args) => String(args.id),
      execute: readSpy,
    },
    {
      name: 'reset_thing',
      title: 'Reset thing',
      description: 'destructive',
      risk: 'destructive',
      schema: z.strictObject({ uid: z.string().min(1) }),
      summarize: (args) => `reset ${String(args.uid)}`,
      target: (args) => String(args.uid),
      execute: resetSpy,
    },
  ])
  return { registry, readSpy, resetSpy }
}

type CallResult = Awaited<ReturnType<Client['callTool']>>

function textOf(result: CallResult): string {
  const item = result.content?.find((entry) => entry.type === 'text')
  if (!item || item.type !== 'text') throw new Error('MCP result has no text content')
  return item.text
}

function rawStatus(
  port: number,
  path: string,
  headers: Record<string, string>
): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        path,
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
      },
      (res) => {
        res.resume()
        resolve(res.statusCode ?? 0)
      }
    )
    req.on('error', reject)
    req.end('{}')
  })
}

describe('AI MCP server/client', () => {
  it('serves declared tools through a real client and blocks unconfirmed destructive calls', async () => {
    const { registry, readSpy, resetSpy } = createRegistry()
    handle = await startAiMcpServer(registry)
    const client = new Client({ name: 'omni-link-ai-test', version: '0.0.0' })
    const transport = new StreamableHTTPClientTransport(new URL(handle.url), {
      requestInit: { headers: { Authorization: `Bearer ${handle.token}` } },
    })
    try {
      await client.connect(transport)
      const { tools } = await client.listTools()
      expect(tools.map((tool) => tool.name).sort()).toEqual(['read_thing', 'reset_thing'])

      const read = await client.callTool({ name: 'read_thing', arguments: { id: 'x' } })
      expect(read.isError).not.toBe(true)
      expect(readSpy).toHaveBeenCalledWith({ id: 'x' })

      const blocked = await client.callTool({ name: 'reset_thing', arguments: { uid: 'x' } })
      expect(blocked.isError).toBe(true)
      expect(textOf(blocked)).toContain('approval_required')
      expect(resetSpy).not.toHaveBeenCalled()

      registry.issueApproval('reset_thing', { uid: 'x' })
      const approved = await client.callTool({ name: 'reset_thing', arguments: { uid: 'x' } })
      expect(approved.isError).not.toBe(true)
      expect(resetSpy).toHaveBeenCalledTimes(1)

      const replayed = await client.callTool({ name: 'reset_thing', arguments: { uid: 'x' } })
      expect(replayed.isError).toBe(true)
      expect(textOf(replayed)).toContain('approval_required')
      expect(resetSpy).toHaveBeenCalledTimes(1)

      const invalid = await client.callTool({ name: 'read_thing', arguments: { id: '' } })
      expect(invalid.isError).toBe(true)
      expect(textOf(invalid).toLowerCase()).toContain('validation')
      expect(readSpy).toHaveBeenCalledTimes(1)
    } finally {
      await client.close().catch(() => undefined)
    }
  })

  it('rejects missing or wrong auth, Host, Origin and path before MCP handling', async () => {
    const { registry } = createRegistry()
    handle = await startAiMcpServer(registry)
    const valid = { Authorization: `Bearer ${handle.token}` }
    expect(await rawStatus(handle.port, '/mcp', {})).toBe(401)
    expect(await rawStatus(handle.port, '/mcp', { Authorization: 'Bearer wrong' })).toBe(401)
    expect(
      await rawStatus(handle.port, '/mcp', { ...valid, Host: 'evil.example' })
    ).toBe(403)
    expect(
      await rawStatus(handle.port, '/mcp', { ...valid, Origin: 'http://evil.example' })
    ).toBe(403)
    expect(await rawStatus(handle.port, '/not-mcp', valid)).toBe(404)
  })

  it('closes the loopback listener and releases the port', async () => {
    const { registry } = createRegistry()
    handle = await startAiMcpServer(registry)
    const port = handle.port
    const valid = { Authorization: `Bearer ${handle.token}` }
    await handle.close()
    handle = null
    await expect(rawStatus(port, '/mcp', valid)).rejects.toThrow()
  })
})
