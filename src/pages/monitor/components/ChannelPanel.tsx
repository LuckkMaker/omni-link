import { Fragment, useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  Plus, Eye, EyeOff, FileUp, Search, Loader2,
  Radio, RadioTower, Zap, AlertTriangle, Trash2, Play, Square, Gauge,
  ChevronRight, ChevronDown, SlidersHorizontal,
  Pause, RotateCcw, Download, Maximize2,
} from 'lucide-react'
import { useMonitorStore } from '@/stores/monitor.store'
import { useNotificationStore } from '@/stores/notification.store'
import {
  monitorService, type MonitorSymbol, type MonitorVarType,
} from '@/services/monitor.service'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog'
import { WorkbenchSection } from '@/components/workbench/WorkbenchSection'
import { useWorkbenchSectionState } from '@/components/workbench/useWorkbenchSectionState'
import { TIMEBASE_OPTIONS } from '../constants'

interface Props {
  uid: string | null
  isConnected: boolean
  onStartPause: () => void
  onStop: () => void
  onToggleDevice: () => void
  onReset: () => void
  coreState: 'running' | 'halted' | 'unknown'
  /** 导出采样数据为 CSV（可选时间范围：mode=all/recent/custom；缺省导出全部） */
  onExportCsv: (range?: { mode?: 'all' | 'recent' | 'custom'; recentSeconds?: number; startMs?: number; endMs?: number }) => void
  /** 清空已采集的波形数据 */
  onClear: () => void
  /** 全览：关闭 Follow，缩放显示全部已采数据 */
  onFitAll: () => void
}

/** 手动地址输入支持的数据类型 */
const VAR_TYPES: MonitorVarType[] = [
  'int8', 'uint8', 'int16', 'uint16', 'int32', 'uint32', 'float',
]

/** 采样率档位（Hz） */
const RATE_OPTIONS = [
  { label: '1 Hz', value: 1 },
  { label: '10 Hz', value: 10 },
  { label: '100 Hz', value: 100 },
  { label: '500 Hz', value: 500 },
  { label: '1 kHz', value: 1000 },
  { label: '5 kHz', value: 5000 },
  { label: '10 kHz', value: 10000 },
  { label: '50 kHz', value: 50000 },
  { label: '100 kHz', value: 100000 },
]

/** 渲染帧率档位（FPS） */
const FPS_OPTIONS = [1, 2, 5, 10, 15, 20, 25, 30, 40, 50]

/** 触发方式 */
type ChannelTriggerMode = 'none' | 'rising' | 'falling' | 'level'
const TRIGGER_MODES: { value: ChannelTriggerMode; label: string }[] = [
  { value: 'none', label: '无' },
  { value: 'rising', label: '上升沿' },
  { value: 'falling', label: '下降沿' },
  { value: 'level', label: '电平' },
]

export function ChannelPanel({ uid, isConnected, onStartPause, onStop, onToggleDevice, onReset, coreState, onExportCsv, onClear, onFitAll }: Props) {
  const samplingSection = useWorkbenchSectionState('monitor', 'sampling-control')
  const targetSection = useWorkbenchSectionState('monitor', 'target-control')
  const configSection = useWorkbenchSectionState('monitor', 'sampling-config')
  const variablesSection = useWorkbenchSectionState('monitor', 'variables')
  const variables = useMonitorStore((s) => s.variables)
  const channels = useMonitorStore((s) => s.channels)
  // samples 引用稳定（高频可变缓冲），依赖版本号触发重渲染以读取最新数据
  const samplesVersion = useMonitorStore((s) => s.samplesVersion)
  const samples = useMonitorStore((s) => s.samples)
  const running = useMonitorStore((s) => s.running)
  const paused = useMonitorStore((s) => s.paused)
  const starting = useMonitorStore((s) => s.starting)
  const transport = useMonitorStore((s) => s.transport)
  const elfPath = useMonitorStore((s) => s.elfPath)
  const elfLoaded = useMonitorStore((s) => s.elfLoaded)
  const elfChanged = useMonitorStore((s) => s.elfChanged)
  const setElfChanged = useMonitorStore((s) => s.setElfChanged)
  const rateHz = useMonitorStore((s) => s.rateHz)
  const follow = useMonitorStore((s) => s.follow)
  const timebase = useMonitorStore((s) => s.timebase)
  const fps = useMonitorStore((s) => s.fps)
  const setTransport = useMonitorStore((s) => s.setTransport)
  const setRateHz = useMonitorStore((s) => s.setRateHz)
  const setFollow = useMonitorStore((s) => s.setFollow)
  const setTimebase = useMonitorStore((s) => s.setTimebase)
  const setFps = useMonitorStore((s) => s.setFps)
  const sharedYAxis = useMonitorStore((s) => s.sharedYAxis)
  const setSharedYAxis = useMonitorStore((s) => s.setSharedYAxis)
  // 默认每个变量使用独立自动 Y 轴；共享 Y 轴是显式选择
  const visibleChCount = channels.filter((c) => c.visible).length
  const setElf = useMonitorStore((s) => s.setElf)
  const addVariable = useMonitorStore((s) => s.addVariable)
  const removeVariable = useMonitorStore((s) => s.removeVariable)
  const setChannel = useMonitorStore((s) => s.setChannel)
  const registerArrayGroup = useMonitorStore((s) => s.registerArrayGroup)
  const removeArrayGroup = useMonitorStore((s) => s.removeArrayGroup)
  const pushNotification = useNotificationStore((s) => s.push)
  // RTT/RTT+ 固件在采样运行/启动期间不允许增删变量；前端提前锁住复选框，
  // 避免先乐观删除本地 Watch、后端却返回 404 导致 UI 与后端变量表分叉。
  const varEditLocked = (running || starting) &&
    (transport === 'rtt' || transport === 'rtt_plus')

  // ELF 加载与符号浏览状态
  const [loading, setLoading] = useState(false)
  const [symbols, setSymbols] = useState<MonitorSymbol[]>([])
  const [filter, setFilter] = useState('')
  // 已添加到监视的符号名集合（与 store variables 同步：WatchPanel 删除变量时自动移除）
  const [added, setAdded] = useState<Set<string>>(new Set())
  // 用户勾选的待添加符号名集合（复选框勾选 = 待添加，点击[添加到监视]后批量加入 watch）
  const [checked, setChecked] = useState<Set<string>>(new Set())
  // 数组已添加的元素索引（symName -> Set<elemIndex>）
  const [addedElems, setAddedElems] = useState<Record<string, Set<number>>>({})
  // 展开的数组符号（二级元素列表）
  const [expandedArrays, setExpandedArrays] = useState<Set<string>>(new Set())
  // 折叠的源文件分组
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set())

  // 手动地址输入
  const [showManualDialog, setShowManualDialog] = useState(false)
  const [showPicker, setShowPicker] = useState(false)
  const [pickerFilter, setPickerFilter] = useState('')
  const [pickerHideMonitored, setPickerHideMonitored] = useState(true)
  const [manualName, setManualName] = useState('')
  const [manualAddr, setManualAddr] = useState('')
  const [manualType, setManualType] = useState<MonitorVarType>('uint32')
  const [manualErr, setManualErr] = useState<string | null>(null)

  // CSV 导出范围对话框
  const [showExportDialog, setShowExportDialog] = useState(false)
  const [exportMode, setExportMode] = useState<'all' | 'recent' | 'custom'>('all')
  const [exportRecentSec, setExportRecentSec] = useState(30)
  const [exportStartSec, setExportStartSec] = useState('0')
  const [exportEndSec, setExportEndSec] = useState('60')

  // ELF 文件变化通知去重：避免每次轮询都推通知，仅在首次检测到变化时推送一次
  const elfChangeNotifiedRef = useRef(false)

  // 取最新采样值
  const lastSample = samples[samples.length - 1]
  const lastValues = new Map<string, number | null>()
  if (lastSample) {
    for (const v of lastSample.values) lastValues.set(v.id, v.value)
  }

  // ── 按源文件分组 ──
  const groupedSymbols = useMemo(() => {
    const filtered = filter
      ? symbols.filter((s) => s.name.toLowerCase().includes(filter.toLowerCase()))
      : symbols
    const groups = new Map<string, MonitorSymbol[]>()
    for (const sym of filtered) {
      const file = sym.source_file || 'unknown'
      if (!groups.has(file)) groups.set(file, [])
      groups.get(file)!.push(sym)
    }
    // 每组内按名称排序
    for (const arr of Array.from(groups.values())) arr.sort((a, b) => a.name.localeCompare(b.name))
    return Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0]))
  }, [symbols, filter])

  /** 大列表选择器：按文件名排序，搜索/过滤与侧栏独立，避免影响侧栏滚动位置 */
  const pickerSymbols = useMemo(() => {
    const q = pickerFilter.trim().toLowerCase()
    return symbols
      .filter((s) => !q ||
        s.name.toLowerCase().includes(q) ||
        s.source_file?.toLowerCase().includes(q) ||
        `0x${s.address.toString(16).toUpperCase().padStart(8, '0')}`.includes(q.toUpperCase()))
      .filter((s) => !pickerHideMonitored || !added.has(s.name))
      .slice()
      .sort((a, b) => {
        const fa = a.source_file || ''
        const fb = b.source_file || ''
        return fa.localeCompare(fb) || a.name.localeCompare(b.name)
      })
  }, [symbols, pickerFilter, pickerHideMonitored, added])

  // ELF 已加载时拉取符号列表
  const fetchSymbols = useCallback(async () => {
    if (!uid || !elfLoaded) return
    try {
      const res = await monitorService.getSymbols(uid, {
        filter, type: 'object', page: 1, page_size: 2000,
      })
      setSymbols(res.symbols)
    } catch { /* ignore */ }
  }, [uid, elfLoaded, filter])

  useEffect(() => {
    if (elfLoaded) fetchSymbols()
  }, [elfLoaded, fetchSymbols])

  // ── added 集合与 store variables 同步 ──
  // WatchPanel 删除变量时 store variables 变化，此处自动移除不再存在的符号名
  useEffect(() => {
    const storeNames = new Set<string>()
    for (const v of variables) {
      // 数组元素名为 baseName[idx]，取 baseName
      const baseName = v.name.replace(/\[\d+\]$/, '')
      storeNames.add(baseName)
    }
    setAdded((prev) => {
      if (prev.size === storeNames.size && Array.from(prev).every((name) => storeNames.has(name))) {
        return prev
      }
      return new Set(storeNames)
    })
    // 同步清理 checked 中已添加的（已添加的不应再处于待添加状态）
    setChecked((prev) => {
      let changed = false
      const next = new Set<string>()
      for (const name of Array.from(prev)) {
        if (storeNames.has(name)) { changed = true; continue }
        next.add(name)
      }
      return changed ? next : prev
    })
  }, [variables])

  // ── 批量添加：将所有勾选（checked）的变量一次性加入 watch 监视 ──
  const handleBatchAdd = useCallback(async () => {
    if (!uid || checked.size === 0) return
    if (varEditLocked) {
      pushNotification({
        source: 'monitor',
        type: 'warning', title: '无法修改变量表',
        message: '请先停止 Monitor 采样，再添加 RTT/RTT+ 变量',
        autoClose: true, autoCloseDelay: 3000,
      })
      return
    }
    setLoading(true)
    let okCount = 0
    const failures: { name: string; error: string }[] = []
    for (const sym of symbols) {
      if (!checked.has(sym.name)) continue
      if (sym.is_array) {
        // 数组：只添加首元素（elem_index=0），Watch 面板可展开
        try {
          const res = await monitorService.addVariable(uid, {
            name: sym.name, address: sym.address, type: sym.elem_type, elem_index: 0,
          })
          if (res.success) {
            addVariable(res.variable)
            registerArrayGroup({
              baseName: sym.name, elemCount: sym.elem_count, elemType: sym.elem_type,
              baseAddress: sym.address, elemSize: sym.elem_size, firstElemId: res.variable.id,
            })
            okCount++
            setAdded((s) => { const n = new Set(s); n.add(sym.name); return n })
          }
        } catch (e) {
          failures.push({ name: sym.name, error: (e as any)?.response?.data?.detail || (e as Error)?.message || '未知错误' })
        }
        setAddedElems((m) => { const c = { ...m }; c[sym.name] = new Set([0]); return c })
      } else {
        try {
          const res = await monitorService.addVariable(uid, {
            name: sym.name, address: sym.address, type: sym.type,
          })
          if (res.success) {
            addVariable(res.variable)
            okCount++
            setAdded((s) => { const n = new Set(s); n.add(sym.name); return n })
          }
        } catch (e) {
          failures.push({ name: sym.name, error: (e as any)?.response?.data?.detail || (e as Error)?.message || '未知错误' })
        }
      }
    }
    setChecked(new Set())
    setLoading(false)
    if (okCount > 0) {
      pushNotification({
        source: 'monitor',
        type: 'success', title: '已添加到 Watch',
        message: `${okCount} 个变量`,
        autoClose: true, autoCloseDelay: 2000,
      })
    }
    if (failures.length > 0) {
      pushNotification({
        source: 'monitor',
        type: 'error', title: `${failures.length} 个变量添加失败`,
        message: failures.map((f) => `${f.name}: ${f.error}`).join('\n'),
        autoClose: false,
      })
    }
  }, [uid, checked, symbols, addVariable, registerArrayGroup, pushNotification, varEditLocked])

  // ── 加载 ELF 文件（只支持 elf/axf）──
  const handleLoadElf = useCallback(async () => {
    if (!uid) return
    const filePath = await window.electron?.openFileDialog?.({
      extensions: ['elf', 'axf'],
      title: '选择 ELF/AXF 文件',
      pathKey: 'elf',
    })
    if (!filePath) return
    setLoading(true)
    try {
      const res = await monitorService.loadElf(uid, filePath)
      if (res.success) {
        setElf(filePath, res.symbol_count)
        elfChangeNotifiedRef.current = false
        pushNotification({
          source: 'monitor',
          type: 'success',
          title: 'ELF 已加载',
          message: `${res.symbol_count} 个变量符号`,
          autoClose: true, autoCloseDelay: 3000,
        })
        const symRes = await monitorService.getSymbols(uid, {
          type: 'object', page: 1, page_size: 2000,
        })
        setSymbols(symRes.symbols)
        // 新 ELF 的符号列表从干净视图开始，避免上一文件的搜索词或折叠分组
        // 把当前工程的变量（例如 main.c 下的 mon_*）隐藏起来。
        setFilter('')
        setCollapsedGroups(new Set())
        setChecked(new Set())
        setAddedElems({})
        setExpandedArrays(new Set())
      }
    } catch (e) {
      pushNotification({
        source: 'monitor',
        type: 'error', title: 'ELF 加载失败',
        message: e instanceof Error ? e.message : String(e),
        autoClose: true, autoCloseDelay: 5000,
      })
    } finally {
      setLoading(false)
    }
  }, [uid, setElf, pushNotification])

  // ── 重新加载已加载的 ELF（用已存路径，不弹文件框）──
  const reloadElf = useCallback(async () => {
    if (!uid || !elfPath) return
    setLoading(true)
    try {
      const res = await monitorService.loadElf(uid, elfPath)
      setElf(elfPath, res.symbol_count)
      setElfChanged(false)
      elfChangeNotifiedRef.current = false
      setFilter('')
      setCollapsedGroups(new Set())
      fetchSymbols()
      pushNotification({
        source: 'monitor',
        type: 'success', title: 'ELF 已重新加载',
        message: `${res.symbol_count} 个符号`,
        autoClose: true, autoCloseDelay: 2000,
      })
    } catch (e) {
      pushNotification({
        source: 'monitor',
        type: 'error', title: 'ELF 重载失败',
        message: e instanceof Error ? e.message : String(e),
        autoClose: true, autoCloseDelay: 5000,
      })
    } finally {
      setLoading(false)
    }
  }, [uid, elfPath, setElf, setElfChanged, fetchSymbols, pushNotification])

  // ── ELF 文件变化轮询：采样未运行时每 5 秒检测 mtime，变化则通过全局通知提醒 ──
  useEffect(() => {
    if (!uid || !elfLoaded || !elfPath || running) return
    let active = true
    const check = async () => {
      try {
        const r = await monitorService.checkElfChanged(uid)
        if (active && r.changed && !elfChangeNotifiedRef.current) {
          elfChangeNotifiedRef.current = true
          setElfChanged(true)
          pushNotification({
            source: 'monitor',
            type: 'warning',
            title: 'ELF 文件已变化',
            message: `${elfPath.split(/[\\/]/).pop()} 已更新，建议重新加载以同步符号表`,
            autoClose: false,
          })
        }
      } catch { /* ignore */ }
    }
    check()
    const id = setInterval(check, 5000)
    return () => { active = false; clearInterval(id) }
  }, [uid, elfLoaded, elfPath, running, setElfChanged, pushNotification])

  // ── 分组折叠 ──
  const toggleGroup = (file: string) => {
    setCollapsedGroups((s) => {
      const next = new Set(s)
      if (next.has(file)) next.delete(file)
      else next.add(file)
      return next
    })
  }

  // ── 复选框勾选：切换 checked 状态（待添加），不立即加入 watch ──
  // 已添加到 watch 的变量：点击复选框 = 移除（乐观更新，404 静默）
  const toggleSelect = async (sym: MonitorSymbol) => {
    if (!uid) return
    if (varEditLocked) {
      pushNotification({
        source: 'monitor',
        type: 'warning', title: '无法修改变量表',
        message: '请先停止 Monitor 采样，再增删 RTT/RTT+ 变量',
        autoClose: true, autoCloseDelay: 3000,
      })
      return
    }
    const isAdded = added.has(sym.name)
    if (isAdded) {
      // 已添加 → 点击 = 移除
      const toRemove = variables.filter((v) => v.name === sym.name || v.name.startsWith(`${sym.name}[`))
      for (const v of toRemove) {
        try {
          await monitorService.removeVariable(uid, v.id)
          removeVariable(v.id)
        } catch (e) {
          const status = (e as { response?: { status?: number } })?.response?.status
          if (status === 404) {
            removeVariable(v.id)
            continue
          }
          pushNotification({
            source: 'monitor',
            type: 'error', title: '移除变量失败',
            message: e instanceof Error ? e.message : String(e),
            autoClose: true, autoCloseDelay: 3000,
          })
          return
        }
      }
      setAdded((s) => { const n = new Set(s); n.delete(sym.name); return n })
      setAddedElems((m) => { const c = { ...m }; delete c[sym.name]; return c })
      removeArrayGroup(sym.name)
    } else {
      // 未添加 → 点击 = 切换 checked（待添加）状态
      setChecked((s) => {
        const n = new Set(s)
        if (n.has(sym.name)) n.delete(sym.name)
        else n.add(sym.name)
        return n
      })
    }
  }

  /** 大列表弹窗：只切换“待添加”勾选；已监视变量不能在弹窗中误删 */
  const togglePickerSymbol = useCallback((sym: MonitorSymbol) => {
    if (added.has(sym.name)) return
    setChecked((s) => {
      const n = new Set(s)
      if (n.has(sym.name)) n.delete(sym.name)
      else n.add(sym.name)
      return n
    })
  }, [added])

  // ── 数组展开/收起 ──
  const toggleArrayExpand = (name: string) => {
    setExpandedArrays((s) => {
      const next = new Set(s)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  // ── 数组元素勾选 → 即时添加/移除监视（不连续多选）──
  // 注意：数组整体（toggleSelect）走批量添加流程；单个元素仍保持即时添加/移除
  const toggleElem = async (sym: MonitorSymbol, idx: number) => {
    if (!uid) return
    if (varEditLocked) {
      pushNotification({
        source: 'monitor',
        type: 'warning', title: '无法修改变量表',
        message: '请先停止 Monitor 采样，再增删 RTT/RTT+ 变量',
        autoClose: true, autoCloseDelay: 3000,
      })
      return
    }
    const elemSet = addedElems[sym.name]
    const isAdded = elemSet?.has(idx) ?? false
    if (isAdded) {
      // 移除单个元素（乐观更新，404 静默）
      const varToRemove = variables.find((v) => v.name === `${sym.name}[${idx}]`)
      if (varToRemove) {
        try {
          await monitorService.removeVariable(uid, varToRemove.id)
          removeVariable(varToRemove.id)
        } catch (e) {
          const status = (e as { response?: { status?: number } })?.response?.status
          if (status === 404) {
            removeVariable(varToRemove.id)
          } else {
            pushNotification({
              source: 'monitor',
              type: 'error', title: '移除变量失败',
              message: e instanceof Error ? e.message : String(e),
              autoClose: true, autoCloseDelay: 3000,
            })
            return
          }
        }
      }
      setAddedElems((m) => {
        const c = { ...m }
        const s = new Set(c[sym.name] ?? [])
        s.delete(idx)
        if (s.size === 0) delete c[sym.name]
        else c[sym.name] = s
        return c
      })
    } else {
      // 添加单个元素
      try {
        const res = await monitorService.addVariable(uid, {
          name: sym.name, address: sym.address, type: sym.elem_type, elem_index: idx,
        })
        if (res.success) {
          addVariable(res.variable)
          setAddedElems((m) => {
            const c = { ...m }
            const s = new Set(c[sym.name] ?? [])
            s.add(idx)
            c[sym.name] = s
            return c
          })
        }
      } catch { /* ignore */ }
    }
  }

  // ── 删除监视变量 ──
  const handleRemoveVar = useCallback(async (id: string) => {
    if (!uid) return
    if (varEditLocked) {
      pushNotification({
        source: 'monitor',
        type: 'warning', title: '无法修改变量表',
        message: '请先停止 Monitor 采样，再移除 RTT/RTT+ 变量',
        autoClose: true, autoCloseDelay: 3000,
      })
      return
    }
    const target = variables.find((v) => v.id === id)
    if (!target) return
    try {
      await monitorService.removeVariable(uid, id)
      removeVariable(id)
    } catch (e) {
      const status = (e as { response?: { status?: number } })?.response?.status
      const msg = e instanceof Error ? e.message : String(e)
      if (status === 404 || /404|not found/i.test(msg)) {
        removeVariable(id)
      } else {
        pushNotification({
          source: 'monitor',
          type: 'error', title: '移除变量失败',
          message: msg,
          autoClose: true, autoCloseDelay: 3000,
        })
      }
    }
  }, [uid, variables, removeVariable, pushNotification, varEditLocked])

  // ── 手动地址格式校验 ──
  const validateManual = (): { ok: boolean; addr?: number; msg?: string } => {
    if (!manualName.trim()) return { ok: false, msg: '请输入变量名' }
    if (variables.some((v) => v.name === manualName.trim())) {
      return { ok: false, msg: '变量名已存在' }
    }
    const addrStr = manualAddr.trim().replace(/^0x/i, '')
    if (!/^[0-9a-fA-F]+$/.test(addrStr)) {
      return { ok: false, msg: '地址格式错误（需 0x 前缀十六进制或十进制）' }
    }
    const isHex = manualAddr.trim().toLowerCase().startsWith('0x')
    const addr = parseInt(manualAddr.trim(), isHex ? 16 : 10)
    if (isNaN(addr) || addr < 0 || addr > 0xffffffff) {
      return { ok: false, msg: '地址超出 32 位范围' }
    }
    if (addr === 0) return { ok: false, msg: '地址 0x00000000 通常非法' }
    return { ok: true, addr }
  }

  const handleAddManual = useCallback(async () => {
    if (!uid) return
    if (varEditLocked) {
      pushNotification({
        source: 'monitor',
        type: 'warning', title: '无法修改变量表',
        message: '请先停止 Monitor 采样，再添加 RTT/RTT+ 变量',
        autoClose: true, autoCloseDelay: 3000,
      })
      return
    }
    setManualErr(null)
    const v = validateManual()
    if (!v.ok) { setManualErr(v.msg!); return }
    try {
      const res = await monitorService.addVariable(uid, {
        name: manualName.trim(), address: v.addr!, type: manualType,
      })
      if (res.success) {
        addVariable(res.variable)
        pushNotification({
          source: 'monitor',
          type: 'success', title: '已添加手动变量',
          message: `${manualName.trim()} @ 0x${(v.addr! >>> 0).toString(16).toUpperCase().padStart(8, '0')}`,
          autoClose: true, autoCloseDelay: 3000,
        })
        setManualName(''); setManualAddr(''); setShowManualDialog(false)
      } else {
        setManualErr('地址不可读（探针已连接时后端会探测）')
      }
    } catch (e) {
      const msg = (e as { response?: { data?: { detail?: string } } }).response?.data?.detail
        ?? (e instanceof Error ? e.message : String(e))
      setManualErr(msg)
    }
  }, [uid, varEditLocked, manualName, manualAddr, manualType, variables, addVariable, pushNotification])

  /** 确认 CSV 导出：按所选范围回调父组件导出 */
  const handleExportConfirm = useCallback(() => {
    setShowExportDialog(false)
    if (exportMode === 'all') {
      onExportCsv()
    } else if (exportMode === 'recent') {
      onExportCsv({ mode: 'recent', recentSeconds: exportRecentSec })
    } else {
      const s = Number(exportStartSec)
      const e = Number(exportEndSec)
      if (Number.isFinite(s) && Number.isFinite(e) && e > s) {
        onExportCsv({ mode: 'custom', startMs: Math.round(s * 1000), endMs: Math.round(e * 1000) })
      } else {
        onExportCsv()
      }
    }
  }, [exportMode, exportRecentSec, exportStartSec, exportEndSec, onExportCsv])

  return (
    <div className="flex w-full flex-1 flex-col">
      {/* ① 采样控制 */}
      <WorkbenchSection
        id="sampling-control"
        title="采样控制"
        icon={Gauge}
        expanded={samplingSection.expanded}
        onToggle={samplingSection.toggle}
      >
        <div className="space-y-1.5 p-2">
          {/* [启动/暂停] [停止] */}
          <div className="flex gap-1.5">
            <button
              className={cn(
                'flex h-7 flex-1 items-center justify-center gap-1 rounded-md text-xs font-medium transition-colors',
                running && !paused
                  ? 'bg-amber-500/15 text-amber-600 hover:bg-amber-500/25'
                  : 'bg-primary text-primary-foreground hover:bg-primary/90',
                (starting && 'opacity-60 cursor-wait'),
                (!isConnected && 'opacity-40 cursor-not-allowed'),
              )}
              onClick={onStartPause}
              disabled={!isConnected || starting}
            >
              {running && !paused ? <Pause className="size-3" /> : <Play className="size-3" />}
              {running && !paused ? '暂停' : running && paused ? '继续' : starting ? '启动中...' : '启动'}
            </button>
            <button
              className={cn(
                'flex h-7 flex-1 items-center justify-center gap-1 rounded-md text-xs font-medium transition-colors',
                'bg-destructive/10 text-destructive hover:bg-destructive/20',
                (!running || starting) && 'opacity-40 cursor-not-allowed',
              )}
              onClick={onStop}
              disabled={!running || starting}
            >
              <Square className="size-3" /> 停止
            </button>
          </div>
          {/* Follow */}
          <button
            className={cn(
              'flex h-7 w-full items-center justify-center gap-1 rounded-md border text-xs transition-colors',
              follow ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted/30',
            )}
            onClick={() => setFollow(!follow)}
            title="Follow 模式：跟随最新数据滚动；启用触发时以触发点对齐"
          >
            <Gauge className="size-3" /> Follow
          </button>
        </div>
      </WorkbenchSection>

      {/* ② 目标设备控制 */}
      <WorkbenchSection
        id="target-control"
        title="目标设备控制"
        icon={RotateCcw}
        expanded={targetSection.expanded}
        onToggle={targetSection.toggle}
      >
        <div className="space-y-1.5 p-2">
          {/* [Run/Halt] [Reset]：直接操作 CPU 内核，与采样独立 */}
          <div className="flex gap-1.5">
            <button
              className={cn(
                'flex h-7 flex-1 items-center justify-center gap-1 rounded-md border text-xs font-medium transition-colors',
                coreState === 'running'
                  ? 'border-amber-500/50 bg-amber-500/10 text-amber-600 hover:bg-amber-500/20'
                  : 'border-emerald-500/50 bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20',
                !isConnected && 'opacity-40 cursor-not-allowed',
              )}
              onClick={onToggleDevice}
              disabled={!isConnected}
              title="Run/Halt 目标内核（不影响采样）"
            >
              {coreState === 'running' ? <><Pause className="size-3" /> Halt</> : <><Play className="size-3" /> Run</>}
            </button>
            <button
              className={cn(
                'flex h-7 flex-1 items-center justify-center gap-1 rounded-md border border-border text-xs font-medium transition-colors',
                'text-muted-foreground hover:bg-muted/30 hover:text-foreground',
                !isConnected && 'opacity-40 cursor-not-allowed',
              )}
              onClick={onReset}
              disabled={!isConnected}
              title="复位目标芯片"
            >
              <RotateCcw className="size-3" /> Reset
            </button>
          </div>
        </div>
      </WorkbenchSection>

      {/* ③ 采样配置 */}
      <WorkbenchSection
        id="sampling-config"
        title="采样配置"
        icon={SlidersHorizontal}
        expanded={configSection.expanded}
        onToggle={configSection.toggle}
      >
        <div className="space-y-1.5 p-2">
          {/* 传输模式：RTT 同步 / HSS 异步 */}
          <div className="flex items-center rounded-md border border-border p-0.5">
            <button
              onClick={() => !running && setTransport('swd')}
              disabled={running}
              className={cn(
                'flex h-6 flex-1 items-center justify-center gap-1 rounded-md text-xs font-medium transition-colors',
                transport === 'swd' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                running && 'opacity-50 cursor-not-allowed',
              )}
              title="HSS 异步：调试器通过 SWD 直接读内存，非侵入，速度受调试接口限制"
            >
              <Zap className="size-3" /> HSS
            </button>
            <button
              onClick={() => !running && setTransport('rtt')}
              disabled={running}
              className={cn(
                'flex h-6 flex-1 items-center justify-center gap-1 rounded-md text-xs font-medium transition-colors',
                transport === 'rtt' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                running && 'opacity-50 cursor-not-allowed',
              )}
              title="RTT 同步：固件集成 SEGGER_RTT 主动推送，速度快、与代码同步，但侵入固件"
            >
              <Radio className="size-3" /> RTT
            </button>
            <button
              onClick={() => !running && setTransport('rtt_plus')}
              disabled={running}
              className={cn(
                'flex h-6 flex-1 items-center justify-center gap-1 rounded-md text-xs font-medium transition-colors',
                transport === 'rtt_plus' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                running && 'opacity-50 cursor-not-allowed',
              )}
              title="RTT+：上位机下发变量表，固件按帧回传带时间戳的原始值"
            >
              <RadioTower className="size-3" /> RTT+
            </button>
          </div>
          {/* 采样率 */}
          <div className="flex items-center gap-1.5">
            <span className="shrink-0 w-14 text-xs text-muted-foreground">采样率</span>
            <select
              className="h-7 flex-1 rounded-md border border-border bg-background px-1 text-xs"
              value={rateHz}
              onChange={(e) => setRateHz(Number(e.target.value))}
              disabled={running}
              title="采样率：后端每秒从目标读取变量的次数（数据采集频率）"
            >
              {RATE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          {/* 渲染帧率（独立于采样率，控制波形图刷新频率）*/}
          <div className="flex items-center gap-1.5">
            <span className="shrink-0 w-14 text-xs text-muted-foreground">渲染帧率</span>
            <select
              className="h-7 flex-1 rounded-md border border-border bg-background px-1 text-xs"
              value={fps}
              onChange={(e) => setFps(Number(e.target.value))}
              title="渲染帧率：波形图每秒重绘次数（与采样率独立，降低可减少 CPU 占用）"
            >
              {FPS_OPTIONS.map((f) => <option key={f} value={f}>{f} FPS</option>)}
            </select>
          </div>
          {/* 时基（div 时间分辨率，控制 X 轴，与鼠标滚轮联动）*/}
          <div className="flex items-center gap-1.5">
            <span className="shrink-0 w-14 text-xs text-muted-foreground">时基</span>
            <select
              className="h-7 flex-1 rounded-md border border-border bg-background px-1 text-xs"
              value={timebase}
              onChange={(e) => setTimebase(Number(e.target.value))}
              title="时基（每格代表的时间，决定 Follow 模式时间窗口宽度 = 时基 × 10 格；鼠标滚轮可步进切换）"
            >
              {TIMEBASE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          {/* 波形操作：全览 / 清空 / 导出 CSV */}
          <div className="flex items-center gap-1.5 pt-0.5">
            <button
              className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md border border-border text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/30 hover:text-foreground"
              onClick={onFitAll}
              title="全览：关闭 Follow，缩放显示全部已采数据"
            >
              <Maximize2 className="size-3" /> 全览
            </button>
            <button
              className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md border border-border text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/30 hover:text-foreground"
              onClick={onClear}
              title="清空已采集的波形数据（不影响采样运行）"
            >
              <Trash2 className="size-3" /> 清空
            </button>
            <button
              className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md border border-border text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/30 hover:text-foreground"
              onClick={() => setShowExportDialog(true)}
              title="导出当前采样数据为 CSV 文件（可选择时间范围）"
            >
              <Download className="size-3" /> 导出 CSV
            </button>
          </div>
          {/* 默认每通道独立 Y 轴；共享 Y 轴用于比较绝对量级，默认关闭 */}
          <div className="flex items-center gap-1.5">
            <button
              className={cn(
                'flex h-7 flex-1 items-center justify-center gap-1 rounded-md border text-xs font-medium transition-colors',
                sharedYAxis
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border text-muted-foreground hover:bg-muted/30 hover:text-foreground',
              )}
              onClick={() => setSharedYAxis(!sharedYAxis)}
              title={`共享 Y 轴：所有可见通道共用同一原始 Y 轴（当前 ${visibleChCount} 个可见通道）；开启后量级差异大时小信号可能被压扁。关闭时每个变量使用各自的自动/手动 Y 轴`}
            >
              <SlidersHorizontal className="size-3" /> 共享 Y 轴 {sharedYAxis ? 'ON' : 'OFF'}
            </button>
          </div>
          {transport !== 'swd' && (
            <div className="flex items-start gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 p-1.5 text-[10px] text-amber-600">
              <AlertTriangle className="size-3 shrink-0 mt-0.5" />
              <span>
                {transport === 'rtt'
                  ? 'RTT 模式支持旧 OMNI 帧或 J-Scope 通道（如 JScope_I4I4I4I4）；J-Scope 旧模式需按通道顺序添加相同数量的变量。'
                  : 'RTT+ 支持 OMNI v1 或 J-Scope RTT-Plus（JScope_Data_t / JScope_Config）；上位机按当前变量表配置固件。'}
              </span>
            </div>
          )}
        </div>
      </WorkbenchSection>

      {/* ④ 变量列表 */}
      <WorkbenchSection
        id="variables"
        title="变量列表"
        icon={SlidersHorizontal}
        expanded={variablesSection.expanded}
        onToggle={variablesSection.toggle}
        fill={variablesSection.expanded}
      >
        {/* ELF 加载 */}
        <div className="space-y-1.5 border-b border-border p-2">
          <div className="flex gap-1.5">
            {elfLoaded ? (
              <>
                {/* 已加载：重新加载（文件变化时高亮） + 更换文件 */}
                <button
                  className={cn(
                    'flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md border text-xs font-medium transition-colors',
                    elfChanged
                      ? 'border-amber-500 bg-amber-500/10 text-amber-600 hover:bg-amber-500/20'
                      : 'border-primary bg-primary/10 text-primary hover:bg-primary/20',
                  )}
                  onClick={reloadElf}
                  disabled={!uid || loading}
                  title={elfChanged ? 'ELF 文件已变化，点击重新加载' : '重新加载当前 ELF 文件'}
                >
                  {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RotateCcw className="size-3.5" />}
                  {loading ? '加载中...' : '重新加载'}
                </button>
                <button
                  className="flex h-7 items-center justify-center gap-1.5 rounded-md border border-border px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/30 hover:text-foreground"
                  onClick={handleLoadElf}
                  disabled={!uid || loading || running}
                  title="选择新的 ELF 文件"
                >
                  <FileUp className="size-3.5" /> 更换
                </button>
                <button
                  className="flex h-7 items-center justify-center gap-1 rounded-md border border-border px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/30 hover:text-foreground"
                  onClick={() => setShowPicker(true)}
                  disabled={!uid}
                  title="在大窗口中搜索、筛选并批量选择变量"
                >
                  <Maximize2 className="size-3.5" /> 选择
                </button>
              </>
            ) : (
              <button
                className="flex h-7 w-full items-center justify-center gap-1.5 rounded-md border border-primary bg-primary/10 text-xs font-medium text-primary hover:bg-primary/20 disabled:opacity-50"
                onClick={handleLoadElf}
                disabled={!uid || loading || running}
              >
                {loading ? <Loader2 className="size-3.5 animate-spin" /> : <FileUp className="size-3.5" />}
                {loading ? '加载中...' : '加载 ELF 文件'}
              </button>
            )}
          </div>
        </div>

      {/* ── 变量浏览（ELF 已加载）── */}
      {elfLoaded && (
        <div className="flex min-h-0 flex-1 flex-col border-b border-border">
          {/* 搜索 */}
          <div className="flex items-center gap-1.5 p-2 pb-1">
            <div className="relative flex-1">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 size-3 text-muted-foreground" />
              <input
                className="w-full h-6 rounded-md border border-border bg-background pl-6 pr-2 text-[11px]"
                placeholder="过滤变量名"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </div>
            <span className="shrink-0 text-[10px] text-muted-foreground">{symbols.length}</span>
          </div>

          {/* 分组符号列表（单一表头 + 文件分组行） */}
          <div className="min-h-0 flex-1 overflow-auto px-1">
            <table className="w-full text-[11px]">
              <thead className="sticky top-0 bg-background z-10">
                <tr className="text-[10px] text-muted-foreground border-b border-border">
                  <th className="w-5 px-1 py-0.5 font-medium text-left"></th>
                  <th className="px-1 py-0.5 font-medium text-left">Name</th>
                  <th className="px-1 py-0.5 font-medium text-left w-20">Address</th>
                  <th className="px-1 py-0.5 font-medium text-left w-16">Type</th>
                  <th className="px-1 py-0.5 font-medium text-center w-10">Size</th>
                </tr>
              </thead>
              <tbody>
                {groupedSymbols.map(([file, syms]) => {
                  const collapsed = collapsedGroups.has(file)
                  return (
                    <Fragment key={file}>
                      {/* 文件分组行 */}
                      <tr
                        className="cursor-pointer hover:bg-muted/30 border-b border-border"
                        onClick={() => toggleGroup(file)}
                      >
                        <td colSpan={5} className="px-1 py-1 text-xs font-medium">
                          <div className="flex items-center gap-1">
                            {collapsed ? <ChevronRight className="size-3" /> : <ChevronDown className="size-3" />}
                            <span className="truncate" title={file}>{file.split(/[\\/]/).pop()}</span>
                            <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">{syms.length}</span>
                          </div>
                        </td>
                      </tr>
                      {/* 组内符号 */}
                      {!collapsed && syms.map((sym) => {
                        const isSel = added.has(sym.name)
                        const isExp = expandedArrays.has(sym.name)
                        const partSet = addedElems[sym.name]
                        const isChecked = checked.has(sym.name)
                        return (
                          <Fragment key={sym.name}>
                            <tr
                              className={cn('border-b border-border/30', isSel && 'bg-primary/5', !isSel && isChecked && 'bg-primary/3')}
                            >
                              <td className="w-5 px-1 py-0.5">
                                <input
                                  type="checkbox"
                                  className="size-3 cursor-pointer"
                                  checked={isSel || isChecked}
                                  onChange={() => toggleSelect(sym)}
                                  disabled={varEditLocked}
                                  title={varEditLocked
                                    ? 'RTT/RTT+ 采样运行中不能增删变量'
                                    : isSel ? '已添加到 Watch（点击移除）' : isChecked ? '已勾选（点击取消）' : '点击勾选待添加'}
                                />
                              </td>
                              <td className="px-1 py-0.5">
                                <div className="flex items-center gap-0.5">
                                  {sym.is_array && sym.elem_count > 0 && (
                                    <button
                                      className="text-muted-foreground hover:text-foreground"
                                      onClick={(e) => { e.stopPropagation(); toggleArrayExpand(sym.name) }}
                                      title={isExp ? '收起元素' : '展开元素'}
                                    >
                                      {isExp ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
                                    </button>
                                  )}
                                  <span className="truncate" title={sym.is_guess ? `${sym.name}（数组类型为猜测，无调试信息）` : sym.name}>
                                    {sym.name}
                                    {sym.is_array && <span className="text-muted-foreground">[{sym.elem_count}]</span>}
                                    {sym.is_guess && (
                                      <span className="text-amber-500" title="无调试信息，数组类型按 size 猜测">*</span>
                                    )}
                                  </span>
                                </div>
                              </td>
                              <td className="px-1 py-0.5 font-mono text-[10px] w-20">
                                0x{sym.address.toString(16).toUpperCase().padStart(8, '0')}
                              </td>
                              <td className="px-1 py-0.5 font-mono text-[10px] w-16">
                                {sym.is_array ? `${sym.elem_type}[${sym.elem_count}]` : sym.type}
                              </td>
                              <td className="px-1 py-0.5 font-mono text-[10px] text-center w-10">{sym.size}</td>
                            </tr>
                            {/* 数组元素二级列表（展开） */}
                            {sym.is_array && isExp && (
                              <>
                                {partSet && partSet.size > 0 && !isSel && (
                                  <tr className="bg-primary/5">
                                    <td colSpan={5} className="px-2 py-0.5 text-[10px] text-primary">
                                      已监视 {partSet.size}/{sym.elem_count} 个元素
                                    </td>
                                  </tr>
                                )}
                                {Array.from({ length: sym.elem_count }, (_, i) => {
                                  const elemAddr = sym.address + i * sym.elem_size
                                  const checked = isSel || (partSet?.has(i) ?? false)
                                  return (
                                    <tr
                                      key={`${sym.name}[${i}]`}
                                      className={cn('bg-muted/10', checked && 'bg-primary/5')}
                                    >
                                      <td className="w-5 px-1 py-0.5">
                                        <input
                                          type="checkbox"
                                          className="size-3 cursor-pointer"
                                          checked={checked}
                                          onChange={() => toggleElem(sym, i)}
                                          disabled={isSel || varEditLocked}
                                          title={checked ? '已添加到 Watch（点击移除）' : '点击勾选待添加'}
                                        />
                                      </td>
                                      <td className="px-1 py-0.5 pl-4 font-mono text-[10px]">
                                        {sym.name}[{i}]
                                      </td>
                                      <td className="px-1 py-0.5 font-mono text-[10px] w-20">
                                        0x{elemAddr.toString(16).toUpperCase().padStart(8, '0')}
                                      </td>
                                      <td className="px-1 py-0.5 font-mono text-[10px] w-16">{sym.elem_type}</td>
                                      <td className="px-1 py-0.5 font-mono text-[10px] text-center w-10">{sym.elem_size}</td>
                                    </tr>
                                  )
                                })}
                              </>
                            )}
                          </Fragment>
                        )
                      })}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
            {groupedSymbols.length === 0 && (
              <div className="px-2 py-4 text-center text-xs text-muted-foreground">
                {filter ? '无匹配符号' : '无符号'}
              </div>
            )}
          </div>

          {/* 底部操作栏：两个按钮平均分布 */}
          <div className="flex gap-1.5 border-t border-border p-1.5">
            <Button
              variant="outline"
              size="sm"
              className="h-8 flex-1 gap-1.5"
              onClick={() => setShowManualDialog(true)}
              disabled={!uid}
              title="手动输入地址和类型添加变量"
            >
              <SlidersHorizontal className="size-4" />
              自定义变量
            </Button>
            <Button
              variant="default"
              size="sm"
              className="h-8 flex-1 gap-1.5"
              onClick={handleBatchAdd}
              disabled={checked.size === 0 || loading || !uid}
              title={checked.size === 0 ? '请先勾选变量' : `将 ${checked.size} 个勾选变量添加到 Watch`}
            >
              {loading ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              添加到 Watch{checked.size > 0 && ` (${checked.size})`}
            </Button>
          </div>
        </div>
      )}
      </WorkbenchSection>

      {/* 自定义变量弹窗 */}
      <Dialog open={showManualDialog} onOpenChange={setShowManualDialog}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>自定义变量</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">变量名</label>
              <input
                className="h-8 w-full rounded-md border border-border bg-background px-2 text-sm"
                placeholder="例如 myVar"
                value={manualName}
                onChange={(e) => { setManualName(e.target.value); setManualErr(null) }}
                onKeyDown={(e) => { if (e.key === 'Enter') handleAddManual() }}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">地址</label>
              <div className="flex gap-1.5">
                <input
                  className="h-8 flex-1 rounded-md border border-border bg-background px-2 text-sm font-mono"
                  placeholder="0x20000000"
                  value={manualAddr}
                  onChange={(e) => { setManualAddr(e.target.value); setManualErr(null) }}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleAddManual() }}
                />
                <select
                  className="h-8 rounded-md border border-border bg-background px-2 text-sm"
                  value={manualType}
                  onChange={(e) => setManualType(e.target.value as MonitorVarType)}
                >
                  {VAR_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
            </div>
            {manualErr && (
              <div className="flex items-center gap-1 text-xs text-red-500">
                <AlertTriangle className="size-3.5" /> {manualErr}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowManualDialog(false)}>取消</Button>
            <Button onClick={handleAddManual} disabled={!manualName.trim() || !manualAddr.trim()}>
              <Plus className="size-4" />
              添加
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CSV 导出范围对话框 */}
      <Dialog open={showExportDialog} onOpenChange={setShowExportDialog}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>导出 CSV</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-muted-foreground">导出范围</label>
              <div className="flex gap-1.5">
                {([
                  { v: 'all', label: '全部数据' },
                  { v: 'recent', label: '最近时段' },
                  { v: 'custom', label: '自定义' },
                ] as const).map((o) => (
                  <button
                    key={o.v}
                    className={cn(
                      'h-7 flex-1 rounded-md border border-border text-xs font-medium transition-colors',
                      exportMode === o.v
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'text-muted-foreground hover:bg-muted/30 hover:text-foreground',
                    )}
                    onClick={() => setExportMode(o.v)}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
            {exportMode === 'recent' && (
              <div className="flex items-center gap-1.5">
                <span className="shrink-0 w-14 text-xs text-muted-foreground">最近</span>
                <select
                  className="h-7 flex-1 rounded-md border border-border bg-background px-1 text-xs"
                  value={exportRecentSec}
                  onChange={(e) => setExportRecentSec(Number(e.target.value))}
                >
                  {[5, 10, 30, 60, 120, 300].map((s) => (
                    <option key={s} value={s}>{s} 秒</option>
                  ))}
                </select>
              </div>
            )}
            {exportMode === 'custom' && (
              <div className="flex items-center gap-1.5">
                <span className="shrink-0 text-[11px] text-muted-foreground">从</span>
                <input
                  type="number" min={0} step={0.1}
                  className="h-7 w-16 rounded-md border border-border bg-background px-1 text-xs font-mono"
                  value={exportStartSec}
                  onChange={(e) => setExportStartSec(e.target.value)}
                  title="起始时间（秒，相对采样起点）"
                />
                <span className="text-[11px] text-muted-foreground">s 到</span>
                <input
                  type="number" min={0} step={0.1}
                  className="h-7 w-16 rounded-md border border-border bg-background px-1 text-xs font-mono"
                  value={exportEndSec}
                  onChange={(e) => setExportEndSec(e.target.value)}
                  title="结束时间（秒，相对采样起点）"
                />
                <span className="text-[11px] text-muted-foreground">s</span>
              </div>
            )}
            <p className="text-[10px] text-muted-foreground">
              {exportMode === 'all' && '导出本次采样的全部数据。'}
              {exportMode === 'recent' && '导出距当前最近 N 秒的数据（按最新采样点向前推算）。'}
              {exportMode === 'custom' && '时间相对采样起点（t_ms/1000），超出实际数据范围的部分自动忽略。'}
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowExportDialog(false)}>取消</Button>
            <Button onClick={handleExportConfirm}>
              <Download className="size-4" />
              导出
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 大列表选择器：侧栏空间不足时，用宽弹窗完成搜索、筛选和批量勾选 */}
      <Dialog open={showPicker} onOpenChange={setShowPicker}>
        <DialogContent className="flex h-[82vh] max-h-[760px] max-w-4xl flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>选择监视变量</DialogTitle>
          </DialogHeader>
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="relative min-w-[180px] flex-1">
              <Search className="absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted-foreground" />
              <input
                className="h-7 w-full rounded-md border border-border bg-background pl-7 pr-2 text-xs"
                placeholder="搜索变量名、地址或源文件"
                value={pickerFilter}
                onChange={(e) => setPickerFilter(e.target.value)}
                autoFocus
              />
            </div>
            <label className="flex cursor-pointer items-center gap-1 text-[11px] text-muted-foreground">
              <input
                type="checkbox"
                checked={pickerHideMonitored}
                onChange={(e) => setPickerHideMonitored(e.target.checked)}
              />
              仅未监视
            </label>
            <button
              className="h-7 rounded-md border border-border px-2 text-[11px] hover:bg-muted/30 disabled:opacity-50"
              disabled={pickerSymbols.length === 0}
              onClick={() => {
                setChecked((prev) => {
                  const next = new Set(prev)
                  for (const s of pickerSymbols) {
                    if (!added.has(s.name)) next.add(s.name)
                  }
                  return next
                })
              }}
            >
              全选当前结果
            </button>
            <button
              className="h-7 rounded-md border border-border px-2 text-[11px] hover:bg-muted/30 disabled:opacity-50"
              disabled={checked.size === 0}
              onClick={() => setChecked(new Set())}
            >
              清空勾选
            </button>
          </div>
          {varEditLocked && (
            <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-600">
              RTT/RTT+ 采样运行中不能增删变量；可以先勾选，停止采样后再添加。
            </p>
          )}
          <div className="min-h-0 flex-1 overflow-auto rounded-md border border-border">
            <table className="w-full min-w-[700px] text-xs">
              <thead className="sticky top-0 z-10 bg-muted text-[11px] text-muted-foreground">
                <tr>
                  <th className="w-7 px-2 py-1.5 text-left"></th>
                  <th className="px-2 py-1.5 text-left">变量名</th>
                  <th className="px-2 py-1.5 text-left">地址</th>
                  <th className="px-2 py-1.5 text-left">类型</th>
                  <th className="w-12 px-2 py-1.5 text-right">大小</th>
                  <th className="px-2 py-1.5 text-left">源文件</th>
                </tr>
              </thead>
              <tbody>
                {pickerSymbols.map((sym) => {
                  const isMonitored = added.has(sym.name)
                  const isChecked = checked.has(sym.name)
                  return (
                    <tr
                      key={`${sym.source_file || ''}:${sym.name}`}
                      className={cn(
                        'cursor-pointer border-t border-border/40 hover:bg-muted/20',
                        isMonitored && 'cursor-default bg-muted/20 text-muted-foreground',
                        isChecked && !isMonitored && 'bg-primary/5',
                      )}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).tagName !== 'INPUT') togglePickerSymbol(sym)
                      }}
                    >
                      <td className="px-2 py-1.5">
                        <input
                          type="checkbox"
                          className="size-3.5 cursor-pointer"
                          checked={isMonitored || isChecked}
                          disabled={isMonitored}
                          onChange={() => togglePickerSymbol(sym)}
                        />
                      </td>
                      <td className="px-2 py-1.5 font-mono">
                        <span>{sym.name}</span>
                        {sym.is_array && <span className="text-muted-foreground">[{sym.elem_count}]</span>}
                        {sym.is_guess && <span className="ml-1 text-amber-500" title="无调试信息，数组类型按 size 猜测">*</span>}
                        {isMonitored && <span className="ml-2 rounded bg-primary/10 px-1 text-[10px] text-primary">已监视</span>}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-[11px]">
                        0x{sym.address.toString(16).toUpperCase().padStart(8, '0')}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-[11px]">
                        {sym.is_array ? `${sym.elem_type}[${sym.elem_count}]` : sym.type}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono text-[11px]">{sym.size}</td>
                      <td className="max-w-[220px] truncate px-2 py-1.5 text-[11px] text-muted-foreground" title={sym.source_file}>
                        {sym.source_file ? sym.source_file.split(/[\\/]/).pop() : 'unknown'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {pickerSymbols.length === 0 && (
              <div className="p-6 text-center text-xs text-muted-foreground">
                {pickerHideMonitored ? '没有未监视的匹配变量，可关闭“仅未监视”查看全部' : '无匹配变量'}
              </div>
            )}
          </div>
          <DialogFooter className="items-center justify-between gap-2 sm:justify-between">
            <span className="mr-auto text-[11px] text-muted-foreground">
              已监视 {added.size} 个 · 待添加 {checked.size} 个 · 当前列出 {pickerSymbols.length}/{symbols.length}
            </span>
            <Button variant="outline" onClick={() => setShowPicker(false)}>取消</Button>
            <Button
              onClick={async () => {
                await handleBatchAdd()
                setShowPicker(false)
              }}
              disabled={checked.size === 0 || varEditLocked}
            >
              <Plus className="size-4" />
              添加到 Watch
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 监视变量/通道配置已移至下方 Watch 面板：每行可展开配置偏移/缩放/触发 */}
    </div>
  )
}
