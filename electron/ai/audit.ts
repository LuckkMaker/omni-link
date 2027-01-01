import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import type { AiToolRisk } from '../../src/shared/ai'

export type AiAuditDecision =
  | 'executed'
  | 'denied'
  | 'expired'
  | 'cancelled'
  | 'unavailable'
  | 'invalid'
  | 'error'

export interface AiAuditRecord {
  timestamp: string
  toolName: string
  risk: AiToolRisk
  /** 规范化参数 JSON（截断，不含 API Key/令牌） */
  arguments: string
  summary: string
  decision: AiAuditDecision
  result?: string
  durationMs?: number
}

export interface AiAuditSink {
  append: (record: AiAuditRecord) => void
}

/** append-only JSONL 审计文件（位于 userData/ai/audit.jsonl） */
export class FileAuditLog implements AiAuditSink {
  constructor(private readonly filePath: string) {}

  append(record: AiAuditRecord): void {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true })
      appendFileSync(this.filePath, JSON.stringify(record) + '\n', 'utf-8')
    } catch (error) {
      console.error(
        '[AI Audit] write failed:',
        error instanceof Error ? error.message : String(error)
      )
    }
  }
}
