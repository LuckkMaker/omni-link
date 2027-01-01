// OMNI Link
// Copyright (c) 2026 LuckkMaker
// SPDX-License-Identifier: MIT

import { app, BrowserWindow, ipcMain, shell, dialog, clipboard, nativeTheme } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { execFile, spawn } from 'child_process'
import { PythonBridge } from './python-bridge'
import { ServiceBridge } from './service-bridge'
import { findBundledBackend } from './backend-runtime'
import { setupAiIpc } from './ai/ipc'
import type { AiRuntime } from './ai/runtime'

let mainWindow: BrowserWindow | null = null
let pythonBridge: PythonBridge | null = null
let espBridge: ServiceBridge | null = null
let aiRuntime: AiRuntime | null = null

// 启动窗口（Splash）状态：解码完成 + 主窗口就绪 + 应用页面首帧完成 后才关闭
let splashWindow: BrowserWindow | null = null
let splashDone = false
let mainReady = false
// 主界面 React 首帧已绘制（由渲染进程通过 app:ready 通知）
let appReady = false
// 启动窗口至少展示 2s（从窗口真正显示开始计时），避免解码刚结束就切走
const SPLASH_MIN_VISIBLE_MS = 2000
let splashShownAt = 0
let splashCloseTimer: ReturnType<typeof setTimeout> | null = null

/** 读取 package.json 的 author 字段，用于启动界面右下角展示 */
function getPackageAuthor(): string {
  try {
    const pkg = JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf-8')) as {
      author?: unknown
    }
    return typeof pkg.author === 'string' ? pkg.author : ''
  } catch {
    return ''
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch] as string))
}

function createSplashWindow(): void {
  const version = app.getVersion()
  const author = getPackageAuthor()

  splashWindow = new BrowserWindow({
    width: 400,
    height: 220,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    center: true,
    skipTaskbar: true,
    // 主窗口 show() 后会盖住普通窗口，启动页需保持置顶直到应用页面真正就绪
    alwaysOnTop: true,
    // 浅色机械铭牌启动界面，窗口底色与页面中性浅灰一致，避免启动白闪
    backgroundColor: '#f5f5f5',
    webPreferences: {
      preload: join(__dirname, '../preload/splash.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  splashWindow.once('ready-to-show', () => {
    splashWindow?.show()
    splashShownAt = Date.now()
    // 窗口真正显示后再开始解码，避免动画在首帧前就跑完
    splashWindow?.webContents.send('splash:start')
  })

  // 启动期禁止手动关闭（如 Alt+F4），避免唯一窗口关闭导致应用直接退出
  splashWindow.on('close', (event) => {
    if (!mainReady) event.preventDefault()
  })
  splashWindow.on('closed', () => {
    splashWindow = null
    if (splashCloseTimer) {
      clearTimeout(splashCloseTimer)
      splashCloseTimer = null
    }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    const params = new URLSearchParams({ version, author })
    splashWindow.loadURL(
      `${process.env['ELECTRON_RENDERER_URL']}/splash.html?${params.toString()}`
    )
  } else {
    splashWindow.loadFile(join(__dirname, '../renderer/splash.html'), {
      query: { version, author }
    })
  }
}

function closeSplash(): void {
  if (!splashWindow || splashWindow.isDestroyed()) return
  splashWindow.destroy()
  splashWindow = null
}

/** 解码完成、主窗口就绪且应用页面首帧完成后，满足最短展示时长再关闭启动窗口 */
function maybeCloseSplash(): void {
  if (!splashWindow || splashWindow.isDestroyed()) return
  if (!mainReady || !splashDone || !appReady) return

  const elapsed = splashShownAt ? Date.now() - splashShownAt : SPLASH_MIN_VISIBLE_MS
  const remaining = Math.max(0, SPLASH_MIN_VISIBLE_MS - elapsed)
  if (remaining === 0) {
    closeSplash()
    return
  }
  if (splashCloseTimer) return

  splashCloseTimer = setTimeout(() => {
    splashCloseTimer = null
    if (mainReady && splashDone && appReady) closeSplash()
  }, remaining)
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    show: false,
    frame: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0a0a0a' : '#fafafa',
    autoHideMenuBar: true,
    title: `OMNI Link v${app.getVersion()}`,
    icon: join(__dirname, '../../assets/images/icon.png'),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainReady = true
    mainWindow?.show()
    maybeCloseSplash()
    // 开发态 Vite 冷启动可能明显超过 6s；启动页必须保留到 React 真正上报首帧，
    // 否则会提前关掉启动页，露出尚未渲染的空白主窗口。
    setTimeout(() => {
      if (!appReady) {
        console.warn('[Main] renderer has not reported app:ready yet; keeping splash visible')
      }
    }, 6000)
  })

  const showRendererLoadError = (title: string, detail: string): void => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    console.error(`[Main] ${title}: ${detail}`)
    const html = `<!doctype html><meta charset="utf-8"><title>OMNI Link</title>` +
      `<body style="font-family:Segoe UI,Microsoft YaHei,sans-serif;padding:32px;color:#222">` +
      `<h2 style="margin:0 0 12px">OMNI Link 页面加载失败</h2>` +
      `<p style="white-space:pre-wrap;color:#666">${escapeHtml(title)}\n${escapeHtml(detail)}</p>` +
      `</body>`
    mainReady = true
    appReady = true
    mainWindow.show()
    void mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
      .finally(() => maybeCloseSplash())
  }

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    // -3 (ERR_ABORTED) is a normal navigation cancellation (e.g. dev reloads).
    if (!isMainFrame || errorCode === -3) return
    showRendererLoadError('页面加载失败', `${errorDescription} (${errorCode})\n${validatedURL}`)
  })
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return
    showRendererLoadError('渲染进程异常退出', details.reason)
  })

  // 自绘标题栏：窗口最大化状态同步给渲染进程（切换最大化/还原图标）
  mainWindow.on('maximize', () => mainWindow?.webContents.send('window:maximized-changed', true))
  mainWindow.on('unmaximize', () => mainWindow?.webContents.send('window:maximized-changed', false))
  mainWindow.on('closed', () => {
    // 窗口关闭时拒绝待确认的破坏性工具，避免无人确认时继续执行
    aiRuntime?.handleWindowUnavailable()
    mainWindow = null
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

async function startPythonBackend(): Promise<void> {
  pythonBridge = new PythonBridge()
  try {
    const port = await pythonBridge.start()
    console.log(`[Python Backend] started on port ${port}`)
  } catch (err) {
    console.error('[Python Backend] failed to start:', err)
  }
}

/**
 * ESP 后端不在启动时常驻：首次获取端口（打开设备配置、扫描通道、调用 ESP API）时再启动。
 * 失败只影响 ESP 路径，不阻塞 ARM/link。
 */
async function ensureEspBackendPort(): Promise<number | null> {
  if (espBridge?.getPort()) return espBridge.getPort()
  if (!espBridge) espBridge = new ServiceBridge({ service: 'esp', protocol: 1, label: 'ESP' })
  try {
    return await espBridge.start()
  } catch (err) {
    console.error('[ESP Backend] failed to start:', err)
    return null
  }
}

function getEspBackendStatus(): {
  available: boolean
  running: boolean
  port: number | null
  error: string | null
} {
  return {
    available: findBundledBackend('esp') !== null,
    ...(espBridge?.getStatus() ?? { running: false, port: null, error: null })
  }
}

/**
 * 解析随安装包分发的 tools/ 目录。
 * 生产：<安装目录>/tools（electron-builder extraFiles 复制到应用根）。
 * 开发：仓库根/tools。
 */
function resolveToolsDir(): string | null {
  const candidates = app.isPackaged
    ? [join(process.resourcesPath, '..', 'tools')]
    : [join(process.cwd(), 'tools'), join(__dirname, '..', '..', 'tools')]
  return candidates.find((path) => existsSync(path)) ?? null
}

/** 读取 OMNI CLI 安装包写入的安装目录（HKCU\Software\OMNI\CLI\InstallDir） */
function readCliInstallDirFromRegistry(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      'reg',
      ['query', 'HKCU\\Software\\OMNI\\CLI', '/v', 'InstallDir'],
      { windowsHide: true },
      (err, stdout) => {
        if (err || !stdout) {
          resolve(null)
          return
        }
        const match = stdout.match(/InstallDir\s+REG_SZ\s+(.+)/)
        resolve(match ? match[1].trim() : null)
      }
    )
  })
}

/** 查找 OMNI CLI 安装目录：注册表 → 默认安装路径 */
async function resolveCliInstallDir(): Promise<string | null> {
  const candidates: string[] = []
  const regDir = await readCliInstallDirFromRegistry()
  if (regDir) candidates.push(regDir)
  if (process.env.LOCALAPPDATA) {
    candidates.push(join(process.env.LOCALAPPDATA, 'Programs', 'OMNI CLI'))
  }
  return candidates.find((dir) => existsSync(join(dir, 'bin', 'omni.exe'))) ?? null
}

/** 启动独立进程并等待 spawn 结果（detached 时 ENOENT 等错误是异步事件，需监听） */
function spawnDetached(cmd: string, args: string[], cwd: string, windowsHide: boolean): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const child = spawn(cmd, args, { cwd, detached: true, stdio: 'ignore', windowsHide })
      child.once('error', () => resolve(false))
      child.once('spawn', () => {
        child.unref()
        resolve(true)
      })
    } catch {
      resolve(false)
    }
  })
}

interface DialogOptions {
  extensions?: string[]
  title?: string
  /** 路径记忆分组键：同一 key 的对话框共享上次打开目录 */
  pathKey?: string
}

// 文件选择对话框的路径记忆（存于 userData/dialog-paths.json，按 pathKey 分组）
let dialogDirs: Record<string, string> | null = null

function dialogDirsFile(): string {
  return join(app.getPath('userData'), 'dialog-paths.json')
}

function loadDialogDirs(): Record<string, string> {
  if (dialogDirs) return dialogDirs
  try {
    const raw = JSON.parse(readFileSync(dialogDirsFile(), 'utf-8')) as Record<string, string>
    dialogDirs = raw && typeof raw === 'object' ? raw : {}
  } catch {
    dialogDirs = {}
  }
  return dialogDirs
}

/** 返回可用的上次目录，目录已不存在时回落到系统默认位置 */
function getRememberedDir(key: string): string | undefined {
  const dir = loadDialogDirs()[key]
  return dir && existsSync(dir) ? dir : undefined
}

function rememberDir(key: string, filePath: string): void {
  const dir = dirname(filePath)
  if (!dir || !existsSync(dir)) return
  const dirs = loadDialogDirs()
  if (dirs[key] === dir) return
  dirs[key] = dir
  try {
    writeFileSync(dialogDirsFile(), JSON.stringify(dirs, null, 2), 'utf-8')
  } catch (err) {
    console.error('[Dialog] 保存路径记忆失败:', err)
  }
}

app.whenReady().then(async () => {
  // 先展示启动窗口，覆盖 Python 后端启动期间的空窗期
  createSplashWindow()

  // 解码完成事件可能早于后端启动完成，监听必须在 await 之前注册
  ipcMain.on('splash:done', () => {
    splashDone = true
    maybeCloseSplash()
  })

  // 主界面 React 首帧绘制完成后才允许关闭启动窗口，避免露出空白应用页
  ipcMain.on('app:ready', (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) return
    appReady = true
    maybeCloseSplash()
  })

  const toolsDir = resolveToolsDir()
  if (toolsDir) {
    process.env.OMNI_TOOLS_DIR = toolsDir
    console.log(`[Tools] using bundled tools: ${toolsDir}`)
  }

  // 设置用户数据目录环境变量，供 Python 后端数据库使用
  // 生产模式下数据库会写入该用户可写目录（避免 Program Files 只读问题）
  // 开发模式下若未设置该变量，Python 仍会使用源码目录下 data/devices.db
  process.env.OMNI_DATA_DIR = app.getPath('userData')
  // D42: keep the backend registry per owner instead of overwriting CLI state.
  if (!process.env.OMNI_STATE_DIR) {
    process.env.OMNI_STATE_DIR = join(app.getPath('userData'), 'backend-state', 'link')
  }
  if (!process.env.OMNI_ESP_STATE_DIR) {
    process.env.OMNI_ESP_STATE_DIR = join(app.getPath('userData'), 'backend-state', 'esp')
  }

  await startPythonBackend()

  // IPC: 获取 Python 后端端口
  ipcMain.handle('python:get-port', () => {
    return pythonBridge?.getPort() ?? null
  })

  // IPC: Python 后端状态
  ipcMain.handle('python:status', () => {
    return pythonBridge?.getStatus() ?? { running: false, port: null }
  })

  // IPC: 重启 Python 后端（应用菜单手动恢复被 CLI 关闭的后端）
  ipcMain.handle('python:restart', async () => {
    if (!pythonBridge) pythonBridge = new PythonBridge()
    return pythonBridge.restart()
  })
  // 第一次取 ESP 端口时才启动后端；之后 ServiceBridge 复用同一进程
  ipcMain.handle('esp:get-port', () => ensureEspBackendPort())
  ipcMain.handle('esp:status', () => getEspBackendStatus())

  // IPC: 写入剪贴板文本
  //   生产环境渲染进程以 file:// 加载（非安全上下文），navigator.clipboard 不可用，
  //   故统一走主进程 clipboard 模块，保证复制在 Electron 内始终可用。
  ipcMain.handle('clipboard:write-text', (_event, text: string) => {
    clipboard.writeText(String(text ?? ''))
    return true
  })

  // IPC: 自绘标题栏的窗口控制（frame: false 后需自行实现最小化/最大化/关闭）
  ipcMain.on('window:minimize', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize()
  })
  ipcMain.handle('window:toggle-maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return false
    const next = !win.isMaximized()
    if (next) win.maximize()
    else win.unmaximize()
    return next
  })
  ipcMain.handle('window:is-maximized', (event) => {
    return BrowserWindow.fromWebContents(event.sender)?.isMaximized() ?? false
  })
  ipcMain.on('window:close', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close()
  })

  // IPC: 在独立终端窗口中启动 OMNI CLI Shell（与安装包创建的「OMNI CLI Shell」快捷方式一致）
  ipcMain.handle('cli:launch', async () => {
    if (process.platform !== 'win32') return { ok: false, error: 'unsupported-platform' }
    const installDir = await resolveCliInstallDir()
    if (!installDir) return { ok: false, error: 'cli-not-installed' }

    const powershell = join(
      process.env.SystemRoot ?? 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe'
    )
    const shellScript = join(installDir, 'omni-shell.ps1')
    const hasShellScript = existsSync(shellScript)
    // OMNI CLI 是独立安装的工具，默认使用它自己 `backend install` 的后端。
    // 从应用启动时也不注入应用后端的端口，避免 CLI 与应用后端生命周期耦合。
    const shellPath = shellScript.replace(/'/g, "''")
    const baseArgs = hasShellScript
      ? ['-NoLogo', '-NoExit', '-ExecutionPolicy', 'Bypass', '-Command',
         `& '${shellPath}' -NoTerminal`]
      : [
          '-NoLogo',
          '-NoExit',
          '-ExecutionPolicy',
          'Bypass',
          '-Command',
          // 旧版 CLI 安装目录没有 omni-shell.ps1：直接打开已把 bin 加入 PATH 的 PowerShell
          `$env:PATH = '${join(installDir, 'bin').replace(/'/g, "''")};' + $env:PATH`,
        ]

    // 优先用 Windows Terminal 打开一个新窗口（-w new 保证窗口在前台弹出）。
    // 注意两点：
    // 1) windowsHide 必须为 false：为 true 时 STARTUPINFO 带 SW_HIDE，WT 冷启动会把窗口隐藏甚至直接退出，表现为点了没反应
    // 2) 不能直接 spawn powershell：detached 会带 DETACHED_PROCESS，不创建控制台窗口
    const startedInWt = await spawnDetached(
      'wt.exe',
      ['-w', 'new', 'new-tab', '--title', 'OMNI CLI Shell', '-d', installDir, powershell, ...baseArgs],
      installDir,
      false
    )
    if (startedInWt) return { ok: true }

    // 回退：用 cmd start 打开一个新的控制台窗口
    const cmdExe = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe')
    const started = await spawnDetached(cmdExe, ['/c', 'start', '', powershell, ...baseArgs], installDir, false)
    return started ? { ok: true } : { ok: false, error: 'launch-failed' }
  })

  // IPC: 打开文件选择对话框
  //   opts.extensions：指定过滤后缀（如 ['elf','axf']），不传时默认 bin/hex/elf/axf + 所有文件（兼容 Flash 页）
  //   opts.title：对话框标题
  //   opts.pathKey：路径记忆分组键，相同 key 的对话框共享上次打开目录
  ipcMain.handle('dialog:open-file', async (_event, opts?: DialogOptions) => {
    // 根据是否指定 extensions 动态构造 filters，未指定时保留原有 bin/hex/elf/axf + 所有文件
    const filters = opts?.extensions?.length
      ? [
          { name: `${opts.extensions.join('/').toUpperCase()} 文件`, extensions: opts.extensions },
          { name: '所有文件', extensions: ['*'] },
        ]
      : [
          { name: '固件文件', extensions: ['bin', 'hex', 'elf', 'axf'] },
          { name: '所有文件', extensions: ['*'] },
        ]
    const title = opts?.title ?? (opts?.extensions?.length ? '选择文件' : '选择固件文件')
    const result = await dialog.showOpenDialog(mainWindow!, {
      title,
      filters,
      defaultPath: getRememberedDir(opts?.pathKey ?? title),
      properties: ['openFile'],
    })
    if (result.canceled || result.filePaths.length === 0) return null
    rememberDir(opts?.pathKey ?? title, result.filePaths[0])
    return result.filePaths[0]
  })

  // IPC: 保存文件对话框
  ipcMain.handle('dialog:save-file', async (_event, defaultName: string) => {
    const result = await dialog.showSaveDialog(mainWindow!, {
      title: '保存文件',
      defaultPath: defaultName || getRememberedDir('save') || 'flash_dump.bin',
      filters: [
        { name: '二进制文件', extensions: ['bin'] },
        { name: 'Intel HEX', extensions: ['hex'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    })
    if (result.canceled || !result.filePath) return null
    rememberDir('save', result.filePath)
    return result.filePath
  })

  // AI 侧栏 IPC + 本机 MCP Server：在创建窗口前注册 handler，事件发送通过 getter 取当前主窗口
  aiRuntime = await setupAiIpc({
    getWindow: () => mainWindow,
    hostAccess: {
      getLinkStatus: () => pythonBridge?.getStatus() ?? { running: false, port: null },
      getEspStatus: () => getEspBackendStatus(),
    },
  })

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

function stopBackends(): void {
  pythonBridge?.stop()
  espBridge?.stop()
  aiRuntime?.dispose()
}

app.on('window-all-closed', () => {
  stopBackends()
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  stopBackends()
})
