/** Routes still unavailable in ESP mode; `/flash` is shared by ARM and ESP. */
const ESP_HIDDEN_ROUTES = new Set(['/zone', '/commander', '/rtt', '/monitor'])

export function isEspHiddenRoute(pathname: string): boolean {
  return ESP_HIDDEN_ROUTES.has(pathname)
}
