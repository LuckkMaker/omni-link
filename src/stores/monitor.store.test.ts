import { beforeEach, describe, expect, it } from 'vitest'
import { monitorTransportLabel } from '@/services/monitor.service'
import { useMonitorStore } from '@/stores/monitor.store'

function makeVar(id: string, name: string) {
  return {
    id, name, address: 0x20000000, type: 'uint32' as const, size: 4,
    remark: '', refresh_sec: 0,
  }
}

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

describe('monitor channel display defaults', () => {
  beforeEach(() => {
    useMonitorStore.setState({
      transport: 'swd', variables: [], channels: [],
      sharedYAxis: false,
    })
  })

  it('defaults moving average off for newly added channels', () => {
    useMonitorStore.getState().addVariable(makeVar('a', 'a'))
    expect(useMonitorStore.getState().channels[0].movingAverage).toBe(0)
    expect(useMonitorStore.getState().channels[0].yOffset).toBe(0)
  })

  it('defaults to independent per-channel Y axes with shared Y off', () => {
    useMonitorStore.getState().addVariable(makeVar('a', 'a'))
    useMonitorStore.getState().addVariable(makeVar('b', 'b'))
    expect(useMonitorStore.getState().sharedYAxis).toBe(false)
  })

  it('keeps shared Y axis as an explicit choice across channel changes', () => {
    useMonitorStore.getState().setSharedYAxis(true)
    useMonitorStore.getState().addVariable(makeVar('a', 'a'))
    useMonitorStore.getState().addVariable(makeVar('b', 'b'))
    expect(useMonitorStore.getState().sharedYAxis).toBe(true)
    useMonitorStore.getState().setSharedYAxis(false)
    expect(useMonitorStore.getState().sharedYAxis).toBe(false)
  })
})
