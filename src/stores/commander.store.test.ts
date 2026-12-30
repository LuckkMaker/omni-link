import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  execCommand: vi.fn(),
  listCommands: vi.fn(),
  listAllCommands: vi.fn(),
  resetContext: vi.fn(),
  cancelCommand: vi.fn(),
}))

vi.mock('@/services/commander.service', () => mocks)

import { useCommanderStore } from './commander.store'

const uid = 'esp-usb-jtag:com15'

function resetStore() {
  useCommanderStore.setState({
    history: [],
    runningCommand: null,
    commands: [],
    commandsLoaded: false,
    commandsKey: null,
    error: null,
  })
}

describe('commander store target routing', () => {
  beforeEach(() => {
    resetStore()
    mocks.execCommand.mockReset()
    mocks.listCommands.mockReset()
    mocks.listAllCommands.mockReset()
  })

  it('passes target kind to execute and records history', async () => {
    mocks.execCommand.mockResolvedValue({
      success: true,
      output: '状态: halted',
      error: null,
      command: 'status',
    })
    const result = await useCommanderStore.getState().execute(uid, 'status', 'esp')
    expect(result.success).toBe(true)
    expect(mocks.execCommand).toHaveBeenCalledWith(uid, 'status', 'esp')
    expect(useCommanderStore.getState().history).toEqual(['status'])
    expect(useCommanderStore.getState().runningCommand).toBeNull()
  })

  it('keeps command failures as terminal results with backend error text', async () => {
    mocks.execCommand.mockRejectedValue(new Error('目标被占用 (409)'))
    const result = await useCommanderStore.getState().execute(uid, 'halt', 'esp')
    expect(result).toEqual({
      success: false,
      output: '',
      error: '目标被占用 (409)',
      command: 'halt',
    })
    expect(useCommanderStore.getState().error).toBe('目标被占用 (409)')
  })

  it('fetches ESP catalog from esp service and ignores stale responses', async () => {
    type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void }
    const deferred = <T,>(): Deferred<T> => {
      let resolve!: (value: T) => void
      const promise = new Promise<T>((res) => { resolve = res })
      return { promise, resolve }
    }
    const first = deferred<{ name: string }[]>()
    const second = deferred<{ name: string }[]>()
    mocks.listCommands.mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise)

    const firstLoad = useCommanderStore.getState().fetchCommands('uid-a', 'esp')
    const secondLoad = useCommanderStore.getState().fetchCommands('uid-b', 'esp')
    second.resolve([{ name: 'status' }])
    await secondLoad
    expect(useCommanderStore.getState().commandsKey).toBe('esp:uid-b')
    expect(useCommanderStore.getState().commands.map((c) => c.name)).toEqual(['status'])
    expect(useCommanderStore.getState().commandsLoaded).toBe(true)

    first.resolve([{ name: 'halt' }])
    await firstLoad
    expect(useCommanderStore.getState().commands.map((c) => c.name)).toEqual(['status'])
    expect(mocks.listCommands).toHaveBeenNthCalledWith(1, 'uid-a', 'esp')
    expect(mocks.listCommands).toHaveBeenNthCalledWith(2, 'uid-b', 'esp')
  })

  it('uses the no-uid ESP catalog and never link listAllCommands', async () => {
    mocks.listAllCommands.mockResolvedValue([{ name: 'status' }])
    await useCommanderStore.getState().fetchCommands(null, 'esp')
    expect(mocks.listAllCommands).toHaveBeenCalledWith('esp')
    expect(mocks.listCommands).not.toHaveBeenCalled()
    expect(useCommanderStore.getState().commands).toEqual([{ name: 'status' }])
    expect(useCommanderStore.getState().commandsLoaded).toBe(true)
  })
})
