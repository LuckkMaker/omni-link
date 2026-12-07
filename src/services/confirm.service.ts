/**
 * 全局异步确认框。
 *
 * service / store 层（例如探针占用接管）需要弹窗确认，但不应该直接操作 DOM，
 * 也不适合用 `window.confirm`（样式与应用不一致）。这里用一个模块级 handler
 * 把请求转交给 `GlobalConfirmDialog` 渲染。
 */

export interface ConfirmOptions {
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  /** 危险操作：标题显示警告图标、确认按钮用 destructive 样式（默认 true） */
  danger?: boolean
}

type ConfirmHandler = (options: ConfirmOptions) => Promise<boolean>

let activeHandler: ConfirmHandler | null = null

/** 由 `GlobalConfirmDialog` 在挂载时注册（传 null 注销） */
export function registerConfirmHandler(handler: ConfirmHandler | null): void {
  activeHandler = handler
}

/** 请求用户确认；没有挂载对话框时退回浏览器原生 confirm */
export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  if (activeHandler) return activeHandler(options)
  return Promise.resolve(window.confirm(`${options.title}\n\n${options.message}`))
}
