import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import type { AiToolRisk } from '../../src/shared/ai'
import type { McpServerHandle } from './mcp-server'
import { toolJsonSchema, type HostToolRegistry } from './tools/tool-registry'

export interface AgentToolDefinition {
  name: string
  title: string
  description: string
  risk: AiToolRisk
  inputSchema: Record<string, unknown>
}

export type AgentToolPrepareResult =
  | { ok: true; toolName: string; args: Record<string, unknown> }
  | { ok: false; code: string; message: string }

export type AgentToolCallResult =
  | { ok: true; text: string }
  | { ok: false; code: string; message: string }

/** Agent 运行时使用的工具面（内部 Agent 也通过 MCP Client 调用工具） */
export interface AgentToolkit {
  listTools: () => Promise<AgentToolDefinition[]>
  prepare: (name: string, rawArgs: unknown) => AgentToolPrepareResult
  riskOf: (name: string) => AiToolRisk | null
  titleOf: (name: string) => string
  summarize: (name: string, args: Record<string, unknown>) => string
  target: (name: string, args: Record<string, unknown>) => string
  issueApproval: (name: string, args: Record<string, unknown>) => void
  revokeApprovals: () => void
  callTool: (name: string, args: Record<string, unknown>) => Promise<AgentToolCallResult>
  dispose: () => Promise<void> | void
}

/**
 * 内部 Agent 工具适配器：连接本机 MCP Server 的 Client。
 * 工具的风险/摘要/参数校验来自宿主登记表，真正执行经 MCP Client -> Server -> Registry。
 */
export class AgentTools implements AgentToolkit {
  private constructor(
    private readonly registry: HostToolRegistry,
    private readonly client: Client,
    private readonly server: McpServerHandle
  ) {}

  static async connect(
    registry: HostToolRegistry,
    server: McpServerHandle,
    options: { clientName?: string; clientVersion?: string } = {}
  ): Promise<AgentTools> {
    const client = new Client({
      name: options.clientName ?? 'omni-link-ai',
      version: options.clientVersion ?? '0.5.21',
    })
    const transport = new StreamableHTTPClientTransport(new URL(server.url), {
      requestInit: {
        headers: { Authorization: `Bearer ${server.token}` },
      },
    })
    await client.connect(transport)
    return new AgentTools(registry, client, server)
  }

  async listTools(): Promise<AgentToolDefinition[]> {
    const result = await this.client.listTools()
    const tools: AgentToolDefinition[] = []
    for (const remote of result.tools) {
      const host = this.registry.get(remote.name)
      if (!host) continue
      tools.push({
        name: host.name,
        title: host.title,
        description: host.description,
        risk: host.risk,
        inputSchema: toolJsonSchema(host.schema),
      })
    }
    return tools
  }

  prepare(name: string, rawArgs: unknown): AgentToolPrepareResult {
    const parsed = this.registry.parse(name, rawArgs)
    if (!parsed.ok) return { ok: false, code: parsed.code, message: parsed.message }
    return { ok: true, toolName: name, args: parsed.args }
  }

  riskOf(name: string): AiToolRisk | null {
    return this.registry.get(name)?.risk ?? null
  }

  titleOf(name: string): string {
    return this.registry.get(name)?.title ?? name
  }

  summarize(name: string, args: Record<string, unknown>): string {
    const tool = this.registry.get(name)
    return tool ? tool.summarize(args) : name
  }

  target(name: string, args: Record<string, unknown>): string {
    const tool = this.registry.get(name)
    return tool ? tool.target(args) : name
  }

  issueApproval(name: string, args: Record<string, unknown>): void {
    this.registry.issueApproval(name, args)
  }

  revokeApprovals(): void {
    this.registry.revokeApprovals()
  }

  async callTool(
    name: string,
    args: Record<string, unknown>
  ): Promise<AgentToolCallResult> {
    try {
      const result = await this.client.callTool({ name, arguments: args })
      const content = 'content' in result && Array.isArray(result.content) ? result.content : []
      const texts: string[] = []
      for (const item of content) {
        if (
          item &&
          typeof item === 'object' &&
          'type' in item &&
          item.type === 'text' &&
          'text' in item &&
          typeof item.text === 'string'
        ) {
          texts.push(item.text)
        }
      }
      const text = texts.join('\n')
      const isError = 'isError' in result && result.isError === true
      if (isError) {
        return { ok: false, code: 'tool_failed', message: text || '工具执行失败' }
      }
      return { ok: true, text: text || JSON.stringify(result ?? null) }
    } catch (error) {
      return {
        ok: false,
        code: 'tool_failed',
        message: error instanceof Error ? error.message : String(error),
      }
    }
  }

  async dispose(): Promise<void> {
    await this.client.close().catch(() => undefined)
    await this.server.close().catch(() => undefined)
  }
}
