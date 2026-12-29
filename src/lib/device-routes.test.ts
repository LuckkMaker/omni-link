import { describe, expect, it } from 'vitest'
import { isEspHiddenRoute } from './device-routes'

describe('device capability routing', () => {
  it('hides only routes not yet adapted to ESP; Flash is shared', () => {
    for (const route of ['/zone', '/commander', '/rtt', '/monitor']) {
      expect(isEspHiddenRoute(route)).toBe(true)
    }
    for (const route of ['/flash', '/settings', '/tools/fault', '/tools/map', '/']) {
      expect(isEspHiddenRoute(route)).toBe(false)
    }
  })
})
