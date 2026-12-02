/** Kept in sync with the API's MAX_URL_LENGTH. */
const MAX_TARGET_LENGTH = 2_048

export type PageTarget =
  | {
      kind: 'scannable'
      url: string
      host: string
      /** Host plus path for a compact label; the full URL is shown separately. */
      label: string
    }
  | {
      kind: 'unsupported'
      reason: string
    }

/**
 * Decides whether the active tab is something the scanner can fetch. The popup
 * is not a validator for the backend; it only refuses pages whose URL is not
 * HTTP(S) at all (Chrome pages, extension pages, local files), where a scan
 * would be guaranteed to fail before it started.
 */
export function describePage(rawUrl: string | undefined): PageTarget {
  if (!rawUrl) {
    return { kind: 'unsupported', reason: 'The active tab did not expose a URL.' }
  }

  if (rawUrl.length > MAX_TARGET_LENGTH) {
    return { kind: 'unsupported', reason: 'The URL is longer than the scanner accepts.' }
  }

  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return { kind: 'unsupported', reason: 'The active tab URL could not be parsed.' }
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return {
      kind: 'unsupported',
      reason: 'Chrome pages, extension pages and local files cannot be fetched by the scanner.',
    }
  }

  if (url.username.length > 0 || url.password.length > 0) {
    return { kind: 'unsupported', reason: 'URLs containing credentials cannot be scanned.' }
  }

  return {
    kind: 'scannable',
    url: url.toString(),
    host: url.host,
    label: url.pathname === '/' ? url.host : `${url.host}${url.pathname}`,
  }
}
