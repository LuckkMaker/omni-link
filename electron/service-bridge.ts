import { spawn, execFile, type ChildProcess } from 'child_process'
import { dirname } from 'path'
import { resolveManagedBackend, type ManagedBackend } from './cli-backend'

export type ManagedService = 'esp' | 'bus'

export interface ServiceBackendStatus {
  running: boolean
  port: number | null
  error: string | null
}

export interface ServiceBridgeOptions {
  service: ManagedService
  protocol: number
  label: string
}

/** Build the child environment without changing the link bridge's legacy contract. */
export function buildServiceBackendEnv(
  base: NodeJS.ProcessEnv,
  ownerPid: number
): NodeJS.ProcessEnv {
  return {
    ...base,
    PYTHONUNBUFFERED: '1',
    OMNI_OWNER_PID: String(ownerPid)
  }
}

/** Parse the first JSON handshake line printed by the PyInstaller backend. */
export function parseHandshakePort(line: string): number | null {
  const trimmed = line.trim()
  if (!trimmed.startsWith('{')) return null
  try {
    const info = JSON.parse(trimmed) as { port?: unknown }
    if (
      typeof info.port === 'number' &&
      Number.isInteger(info.port) &&
      info.port > 0 &&
      info.port <= 65535
    ) {
      return info.port
    }
  } catch {
    // Not a handshake line; caller forwards it as a log line.
  }
  return null
}

/** Accept only the expected service/protocol/process identity. */
export function isExpectedBackend(
  payload: unknown,
  service: string,
  protocol: number,
  pid?: number
): boolean {
  if (!payload || typeof payload !== 'object') return false
  const info = payload as Record<string, unknown>
  if (info.status !== 'ok' || info.service !== service) return false
  if (Number(info.protocol) !== protocol) return false
  if (pid !== undefined && Number(info.pid) !== pid) return false
  return true
}

/**
 * Own a CLI-managed service backend for this Electron process.
 * This is intentionally separate from PythonBridge so the existing link/ARM
 * lifecycle remains untouched while OMNI Link gains additional services.
 */
export class ServiceBridge {
  private proc: ChildProcess | null = null
  private port: number | null = null
  private ready: Promise<number> | null = null
  private lastError: string | null = null

  constructor(private readonly options: ServiceBridgeOptions) {}

  getPort(): number | null {
    return this.port
  }

  getStatus(): ServiceBackendStatus {
    return {
      running:
        this.port !== null &&
        this.proc !== null &&
        this.proc.exitCode === null &&
        !this.proc.killed,
      port: this.port,
      error: this.lastError
    }
  }

  start(): Promise<number> {
    if (this.port !== null) return Promise.resolve(this.port)
    if (this.ready) return this.ready
    this.lastError = null
    const pending = this.launch()
    this.ready = pending
    pending.catch((error: unknown) => {
      this.lastError = error instanceof Error ? error.message : String(error)
      if (this.ready === pending) this.ready = null
    })
    return pending
  }

  stop(): void {
    const proc = this.proc
    this.proc = null
    this.port = null
    this.ready = null
    if (proc) this.terminate(proc)
  }

  private async launch(): Promise<number> {
    const { service, protocol, label } = this.options
    const managed: ManagedBackend | null = await resolveManagedBackend(service, protocol)
    if (!managed) {
      throw new Error(
        `未找到 OMNI CLI 管理的 ${service} backend bundle（protocol ${protocol}）。` +
          `请运行应用安装器，或执行 \`omni backend install <bundle.zip>\`。`
      )
    }
    return new Promise<number>((resolve, reject) => {
      const args = ['--port', '0']
      const proc = spawn(managed.executable, args, {
        cwd: dirname(managed.executable),
        env: buildServiceBackendEnv(process.env, process.pid),
        windowsHide: true
      })
      this.proc = proc

      let settled = false
      let stdoutBuffer = ''
      let timeout: ReturnType<typeof setTimeout> | null = null

      const failStart = (message: string): void => {
        if (settled) return
        settled = true
        if (timeout) {
          clearTimeout(timeout)
          timeout = null
        }
        this.lastError = message
        this.terminate(proc)
        if (this.proc === proc) {
          this.proc = null
          this.port = null
          this.ready = null
        }
        reject(new Error(message))
      }

      timeout = setTimeout(() => failStart(`${label} backend startup timeout (30s)`), 30000)

      const acceptPort = (port: number): void => {
        if (settled) return
        void this.waitForHealth(proc, port)
          .then(() => {
            if (settled || this.proc !== proc) return
            settled = true
            if (timeout) {
              clearTimeout(timeout)
              timeout = null
            }
            this.port = port
            this.lastError = null
            resolve(port)
          })
          .catch((error: unknown) => {
            const message = error instanceof Error ? error.message : String(error)
            failStart(`${label} backend health check failed: ${message}`)
          })
      }

      const handleLine = (rawLine: string): void => {
        const line = rawLine.trim()
        if (!line) return
        const port = parseHandshakePort(line)
        if (port !== null) {
          acceptPort(port)
          return
        }
        console.log(`[${label} Backend] ${line}`)
      }

      proc.stdout?.on('data', (data: Buffer) => {
        stdoutBuffer += data.toString('utf8')
        let newline = stdoutBuffer.indexOf('\n')
        while (newline !== -1) {
          const line = stdoutBuffer.slice(0, newline).replace(/\r$/, '')
          stdoutBuffer = stdoutBuffer.slice(newline + 1)
          handleLine(line)
          newline = stdoutBuffer.indexOf('\n')
        }
      })
      proc.stderr?.on('data', (data: Buffer) => {
        console.error(`[${label} Backend:ERR] ${data.toString().trim()}`)
      })
      proc.on('error', (error) => failStart(`${label} backend process error: ${error.message}`))
      proc.on('exit', (code) => {
        if (!settled) {
          failStart(`${label} backend exited before becoming ready (code ${code ?? 'unknown'})`)
          return
        }
        if (this.proc === proc) {
          this.proc = null
          this.port = null
          this.ready = null
          this.lastError = `${label} backend exited (code ${code ?? 'unknown'})`
        }
      })
    })
  }

  private async waitForHealth(proc: ChildProcess, port: number, timeoutMs = 15000): Promise<void> {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (this.proc !== proc || proc.exitCode !== null) {
        throw new Error(`${this.options.label} backend exited during startup`)
      }
      try {
        const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
          signal: AbortSignal.timeout(1000)
        })
        if (response.ok) {
          const info: unknown = await response.json()
          if (
            isExpectedBackend(
              info,
              this.options.service,
              this.options.protocol,
              proc.pid
            )
          ) {
            return
          }
        }
      } catch {
        // Backend is still binding its port.
      }
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    throw new Error(`${this.options.label} backend health check timeout (${timeoutMs}ms)`)
  }

  private terminate(proc: ChildProcess): void {
    if (!proc.pid) return
    if (process.platform === 'win32') {
      execFile('taskkill', ['/PID', String(proc.pid), '/T', '/F'], () => undefined)
      return
    }
    try {
      proc.kill('SIGTERM')
    } catch {
      // Process may already be gone.
    }
  }
}
