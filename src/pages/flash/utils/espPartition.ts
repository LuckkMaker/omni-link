/**
 * ESP-IDF 分区表解析（只读二进制格式）。
 *
 * 分区表默认位于 Flash 0x8000，由若干个 32 字节条目组成：
 *   magic[2] type u8 subtype u8 offset u32 size u32 label[16] flags u32
 * magic 为 0xAA 0x50；表以 MD5 条目（0xEB 0xEB 开头）或空条目结束。
 */
export const ESP_PARTITION_TABLE_OFFSET = 0x8000
/** 分区表最大 0xC00 字节，按 4 KB 对齐读取即可覆盖。 */
export const ESP_PARTITION_TABLE_READ_SIZE = 0x1000

const ENTRY_SIZE = 32
const ENTRY_MAGIC_0 = 0xaa
const ENTRY_MAGIC_1 = 0x50
const MD5_MAGIC_0 = 0xeb
const MD5_MAGIC_1 = 0xeb

export interface EspPartition {
  label: string
  type: number
  subtype: number
  typeName: string
  subtypeName: string
  offset: number
  size: number
  flags: number
  encrypted: boolean
  readonly: boolean
}

export interface EspPartitionParseResult {
  partitions: EspPartition[]
  error: string | null
}

const TYPE_NAMES: Record<number, string> = {
  0x00: 'app',
  0x01: 'data',
  0x02: 'bootloader',
  0x03: 'partition_table'
}

const DATA_SUBTYPE_NAMES: Record<number, string> = {
  0x00: 'ota',
  0x01: 'phy',
  0x02: 'nvs',
  0x03: 'coredump',
  0x04: 'nvs_keys',
  0x05: 'efuse',
  0x06: 'undefined',
  0x80: 'esphttpd',
  0x81: 'fat',
  0x82: 'spiffs',
  0x83: 'littlefs',
  0x90: 'tee_ota'
}

const BOOTLOADER_SUBTYPE_NAMES: Record<number, string> = {
  0x00: 'primary',
  0x01: 'ota',
  0x02: 'recovery'
}

const PARTITION_TABLE_SUBTYPE_NAMES: Record<number, string> = {
  0x00: 'primary',
  0x01: 'ota'
}

function hex2(value: number): string {
  return value.toString(16).toUpperCase().padStart(2, '0')
}

export function espPartitionTypeName(type: number): string {
  return TYPE_NAMES[type] ?? `0x${hex2(type)}`
}

export function espPartitionSubtypeName(type: number, subtype: number): string {
  if (type === 0x00) {
    if (subtype === 0x00) return 'factory'
    if (subtype === 0x20) return 'test'
    if (subtype >= 0x10 && subtype <= 0x1f) return `ota_${subtype - 0x10}`
    if (subtype >= 0x30 && subtype <= 0x31) return `tee_${subtype - 0x30}`
    return `0x${hex2(subtype)}`
  }
  if (type === 0x01) return DATA_SUBTYPE_NAMES[subtype] ?? `0x${hex2(subtype)}`
  if (type === 0x02) return BOOTLOADER_SUBTYPE_NAMES[subtype] ?? `0x${hex2(subtype)}`
  if (type === 0x03) return PARTITION_TABLE_SUBTYPE_NAMES[subtype] ?? `0x${hex2(subtype)}`
  return `0x${hex2(subtype)}`
}

function decodeLabel(raw: Uint8Array): string {
  let end = raw.indexOf(0)
  if (end < 0) end = raw.length
  const label = new TextDecoder().decode(raw.subarray(0, end)).trim()
  return label || '(未命名)'
}

export function parseEspPartitionTable(data: Uint8Array): EspPartitionParseResult {
  if (data.length < ENTRY_SIZE) {
    return { partitions: [], error: 'ESP 分区表数据不足' }
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const partitions: EspPartition[] = []

  for (let pos = 0; pos + ENTRY_SIZE <= data.length; pos += ENTRY_SIZE) {
    const magic0 = data[pos]
    const magic1 = data[pos + 1]
    if (magic0 === MD5_MAGIC_0 && magic1 === MD5_MAGIC_1) break
    if (magic0 !== ENTRY_MAGIC_0 || magic1 !== ENTRY_MAGIC_1) {
      if (partitions.length === 0) {
        return { partitions: [], error: '未找到有效的 ESP 分区表（设备 0x8000 处不是分区表）' }
      }
      break
    }
    const type = data[pos + 2]
    const subtype = data[pos + 3]
    const offset = view.getUint32(pos + 4, true)
    const size = view.getUint32(pos + 8, true)
    const label = decodeLabel(data.subarray(pos + 12, pos + 28))
    const flags = view.getUint32(pos + 28, true)
    partitions.push({
      label,
      type,
      subtype,
      typeName: espPartitionTypeName(type),
      subtypeName: espPartitionSubtypeName(type, subtype),
      offset,
      size,
      flags,
      encrypted: (flags & 0x1) !== 0,
      readonly: (flags & 0x2) !== 0
    })
  }

  if (partitions.length === 0) {
    return { partitions: [], error: 'ESP 分区表为空' }
  }
  return { partitions, error: null }
}
