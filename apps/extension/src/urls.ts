import { WEB_APP_URL } from './config'

function webAppBase(): URL {
  return new URL(WEB_APP_URL.endsWith('/') ? WEB_APP_URL : `${WEB_APP_URL}/`)
}

/**
 * One click from the popup. `autostart` is a marker for the web app: prefill the
 * form and submit once, rather than requiring a second confirmation. The target
 * stays in the query string so a failed request leaves the URL visible and the
 * form still populated.
 */
export function buildScanUrl(target: string): string {
  const url = webAppBase()
  url.searchParams.set('target', target)
  url.searchParams.set('autostart', '1')
  return url.toString()
}

export function buildDashboardUrl(): string {
  return webAppBase().toString()
}
