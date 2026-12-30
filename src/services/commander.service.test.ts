import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  espRequest: vi.fn(),
}))

vi.mock('./api', () => ({ api: mocks.api }))
vi.mock('./esp', () => ({ espRequest: mocks.espRequest }))

import {
  cancelCommand,
  execCommand,
  listAllCommands,
  listCommands,
  resetContext,
} from './commander.service'

const uid = 'esp-usb-jtag:com15'
const encoded = encodeURIComponent(uid)

describe('commander service target routing', () => {
  beforeEach(() => {
    mocks.api.mockReset()
    mocks.espRequest.mockReset()
  })

  it('routes ESP commands through espRequest and never link api', async () => {
    mocks.espRequest.mockResolvedValue({ commands: [] })
    await listCommands(uid, 'esp')
    expect(mocks.espRequest).toHaveBeenCalledWith(
      'get',
      `/api/esp/${encoded}/commander/commands`
    )
    expect(mocks.api).not.toHaveBeenCalled()

    await listAllCommands('esp')
    expect(mocks.espRequest).toHaveBeenCalledWith('get', '/api/esp/commander/commands')
  })

  it('executes ESP commander commands via the esp adapter', async () => {
    const result = { success: true, output: '状态: halted', error: null, command: 'status' }
    mocks.espRequest.mockResolvedValue(result)
    await expect(execCommand(uid, 'status', 'esp')).resolves.toEqual(result)
    expect(mocks.espRequest).toHaveBeenCalledWith(
      'post',
      `/api/esp/${encoded}/commander/exec`,
      { command: 'status' },
      { timeout: 0 }
    )
    expect(mocks.api).not.toHaveBeenCalled()
  })

  it('keeps ARM routing and reset/cancel APIs unchanged', async () => {
    const client = {
      post: vi.fn().mockResolvedValue({ data: { success: true } }),
      get: vi.fn().mockResolvedValue({ data: { commands: [] } }),
    }
    mocks.api.mockResolvedValue(client)
    await execCommand('probe-1', 'status')
    expect(client.post).toHaveBeenCalledWith(
      '/api/probes/probe-1/commander/exec',
      { command: 'status' },
      { timeout: 0 }
    )
    await listCommands('probe-1')
    expect(client.get).toHaveBeenCalledWith('/api/probes/probe-1/commander/commands')
    await resetContext('probe-1')
    expect(client.post).toHaveBeenCalledWith('/api/probes/probe-1/commander/reset')
    await cancelCommand('probe-1')
    expect(client.post).toHaveBeenCalledWith('/api/probes/probe-1/commander/cancel')
    expect(mocks.espRequest).not.toHaveBeenCalled()
  })
})
