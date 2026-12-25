import { useEffect, useRef, useCallback } from 'react'
import uPlot from 'uplot'
import 'uplot/dist/uPlot.min.css'
import type { MonitorVariable, SamplePoint } from '@/services/monitor.service'
import type { ChannelConfig } from '@/stores/monitor.store'
import { TIMEBASE_OPTIONS, findNearestTimebaseIndex, GRID_DIVS } from '../constants'
import { lowerBoundSampleByTime, buildAlignedWindow } from './monitorPlotData'

export interface CursorMeasurement {
  /** 左游标时间（秒） */
  t1: number
  /** 右游标时间（秒） */
  t2: number
  /** 各通道在左右游标处的值 */
  values: { varId: string; name: string; v1: number | null; v2: number | null; delta: number | null }[]
}

interface Props {
  variables: MonitorVariable[]
  channels: ChannelConfig[]
  samples: SamplePoint[]
  /** 采样数据版本号：samples 引用稳定（高频可变缓冲），版本号变化驱动重绘 */
  samplesVersion?: number
  follow: boolean
  /** 采样是否暂停（暂停时波形以最后采样值继续向右绘制） */
  paused?: boolean
  /** 时间窗口（秒），Follow 模式下显示最近 N 秒 */
  windowSec?: number
  /** 渲染帧率（FPS），控制波形图重绘频率，默认 30 */
  fps?: number
  className?: string
  /** 游标选择回调（拖选区域后触发） */
  onCursorSelect?: (m: CursorMeasurement | null) => void
  /** 时基变化回调（滚轮缩放时与 ChannelPanel 下拉联动） */
  onTimebaseChange?: (secPerDiv: number) => void
  /** Follow 模式变化回调（滚轮缩放时自动关闭 Follow） */
  onFollowChange?: (follow: boolean) => void
  /** 鼠标游标值变化回调（JScope 风格：鼠标悬停时推送游标位置的采样值及采样点索引） */
  onCursorValueChange?: (data: { values: Map<string, number | null>; sampleIndex: number } | null) => void
  /** 全览信号：数值递增时缩放显示全部已采数据（关闭 Follow + X 轴覆盖数据首尾 + Y 轴重新自适应） */
  fitSignal?: number
  /** 是否让所有通道共用同一原始 Y 轴；默认 false：每个变量独立自动/手动 Y 轴 */
  sharedYAxis?: boolean
  /** 当前左侧 Y 轴刻度显示哪个变量；null/不可见时取第一个可见通道 */
  yAxisVarId?: string | null
}

// 降采样由 uPlot decimation 基于可视像素宽度完成（稳定分桶，无索引漂移伪影）
/** Y 轴自适应的边距比例（上下各留 10%） */
const Y_PADDING = 0.1
/** Y 轴 hysteresis：新范围与旧范围重叠超过此比例时不更新，避免频繁跳动 */
const Y_HYSTERESIS = 0.15

/**
 * 相对时间格式化：根据数值大小自动选择 μs/ms/s 单位。
 * 用于 X 轴刻度标签，对标示波器/STM32CubeMonitor 的相对时间显示。
 */
function formatTimeValue(v: number): string {
  const abs = Math.abs(v)
  if (abs === 0) return '0'
  if (abs < 0.001) return `${(v * 1e6).toFixed(0)}μs`
  if (abs < 1) return `${(v * 1e3).toFixed(1)}ms`
  return `${v.toFixed(2)}s`
}

function formatYValue(v: number): string {
  const abs = Math.abs(v)
  if (!Number.isFinite(v)) return '--'
  if (abs >= 1e9) return `${(v / 1e9).toFixed(2)}G`
  if (abs >= 1e6) return `${(v / 1e6).toFixed(2)}M`
  if (abs >= 1e4) return v.toFixed(0)
  if (abs >= 100) return v.toFixed(1)
  if (abs >= 1) return v.toFixed(2)
  return v.toFixed(3)
}

/**
 * 根据时间跨度选择合适的刻度间隔（秒），使刻度线数量约为 5-8 个。
 * 对标示波器 1-2-5 序列时基。
 */
function niceTimeStep(span: number): number {
  if (span <= 0) return 1
  const targetSteps = 6
  const raw = span / targetSteps
  // 1-2-5 序列
  const exp = Math.floor(Math.log10(raw))
  const base = Math.pow(10, exp)
  const mantissa = raw / base
  let step: number
  if (mantissa < 1.5) step = 1 * base
  else if (mantissa < 3.5) step = 2 * base
  else if (mantissa < 7.5) step = 5 * base
  else step = 10 * base
  return step
}

export function WaveformChart({
  variables, channels, samples, samplesVersion, follow, paused = false,
  windowSec = 10, fps = 30, className, onCursorSelect, onTimebaseChange, onFollowChange, onCursorValueChange,
  fitSignal, sharedYAxis = false, yAxisVarId = null,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const plotRef = useRef<uPlot | null>(null)
  // 新建 uPlot 时内部还没有真实数据，scales 是默认值（通常 x=[0,1]）；
  // 不能用它们做 savedX/savedY，否则变量增删后在 Follow 关闭时会把
  // 视图锁在默认量程，真实数据完全看不到。
  const freshPlotRef = useRef(true)
  const dirtyRef = useRef(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pageVisibleRef = useRef(typeof document === 'undefined' ? true : !document.hidden)
  const followRef = useRef(follow)
  const pausedRef = useRef(paused)
  const samplesRef = useRef(samples)
  const varsRef = useRef(variables)
  const chansRef = useRef(channels)
  const windowRef = useRef(windowSec)
  const fpsRef = useRef(fps)
  // Y 轴 hysteresis：记录上次设置的 Y 范围
  const yRangeRef = useRef<{ min: number; max: number } | null>(null)
  // Y 轴配置变化检测：yResolution/min/max/visible 变化时重置 yRangeRef，强制重新计算 Y 轴
  const prevYConfigRef = useRef<Map<string, { yResolution: number; yOffset: number; min: number | null; max: number | null; visible: boolean }>>(new Map())
  // 逐通道独立 Y 轴参数（显示网格 0..GRID_DIVS 到物理值的映射）
  // key = varId, value = { perDiv: 每格数值, center: 数据中心, yOffset: 格偏移 }
  const normParamsRef = useRef<Map<string, { perDiv: number; center: number; yOffset: number }>>(new Map())
  // 当前是否处于独立 Y 轴模式（sharedYAxis 的反值）
  const normalizedRef = useRef(!sharedYAxis)
  // 当前左侧 Y 轴刻度对应的变量（独立量程模式下转换为物理值显示）
  const yAxisInfoRef = useRef<{ name: string; center: number; perDiv: number; yOffset: number } | null>(null)
  // 游标回调 ref（避免重建 uPlot）
  const onCursorRef = useRef(onCursorSelect)
  useEffect(() => { onCursorRef.current = onCursorSelect }, [onCursorSelect])
  // 时基变化回调 ref（避免重建 uPlot）
  const onTimebaseRef = useRef(onTimebaseChange)
  useEffect(() => { onTimebaseRef.current = onTimebaseChange }, [onTimebaseChange])
  // Follow 变化回调 ref（避免重建 uPlot）
  const onFollowChangeRef = useRef(onFollowChange)
  useEffect(() => { onFollowChangeRef.current = onFollowChange }, [onFollowChange])
  // 游标值变化回调 ref（JScope 风格）
  const onCursorValueRef = useRef(onCursorValueChange)
  useEffect(() => { onCursorValueRef.current = onCursorValueChange }, [onCursorValueChange])
  // 独立 Y 轴/共享 Y 轴开关 ref（buildPlotData 是 useCallback，需经 ref 读取最新值）
  const sharedYAxisRef = useRef(sharedYAxis)
  useEffect(() => { sharedYAxisRef.current = sharedYAxis }, [sharedYAxis])
  const yAxisVarIdRef = useRef<string | null>(yAxisVarId)
  useEffect(() => { yAxisVarIdRef.current = yAxisVarId }, [yAxisVarId])

  // ── 构建可见通道列表（visible=true 的通道）──
  const getVisibleSeries = useCallback(() => {
    const chans = chansRef.current
    const vars = varsRef.current
    return vars
      .filter((v) => {
        const ch = chans.find((c) => c.varId === v.id)
        return ch?.visible ?? true
      })
      .map((v) => ({
        variable: v,
        channel: chans.find((c) => c.varId === v.id)!,
      }))
  }, [])

  // ── 数据转换：samples -> uPlot data 格式 ──
  // 流程：原始对齐 → min/max 降采样(超上限时) → 滑动平均(按通道)
  // 暂停/恢复由后端处理时间间隙（resume 时调整 start_time），前端无需补偿。
  // 不做去重：重复采样点是真实数据，反映"采样率 > 信号变化率"的采样保持行为。
  const buildPlotData = useCallback(() => {
    const series = getVisibleSeries()
    const pts = samplesRef.current
    if (pts.length === 0 || series.length === 0) {
      return { data: [[] as number[], ...series.map(() => [] as number[])] as uPlot.AlignedData, series }
    }

    const nSer = series.length

    // 只构建当前可视时间窗（加少量 overscan）的数据，避免每帧遍历最长 60 万点。
    // Follow 时取最后 window*GRID_DIVS；非 Follow 时取当前 uPlot X 范围。
    let startIdx = 0
    let endIdx = pts.length
    if (followRef.current) {
      const lastSec = pts[pts.length - 1].t_ms / 1000
      const span = windowRef.current * GRID_DIVS
      startIdx = lowerBoundSampleByTime(pts, Math.max(0, lastSec - span * 1.1))
    } else if (!freshPlotRef.current && plotRef.current) {
      const xs = plotRef.current.scales.x
      if (xs && xs.min !== undefined && xs.max !== undefined && xs.max > xs.min) {
        const span = xs.max - xs.min
        startIdx = lowerBoundSampleByTime(pts, xs.min - span * 0.1)
        endIdx = lowerBoundSampleByTime(pts, xs.max + span * 0.1)
      }
    }
    const { times, rows } = buildAlignedWindow(
      pts, series.map((s) => s.variable.id), startIdx, endIdx)

    // 1.5) 确保时间戳单调递增（uPlot 要求 X 轴严格递增）
    // 安全网：后端已保证单调性，但暂停/恢复时序不精确可能导致微小回退。
    // uPlot 遇到非递增时间戳会画回头线（如停止后波形横向回到起点）。
    let needsSort = false
    for (let i = 1; i < times.length; i++) {
      if (times[i] < times[i - 1]) { needsSort = true; break }
    }
    if (needsSort) {
      const indices = times.map((_, i) => i)
      indices.sort((a, b) => times[a] - times[b])
      const sortedTimes = indices.map((i) => times[i])
      const sortedRows = indices.map((i) => rows[i])
      for (let i = 0; i < times.length; i++) {
        times[i] = sortedTimes[i]
        rows[i] = sortedRows[i]
      }
    }

    // 2) 数据透传：不再做自研索引分桶降采样 —— 桶边界随总点数变化（bucketSize 取整
    //    漂移），重绘时已绘制波形的 min/max 尖峰位置会整体移动，表现为"毛刺/已绘波形
    //    被后续采样影响"。改由 uPlot 内置 decimation（基于可视像素宽度分桶，稳定无漂移）
    //    负责降采样。rows 是 [pointIdx][seriesIdx]，转置为 [seriesIdx][pointIdx]。
    const fTimes: number[] = times
    const valArrays: (number | null)[][] = series.map((_, si) => rows.map((r) => r[si]))

    // 3) 滑动平均（按通道窗口大小）：对 movingAverage > 0 的通道做居中窗口平均，
    //    平滑噪声。null 值跳过（不参与平均，保持 null）。
    //    用前缀和 O(n) 实现：数据量增大到全量透传后，O(n*w) 双重循环会拖慢渲染。
    const anyMA = series.some((s) => (s.channel.movingAverage ?? 0) > 0)
    if (anyMA) {
      for (let si = 0; si < nSer; si++) {
        const w = series[si].channel.movingAverage ?? 0
        if (!w || w < 1) continue
        const half = Math.floor(w / 2)
        const src = valArrays[si]
        const n = src.length
        // 前缀和：preSum[i] = src[0..i-1] 的数值和，preCnt[i] = 其中有效值个数
        const preSum = new Float64Array(n + 1)
        const preCnt = new Int32Array(n + 1)
        for (let i = 0; i < n; i++) {
          const v = src[i]
          preSum[i + 1] = preSum[i]
          preCnt[i + 1] = preCnt[i]
          if (v !== null && typeof v === 'number') {
            preSum[i + 1] += v
            preCnt[i + 1] += 1
          }
        }
        const out: (number | null)[] = new Array(n)
        for (let i = 0; i < n; i++) {
          const lo = Math.max(0, i - half)
          const hi = Math.min(n - 1, i + half)
          const cnt = preCnt[hi + 1] - preCnt[lo]
          out[i] = cnt > 0 ? (preSum[hi + 1] - preSum[lo]) / cnt : src[i]
        }
        valArrays[si] = out
      }
    }

    // 4) Y 轴映射
    // 默认独立模式：每个变量自动按自己的数据范围选量程；用户可逐通道改
    // yResolution（每格数值）/ yOffset（格偏移）/ Min-Max（固定范围）。
    // 共享 Y 轴模式（显式开启）才把所有通道放到同一原始量纲，大小信号会互相压缩。
    const independent = !sharedYAxisRef.current
    normalizedRef.current = independent
    yAxisInfoRef.current = null
    if (independent) {
      const params = normParamsRef.current
      const halfGrid = GRID_DIVS / 2
      const activeSeries = series.find((s) => s.variable.id === yAxisVarIdRef.current) ?? series[0]
      for (let si = 0; si < nSer; si++) {
        const ch = series[si].channel
        const arr = valArrays[si]
        let yMin = Infinity, yMax = -Infinity
        for (let i = 0; i < arr.length; i++) {
          const v = arr[i]
          if (v !== null && typeof v === 'number') {
            if (v < yMin) yMin = v
            if (v > yMax) yMax = v
          }
        }
        if (yMin === Infinity) continue
        const varId = series[si].variable.id
        let center: number
        let perDiv: number
        if (ch.min !== null && ch.max !== null && ch.max > ch.min) {
          // Min/Max 是每通道自己的固定 Y 量程
          center = (ch.min + ch.max) / 2
          perDiv = (ch.max - ch.min) / GRID_DIVS
        } else {
          // 自动量程不要贴着上下边界铺满：给上下各留 Y_PADDING，
          // 让信号波动居中落在网格内，删除其他通道后也保持同样观感。
          const autoRange = (yMax - yMin) * (1 + 2 * Y_PADDING)
          perDiv = (ch.yResolution ?? 0) > 0
            ? ch.yResolution
            : ((autoRange || 1) / GRID_DIVS)
          center = (yMin + yMax) / 2
          const prev = params.get(varId)
          if (prev && prev.perDiv === perDiv && Math.abs(center - prev.center) < perDiv) {
            center = prev.center
          }
        }
        const yOffset = ch.yOffset ?? 0
        params.set(varId, { perDiv, center, yOffset })
        valArrays[si] = arr.map((v) => {
          if (v === null || typeof v !== 'number') return null
          return (v - center) / perDiv + halfGrid + yOffset
        })
        if (activeSeries && varId === activeSeries.variable.id) {
          yAxisInfoRef.current = { name: series[si].variable.name, center, perDiv, yOffset }
        }
      }
    } else {
      normParamsRef.current.clear()
    }

    return {
      data: [fTimes, ...valArrays] as uPlot.AlignedData,
      series,
    }
  }, [getVisibleSeries])

  // ── 实际渲染 ──
  const doRender = useCallback(() => {
    const plot = plotRef.current
    if (!plot) return

    const { data, series } = buildPlotData()
    if (data[0].length === 0) return
    const isFreshPlot = freshPlotRef.current
    freshPlotRef.current = false

    // 保存当前 X/Y 轴范围 —— plot.setData() 会触发 uPlot 自动缩放两轴，
    // 需在之后恢复，否则每次渲染都会重置用户的视图（已渲染波形会因 Y 轴跳变而"变化"）
    const savedXMin = plot.scales.x?.min
    const savedXMax = plot.scales.x?.max
    const savedYMin = plot.scales.y?.min
    const savedYMax = plot.scales.y?.max
    const hasSavedX = !isFreshPlot && savedXMin !== undefined && savedXMax !== undefined
    const hasSavedY = !isFreshPlot && savedYMin !== undefined && savedYMax !== undefined

    plot.setData(data)

    // 立即恢复 Y 轴范围（setData 会自动缩放 Y 轴到新数据范围）
    // 防止已渲染波形因 Y 轴跳变而视觉上"变化"
    if (hasSavedY && !normalizedRef.current) {
      plot.setScale('y', { min: savedYMin!, max: savedYMax! })
    }
    if (normalizedRef.current) {
      plot.setScale('y', { min: 0, max: GRID_DIVS })
    }

    // Y 轴自适应辅助：根据可见 X 范围计算并设置 Y 量程
    // 仅在非归一化模式调用（归一化模式由 buildPlotData 逐通道缩放，Y 轴固定 0..GRID_DIVS）
    // 优先级：min/max（固定量程）> 自适应数据范围
    // ratchet=true 时只扩不缩（Follow 模式），防止已渲染波形因 Y 轴变化而跳动
    const autoFitY = (xMin: number, xMax: number, ratchet: boolean = false) => {
      const hasFixedRange = series.some((s) => s.channel.min !== null || s.channel.max !== null)
      if (hasFixedRange) {
        // 固定量程模式：取各通道 min/max 的并集
        let fixedMin = Infinity
        let fixedMax = -Infinity
        for (const s of series) {
          if (s.channel.min !== null) fixedMin = Math.min(fixedMin, s.channel.min)
          if (s.channel.max !== null) fixedMax = Math.max(fixedMax, s.channel.max)
        }
        // 若只设了一端，另一端用数据补
        if (fixedMin === Infinity || fixedMax === -Infinity) {
          let yMin = Infinity, yMax = -Infinity
          for (let i = 0; i < data[0].length; i++) {
            const t = data[0][i] as number
            if (t < xMin || t > xMax) continue
            for (let si = 0; si < series.length; si++) {
              const v = data[si + 1][i]
              if (v !== null && typeof v === 'number') {
                if (v < yMin) yMin = v
                if (v > yMax) yMax = v
              }
            }
          }
          if (fixedMin === Infinity) fixedMin = yMin
          if (fixedMax === -Infinity) fixedMax = yMax
        }
        if (fixedMin !== Infinity && fixedMax !== -Infinity) {
          const range = fixedMax - fixedMin || 1
          const paddedMin = fixedMin - range * Y_PADDING
          const paddedMax = fixedMax + range * Y_PADDING
          yRangeRef.current = { min: paddedMin, max: paddedMax }
          plot.setScale('y', { min: paddedMin, max: paddedMax })
        }
      } else {
        // 自适应模式：计算窗口内可见通道数据的 min/max
        let yMin = Infinity
        let yMax = -Infinity
        for (let i = 0; i < data[0].length; i++) {
          const t = data[0][i] as number
          if (t < xMin || t > xMax) continue
          for (let si = 0; si < series.length; si++) {
            const v = data[si + 1][i]
            if (v !== null && typeof v === 'number') {
              if (v < yMin) yMin = v
              if (v > yMax) yMax = v
            }
          }
        }

        if (yMin !== Infinity && yMax !== -Infinity) {
          const range = yMax - yMin || 1
          const paddedMin = yMin - range * Y_PADDING
          const paddedMax = yMax + range * Y_PADDING

          const prev = yRangeRef.current
          if (prev) {
            if (ratchet) {
              // 只扩不缩：新范围超出旧范围时才扩展，绝不收缩
              // 防止 Follow 模式下已渲染波形因 Y 轴缩放而跳动
              const newMin = Math.min(prev.min, paddedMin)
              const newMax = Math.max(prev.max, paddedMax)
              if (newMin < prev.min || newMax > prev.max) {
                yRangeRef.current = { min: newMin, max: newMax }
                plot.setScale('y', { min: newMin, max: newMax })
              }
            } else {
              // 普通模式：数据在旧范围内时不更新（hysteresis）
              const prevRange = prev.max - prev.min
              if (paddedMin >= prev.min + prevRange * Y_HYSTERESIS &&
                  paddedMax <= prev.max - prevRange * Y_HYSTERESIS) {
                // 数据在旧范围内，不更新
              } else {
                yRangeRef.current = { min: paddedMin, max: paddedMax }
                plot.setScale('y', { min: paddedMin, max: paddedMax })
              }
            }
          } else {
            yRangeRef.current = { min: paddedMin, max: paddedMax }
            plot.setScale('y', { min: paddedMin, max: paddedMax })
          }
        }
      }
    }

    // Follow 模式：X 轴自动滚动到最新数据 + Y 轴自适应
    // 暂停时无新数据到达，Follow 不推进 X 轴，显示自然冻结（JScope 风格）。
    // Follow 关闭时：X 轴固定不动，用户可自由滚动浏览历史数据。
    if (followRef.current && data[0].length > 0) {
      const lastT = data[0][data[0].length - 1] as number
      // 示波器式时基：窗口宽度 = 时基 × 格数（10 格）
      const win = windowRef.current * GRID_DIVS

      // 触发检测：找第一个启用触发的通道，以其最近触发点作为窗口右边界
      let trigXMax: number | null = null
      for (let si = 0; si < series.length; si++) {
        const ch = series[si].channel
        if (ch.triggerMode === 'none') continue
        const arr = data[si + 1]
        const level = ch.triggerLevel
        for (let i = arr.length - 1; i >= 1; i--) {
          const prev = arr[i - 1]
          const curr = arr[i]
          if (prev === null || curr === null || typeof prev !== 'number' || typeof curr !== 'number') continue
          let hit = false
          if (ch.triggerMode === 'rising' && prev < level && curr >= level) hit = true
          else if (ch.triggerMode === 'falling' && prev > level && curr <= level) hit = true
          else if (ch.triggerMode === 'level' && curr >= level) hit = true
          if (hit) { trigXMax = data[0][i] as number; break }
        }
        if (trigXMax !== null) break
      }

      const xMax = trigXMax !== null ? trigXMax : lastT
      // 相对时间从 0 起算，xMin 钳位到 0，避免显示负时间
      const xMin = Math.max(0, xMax - win)
      plot.setScale('x', { min: xMin, max: xMax })
      // Y 轴：归一化模式固定 0..GRID_DIVS，非归一化模式 autoFitY（ratchet 只扩不缩）
      if (normalizedRef.current) {
        plot.setScale('y', { min: 0, max: GRID_DIVS })
      } else {
        autoFitY(xMin, xMax, true)
      }
    } else {
      // 非 Follow 模式：冻结 X 和 Y 轴，不随新数据自动调整
      // setData 会自动缩放两轴，此处必须恢复保存的范围
      // Y 轴已在 setData 后恢复，此处只需恢复 X 轴
      if (hasSavedX) {
        plot.setScale('x', { min: savedXMin!, max: savedXMax! })
        if (normalizedRef.current) {
          // 独立 Y 轴模式：每通道映射后的显示网格固定 0..GRID_DIVS
          plot.setScale('y', { min: 0, max: GRID_DIVS })
        } else if (!yRangeRef.current) {
          autoFitY(savedXMin!, savedXMax!)
        }
      } else if (data[0].length > 1) {
        // 首次渲染（无已设 X scale）：自动 fit 全部数据
        const tMin = data[0][0] as number
        const tMax = data[0][data[0].length - 1] as number
        const tRange = tMax - tMin || 1
        const tPad = tRange * 0.02
        const fitMin = Math.max(0, tMin - tPad)
        const fitMax = tMax + tPad
        plot.setScale('x', { min: fitMin, max: fitMax })
        if (normalizedRef.current) {
          plot.setScale('y', { min: 0, max: GRID_DIVS })
        } else {
          yRangeRef.current = null
          autoFitY(fitMin, fitMax)
        }
      }
    }
  }, [buildPlotData])

  // ── 渲染调度（按 FPS 节流）──
  const scheduleRender = useCallback(() => {
    if (!pageVisibleRef.current) return
    if (timerRef.current !== null) return
    const interval = 1000 / Math.max(1, fpsRef.current)
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      doRender()
    }, interval)
  }, [doRender])

  // 页面/窗口隐藏时暂停主动重绘；重新可见时立即补一帧。
  useEffect(() => {
    if (typeof document === 'undefined') return
    const onVisibility = () => {
      pageVisibleRef.current = !document.hidden
      if (pageVisibleRef.current) {
        dirtyRef.current = true
        scheduleRender()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [scheduleRender])

  // 同步 ref（避免重建 uPlot）
  // Follow 关闭时重置 yRangeRef，使非 Follow 模式下 Y 轴按可见数据重新计算，
  // 而非沿用 Follow 模式的 ratchet 扩展范围（可能过大）。
  useEffect(() => {
    const wasFollowing = followRef.current
    followRef.current = follow
    if (wasFollowing && !follow) {
      yRangeRef.current = null
    }
    dirtyRef.current = true
    scheduleRender()
  }, [follow, scheduleRender])

  // 独立 Y 轴 <-> 共享 Y 轴切换：清空映射参数与 Y 轴缓存，强制重算
  useEffect(() => {
    normParamsRef.current.clear()
    normalizedRef.current = !sharedYAxis
    yRangeRef.current = null
    dirtyRef.current = true
    scheduleRender()
  }, [sharedYAxis, scheduleRender])

  // ── 全览：fitSignal 递增时，关闭 Follow + X 轴缩放覆盖全部已采数据 + Y 轴重新自适应 ──
  const lastFitSignalRef = useRef(0)
  useEffect(() => {
    if (fitSignal === undefined || fitSignal === lastFitSignalRef.current) return
    lastFitSignalRef.current = fitSignal
    const plot = plotRef.current
    if (!plot) return
    const data = samplesRef.current
    if (!data || data.length === 0) return
    const first = data[0].t_ms / 1000
    const last = data[data.length - 1].t_ms / 1000
    if (!(last > first)) return
    if (followRef.current) {
      followRef.current = false
      onFollowChangeRef.current?.(false)
    }
    yRangeRef.current = null
    plot.setScale('x', { min: first, max: last })
    // Y 轴自适应在 doRender 内按新可见窗口重新计算
    dirtyRef.current = true
    scheduleRender()
  }, [fitSignal, scheduleRender])
  useEffect(() => { samplesRef.current = samples; dirtyRef.current = true; scheduleRender() }, [samples, samplesVersion, scheduleRender])
  useEffect(() => { varsRef.current = variables; dirtyRef.current = true; scheduleRender() }, [variables, scheduleRender])
  useEffect(() => {
    // 检测 Y 轴配置变化（yResolution/min/max/visible）或通道数量变化（增删变量），
    // 变化时重置 yRangeRef 强制重新计算。
    // - visible：隐藏/显示通道后可见数据范围变化，需重新适配 Y 轴
    // - 通道数量：删除变量后 channels 变少，若仅比较现有通道配置则检测不到变化，
    //   Y 轴停留在包含已删通道的范围，剩余通道波形可能不可见
    const prevMap = prevYConfigRef.current
    const prevCount = prevMap.size   // 遍历前记录旧通道数（遍历中会新增 key）
    const nextMap = new Map<string, { yResolution: number; yOffset: number; min: number | null; max: number | null; visible: boolean }>()
    let yConfigChanged = false
    for (const ch of channels) {
      const prev = prevMap.get(ch.varId)
      const curr = {
        yResolution: ch.yResolution ?? 0, yOffset: ch.yOffset ?? 0,
        min: ch.min, max: ch.max, visible: ch.visible ?? true,
      }
      if (prev && (prev.yResolution !== curr.yResolution || prev.yOffset !== curr.yOffset ||
          prev.min !== curr.min || prev.max !== curr.max || prev.visible !== curr.visible)) {
        yConfigChanged = true
      }
      nextMap.set(ch.varId, curr)
    }
    if (prevCount !== channels.length) {
      yConfigChanged = true
    }
    // 删除变量后必须丢弃旧 key，否则 prevCount 永远保留最大数量，
    // 后续每次 channels 变化都被误判成通道数变化并重置 Y 轴归一化缓存。
    prevYConfigRef.current = nextMap
    if (yConfigChanged) {
      yRangeRef.current = null
      // 清除旧的独立 Y 轴参数，强制重新计算数据中心
      normParamsRef.current.clear()
    }
    chansRef.current = channels
    dirtyRef.current = true
    scheduleRender()
  }, [channels, scheduleRender])
  // 时基变化：更新 windowRef，并在非 Follow 模式下同步更新 X 轴窗口宽度
  // Follow 模式下 doRender 会自动使用 windowRef × GRID_DIVS 作为窗口，无需此处干预
  // 非 Follow 模式下需主动 setScale，否则下拉切换时基不会改变可见窗口
  // 注意：滚轮操作已直接 setScale 并回调 onTimebaseChange → store → windowSec 变化 → 此 effect 触发。
  //       此时当前窗口宽度已与新时基匹配，通过比较跳过重复 setScale，避免以视图中心重新对齐导致跳动。
  const prevWindowRef = useRef(windowSec)
  useEffect(() => {
    const prevWindow = prevWindowRef.current
    windowRef.current = windowSec
    if (prevWindow !== windowSec) {
      prevWindowRef.current = windowSec
      const plot = plotRef.current
      if (plot && !followRef.current) {
        const xScale = plot.scales.x
        if (xScale && xScale.min !== undefined && xScale.max !== undefined) {
          const currentRange = xScale.max - xScale.min
          const expectedRange = windowSec * GRID_DIVS
          // 当前窗口宽度已匹配新时基（来自滚轮操作的反馈），跳过重设
          if (Math.abs(currentRange - expectedRange) / expectedRange > 0.01) {
            // 来自下拉切换：以当前视图中心为锚点更新窗口宽度
            const center = (xScale.min + xScale.max) / 2
            let newMin = center - expectedRange / 2
            let newMax = center + expectedRange / 2
            if (newMin < 0) { newMin = 0; newMax = expectedRange }
            plot.setScale('x', { min: newMin, max: newMax })
          }
        }
      }
    }
    dirtyRef.current = true
    scheduleRender()
  }, [windowSec, scheduleRender])
  useEffect(() => { fpsRef.current = fps }, [fps])

  // ── 暂停状态：冻结显示（JScope 风格）──
  // 后端在 resume() 时调整 start_time 消除时间间隙，前端无需任何补偿。
  // 暂停时无新数据到达，显示自然冻结。恢复后时间戳连续，波形自然衔接。
  useEffect(() => {
    pausedRef.current = paused
    dirtyRef.current = true
    scheduleRender()
  }, [paused, scheduleRender])

  // ── 创建/重建 uPlot 实例（变量或通道数变化时）──
  useEffect(() => {
    if (!containerRef.current) return

    const series = getVisibleSeries()
    // 独立/共享 Y 轴模式完全由 sharedYAxis 决定，重建前同步一次
    normalizedRef.current = !sharedYAxisRef.current
    const activeYVar = series.find((s) => s.variable.id === yAxisVarId)?.variable ?? series[0]?.variable
    const width = containerRef.current.clientWidth || 600
    const height = containerRef.current.clientHeight || 300

    const opts: uPlot.Options = {
      width,
      height,
      series: [
        {}, // X 轴（时间）
        ...series.map((s) => ({
          label: s.variable.name,
          stroke: s.channel.color,
          width: 1.5,
          // 线性插值渲染（默认）：相邻采样点用直线连接。
          // 对标 JScope 的点对点渲染方式，波形平整有规律。
          // stepped 路径会在采样间隔微小波动时产生不等宽阶梯，视觉上不规律。
          points: { show: false },
        })),
      ],
      axes: [
        {
          label: 'Time',
          space: 70,
          // 自定义刻度值格式化：相对时间用 μs/ms/s 显示，不使用 Unix 日期
          values: (_self: uPlot, ticks: number[]) => ticks.map(formatTimeValue),
        },
        {
          label: normalizedRef.current
            ? (activeYVar ? `Value (${activeYVar.name})` : 'Value')
            : 'Value (shared)',
          space: 50,
          // 独立 Y 轴模式：把 0..GRID_DIVS 网格反算成当前选中变量的物理值；
          // 共享 Y 轴模式：直接显示原始数值
          values: (_self: uPlot, ticks: number[]) => {
            if (normalizedRef.current) {
              const info = yAxisInfoRef.current
              if (info) {
                return ticks.map((t) =>
                  formatYValue((t - GRID_DIVS / 2 - info.yOffset) * info.perDiv + info.center))
              }
              return ticks.map((v) => v.toFixed(0))
            }
            return ticks.map(formatYValue)
          },
        },
      ],
      legend: {
        show: true,
        live: true,
      },
      cursor: {
        drag: { x: true, y: false, setScale: false },
      },
      hooks: {
        setSelect: [(self: uPlot) => {
          const sel = self.select
          if (!sel || sel.width < 2) {
            // 选择区域太小，清除游标
            onCursorRef.current?.(null)
            return
          }
          // 将像素坐标转换为数据坐标
          const t1 = self.posToVal(sel.left, 'x')
          const t2 = self.posToVal(sel.left + sel.width, 'x')
          const visibleSeries = varsRef.current
            .filter((v) => {
              const ch = chansRef.current.find((c) => c.varId === v.id)
              return ch?.visible ?? true
            })
          // 在数据中找到最接近 t1/t2 的采样点
          const pts = samplesRef.current
          const findNearest = (t: number) => {
            if (pts.length === 0) return null
            let best = pts[0]
            let bestDist = Math.abs(best.t_ms / 1000 - t)
            for (let i = 1; i < pts.length; i++) {
              const d = Math.abs(pts[i].t_ms / 1000 - t)
              if (d < bestDist) { best = pts[i]; bestDist = d }
            }
            return best
          }
          const p1 = findNearest(t1)
          const p2 = findNearest(t2)
          const values = visibleSeries.map((v) => {
            const v1 = p1?.values.find((x) => x.id === v.id)?.value ?? null
            const v2 = p2?.values.find((x) => x.id === v.id)?.value ?? null
            const delta = (v1 !== null && v2 !== null) ? v2 - v1 : null
            return { varId: v.id, name: v.name, v1, v2, delta }
          })
          onCursorRef.current?.({ t1, t2, values })
        }],
      },
      scales: {
        x: {
          // time: false — X 轴值为相对秒数（从采样起点计时），
          // 不是 Unix 时间戳。设为 true 会导致 uPlot 按 1970 纪元日期格式化。
          time: false,
        },
        // Y 轴：归一化模式下固定 0..GRID_DIVS（每通道独立缩放到该网格），
        // 必须设 auto:false，否则 uPlot setData 后会自动缩放 Y 轴覆盖我们的 setScale，
        // 导致归一化模式下波形被压扁或看似"空白"。
        y: { auto: !normalizedRef.current },
      },
      // 注：uPlot 1.6 内置像素桶降采样（可视窗口点数 ≥ 4×像素宽时自动 min/max 分桶），
      // 桶基于像素列、稳定无漂移；因此前端不再做自研索引分桶降采样（见 buildPlotData）。
    }

    // 最大化窗口 + 高 DPI 时 canvas 像素量按 DPR² 增长，容易拖垮软件
    // 渲染的 Electron/集成显卡环境；限制到 1.5x，保留清晰度同时控制开销。
    uPlot.pxRatio = Math.min(1.5, typeof window === 'undefined' ? 1 : (window.devicePixelRatio || 1))
    const plot = new uPlot(opts, [[]], containerRef.current)
    plotRef.current = plot
    freshPlotRef.current = true
    // 重建 uPlot 时给的是空数据；不要依赖旧 plot 留下的节流定时器。
    // 启动/暂停期间没有新样本到达时，旧定时器可能已经清空，必须主动排队一次渲染。
    dirtyRef.current = true
    scheduleRender()

    // ── 鼠标滚轮缩放 ──
    // X 轴：离散时基步进（示波器风格），每次滚动切换一档时基，钳位到最小/最大
    // Y 轴（Shift）：以鼠标 Y 位置为中心连续缩放
    const onWheel = (e: WheelEvent) => {
      const p = plotRef.current
      if (!p) return
      e.preventDefault()

      if (e.shiftKey) {
        // 缩放 Y 轴，以鼠标 Y 位置为中心（连续缩放）
        const zoomFactor = e.deltaY < 0 ? 0.8 : 1.25
        const yScale = p.scales.y
        if (yScale && yScale.min !== undefined && yScale.max !== undefined) {
          const mouseVal = p.posToVal(e.offsetY, 'y')
          const range = yScale.max - yScale.min
          const newRange = range * zoomFactor
          const ratio = (mouseVal - yScale.min) / range
          const newMin = mouseVal - newRange * ratio
          const newMax = mouseVal + newRange * (1 - ratio)
          p.setScale('y', { min: newMin, max: newMax })
        }
      } else {
        // X 轴：离散时基步进 —— 每次滚动恰好切换一档时基
        const xScale = p.scales.x
        if (!xScale || xScale.min === undefined || xScale.max === undefined) return

        // Follow 模式下滚轮 → 关闭 Follow，切换为手动浏览
        if (followRef.current) {
          followRef.current = false
          onFollowChangeRef.current?.(false)
        }

        // 从当前可见窗口宽度反推当前时基档位
        const currentRange = xScale.max - xScale.min
        const currentSecPerDiv = currentRange / GRID_DIVS
        const currentIdx = findNearestTimebaseIndex(currentSecPerDiv)

        // 滚轮向上 (deltaY < 0) = 放大 = 时基减小 (index -1)
        // 滚轮向下 (deltaY > 0) = 缩小 = 时基增大 (index +1)
        const direction = e.deltaY < 0 ? -1 : 1
        const newIdx = Math.max(0, Math.min(TIMEBASE_OPTIONS.length - 1, currentIdx + direction))

        // 已在边界，保持不变（不发生档位切换）
        if (newIdx === currentIdx) return

        const newSecPerDiv = TIMEBASE_OPTIONS[newIdx].value
        const newRange = newSecPerDiv * GRID_DIVS

        // 以鼠标位置为中心设置新窗口，钳位 newMin 到 0（避免负时间）
        const mouseVal = p.posToVal(e.offsetX, 'x')
        const ratio = (mouseVal - xScale.min) / currentRange
        let newMin = mouseVal - newRange * ratio
        let newMax = newMin + newRange
        if (newMin < 0) {
          newMin = 0
          newMax = newRange
        }
        p.setScale('x', { min: newMin, max: newMax })

        // 同步时基下拉（不触发重绘，setScale 已触发 uPlot 重绘）
        windowRef.current = newSecPerDiv
        onTimebaseRef.current?.(newSecPerDiv)
      }
    }

    // ── 鼠标游标值追踪（JScope 风格）──
    // 鼠标悬停于波形图时，将游标 X 位置对应的采样值推送给 Watch 面板
    let cursorRafId: number | null = null
    let lastCursorX = -1
    const onMouseMove = (e: MouseEvent) => {
      const p = plotRef.current
      if (!p) return
      // 用 RAF 节流，避免高频 mousemove 触发过多回调
      lastCursorX = e.offsetX
      if (cursorRafId !== null) return
      cursorRafId = requestAnimationFrame(() => {
        cursorRafId = null
        const plot = plotRef.current
        if (!plot) return
        const xVal = plot.posToVal(lastCursorX, 'x')
        const pts = samplesRef.current
        if (pts.length === 0) return
        // 二分查找最近的采样点
        let lo = 0, hi = pts.length - 1
        while (lo < hi) {
          const mid = (lo + hi) >> 1
          if (pts[mid].t_ms / 1000 < xVal) lo = mid + 1
          else hi = mid
        }
        // 比较 lo 和 lo-1 哪个更近
        let best = lo
        if (lo > 0) {
          const d1 = Math.abs(pts[lo].t_ms / 1000 - xVal)
          const d0 = Math.abs(pts[lo - 1].t_ms / 1000 - xVal)
          if (d0 < d1) best = lo - 1
        }
        const vals = new Map<string, number | null>()
        for (const v of pts[best].values) vals.set(v.id, v.value)
        onCursorValueRef.current?.({ values: vals, sampleIndex: best })
      })
    }
    // 鼠标离开时不重置游标值 —— 保留最后游标位置的值继续显示（JScope 风格）
    const onMouseLeave = () => {
      if (cursorRafId !== null) {
        cancelAnimationFrame(cursorRafId)
        cursorRafId = null
      }
    }

    const wheelTarget = containerRef.current
    if (wheelTarget) {
      wheelTarget.addEventListener('wheel', onWheel, { passive: false })
      wheelTarget.addEventListener('mousemove', onMouseMove)
      wheelTarget.addEventListener('mouseleave', onMouseLeave)
    }

    // ResizeObserver 监听容器大小变化：合并到下一帧并过滤相同尺寸，
    // 避免最大化/拖动窗口期间反复 setSize 与 ResizeObserver 回环。
    let resizeRaf: number | null = null
    let lastWidth = Math.round(width)
    let lastHeight = Math.round(height)
    const resizeObserver = new ResizeObserver(() => {
      if (resizeRaf !== null) return
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = null
        if (!containerRef.current || !plotRef.current) return
        const w = Math.round(containerRef.current.clientWidth)
        const h = Math.round(containerRef.current.clientHeight)
        if (w <= 0 || h <= 0 || (w === lastWidth && h === lastHeight)) return
        lastWidth = w
        lastHeight = h
        plotRef.current.setSize({ width: w, height: h })
      })
    })
    resizeObserver.observe(containerRef.current)

    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      if (wheelTarget) {
        wheelTarget.removeEventListener('wheel', onWheel)
        wheelTarget.removeEventListener('mousemove', onMouseMove)
        wheelTarget.removeEventListener('mouseleave', onMouseLeave)
      }
      if (cursorRafId !== null) cancelAnimationFrame(cursorRafId)
      if (resizeRaf !== null) cancelAnimationFrame(resizeRaf)
      resizeObserver.disconnect()
      plot.destroy()
      plotRef.current = null
    }
    // 依赖变量ID列表和通道可见性，变化时重建
    // 注意：windowSec 不在依赖中 —— 时基切换只更新 windowRef 并触发重渲染，
    // 不重建 uPlot 实例，避免波形图闪烁/数据丢失。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    variables.map((v) => v.id).join(','),
    channels.filter((c) => c.visible).map((c) => c.varId).join(','),
    channels.map((c) => c.color).join(','),
    // 独立/共享 Y 轴或当前 Y 轴变量变化时重建 uPlot（scales.y.auto/标签需重建）
    sharedYAxis ? 'shared' : 'independent',
    yAxisVarId ?? '',
  ])

  return <div ref={containerRef} className={className} style={{ width: '100%', height: '100%' }} />
}
