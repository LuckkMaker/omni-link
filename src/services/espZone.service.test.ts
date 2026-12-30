import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  espRequest: vi.fn(),
  addEspBreakpointSource: vi.fn(),
  clearEspBreakpoints: vi.fn(),
  disassembleEsp: vi.fn(),
  getEspDebugStatus: vi.fn(),
  haltEspDebug: vi.fn(),
  listEspBreakpoints: vi.fn(),
  loadEspDebugElf: vi.fn(),
  readEspCoreRegisters: vi.fn(),
  readEspMemory: vi.fn(),
  removeEspBreakpoint: vi.fn(),
  resetEspDebug: vi.fn(),
  runEspDebug: vi.fn(),
  setEspBreakpointEnabled: vi.fn(),
  stepEspDebug: vi.fn(),
}))

vi.mock('./api', () => ({ api: mocks.api }))
vi.mock('./esp', () => ({ espRequest: mocks.espRequest }))
vi.mock('./espDebug.service', () => mocks)

import {
  zoneClearBreakpoints,
  zoneContinue,
  zoneCoreRegisters,
  zoneDisasm,
  zoneHalt,
  zoneListBreakpoints,
  zoneLoadElf,
  zoneReadMemory,
  zoneReset,
  zoneStatus,
  zoneStep,
} from './espZone.service'

const uid = 'esp-usb-jtag:com15'

describe('ESP Zone service adapter', () => {
  beforeEach(() => {
    for (const fn of Object.values(mocks)) fn.mockReset()
  })

  it('routes execution control and status to the ESP debug service', async () => {
    mocks.getEspDebugStatus.mockResolvedValue({ success: true, state: 'halted', pc: 0x40374b24, gdbPort: 3333 })
    await expect(zoneStatus(uid)).resolves.toEqual({
      success: true,
      connected: true,
      state: 'halted',
      pc: 0x40374b24,
    })
    await zoneHalt(uid)
    expect(mocks.haltEspDebug).toHaveBeenCalledWith(uid)
    await zoneContinue(uid)
    expect(mocks.runEspDebug).toHaveBeenCalledWith(uid)

    mocks.stepEspDebug.mockResolvedValue({ success: true, state: 'halted', pc: 0x40374b27, gdbPort: 3333 })
    await expect(zoneStep(uid, 'into')).resolves.toMatchObject({ success: true, mode: 'into', halted: true })
    expect(mocks.stepEspDebug).toHaveBeenCalledWith(uid)
    await expect(zoneStep(uid, 'over')).rejects.toThrow('Step Over/Out')
    expect(mocks.stepEspDebug).toHaveBeenCalledTimes(1)

    mocks.resetEspDebug.mockResolvedValue({ success: true, state: 'running', pc: null, gdbPort: 3333 })
    await expect(zoneReset(uid, 'run')).resolves.toMatchObject({ success: true, mode: 'run', halted: false })
    expect(mocks.resetEspDebug).toHaveBeenCalledWith(uid, 'run')
    await expect(zoneReset(uid, 'break_symbol')).rejects.toThrow('break-symbol')
  })

  it('maps registers, memory, ELF and disassembly into the Zone shapes', async () => {
    mocks.readEspCoreRegisters.mockResolvedValue([
      { name: 'pc', value: 0x40374b24, group: 'Xtensa', description: '' },
    ])
    await expect(zoneCoreRegisters(uid)).resolves.toEqual({
      success: true,
      registers: [{ name: 'pc', value: 0x40374b24, description: '', group: 'core' }],
    })

    mocks.readEspMemory.mockResolvedValue({
      address: 0x3fc91ae8,
      length: 4,
      width: 8,
      dataHex: 'b77f0000',
    })
    await expect(zoneReadMemory(uid, 0x3fc91ae8, 4)).resolves.toEqual({
      success: true,
      address: 0x3fc91ae8,
      length: 4,
      data_hex: 'b77f0000',
    })

    mocks.loadEspDebugElf.mockResolvedValue({
      path: 'D:/fw/app.elf',
      loaded: true,
      sourceFiles: [],
      functionCount: 0,
      disasmAvailable: true,
    })
    await expect(zoneLoadElf(uid, 'D:/fw/app.elf')).resolves.toMatchObject({
      success: true,
      path: 'D:/fw/app.elf',
      disasm_available: true,
    })

    mocks.disassembleEsp.mockResolvedValue([
      { address: 0x40374b24, bytes: '006136', mnemonic: 'entry', opStr: 'a1, 48' },
    ])
    const disasm = await zoneDisasm(uid, 0x40374b24, 32, 8)
    expect(disasm.success).toBe(true)
    expect(disasm.instructions[0]).toMatchObject({
      address: 0x40374b24,
      bytes: '006136',
      mnemonic: 'entry',
      op_str: 'a1, 48',
    })
    expect(disasm.rows?.[0]).toMatchObject({ type: 'ins', function: null })
  })

  it('maps configured breakpoints and breakpoint operations', async () => {
    mocks.listEspBreakpoints.mockResolvedValue([
      {
        address: 0x403759e2,
        length: 2,
        hardware: true,
        enabled: false,
        active: false,
        source: { file: 'main.c', line: 53 },
      },
    ])
    await expect(zoneListBreakpoints(uid)).resolves.toEqual({
      success: true,
      breakpoints: [
        {
          address: 0x403759e2,
          file: 'main.c',
          line: 53,
          enabled: false,
          condition: null,
          mode: 'break',
        },
      ],
    })

    mocks.clearEspBreakpoints.mockResolvedValue(undefined)
    await expect(zoneClearBreakpoints(uid)).resolves.toEqual({ success: true, cleared: 1 })
    expect(mocks.clearEspBreakpoints).toHaveBeenCalledWith(uid)
  })
})
