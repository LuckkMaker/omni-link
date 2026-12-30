import { describe, expect, it } from 'vitest'
import {
  buildServiceBackendEnv,
  isExpectedBackend,
  parseHandshakePort
} from './service-bridge'

describe('ServiceBridge helpers', () => {
  it('sets owner identity without mutating the base environment', () => {
    const base: NodeJS.ProcessEnv = { PATH: 'C:\\Tools', OMNI_OWNER_PID: '1' }
    const env = buildServiceBackendEnv(base, 4242)
    expect(env.OMNI_OWNER_PID).toBe('4242')
    expect(env.PYTHONUNBUFFERED).toBe('1')
    expect(env.PATH).toBe('C:\\Tools')
    expect(base.OMNI_OWNER_PID).toBe('1')
  })

  it('accepts only a valid JSON handshake port', () => {
    expect(parseHandshakePort('{"port": 65001}')).toBe(65001)
    expect(parseHandshakePort('  {"port":1234}  ')).toBe(1234)
    expect(parseHandshakePort('{"port": 0}')).toBeNull()
    expect(parseHandshakePort('{"port": 70000}')).toBeNull()
    expect(parseHandshakePort('{"port": "1234"}')).toBeNull()
    expect(parseHandshakePort('not-json')).toBeNull()
    expect(parseHandshakePort('[1,2]')).toBeNull()
  })

  it('checks service, protocol, status and process identity', () => {
    const health = {
      status: 'ok',
      pid: 123,
      service: 'esp',
      version: '0.3.0',
      protocol: 1
    }
    expect(isExpectedBackend(health, 'esp', 1, 123)).toBe(true)
    expect(isExpectedBackend(health, 'esp', 1)).toBe(true)
    expect(isExpectedBackend(health, 'bus', 1, 123)).toBe(false)
    expect(isExpectedBackend(health, 'esp', 2, 123)).toBe(false)
    expect(isExpectedBackend(health, 'esp', 1, 124)).toBe(false)
    expect(isExpectedBackend({ ...health, status: 'error' }, 'esp', 1, 123)).toBe(false)
    expect(isExpectedBackend({ ...health, protocol: undefined }, 'esp', 1, 123)).toBe(false)
    expect(isExpectedBackend(null, 'esp', 1, 123)).toBe(false)
  })
})
