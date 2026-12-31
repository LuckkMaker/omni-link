import { lazy, Suspense } from 'react'
import { useZoneStore } from '../store'

// Monaco 及其语言/worker 很大，只在真正打开源码文件后才加载；关闭全部文件后释放
const SourceViewImpl = lazy(() =>
  import('./SourceView').then((module) => ({ default: module.SourceView }))
)

export function SourceView({ uid }: { uid: string | null }) {
  // 会话/ELF 就绪后必须挂载实现，PC 才能自动打开并跟随源码文件
  const shouldLoad = useZoneStore(
    (s) => s.openFiles.length > 0 || s.elfPath !== null || s.state !== 'disconnected'
  )

  if (!shouldLoad) {
    return <div className="h-full min-h-0 bg-background" />
  }

  return (
    <Suspense
      fallback={
        <div className="flex h-full min-h-0 items-center justify-center bg-background text-xs text-muted-foreground">
          加载编辑器...
        </div>
      }
    >
      <SourceViewImpl uid={uid} />
    </Suspense>
  )
}
