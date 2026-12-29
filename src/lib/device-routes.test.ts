import { describe, expect, it } from 'vitest'
import { isArmOnlyDeviceRoute } from './device-routes'

describe('device capability routing', () => {
  it('gates only the existing ARM-specific pages while ESP has no page yet', () => {
    for (const route of ['/zone', '/flash', '/commander', '/rtt', '/monitor']) {
      expect(isArmOnlyDeviceRoute(route)).toBe(true)
    }
    for (const route of ['/settings', '/tools/fault', '/tools/map', '/']) {
      expect(isArmOnlyDeviceRoute(route)).toBe(false)
    }
  })
})
