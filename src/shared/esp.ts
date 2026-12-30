export interface EspTransport {
  kind: string
  port?: string
  default?: boolean
  available?: boolean
  board?: string
  capabilities: string[]
  reason?: string
}

export interface EspChannel {
  uid: string
  kind: string
  capabilities: string[]
  transports?: EspTransport[]
  port: string
  chip: string
  vendor?: string
  product?: string
  serial?: string
  display_name?: string
  state?: string
  is_esp?: boolean
}

export interface EspInfo {
  success: boolean
  port: string
  chip: string
  chip_type?: string
  features?: string
  crystal?: string
  usb_mode?: string
  mac?: string
  flash_manufacturer?: string
  flash_device?: string
  flash_size?: string
  raw?: string
  duration_ms?: number
}

export interface EspFlashResult {
  success: boolean
  bytes_written?: number
  bytes_verified?: number
  bytes_erased?: number
  bytes_read?: number
  base_address?: number
  base64_data?: string
  duration_ms?: number
  error?: string
  port?: string
  flash_offset?: number
  output_path?: string
  verified?: boolean
}
