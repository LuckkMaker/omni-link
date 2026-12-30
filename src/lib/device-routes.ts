/** Routes still unavailable in ESP mode; `/flash` and `/commander` are shared. */
const ESP_HIDDEN_ROUTES = new Set(['/zone', '/rtt', '/monitor'])

export function isEspHiddenRoute(pathname: string): boolean {
  return ESP_HIDDEN_ROUTES.has(pathname)
}
