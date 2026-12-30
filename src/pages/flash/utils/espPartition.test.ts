import { describe, expect, it } from 'vitest'
import {
  espPartitionSubtypeName,
  espPartitionTypeName,
  parseEspPartitionTable
} from './espPartition'

interface EntryOptions {
  type: number
  subtype: number
  offset: number
  size: number
  label: string
  flags?: number
}

function entry(options: EntryOptions): Uint8Array {
  const bytes = new Uint8Array(32)
  const view = new DataView(bytes.buffer)
  bytes[0] = 0xaa
  bytes[1] = 0x50
  bytes[2] = options.type
  bytes[3] = options.subtype
  view.setUint32(4, options.offset, true)
  view.setUint32(8, options.size, true)
  bytes.set(new TextEncoder().encode(options.label).subarray(0, 16), 12)
  view.setUint32(28, options.flags ?? 0, true)
  return bytes
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

function md5Terminator(): Uint8Array {
  const bytes = new Uint8Array(32)
  bytes[0] = 0xeb
  bytes[1] = 0xeb
  bytes.fill(0xff, 2, 16)
  return bytes
}

describe('parseEspPartitionTable', () => {
  it('parses standard ESP-IDF partition entries and stops at the MD5 terminator', () => {
    const data = concat(
      entry({ type: 0x01, subtype: 0x02, offset: 0x9000, size: 0x6000, label: 'nvs' }),
      entry({ type: 0x01, subtype: 0x01, offset: 0xf000, size: 0x2000, label: 'phy_init' }),
      entry({ type: 0x00, subtype: 0x00, offset: 0x10000, size: 0x100000, label: 'factory', flags: 0x3 }),
      md5Terminator(),
      new Uint8Array(32).fill(0xff)
    )

    const result = parseEspPartitionTable(data)

    expect(result.error).toBeNull()
    expect(result.partitions).toEqual([
      expect.objectContaining({
        label: 'nvs',
        typeName: 'data',
        subtypeName: 'nvs',
        offset: 0x9000,
        size: 0x6000,
        encrypted: false,
        readonly: false
      }),
      expect.objectContaining({
        label: 'phy_init',
        typeName: 'data',
        subtypeName: 'phy',
        offset: 0xf000,
        size: 0x2000
      }),
      expect.objectContaining({
        label: 'factory',
        typeName: 'app',
        subtypeName: 'factory',
        offset: 0x10000,
        size: 0x100000,
        encrypted: true,
        readonly: true
      })
    ])
  })

  it('maps OTA app slots, data subtypes and unknown/custom types', () => {
    expect(espPartitionSubtypeName(0x00, 0x10)).toBe('ota_0')
    expect(espPartitionSubtypeName(0x00, 0x1f)).toBe('ota_15')
    expect(espPartitionSubtypeName(0x00, 0x31)).toBe('tee_1')
    expect(espPartitionSubtypeName(0x00, 0x20)).toBe('test')
    expect(espPartitionSubtypeName(0x01, 0x82)).toBe('spiffs')
    expect(espPartitionSubtypeName(0x02, 0x00)).toBe('primary')
    expect(espPartitionTypeName(0x40)).toBe('0x40')
    expect(espPartitionSubtypeName(0x01, 0x7f)).toBe('0x7F')

    const data = concat(
      entry({ type: 0x00, subtype: 0x11, offset: 0x20000, size: 0x100000, label: 'ota_1' }),
      entry({ type: 0x01, subtype: 0x82, offset: 0x120000, size: 0x100000, label: 'storage' })
    )
    const result = parseEspPartitionTable(data)
    expect(result.partitions[0]).toMatchObject({ typeName: 'app', subtypeName: 'ota_1' })
    expect(result.partitions[1]).toMatchObject({ typeName: 'data', subtypeName: 'spiffs' })
  })

  it('rejects empty or non-partition-table bytes', () => {
    expect(parseEspPartitionTable(new Uint8Array(16)).error).toContain('数据不足')
    expect(parseEspPartitionTable(new Uint8Array(0x1000)).error).toContain('未找到有效的 ESP 分区表')
    expect(parseEspPartitionTable(md5Terminator()).error).toBe('ESP 分区表为空')
  })

  it('uses a placeholder label for unnamed partitions', () => {
    const data = entry({ type: 0x01, subtype: 0x02, offset: 0x9000, size: 0x6000, label: '' })
    expect(parseEspPartitionTable(data).partitions[0].label).toBe('(未命名)')
  })
})
