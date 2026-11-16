/**
 * Render a connection endpoint for display: no credentials, no query string.
 *
 * A failed probe is exactly when a URL is most likely to end up in a response or
 * a log line, so passwords must not survive this call.
 */
export function formatEndpoint(value: string): string {
  try {
    const url = new URL(value)
    const path = url.pathname === '/' ? '' : url.pathname
    return `${url.host}${path}`
  } catch {
    return 'the configured endpoint'
  }
}
