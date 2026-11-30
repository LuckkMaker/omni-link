import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('splashAPI', {
  /** 主进程确认启动窗口已显示后，再开始解码动画 */
  onStart: (callback: () => void): void => {
    ipcRenderer.on('splash:start', () => callback())
  },
  /** 解码动画结束后通知主进程，可关闭启动窗口 */
  done: (): void => ipcRenderer.send('splash:done'),
})
