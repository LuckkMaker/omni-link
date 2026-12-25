import type { SamplePoint } from '@/services/monitor.service'

/** 二分查找第一个时间 >= tSec 的样本；Monitor 采样时间戳单调递增。 */
export function lowerBoundSampleByTime(samples: SamplePoint[], tSec: number): number {
  let lo = 0
  let hi = samples.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (samples[mid].t_ms / 1000 < tSec) lo = mid + 1
    else hi = mid
  }
  return lo
}

/**
 * 对齐当前可见窗口内的样本。
 * 常见情况下样本 values 顺序与变量表一致，按位读取；变量中途增删导致
 * 历史样本顺序不同时，回退到按 id 查找。
 */
export function buildAlignedWindow(
  samples: SamplePoint[],
  varIds: string[],
  startIdx: number,
  endIdx: number,
): { times: number[]; rows: (number | null)[][] } {
  const count = Math.max(0, endIdx - startIdx)
  const nSer = varIds.length
  const times: number[] = new Array(count)
  const rows: (number | null)[][] = new Array(count)
  for (let i = 0; i < count; i++) {
    const pt = samples[startIdx + i]
    times[i] = pt.t_ms / 1000
    const row: (number | null)[] = new Array(nSer)
    let sameOrder = pt.values.length >= nSer
    if (sameOrder) {
      for (let si = 0; si < nSer; si++) {
        if (pt.values[si].id !== varIds[si]) {
          sameOrder = false
          break
        }
      }
    }
    if (sameOrder) {
      for (let si = 0; si < nSer; si++) row[si] = pt.values[si].value
    } else {
      for (let si = 0; si < nSer; si++) {
        const v = pt.values.find((x) => x.id === varIds[si])
        row[si] = v?.value ?? null
      }
    }
    rows[i] = row
  }
  return { times, rows }
}
