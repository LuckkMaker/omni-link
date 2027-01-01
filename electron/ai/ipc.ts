import { app, ipcMain, safeStorage, type BrowserWindow } from 'electron'
import { join } from 'node:path'
import type {
  AiConfirmationResponse,
  AiProviderSettings,
  AiRetryRequest,
  AiSendMessageRequest,
} from '../../src/shared/ai'
import { AgentTools } from './agent-tools'
import { FileAuditLog } from './audit'
import { CredentialVault } from './credential-vault'
import { toAiErrorInfo } from './errors'
import { startAiMcpServer, type McpServerHandle } from './mcp-server'
import { AiRuntime } from './runtime'
import { SessionStore } from './session-store'
import { FileSettingsStore } from './settings-store'
import { createHostTools, type HostBridgeAccess } from './tools/host-tools'
import { HostToolRegistry } from './tools/tool-registry'

export interface AiIpcOptions {
  getWindow: () => BrowserWindow | null
  hostAccess: HostBridgeAccess
}

/**
 * 注册 AI IPC 并启动本机 MCP Server / Client。
 * MCP 启动失败时降级为纯对话（不阻断应用启动与步骤 03 的对话能力）。
 */
export async function setupAiIpc(options: AiIpcOptions): Promise<AiRuntime> {
  const dataDir = join(app.getPath('userData'), 'ai')
  const audit = new FileAuditLog(join(dataDir, 'audit.jsonl'))
  const sessionStore = new SessionStore(join(dataDir, 'sessions.json'))

  let tools: AgentTools | undefined
  let mcpServer: McpServerHandle | null = null
  try {
    const registry = new HostToolRegistry(createHostTools(options.hostAccess))
    mcpServer = await startAiMcpServer(registry)
    tools = await AgentTools.connect(registry, mcpServer)
  } catch (error) {
    console.error(
      '[AI] MCP server unavailable; agent tools disabled:',
      error instanceof Error ? error.message : error
    )
    if (mcpServer) await mcpServer.close().catch(() => undefined)
    mcpServer = null
    tools = undefined
  }

  const runtime = new AiRuntime({
    settingsStore: new FileSettingsStore(join(dataDir, 'settings.json')),
    credentialVault: new CredentialVault({
      filePath: join(dataDir, 'credentials.json'),
      safeStorage,
    }),
    sessionStore,
    emit: (event) => {
      const win = options.getWindow()
      if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return
      win.webContents.send('ai:event', event)
    },
    tools,
    audit,
    isUiAvailable: () => {
      const win = options.getWindow()
      return Boolean(win && !win.isDestroyed() && !win.webContents.isDestroyed())
    },
  })

  ipcMain.handle('ai:get-settings', () => runtime.getSettings())
  ipcMain.handle('ai:save-settings', async (_event, settings: AiProviderSettings) => {
    try {
      return { ok: true as const, snapshot: await runtime.saveSettings(settings) }
    } catch (error) {
      return { ok: false as const, error: toAiErrorInfo(error) }
    }
  })
  ipcMain.handle('ai:set-api-key', (_event, apiKey: unknown) =>
    runtime.setApiKey(typeof apiKey === 'string' ? apiKey : '')
  )
  ipcMain.handle('ai:clear-api-key', () => runtime.clearApiKey())
  ipcMain.handle('ai:list-models', () => runtime.listModels())
  ipcMain.handle('ai:get-sessions', () => runtime.getSessions())
  ipcMain.handle('ai:delete-session', (_event, sessionId: unknown) =>
    runtime.deleteSession(typeof sessionId === 'string' ? sessionId : '')
  )
  ipcMain.handle('ai:send-message', (_event, request: AiSendMessageRequest) =>
    runtime.sendMessage(request)
  )
  ipcMain.handle('ai:retry', (_event, request: AiRetryRequest) => runtime.retry(request))
  ipcMain.handle('ai:cancel-run', (_event, runId: unknown) =>
    runtime.cancelRun(typeof runId === 'string' ? runId : '')
  )
  ipcMain.handle('ai:respond-confirmation', (_event, response: AiConfirmationResponse) =>
    runtime.respondConfirmation(response)
  )

  return runtime
}
