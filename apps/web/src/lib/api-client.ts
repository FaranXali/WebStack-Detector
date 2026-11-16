import type { ApiErrorBody, SystemOverview } from '@stackscan/shared'

export class ApiRequestError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
  }
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as ApiErrorBody
    if (body?.error?.message) return body.error.message
  } catch {
    // A non-JSON body (proxy error page, HTML 502) is not an error we can
    // decode; fall through to the status-based message.
  }

  // A gateway status without our envelope means the API itself never answered:
  // the dev proxy (or a reverse proxy) did. Say that instead of implying the
  // API returned the error.
  if (response.status === 502 || response.status === 503 || response.status === 504) {
    return `The API is not responding (gateway returned HTTP ${response.status})`
  }

  return `API responded with HTTP ${response.status}`
}

/**
 * The client is same-origin in development (Vite proxies /api) and will be
 * same-origin in deployment, so no base URL configuration is needed.
 */
export async function fetchSystemOverview(signal?: AbortSignal): Promise<SystemOverview> {
  const response = await fetch('/api/v1/system', {
    signal,
    headers: { accept: 'application/json' },
  })

  if (!response.ok) {
    throw new ApiRequestError(await readErrorMessage(response), response.status)
  }

  return (await response.json()) as SystemOverview
}
