import { describe, expect, it } from 'vitest'
import type { SamplePoint } from '@/services/monitor.service'
import { lowerBoundSampleByTime, buildAlignedWindow } from './monitorPlotData'

function sample(tMs: number, values: [string, number][]): SamplePoint {
  return { t_ms: tMs, values: values.map(([id, value]) => ({ id, value })) }
}

describe('monitorPlotData', () => {
  const samples: SamplePoint[] = [
    sample(1000, [['a', 1], ['b', 10]]),
    sample(2000, [['a', 2], ['b', 20]]),
    sample(3000, [['a', 3], ['b', 30]]),
  ]

  it('lower-bound finds the visible window start', () => {
    expect(lowerBoundSampleByTime(samples, 0)).toBe(0)
    expect(lowerBoundSampleByTime(samples, 1.5)).toBe(1)
    expect(lowerBoundSampleByTime(samples, 3)).toBe(2)
    expect(lowerBoundSampleByTime(samples, 4)).toBe(3)
  })

  it('builds aligned rows from a visible slice', () => {
    const res = buildAlignedWindow(samples, ['a', 'b'], 1, 3)
    expect(res.times).toEqual([2, 3])
    expect(res.rows).toEqual([[2, 20], [3, 30]])
  })

  it('falls back to id lookup when historical value order differs', () => {
    const reordered = [
      sample(1000, [['b', 10], ['a', 1]]),
      sample(2000, [['b', 20], ['a', 2]]),
    ]
    const res = buildAlignedWindow(reordered, ['a', 'b'], 0, 2)
    expect(res.rows).toEqual([[1, 10], [2, 20]])
  })

  it('handles missing variables without shifting columns', () => {
    const partial = [sample(1000, [['b', 10]]), sample(2000, [['a', 2], ['b', 20]])]
    const res = buildAlignedWindow(partial, ['a', 'b'], 0, 2)
    expect(res.rows).toEqual([[null, 10], [2, 20]])
  })
})
