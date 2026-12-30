import { describe, expect, it } from 'vitest'
import { isEspHiddenRoute } from './device-routes'

describe('device capability routing', () => {
  it('hides only routes not yet adapted to ESP; Zone/Flash/Commander are shared', () => {
    for (const route of ['/rtt', '/monitor']) {
      expect(isEspHiddenRoute(route)).toBe(true)
    }
    for (const route of ['/zone', '/flash', '/commander', '/settings', '/tools/fault', '/tools/map', '/']) {
      expect(isEspHiddenRoute(route)).toBe(false)
    }
  })
})
