import type { Notification } from '@/stores/notification.store'
import { formatLogTime, sourceLabel } from './logFormat'
import { NOTIFICATION_TYPE_META } from './notificationMeta'

export type NotificationCopyInput = Pick<
  Notification,
  'type' | 'source' | 'title' | 'message' | 'timestamp' | 'device'
>

/** 通知正文统一以来源标签开头，例如 "[Flash] 目标已复位"；不显示设备族后缀。 */
export function notificationBody(
  notification: Pick<NotificationCopyInput, 'source' | 'message'>
): string {
  const source = `[${sourceLabel(notification.source)}]`
  return notification.message ? `${source} ${notification.message}` : source
}

export function formatNotificationCopy(notification: NotificationCopyInput): string {
  const meta = NOTIFICATION_TYPE_META[notification.type]
  return `[${formatLogTime(notification.timestamp)}] [${meta.copyTag}] ${notification.title}：${notificationBody(notification)}`
}
