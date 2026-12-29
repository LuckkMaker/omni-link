/** Routes whose pages still operate on the ARM probe store only. */
const ARM_ONLY_ROUTES = new Set(['/zone', '/flash', '/commander', '/rtt', '/monitor'])

export function isArmOnlyDeviceRoute(pathname: string): boolean {
  return ARM_ONLY_ROUTES.has(pathname)
}
