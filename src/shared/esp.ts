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
