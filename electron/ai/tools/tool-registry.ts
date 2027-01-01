import { z } from 'zod'
import { AI_CONFIRM_TICKET_TTL_MS, type AiToolRisk } from '../../../src/shared/ai'

export interface HostToolDefinition {
  name: string
  title: string
  description: string
  risk: AiToolRisk
  schema: z.ZodType
  summarize: (args: Record<string, unknown>) => string
  target: (args: Record<string, unknown>) => string
  execute: (args: Record<string, unknown>) => Promise<unknown>
}

export type HostToolErrorCode = 'unknown_tool' | 'invalid_args' | 'approval_required' | 'tool_failed'

export type HostToolOutcome =
  | { ok: true; data: unknown }
  | { ok: false; code: HostToolErrorCode; message: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue)
  if (isRecord(value)) {
    const result: Record<string, unknown> = {}
    for (const key of Object.keys(value).sort()) result[key] = sortValue(value[key])
    return result
  }
  return value
}

/** 参数规范化摘要：键排序，绑定到确认票据，保证参数顺序不影响匹配 */
export function stableArgumentsJson(args: Record<string, unknown>): string {
  return JSON.stringify(sortValue(args))
}

export function toolJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema) as Record<string, unknown>
  delete json.$schema
  return json
}

/**
 * 宿主工具注册表：
 * - 只暴露宿主声明的工具，参数必须通过 zod schema 校验；
 * - 破坏性工具执行前必须持有宿主确认后签发的短时票据（工具+规范化参数绑定、一次性、有过期）；
 * - 票据由可信的 Agent 运行时在用户确认后签发，MCP 工具调用在这里消费。
 */
export class HostToolRegistry {
  private readonly tools = new Map<string, HostToolDefinition>()
  private readonly approvals = new Map<string, number>()

  constructor(
    tools: HostToolDefinition[],
    private readonly now: () => number = () => Date.now()
  ) {
    for (const tool of tools) this.tools.set(tool.name, tool)
  }

  list(): HostToolDefinition[] {
    return Array.from(this.tools.values())
  }

  get(name: string): HostToolDefinition | undefined {
    return this.tools.get(name)
  }

  parse(
    name: string,
    rawArgs: unknown
  ):
    | { ok: true; tool: HostToolDefinition; args: Record<string, unknown> }
    | { ok: false; code: 'unknown_tool' | 'invalid_args'; message: string } {
    const tool = this.tools.get(name)
    if (!tool) return { ok: false, code: 'unknown_tool', message: `未知工具：${name}` }
    try {
      const parsed = tool.schema.safeParse(rawArgs ?? {})
      if (!parsed.success) {
        const detail = parsed.error.issues
          .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
          .join('; ')
        return {
          ok: false,
          code: 'invalid_args',
          message: `工具参数无效：${detail || '格式不正确'}`,
        }
      }
      return { ok: true, tool, args: (parsed.data ?? {}) as Record<string, unknown> }
    } catch (error) {
      return {
        ok: false,
        code: 'invalid_args',
        message: `工具参数无效：${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  private ticketKey(name: string, args: Record<string, unknown>): string {
    return `${name}:${stableArgumentsJson(args)}`
  }

  private cleanupApprovals(): void {
    const now = this.now()
    for (const [key, expiresAt] of Array.from(this.approvals.entries())) {
      if (expiresAt <= now) this.approvals.delete(key)
    }
  }

  /** 用户确认后签发一次性票据（仅可信运行时调用） */
  issueApproval(name: string, args: Record<string, unknown>): void {
    this.cleanupApprovals()
    this.approvals.set(this.ticketKey(name, args), this.now() + AI_CONFIRM_TICKET_TTL_MS)
  }

  private consumeApproval(name: string, args: Record<string, unknown>): boolean {
    this.cleanupApprovals()
    const key = this.ticketKey(name, args)
    const expiresAt = this.approvals.get(key)
    if (expiresAt === undefined) return false
    this.approvals.delete(key)
    return expiresAt > this.now()
  }

  revokeApprovals(): void {
    this.approvals.clear()
  }

  /** MCP Server 工具 handler 的入口：校验参数与确认票据后执行 */
  async invoke(name: string, rawArgs: unknown): Promise<HostToolOutcome> {
    const parsed = this.parse(name, rawArgs)
    if (!parsed.ok) return parsed
    const { tool, args } = parsed
    if (tool.risk === 'destructive' && !this.consumeApproval(name, args)) {
      return {
        ok: false,
        code: 'approval_required',
        message: '该工具需要宿主确认，确认通过后才能执行',
      }
    }
    try {
      const data = await tool.execute(args)
      return { ok: true, data }
    } catch (error) {
      return {
        ok: false,
        code: 'tool_failed',
        message: error instanceof Error ? error.message : String(error),
      }
    }
  }
}
