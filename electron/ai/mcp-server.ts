import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { NodeStreamableHTTPServerTransport } from '@modelcontextprotocol/node'
import { McpServer } from '@modelcontextprotocol/server'
import type { z } from 'zod'
import type { HostToolOutcome, HostToolRegistry } from './tools/tool-registry'

export interface McpServerHandle {
  readonly host: '127.0.0.1'
  readonly port: number
  readonly url: string
  readonly token: string
  getStats: () => { authorizedRequests: number }
  close: () => Promise<void>
}

function toMcpResult(outcome: HostToolOutcome) {
  if (!outcome.ok) {
    return {
      isError: true,
      content: [{ type: 'text' as const, text: `${outcome.code}: ${outcome.message}` }],
    }
  }
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(outcome.data ?? null) }],
  }
}

function reject(
  res: ServerResponse,
  status: number,
  error: string,
  extraHeaders: Record<string, string> = {}
): void {
  if (res.headersSent) return
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    ...extraHeaders,
  })
  res.end(JSON.stringify({ error }))
}

function isAllowedPath(url: string | undefined): boolean {
  if (!url) return false
  try {
    return new URL(url, 'http://127.0.0.1').pathname === '/mcp'
  } catch {
    return false
  }
}

function isAllowedHost(header: string | undefined, port: number): boolean {
  return header === `127.0.0.1:${port}` || header === `localhost:${port}`
}

function isAllowedOrigin(origin: string | undefined, port: number): boolean {
  if (origin === undefined) return true
  return origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`
}

function isAllowedAuthorization(header: string | undefined, token: string): boolean {
  if (!header) return false
  const expected = Buffer.from(`Bearer ${token}`)
  const actual = Buffer.from(header)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

/**
 * 本机 MCP Server（Streamable HTTP）：
 * - 只绑定 127.0.0.1；
 * - 每次启动生成随机 Bearer token，不写日志、不传给 renderer；
 * - 校验 path / Host / Origin / Authorization；
 * - 工具来自宿主登记表，破坏性工具在 invoke 时消费确认票据。
 */
export async function startAiMcpServer(
  registry: HostToolRegistry,
  options: { port?: number; token?: string } = {}
): Promise<McpServerHandle> {
  const token = options.token ?? randomBytes(32).toString('base64url')
  const transport = new NodeStreamableHTTPServerTransport({
    sessionIdGenerator: () => randomUUID(),
    enableJsonResponse: true,
  })
  const mcp = new McpServer({ name: 'omni-link-ai', version: '0.5.21' })
  for (const tool of registry.list()) {
    mcp.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.schema as unknown as z.ZodType<Record<string, unknown>>,
      },
      async (args: Record<string, unknown>) => toMcpResult(await registry.invoke(tool.name, args))
    )
  }
  await mcp.connect(transport)

  let authorizedRequests = 0
  const httpServer = createServer((req, res) => {
    void handleHttpRequest(req, res)
  })

  async function handleHttpRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const address = httpServer.address()
      if (!address || typeof address === 'string') {
        reject(res, 503, 'not_ready')
        return
      }
      const port = (address as AddressInfo).port
      if (!isAllowedPath(req.url)) {
        reject(res, 404, 'not_found')
        return
      }
      if (!isAllowedHost(req.headers.host, port)) {
        reject(res, 403, 'forbidden_host')
        return
      }
      if (!isAllowedOrigin(req.headers.origin, port)) {
        reject(res, 403, 'forbidden_origin')
        return
      }
      if (!isAllowedAuthorization(req.headers.authorization, token)) {
        reject(res, 401, 'unauthorized', { 'www-authenticate': 'Bearer' })
        return
      }
      authorizedRequests += 1
      await transport.handleRequest(req, res)
    } catch (error) {
      console.error('[AI MCP] request failed:', error instanceof Error ? error.message : error)
      if (!res.headersSent) reject(res, 500, 'internal_error')
      else if (!res.writableEnded) res.end()
    }
  }

  await new Promise<void>((resolve, rejectListen) => {
    const onError = (error: Error): void => {
      httpServer.off('listening', onListening)
      rejectListen(error)
    }
    const onListening = (): void => {
      httpServer.off('error', onError)
      resolve()
    }
    httpServer.once('error', onError)
    httpServer.once('listening', onListening)
    httpServer.listen(options.port ?? 0, '127.0.0.1')
  })

  const address = httpServer.address()
  if (!address || typeof address === 'string') {
    await mcp.close().catch(() => undefined)
    throw new Error('AI MCP server did not acquire a TCP port')
  }
  const port = (address as AddressInfo).port
  let closed = false

  return {
    host: '127.0.0.1',
    port,
    url: `http://127.0.0.1:${port}/mcp`,
    token,
    getStats: () => ({ authorizedRequests }),
    async close(): Promise<void> {
      if (closed) return
      closed = true
      await Promise.allSettled([mcp.close(), transport.close()])
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve())
        httpServer.closeAllConnections()
      })
    },
  }
}
