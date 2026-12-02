const DEFAULT_WEB_APP_URL = 'http://localhost:5173'

/**
 * The extension is a launcher: it opens the web application with the active URL
 * so the web app can create the scan with its own guest cookie. A cross-origin
 * POST from `chrome-extension://` would not carry the SameSite=Lax guest cookie,
 * so it would either overwrite the browser's identity or lose the report.
 *
 * Vite inlines this at build time. A production build sets VITE_WEB_APP_URL; the
 * development default matches `apps/web`'s Vite port.
 */
function resolveWebAppUrl(value: string | undefined): string {
  const candidate = value?.trim() || DEFAULT_WEB_APP_URL

  try {
    const url = new URL(candidate)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return DEFAULT_WEB_APP_URL

    const path = url.pathname.replace(/\/+$/, '')
    return `${url.origin}${path === '/' ? '' : path}`
  } catch {
    return DEFAULT_WEB_APP_URL
  }
}

export const WEB_APP_URL = resolveWebAppUrl(import.meta.env.VITE_WEB_APP_URL)

/** Short, honest label for where the popup sends the user. */
export const WEB_APP_HOST = new URL(WEB_APP_URL).host
