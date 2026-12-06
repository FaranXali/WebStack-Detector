import type {
  ApiErrorBody,
  CreateScanRequest,
  CreateScanResponse,
  ScanListResponse,
  ScanReport,
  SessionResponse,
  SystemOverview,
} from '@stackscan/shared'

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
 * same-origin in deployment, so no base URL configuration is needed. Cookies
 * travel automatically, which is how a scan stays owned by this guest.
 */
async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('accept', 'application/json')

  if (init.body !== undefined) {
    headers.set('content-type', 'application/json')
  }

  const response = await fetch(path, { ...init, headers })

  if (!response.ok) {
    throw new ApiRequestError(await readErrorMessage(response), response.status)
  }

  return (await response.json()) as T
}

export function fetchSystemOverview(signal?: AbortSignal): Promise<SystemOverview> {
  return requestJson<SystemOverview>('/api/v1/system', { signal })
}

export function createScan(input: CreateScanRequest): Promise<CreateScanResponse> {
  return requestJson<CreateScanResponse>('/api/v1/scans', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function getScan(id: string, signal?: AbortSignal): Promise<ScanReport> {
  return requestJson<ScanReport>(`/api/v1/scans/${encodeURIComponent(id)}`, { signal })
}

export interface ListScansOptions {
  limit?: number
  /** A scan id from a previous page. */
  cursor?: string
}

export function listScans(
  options: ListScansOptions = {},
  signal?: AbortSignal,
): Promise<ScanListResponse> {
  const params = new URLSearchParams()

  if (options.limit !== undefined) params.set('limit', String(options.limit))
  if (options.cursor !== undefined) params.set('cursor', options.cursor)

  const query = params.size > 0 ? `?${params.toString()}` : ''

  return requestJson<ScanListResponse>(`/api/v1/scans${query}`, { signal })
}

/** The current session. `user` is null for a guest. */
export function fetchSession(signal?: AbortSignal): Promise<SessionResponse> {
  return requestJson<SessionResponse>('/api/v1/auth/me', { signal })
}

/**
 * Sign-in is a full-page navigation, not a fetch: the browser must follow the
 * Google redirect and receive the session cookie from the API.
 */
export function googleSignInUrl(): string {
  return '/api/v1/auth/google'
}

export async function signOut(): Promise<void> {
  const response = await fetch('/api/v1/auth/logout', {
    method: 'POST',
    headers: { accept: 'application/json' },
  })

  if (!response.ok) {
    throw new ApiRequestError(await readErrorMessage(response), response.status)
  }
}

/** The PDF is served by the API and keeps the same owner check as the report. */
export function reportPdfUrl(id: string): string {
  return `/api/v1/scans/${encodeURIComponent(id)}/report.pdf`
}
