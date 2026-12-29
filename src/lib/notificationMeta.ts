import { AlertTriangle, CheckCircle2, Info, Loader2, XCircle, type LucideIcon } from 'lucide-react'
import type { NotificationType } from '@/stores/notification.store'

export interface NotificationTypeMeta {
  icon: LucideIcon
  accent: string
  iconColor: string
  titleColor: string
  historyColor: string
  copyTag: 'INF' | 'WRN' | 'ERR'
}

export const NOTIFICATION_TYPE_META: Record<NotificationType, NotificationTypeMeta> = {
  info: {
    icon: Info,
    accent: 'border-l-primary',
    iconColor: 'text-primary',
    titleColor: 'text-primary',
    historyColor: 'text-blue-400',
    copyTag: 'INF',
  },
  success: {
    icon: CheckCircle2,
    accent: 'border-l-green-500',
    iconColor: 'text-green-500',
    titleColor: 'text-green-600',
    historyColor: 'text-green-600 dark:text-green-400',
    copyTag: 'INF',
  },
  warning: {
    icon: AlertTriangle,
    accent: 'border-l-yellow-500',
    iconColor: 'text-yellow-500',
    titleColor: 'text-yellow-600',
    historyColor: 'text-yellow-400',
    copyTag: 'WRN',
  },
  error: {
    icon: XCircle,
    accent: 'border-l-red-500',
    iconColor: 'text-red-500',
    titleColor: 'text-red-600',
    historyColor: 'text-red-400',
    copyTag: 'ERR',
  },
  progress: {
    icon: Loader2,
    accent: 'border-l-primary',
    iconColor: 'text-primary',
    titleColor: 'text-primary',
    historyColor: 'text-blue-400',
    copyTag: 'INF',
  },
}
