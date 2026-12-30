import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ espRequest: vi.fn() }))
vi.mock('./esp', () => ({ espRequest: mocks.espRequest }))

import {
  addEspBreakpointAddress,
  addEspBreakpointSource,
  clearEspBreakpoints,
  disassembleEsp,
  getEspDebugStatus,
  haltEspDebug,
  listEspBreakpoints,
  loadEspDebugElf,
  readEspCoreRegisters,
  readEspMemory,
  removeEspBreakpoint,
  resetEspDebug,
  runEspDebug,
  setEspBreakpointEnabled,
  startEspDebugSession,
  stepEspDebug,
  stopEspDebugSession,
} from './espDebug.service'

const uid = 'esp-usb-jtag:com15'
const base = `/api/esp/${encodeURIComponent(uid)}/debug`

describe('ESP debug service', () => {
  beforeEach(() => {
    mocks.espRequest.mockReset()
  })

  it('starts, queries and stops a session via ESP debug routes', async () => {
    mocks.espRequest.mockResolvedValueOnce({
      success: true,
      state: 'halted',
      pc: 0x40374b24,
      gdb_port: 3333,
    })
    await expect(startEspDebugSession(uid)).resolves.toEqual({
      success: true,
      state: 'halted',
      pc: 0x40374b24,
      gdbPort: 3333,
    })
    expect(mocks.espRequest).toHaveBeenCalledWith('post', `${base}/session`, undefined, {
      timeout: 60000,
    })

    mocks.espRequest.mockResolvedValueOnce({ success: true, state: 'running', pc: null })
    await expect(getEspDebugStatus(uid)).resolves.toMatchObject({ state: 'running', pc: null })
    expect(mocks.espRequest).toHaveBeenLastCalledWith('get', `${base}/status`)

    await stopEspDebugSession(uid)
    expect(mocks.espRequest).toHaveBeenLastCalledWith('delete', `${base}/session`)
  })

  it('maps control operations to halt/run/reset/step payloads', async () => {
    mocks.espRequest.mockResolvedValue({ success: true, state: 'halted', pc: 0x1000 })
    await haltEspDebug(uid)
    expect(mocks.espRequest).toHaveBeenLastCalledWith('post', `${base}/halt`)

    await runEspDebug(uid)
    expect(mocks.espRequest).toHaveBeenLastCalledWith('post', `${base}/run`)

    await resetEspDebug(uid, 'halt')
    expect(mocks.espRequest).toHaveBeenLastCalledWith('post', `${base}/reset`, { mode: 'halt' })

    await stepEspDebug(uid)
    expect(mocks.espRequest).toHaveBeenLastCalledWith('post', `${base}/step`, { mode: 'into' })
  })

  it('normalizes registers, memory, ELF and disassembly rows', async () => {
    mocks.espRequest.mockResolvedValueOnce({
      registers: [{ name: 'pc', value: 0x40374b24, group: 'Xtensa', description: '' }],
    })
    await expect(readEspCoreRegisters(uid)).resolves.toEqual([
      { name: 'pc', value: 0x40374b24, group: 'Xtensa', description: '' },
    ])
    expect(mocks.espRequest).toHaveBeenLastCalledWith('get', `${base}/regs`)

    mocks.espRequest.mockResolvedValueOnce({
      address: 0x3fc91ae8,
      length: 4,
      width: 8,
      data_hex: 'B77F0000',
    })
    await expect(readEspMemory(uid, 0x3fc91ae8, 4)).resolves.toEqual({
      address: 0x3fc91ae8,
      length: 4,
      width: 8,
      dataHex: 'b77f0000',
    })
    expect(mocks.espRequest).toHaveBeenLastCalledWith('get', `${base}/mem`, undefined, {
      params: { address: 0x3fc91ae8, size: 4, width: 8 },
    })

    mocks.espRequest.mockResolvedValueOnce({
      path: 'D:/fw/app.elf',
      loaded: true,
      source_files: ['main.c'],
      function_count: 0,
      disasm_available: true,
    })
    await expect(loadEspDebugElf(uid, 'D:/fw/app.elf')).resolves.toMatchObject({
      path: 'D:/fw/app.elf',
      loaded: true,
      disasmAvailable: true,
    })
    expect(mocks.espRequest).toHaveBeenLastCalledWith('post', `${base}/elf`, {
      path: 'D:/fw/app.elf',
    })

    mocks.espRequest.mockResolvedValueOnce({
      rows: [{ address: 0x40374b24, bytes: '006136', mnemonic: 'entry', op_str: 'a1, 48' }],
    })
    await expect(disassembleEsp(uid, 0x40374b24, 32, 8)).resolves.toEqual([
      { address: 0x40374b24, bytes: '006136', mnemonic: 'entry', opStr: 'a1, 48' },
    ])
    expect(mocks.espRequest).toHaveBeenLastCalledWith(
      'post',
      `${base}/disasm`,
      { address: 0x40374b24, length: 32, max_instructions: 8 },
      { timeout: 60000 }
    )
  })

  it('reads configured breakpoints and maps add/toggle/remove/clear', async () => {
    mocks.espRequest.mockResolvedValueOnce({
      configured_breakpoints: [
        {
          address: 0x403759e2,
          length: 2,
          hardware: true,
          enabled: false,
          active: false,
          source: { file: 'main.c', line: 53 },
        },
      ],
    })
    await expect(listEspBreakpoints(uid)).resolves.toEqual([
      {
        address: 0x403759e2,
        length: 2,
        hardware: true,
        enabled: false,
        active: false,
        source: { file: 'main.c', line: 53 },
      },
    ])
    expect(mocks.espRequest).toHaveBeenLastCalledWith('get', `${base}/bp`)

    await addEspBreakpointAddress(uid, 0x403759e2, 4)
    expect(mocks.espRequest).toHaveBeenLastCalledWith('post', `${base}/bp`, {
      address: 0x403759e2,
      length: 4,
      hardware: true,
    })

    await addEspBreakpointSource(uid, 'main.c', 53)
    expect(mocks.espRequest).toHaveBeenLastCalledWith(
      'post',
      `${base}/bp`,
      { file: 'main.c', line: 53, hardware: true },
      { timeout: 60000 }
    )

    await setEspBreakpointEnabled(uid, 0x403759e2, false)
    expect(mocks.espRequest).toHaveBeenLastCalledWith('patch', `${base}/bp`, {
      address: 0x403759e2,
      enabled: false,
    })

    await removeEspBreakpoint(uid, 0x403759e2)
    expect(mocks.espRequest).toHaveBeenLastCalledWith('delete', `${base}/bp`, undefined, {
      params: { address: 0x403759e2 },
    })

    await clearEspBreakpoints(uid)
    expect(mocks.espRequest).toHaveBeenLastCalledWith('delete', `${base}/bp`)
  })
})
