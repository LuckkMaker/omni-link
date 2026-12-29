import type { Notification } from '@/stores/notification.store'
import { formatLogTime, sourceLabel } from './logFormat'
import { NOTIFICATION_TYPE_META } from './notificationMeta'

export type NotificationCopyInput = Pick<
  Notification,
  'type' | 'source' | 'title' | 'message' | 'timestamp' | 'device'
>

export function formatNotificationCopy(notification: NotificationCopyInput): string {
  const meta = NOTIFICATION_TYPE_META[notification.type]
  const source = sourceLabel(notification.source, notification.device)
  const message = notification.message ? `：${notification.message}` : ''
  return `[${formatLogTime(notification.timestamp)}] [${meta.copyTag}] ${source} ${notification.title}${message}`
}
