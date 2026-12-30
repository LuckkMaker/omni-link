import { espRequest } from './esp'

export type EspDebugRunState = 'disconnected' | 'running' | 'halted' | 'unknown'

export interface EspDebugStatus {
  success: boolean
  state: EspDebugRunState
  pc: number | null
  gdbPort: number | null
}

export interface EspCoreRegister {
  name: string
  value: number
  group?: string
  description?: string
}

export interface EspMemoryRead {
  address: number
  length: number
  width: number
  dataHex: string
}

export interface EspElfLoadResult {
  path: string
  loaded: boolean
  sourceFiles: string[]
  functionCount: number
  disasmAvailable: boolean
}

export interface EspDisasmRow {
  address: number
  bytes: string
  mnemonic: string
  opStr: string
}

export interface EspSourceBreakpoint {
  file: string
  line: number
}

export interface EspConfiguredBreakpoint {
  address: number
  length: number
  hardware: boolean
  enabled: boolean
  active: boolean
  source?: EspSourceBreakpoint | null
}

interface RawStatus {
  success?: boolean
  state?: string
  pc?: number | null
  gdb_port?: number | null
}

interface RawBreakpoint {
  address?: number
  length?: number
  hardware?: boolean
  enabled?: boolean
  active?: boolean
  source?: EspSourceBreakpoint | null
}

function debugPath(uid: string, suffix: string): string {
  return `/api/esp/${encodeURIComponent(uid)}/debug${suffix}`
}

function normalizeStatus(raw: RawStatus): EspDebugStatus {
  const state: EspDebugRunState =
    raw.state === 'running' || raw.state === 'halted' ? raw.state : 'unknown'
  return {
    success: raw.success !== false,
    state,
    pc: typeof raw.pc === 'number' ? raw.pc : null,
    gdbPort: typeof raw.gdb_port === 'number' ? raw.gdb_port : null,
  }
}

/** 建立 ESP 调试会话并返回当前目标状态（显式 Start Session 调用）。 */
export async function startEspDebugSession(uid: string): Promise<EspDebugStatus> {
  const data = await espRequest<RawStatus>('post', debugPath(uid, '/session'), undefined, {
    timeout: 60000,
  })
  return normalizeStatus(data)
}

/** 停止 ESP 调试会话并释放 OpenOCD/目标租约。 */
export async function stopEspDebugSession(uid: string): Promise<void> {
  await espRequest('delete', debugPath(uid, '/session'))
}

/** 查询当前 ESP 调试会话状态；调用方必须只在会话已 active 时使用，避免隐式新建会话。 */
export async function getEspDebugStatus(uid: string): Promise<EspDebugStatus> {
  const data = await espRequest<RawStatus>('get', debugPath(uid, '/status'))
  return normalizeStatus(data)
}

export async function haltEspDebug(uid: string): Promise<EspDebugStatus> {
  return normalizeStatus(await espRequest<RawStatus>('post', debugPath(uid, '/halt')))
}

export async function runEspDebug(uid: string): Promise<EspDebugStatus> {
  return normalizeStatus(await espRequest<RawStatus>('post', debugPath(uid, '/run')))
}

export async function resetEspDebug(
  uid: string,
  mode: 'halt' | 'run'
): Promise<EspDebugStatus> {
  return normalizeStatus(
    await espRequest<RawStatus>('post', debugPath(uid, '/reset'), { mode })
  )
}

export async function stepEspDebug(uid: string): Promise<EspDebugStatus> {
  return normalizeStatus(
    await espRequest<RawStatus>('post', debugPath(uid, '/step'), { mode: 'into' })
  )
}

export async function readEspCoreRegisters(uid: string): Promise<EspCoreRegister[]> {
  const data = await espRequest<{ registers?: EspCoreRegister[] }>(
    'get',
    debugPath(uid, '/regs')
  )
  return (data.registers ?? []).map((item) => ({
    name: String(item.name ?? ''),
    value: typeof item.value === 'number' ? item.value : 0,
    group: item.group,
    description: item.description,
  }))
}

export async function readEspMemory(
  uid: string,
  address: number,
  size: number
): Promise<EspMemoryRead> {
  const data = await espRequest<{
    address?: number
    length?: number
    width?: number
    data_hex?: string
  }>('get', debugPath(uid, '/mem'), undefined, {
    params: { address, size, width: 8 },
  })
  return {
    address: typeof data.address === 'number' ? data.address : address,
    length: typeof data.length === 'number' ? data.length : 0,
    width: typeof data.width === 'number' ? data.width : 8,
    dataHex: String(data.data_hex ?? '').toLowerCase(),
  }
}

export async function loadEspDebugElf(uid: string, path: string): Promise<EspElfLoadResult> {
  const data = await espRequest<{
    success?: boolean
    path?: string
    loaded?: boolean
    source_files?: string[]
    function_count?: number
    disasm_available?: boolean
  }>('post', debugPath(uid, '/elf'), { path })
  return {
    path: data.path ?? path,
    loaded: data.loaded !== false,
    sourceFiles: data.source_files ?? [],
    functionCount: typeof data.function_count === 'number' ? data.function_count : 0,
    disasmAvailable: data.disasm_available !== false,
  }
}

export async function disassembleEsp(
  uid: string,
  address: number,
  length = 64,
  maxInstructions = 32
): Promise<EspDisasmRow[]> {
  const data = await espRequest<{
    rows?: Array<{ address?: number; bytes?: string; mnemonic?: string; op_str?: string }>
  }>('post', debugPath(uid, '/disasm'), {
    address,
    length,
    max_instructions: maxInstructions,
  }, { timeout: 60000 })
  return (data.rows ?? []).map((row) => ({
    address: typeof row.address === 'number' ? row.address : 0,
    bytes: String(row.bytes ?? ''),
    mnemonic: String(row.mnemonic ?? ''),
    opStr: String(row.op_str ?? ''),
  }))
}

function normalizeBreakpoint(raw: RawBreakpoint): EspConfiguredBreakpoint {
  return {
    address: typeof raw.address === 'number' ? raw.address : 0,
    length: typeof raw.length === 'number' ? raw.length : 2,
    hardware: raw.hardware !== false,
    enabled: raw.enabled !== false,
    active: raw.active === true,
    source: raw.source ?? null,
  }
}

export async function listEspBreakpoints(uid: string): Promise<EspConfiguredBreakpoint[]> {
  const data = await espRequest<{ configured_breakpoints?: RawBreakpoint[] }>(
    'get',
    debugPath(uid, '/bp')
  )
  return (data.configured_breakpoints ?? []).map(normalizeBreakpoint)
}

export async function addEspBreakpointAddress(
  uid: string,
  address: number,
  length = 2
): Promise<void> {
  await espRequest('post', debugPath(uid, '/bp'), { address, length, hardware: true })
}

export async function addEspBreakpointSource(
  uid: string,
  file: string,
  line: number
): Promise<void> {
  await espRequest(
    'post',
    debugPath(uid, '/bp'),
    { file, line, hardware: true },
    { timeout: 60000 }
  )
}

export async function setEspBreakpointEnabled(
  uid: string,
  address: number,
  enabled: boolean
): Promise<void> {
  await espRequest('patch', debugPath(uid, '/bp'), { address, enabled })
}

export async function removeEspBreakpoint(uid: string, address: number): Promise<void> {
  await espRequest('delete', debugPath(uid, '/bp'), undefined, { params: { address } })
}

export async function clearEspBreakpoints(uid: string): Promise<void> {
  await espRequest('delete', debugPath(uid, '/bp'))
}
