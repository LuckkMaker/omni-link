import type { DeviceKind, LogLevel, LogSource } from './log'
import type { AiAPI } from './ai'

/** 仿真器信息 */
export interface ProbeInfo {
  uid: string
  vendor: string
  product: string
  vid: number
  pid: number
  serial: string
}

/** 仿真器连接状态 */
export type ProbeState = 'disconnected' | 'connecting' | 'connected' | 'error'

/** 带状态的仿真器信息（后端 get_probe_states 返回） */
export interface ProbeWithState extends ProbeInfo {
  state: ProbeState
  target: TargetInfo | null
}

/** Flash 区域信息（一段连续的同构 Flash） */
export interface FlashRegionInfo {
  start: number
  length: number
  sector_size: number
  page_size: number
  is_boot_memory: boolean
}

/** RAM 区域信息（一段连续的 RAM；一个设备可能有多个，如 SRAM + CCM） */
export interface RamRegionInfo {
  start: number
  length: number
  is_default: boolean
}

/** 单个扇区信息 */
export interface SectorInfo {
  index: number
  address: number
  size: number
}

/** 目标芯片信息（运行时从 pyOCD session 获取） */
export interface TargetInfo {
  part_number: string
  core: string
  flash_start: number
  flash_size: number
  page_size: number
  sector_size: number
  core_id: string
  device_id: string
  revision_id: string
  endian: string
  /** 完整的 Flash 区域列表 */
  flash_regions: FlashRegionInfo[]
  /** 所有扇区的扁平列表 */
  sectors: SectorInfo[]
  /** RAM 起始地址（默认/首个 RAM 区域） */
  ram_start: number
  /** RAM 大小（字节，所有 RAM 区域总和） */
  ram_size: number
  /** 完整的 RAM 区域列表（运行时从 pyOCD memory_map 提取） */
  ram_regions: RamRegionInfo[]
}

/** 设备目录信息（来自 XML 设备目录，静态元数据） */
export interface DeviceInfo {
  part_number: string
  /** 设备来源：builtin（内置）/ pack（CMSIS-Pack 导入）/ flm（FLM 自定义） */
  source: 'builtin' | 'pack' | 'flm'
  vendor: string
  display_name: string
  core: string
  num_cores: number
  /** Flash 大小（KB） */
  flash_size: number
  /** RAM 大小（KB） */
  ram_size: number
  /** Flash 基地址（十六进制字符串） */
  flash_base_address: string
  /** RAM 基地址（十六进制字符串） */
  ram_base_address: string
  /** Flash 区域布局（静态定义，连接前可用） */
  flash_regions?: DeviceFlashRegion[]
  /** RAM 区域列表（静态定义；一个设备可能有多个，如 SRAM + CCM） */
  ram_regions?: DeviceRamRegion[]
  /** 设备 ID 寄存器地址 */
  device_id_address?: string
  /** SEGGER J-Link 设备名（source='builtin' 且适配 J-Link 时有值，如 STM32F407IGTx） */
  jlink_device?: string
  /** J-Link 设备名查询锚点/前缀（如 STM32F407）：运行时向 J-Link 动态查询候选设备名（IG/VG/ZG…） */
  jlink_search?: string
  /** 来源 Pack 名称（source='pack' 时有值） */
  pack?: string
  /** FLM 文件路径（source='flm' 时有值） */
  flm_path?: string
  /** 是否已注册到 TARGET 字典（可实际烧录） */
  available?: boolean
  /** 覆盖层（用于修正 Pack 导入芯片的默认行为） */
  overrides?: DeviceOverrides
}

/** 设备覆盖层配置 */
export interface DeviceOverrides {
  flash_regions: { start: string; is_boot_memory?: boolean; length?: string }[]
  debug_sequences: { name: string; enabled: boolean }[]
}

/** J-Link 设备库中的候选设备（来自 /api/probes/jlink/devices 动态查询） */
export interface JLinkDeviceInfo {
  /** J-Link 设备名（即 -device/ jlink.device 参数值，如 STM32F407IG） */
  name: string
  /** Flash 容量（字节） */
  flash_size: number
  /** RAM 容量（字节） */
  ram_size: number
  /** 制造商 */
  manufacturer: string
}

/** device_info.json 中的 Flash 区域（所有数值字段均为十六进制字符串） */
export interface DeviceFlashRegion {
  start: string
  length: string
  sector_size: string
  page_size: string
  is_boot_memory: boolean
}

/** 设备目录中的 RAM 区域（十六进制字符串形式） */
export interface DeviceRamRegion {
  start: string
  length: string
  is_default: boolean
}

/** 烧录时的 Flash 擦除模式：sector 只擦镜像覆盖的扇区，chip 整片擦除 */
export type FlashEraseMode = 'sector' | 'chip'

/** Flash 操作结果 */
export interface FlashResult {
  success: boolean
  /** 写入类操作（program/fill）实际写入的字节数；其它操作响应中不存在 */
  bytes_written?: number
  /** 校验操作实际比对的字节数（verify 专用） */
  bytes_verified?: number
  /** 擦除操作实际擦除的字节数（erase 专用） */
  bytes_erased?: number
  /** 本次操作前是否自动停止了 RTT 会话 */
  rtt_stopped?: boolean
  duration_ms: number
  /** program 擦除阶段耗时（毫秒，缺省表示该阶段未执行） */
  erase_ms?: number
  /** program 写入阶段耗时（毫秒） */
  program_ms?: number
  /** program 校验阶段耗时（毫秒，未校验时缺省） */
  verify_ms?: number
  error?: string | null
}

/** 固件文件信息 */
export interface FirmwareFileInfo {
  format: 'bin' | 'hex' | 'elf' | 'axf'
  size: number
  entry?: number | null
  segments?: { address: number; size: number }[]
}

/** 烧录进度事件 */
export interface FlashProgressEvent {
  phase: 'erase' | 'program' | 'verify' | 'blank' | 'read'
  current: number
  total: number
  percent: number
  /** 进度数量单位：bytes=字节数，sectors=扇区数，operations=操作次数（仅显示百分比） */
  unit?: 'bytes' | 'sectors' | 'operations'
}

/** 日志事件 */
export interface LogEvent {
    timestamp: string
    level: LogLevel
    message: string
    /** 日志来源页面/模块；ESP 设备的来源另由 device 标识，不再混作 source。 */
    source?: LogSource
    /** 目标设备族（可选）；仅用于来源列显示，不参与页面筛选。 */
    device?: DeviceKind
    /** 内部诊断日志（如组件实现细节），仅用于排障，不面向用户展示 */
    internal?: boolean
  }

/** WebSocket 事件通用结构 */
export interface WsEvent<T = unknown> {
  event: string
  data: T
}

/** 仿真器连接事件数据 */
export interface ProbeConnectedData {
  uid: string
  target?: TargetInfo | null
  reason?: string
}

/** 仿真器断开事件数据 */
export interface ProbeDisconnectedData {
  uid: string
  reason?: string
}

/** 仿真器列表事件数据 */
export interface ProbeListData {
  probes: ProbeWithState[]
}

/** Python 后端状态 */
export interface PythonStatus {
  running: boolean
  port: number | null
}

/** ESP 后端状态（OMNI Link 自有子进程） */
export interface EspBackendStatus {
  /** 随应用分发的 ESP 后端是否存在；存在时首次取端口会自动启动 */
  available: boolean
  running: boolean
  port: number | null
  error: string | null
}

/** Electron preload 暴露的 API */
export interface ElectronAPI {
  /** 主界面 React 首帧绘制完成后通知主进程，允许关闭启动窗口 */
  notifyAppReady: () => void
  getPythonPort: () => Promise<number | null>
  getPythonStatus: () => Promise<PythonStatus>
  /** 重启 Python 后端，返回重启后的状态与新端口 */
  restartPython: () => Promise<PythonStatus>
  /** 获取本应用拥有的 ESP 后端端口 */
  getEspPort: () => Promise<number | null>
  /** 获取本应用拥有的 ESP 后端状态 */
  getEspStatus: () => Promise<EspBackendStatus>
  /** 打开文件选择对话框
   *
   *  opts.extensions：指定过滤后缀（如 ['elf','axf']），不传时默认 bin/hex/elf/axf + 所有文件（兼容 Flash 页）。
   *  opts.title：对话框标题，不传时由主进程根据是否指定 extensions 决定默认值。
   *  opts.pathKey：路径记忆分组键，同一 key 的对话框下次打开时默认回到上次目录。
   */
  openFileDialog: (opts?: { extensions?: string[]; title?: string; pathKey?: string }) => Promise<string | null>
  saveFileDialog: (defaultName?: string) => Promise<string | null>
  getPathForFile: (file: File) => string
  /** 写入剪贴板文本（生产环境 file:// 下 navigator.clipboard 不可用，走主进程） */
  writeClipboardText: (text: string) => Promise<boolean>
  /** 最小化窗口（自绘标题栏） */
  windowMinimize: () => void
  /** 切换最大化/还原，返回切换后的状态 */
  windowToggleMaximize: () => Promise<boolean>
  /** 当前是否最大化 */
  windowIsMaximized: () => Promise<boolean>
  /** 关闭窗口 */
  windowClose: () => void
  /** 在独立终端窗口中启动 OMNI CLI Shell */
  launchCli: () => Promise<{ ok: boolean; error?: string }>
  /** 订阅窗口最大化状态变化，返回取消订阅函数 */
  onWindowMaximizedChange: (callback: (maximized: boolean) => void) => () => void
  /** AI 侧栏主进程 API（密钥只在 main 保存，renderer 只拿到状态/掩码） */
  ai: AiAPI
}

declare global {
  interface Window {
    electron: ElectronAPI
  }
}

/** CMSIS-Pack 安装信息 */
export interface PackInfo {
  name: string
  version: string
  filename: string
  path: string
  devices: string[]
  device_count: number
  installed_at: string
  file_exists: boolean
}

/** Pack 预览/编辑中的设备信息 */
export interface PackDevice {
  part_number: string
  vendor: string
  display_name: string
  core: string
  flash_size: number
  ram_size: number
  flash_base_address: string
  ram_base_address: string
  flash_regions?: DeviceFlashRegion[]
  ram_regions?: DeviceRamRegion[]
  /** 当前是否已导入（编辑模式用） */
  imported?: boolean
}

/** 设备来源统计 */
export interface SourceSummary {
  builtin: number
  pack: number
  flm: number
  custom: number
  total: number
  available: number
  metadata_only: number
}

/** 自定义芯片创建请求 */
export interface CustomDeviceCreate {
  flm_path: string
  part_number: string
  core: string
  flash_base_address: string
  flash_size: number
  ram_base_address: string
  ram_size: number
  vendor: string
  display_name: string
  ram_regions?: DeviceRamRegion[]
}
