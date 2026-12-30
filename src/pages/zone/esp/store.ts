/** Zone 页面的 store 桶文件：统一从全局 store 重导出，便于组件使用相对路径导入 */
export { useZoneStore, extractApiErrorDetail } from '@/stores/espZone.store'
export type {
  InspectorTabId,
  RefreshMode,
  WatchItem,
  WatchTab,
  ZoneStartMode,
} from '@/stores/espZone.store'