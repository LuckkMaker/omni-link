import { beforeEach, describe, expect, it } from 'vitest'
import { monitorTransportLabel } from '@/services/monitor.service'
import { useMonitorStore } from '@/stores/monitor.store'

describe('monitor transport modes', () => {
  beforeEach(() => {
    useMonitorStore.setState({ transport: 'swd' })
  })

  it('supports explicit HSS, RTT and RTT+ modes', () => {
    expect(monitorTransportLabel('swd')).toBe('HSS')
    expect(monitorTransportLabel('rtt')).toBe('RTT')
    expect(monitorTransportLabel('rtt_plus')).toBe('RTT+')
  })

  it('stores RTT+ without rewriting it to another mode', () => {
    useMonitorStore.getState().setTransport('rtt_plus')
    expect(useMonitorStore.getState().transport).toBe('rtt_plus')
  })
})
