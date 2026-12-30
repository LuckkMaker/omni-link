/** Routes still unavailable in ESP mode; `/zone`, `/flash` and `/commander` are shared. */
const ESP_HIDDEN_ROUTES = new Set(['/rtt', '/monitor'])

export function isEspHiddenRoute(pathname: string): boolean {
  return ESP_HIDDEN_ROUTES.has(pathname)
}
