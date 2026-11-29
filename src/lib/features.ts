/**
 * 构建期功能开关。
 *
 * OMNI Tool 用于调试自家嵌入式工具，只在开发环境保留：
 * - `npm run dev`（import.meta.env.DEV）默认开启
 * - 生产构建默认关闭；需要内测包时用 `VITE_ENABLE_OMNI_TOOL=1` 构建
 */
export const ENABLE_OMNI_TOOL =
  import.meta.env.DEV || import.meta.env.VITE_ENABLE_OMNI_TOOL === '1'
