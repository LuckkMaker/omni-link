import { spawn, execFile, ChildProcess } from 'child_process'
import { join } from 'path'
import { existsSync, readFileSync } from 'fs'
import { linkBackendDataDir, resolveManagedLinkBackend } from './cli-backend'

interface PythonStatus {
  running: boolean
  port: number | null
}

/**
 * 管理 Python 后端子进程的生命周期。
 *
 * 启动流程：
 * 1. spawn Python 子进程运行 server.py
 * 2. Python 后端输出首行 JSON {"port": 12345} 表示就绪
 * 3. Electron 读取端口并通过 IPC 暴露给渲染进程
 */
export class PythonBridge {
  private proc: ChildProcess | null = null
  private port: number | null = null
  private ready: Promise<number> | null = null

  getPort(): number | null {
    return this.port
  }

  getStatus(): PythonStatus {
    return {
      running: this.proc !== null && !this.proc.killed && this.port !== null,
      port: this.port
    }
  }

  /**
   * 启动 Python 后端，返回监听端口。
   * 如果已经在运行，直接返回已知端口。
   */
  start(): Promise<number> {
    if (this.port) return Promise.resolve(this.port)
    if (this.ready) return this.ready

    this.ready = this.prepareBackend().then(({ executable, scriptPath, managed }) =>
      this.launchBackend(executable, scriptPath, managed)
    )
    return this.ready
  }

  /**
   * 解析本次启动使用的 backend。
   * 始终优先用 OMNI CLI 管理的 link bundle；只有开发态显式提供
   * OMNI_BACKEND_DIR/外部源码目录时才用 `python server.py`。
   * 应用不再携带私有 backend 副本，生产态没有 CLI bundle 时直接报错，
   * 由安装器保证 CLI 与 bundle 已安装。
   */
  private async prepareBackend(): Promise<{
    executable: string
    scriptPath: string | null
    managed: boolean
  }> {
    const managed = await resolveManagedLinkBackend()
    if (managed) {
      console.log(
        `[PythonBridge] Using CLI-managed link backend ${managed.version}: ${managed.executable}`
      )
      return { executable: managed.executable, scriptPath: null, managed: true }
    }
    const isDev = !!process.env.ELECTRON_RENDERER_URL
    if (isDev) {
      const scriptPath = this.findScript()
      if (scriptPath) {
        const executable = this.findPython()
        if (executable) {
          return { executable, scriptPath, managed: false }
        }
      }
    }
    throw new Error(
      '未找到 OMNI CLI 管理的 link backend bundle（protocol 2）。请运行 OMNI Link 安装器，或先执行 `omni backend install <bundle.zip>`；开发态也可用 OMNI_BACKEND_DIR 指向 backend 源码。'
    )
  }

  private launchBackend(
    executable: string,
    scriptPath: string | null,
    managed: boolean
  ): Promise<number> {
    return new Promise<number>((resolve, reject) => {
      const isDev = !!process.env.ELECTRON_RENDERER_URL
      const pythonExe = executable

      // 开发模式端口来源：环境变量 OMNI_BACKEND_PORT > backend.config.json > 默认 8765；生产模式用 0（自动分配）
      const portArg = isDev ? String(this.resolveDevPort()) : '0'

      // PyInstaller exe 不需要 scriptPath 参数；开发模式需要 server.py
      const args: string[] = []
      let cwd: string
      if (scriptPath) {
        // 开发模式：python server.py --port <port>
        args.push(scriptPath, '--port', portArg)
        cwd = join(scriptPath, '..')
      } else {
        // 生产模式：omni-link-backend.exe --port 0
        args.push('--port', portArg)
        cwd = join(pythonExe, '..')
      }

      this.proc = spawn(pythonExe, args, {
        cwd,
        env: {
          ...(managed ? this.managedBackendEnv() : { ...process.env, PYTHONUNBUFFERED: '1' }),
          OMNI_OWNER_PID: String(process.pid)
        },
        windowsHide: true
      })

      let resolved = false
      const timeout = setTimeout(() => {
        if (!resolved) {
          resolved = true
          this.terminate(this.proc)
          this.proc = null
          this.ready = null
          reject(new Error('Python backend startup timeout (30s)'))
        }
      }, 30000)

      this.proc.stdout?.on('data', (data: Buffer) => {
        const text = data.toString().trim()
        if (!resolved && text.startsWith('{')) {
          // 首行 JSON 包含端口信息（此时 uvicorn 可能还没开始监听，需再做健康检查）
          try {
            const info = JSON.parse(text)
            if (info.port) {
              resolved = true
              clearTimeout(timeout)
              const spawned = this.proc
              this.waitForHealth(info.port)
                .then(() => {
                  this.port = info.port
                  resolve(info.port)
                })
                .catch((err: Error) => {
                  this.terminate(spawned)
                  this.proc = null
                  this.port = null
                  this.ready = null
                  reject(err)
                })
              return
            }
          } catch {
            // 非 JSON，当作普通日志处理
          }
        }
        // 后续日志转发到主进程控制台
        console.log(`[Python] ${text}`)
      })

      this.proc.stderr?.on('data', (data: Buffer) => {
        console.error(`[Python:ERR] ${data.toString().trim()}`)
      })

      this.proc.on('error', (err) => {
        console.error('[Python] process error:', err)
        if (!resolved) {
          resolved = true
          clearTimeout(timeout)
          reject(err)
        }
      })

      this.proc.on('exit', (code) => {
        console.log(`[Python] process exited with code ${code}`)
        this.proc = null
        this.port = null
        this.ready = null
      })
    })
  }

  /**
   * CLI 管理的 link bundle 是共享 store 中的不可变版本，用户库/Pack 不能写进去。
   * 与 CLI 的 settings.backend_data_dir('link') 保持一致：
   * OMNI_DATA_DIR > %LOCALAPPDATA%\omni-link\data（或状态目录下的 data）。
   */
  private managedBackendEnv(): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...process.env, PYTHONUNBUFFERED: '1' }
    const dataDir = linkBackendDataDir(env, process.platform)
    if (!dataDir) return env
    env.OMNI_DATA_DIR = dataDir
    return env
  }

  /** 停止 Python 后端（连同其派生的子进程一起终止） */
  stop(): void {
    if (this.proc) {
      this.terminate(this.proc)
      this.proc = null
      this.port = null
      this.ready = null
    }
  }

  /**
   * 重启 Python 后端（例如被 `omni backend stop` 关闭后手动恢复）。
   * 先等待旧进程真正退出，再拉起新进程，避免开发模式固定端口被占用。
   */
  async restart(): Promise<PythonStatus> {
    await this.stopAndWait()
    this.proc = null
    this.port = null
    this.ready = null
    const port = await this.start()
    return { running: true, port }
  }

  /** 终止当前子进程及其子进程，并等待退出 */
  private async stopAndWait(): Promise<void> {
    const proc = this.proc
    if (!proc) return
    this.terminate(proc)
    await this.waitForExit(proc, 5000)
    if (proc.exitCode === null && proc.signalCode === null) {
      try {
        proc.kill('SIGKILL')
      } catch {
        // 进程可能已退出
      }
      await this.waitForExit(proc, 2000)
    }
  }

  /**
   * 终止进程树。
   * Windows 上 venv/uv 的 python.exe 启动器会再派生真正跑 uvicorn 的子进程，
   * 只杀父进程会留下子进程继续占用端口，因此必须用 taskkill /T 递归终止。
   */
  private terminate(proc: ChildProcess | null): void {
    if (!proc || !proc.pid) return
    if (process.platform === 'win32') {
      execFile('taskkill', ['/PID', String(proc.pid), '/T', '/F'], () => {
        // 进程可能已退出，忽略错误
      })
      return
    }
    try {
      proc.kill('SIGTERM')
    } catch {
      // 进程可能已退出
    }
  }

  /** 等待后端 /api/health 就绪，确认监听端口属于本次启动的 link 服务 */
  private async waitForHealth(port: number, timeoutMs = 15000): Promise<void> {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (!this.proc || this.proc.exitCode !== null) {
        throw new Error('Python backend exited during startup')
      }
      try {
        const res = await fetch(`http://127.0.0.1:${port}/api/health`, {
          signal: AbortSignal.timeout(1000)
        })
        if (res.ok) {
          try {
            const health = (await res.json()) as { status?: unknown; service?: unknown } | null
            if (health?.status === 'ok' && health?.service === 'link') return
          } catch {
            // 非 JSON（例如启动中的错误页），继续等待
          }
        }
      } catch {
        // 尚未监听，继续等待
      }
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    throw new Error(
      `Python backend health check timeout (${timeoutMs}ms): /api/health did not report service "link" with status "ok"`
    )
  }

  private waitForExit(proc: ChildProcess, timeoutMs: number): Promise<void> {
    if (proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve()
    return new Promise<void>((resolve) => {
      let settled = false
      const finish = (): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve()
      }
      const timer = setTimeout(finish, timeoutMs)
      proc.once('exit', finish)
    })
  }

  /**
   * 解析开发模式后端端口。
   * 优先级：环境变量 OMNI_BACKEND_PORT > backend.config.json 的 backendPort > 默认 8765。
   */
  private resolveDevPort(): number {
    const envPort = Number(process.env.OMNI_BACKEND_PORT)
    if (Number.isInteger(envPort) && envPort > 0) return envPort

    const root = this.getProjectRoot()
    const configPath = join(root, 'backend.config.json')
    try {
      if (existsSync(configPath)) {
        const config = JSON.parse(readFileSync(configPath, 'utf-8'))
        const port = Number(config.backendPort)
        if (Number.isInteger(port) && port > 0) return port
      }
    } catch (err) {
      console.warn('[PythonBridge] invalid backend.config.json, using default port:', err)
    }
    return 8765
  }

  /**
   * 获取项目根目录。
   * 开发模式下 __dirname 是 out/main/，需要向上两级；
   * 生产模式下使用 process.resourcesPath。
   */
  private getProjectRoot(): string {
    const isDev = !!process.env.ELECTRON_RENDERER_URL
    if (isDev) {
      // __dirname = <project>/out/main or <project>/electron
      // 向上查找直到找到后端入口（vendor/omni-backend 子模块优先，兼容旧 python/ 布局）
      let dir = __dirname
      for (let i = 0; i < 5; i++) {
        if (this.findDevBackendScript(dir) || existsSync(join(dir, 'package.json'))) return dir
        dir = join(dir, '..')
      }
    }
    return process.resourcesPath ?? __dirname
  }

  /**
   * 开发态后端入口候选路径（按优先级）：
   *
   * 1. `OMNI_BACKEND_DIR`（显式指定后端目录；既接受服务目录 `<dir>/server.py`，
   *    也接受后端仓库根 `<dir>/link/server.py`）；
   * 2. 旧布局兜底：`<repo>/python/server.py`（仅开发态过渡）。
   * 应用仓库不再带 backend 子模块。
   */
  private devBackendCandidates(root: string): string[] {
    const candidates: string[] = []
    const explicit = process.env.OMNI_BACKEND_DIR
    if (explicit) {
      candidates.push(join(explicit, 'server.py'))
      candidates.push(join(explicit, 'link', 'server.py'))
    }
    candidates.push(join(root, 'python', 'server.py'))
    return candidates
  }

  private findDevBackendScript(root: string): string | null {
    for (const candidate of this.devBackendCandidates(root)) {
      if (existsSync(candidate)) return candidate
    }
    return null
  }

  private findPython(): string | null {
    const root = this.getProjectRoot()

    // 优先使用项目虚拟环境（开发模式）
    const venvPython = join(root, '.venv', 'Scripts', 'python.exe')
    if (existsSync(venvPython)) {
      console.log(`[PythonBridge] Using venv Python: ${venvPython}`)
      return venvPython
    }

    // 系统 Python（可能缺少 libusb_package，不推荐）
    console.warn('[PythonBridge] venv Python not found, falling back to system Python')
    return 'python'
  }

  private findScript(): string | null {
    const root = this.getProjectRoot()

    // 开发模式：仅外部源码目录（OMNI_BACKEND_DIR 或旧 python/ 布局）。
    const devPath = this.findDevBackendScript(root)
    if (devPath) return devPath

    return null
  }
}
