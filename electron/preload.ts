import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type { AiAPI, AiEvent } from '../src/shared/ai'

const api = {
  /** 主界面 React 首帧绘制完成后通知主进程，允许关闭启动窗口 */
  notifyAppReady: (): void => ipcRenderer.send('app:ready'),

  /** 获取 Python 后端服务端口 */
  getPythonPort: (): Promise<number | null> => ipcRenderer.invoke('python:get-port'),

  /** 获取 Python 后端状态 */
  getPythonStatus: (): Promise<{ running: boolean; port: number | null }> =>
    ipcRenderer.invoke('python:status'),

  /** 重启 Python 后端，返回重启后的状态与新端口 */
  restartPython: (): Promise<{ running: boolean; port: number | null }> =>
    ipcRenderer.invoke('python:restart'),

  /** 获取本应用拥有的 ESP 后端端口 */
  getEspPort: (): Promise<number | null> => ipcRenderer.invoke('esp:get-port'),

  /** 获取本应用拥有的 ESP 后端状态 */
  getEspStatus: (): Promise<{ available: boolean; running: boolean; port: number | null; error: string | null }> =>
    ipcRenderer.invoke('esp:status'),

  /** 打开文件选择对话框，返回选中文件路径或 null
   *
   *  opts.extensions：指定过滤后缀（如 ['elf','axf']），不传时默认 bin/hex/elf/axf + 所有文件（兼容 Flash 页）。
   *  opts.title：对话框标题，不传时由主进程根据是否指定 extensions 决定默认值。
   *  opts.pathKey：路径记忆分组键，同一 key 的对话框下次打开时默认回到上次目录。
   */
  openFileDialog: (opts?: { extensions?: string[]; title?: string; pathKey?: string }): Promise<string | null> =>
    ipcRenderer.invoke('dialog:open-file', opts),

  /** 保存文件对话框，返回保存路径或 null */
  saveFileDialog: (defaultName?: string): Promise<string | null> => ipcRenderer.invoke('dialog:save-file', defaultName),

  /** 从拖拽的 File 对象获取文件路径（Electron 32+ context isolation 下 file.path 不可用） */
  getPathForFile: (file: File): string => webUtils.getPathForFile(file),

  /** 写入剪贴板文本（file:// 下 navigator.clipboard 不可用，走主进程 clipboard 模块） */
  writeClipboardText: (text: string): Promise<boolean> =>
    ipcRenderer.invoke('clipboard:write-text', text),

  /** 最小化窗口（自绘标题栏） */
  windowMinimize: (): void => ipcRenderer.send('window:minimize'),

  /** 切换最大化/还原，返回切换后的状态 */
  windowToggleMaximize: (): Promise<boolean> => ipcRenderer.invoke('window:toggle-maximize'),

  /** 当前是否最大化 */
  windowIsMaximized: (): Promise<boolean> => ipcRenderer.invoke('window:is-maximized'),

  /** 关闭窗口 */
  windowClose: (): void => ipcRenderer.send('window:close'),

  /** 在独立终端窗口中启动 OMNI CLI Shell */
  launchCli: (): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('cli:launch'),

  /** 订阅窗口最大化状态变化，返回取消订阅函数 */
  onWindowMaximizedChange: (callback: (maximized: boolean) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, maximized: boolean) => callback(maximized)
    ipcRenderer.on('window:maximized-changed', listener)
    return () => ipcRenderer.off('window:maximized-changed', listener)
  },

  /** AI 侧栏：密钥只在 main 保存与使用，renderer 只拿配置状态/掩码和流式事件 */
  ai: {
    getSettings: () => ipcRenderer.invoke('ai:get-settings'),
    saveSettings: (settings) => ipcRenderer.invoke('ai:save-settings', settings),
    setApiKey: (apiKey) => ipcRenderer.invoke('ai:set-api-key', apiKey),
    clearApiKey: () => ipcRenderer.invoke('ai:clear-api-key'),
    listModels: () => ipcRenderer.invoke('ai:list-models'),
    getSessions: () => ipcRenderer.invoke('ai:get-sessions'),
    deleteSession: (sessionId) => ipcRenderer.invoke('ai:delete-session', sessionId),
    sendMessage: (request) => ipcRenderer.invoke('ai:send-message', request),
    retry: (request) => ipcRenderer.invoke('ai:retry', request),
    cancelRun: (runId) => ipcRenderer.invoke('ai:cancel-run', runId),
    respondConfirmation: (response) => ipcRenderer.invoke('ai:respond-confirmation', response),
    onEvent: (callback) => {
      const listener = (_event: IpcRendererEvent, event: AiEvent): void => callback(event)
      ipcRenderer.on('ai:event', listener)
      return () => ipcRenderer.off('ai:event', listener)
    },
  } satisfies AiAPI,
}

export type ElectronAPI = typeof api

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore
  window.electron = api
}
