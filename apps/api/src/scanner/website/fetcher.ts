import { Agent, fetch } from 'undici'
import { AppError, toErrorMessage } from '../../lib/errors'
import {
  validateTarget,
  type ResolvedAddress,
  type UrlPolicyOptions,
  type ValidatedTarget,
} from './url-policy'

/**
 * Secure HTTP fetching for one page and its stylesheets.
 *
 * The important property is that connection and validation agree: DNS is
 * resolved once, every address is checked by `url-policy`, and the connection is
 * then pinned to those addresses with a custom lookup. A second DNS answer
 * cannot redirect the socket to a private address between the two steps.
 */

export interface WebsiteLimits {
  /** Per-request deadline. */
  requestTimeoutMs: number
  /** Deadline for the whole scan, including stylesheets. */
  totalTimeoutMs: number
  maxDocumentBytes: number
  maxStylesheetBytes: number
  maxRedirects: number
  maxStylesheets: number
}

export const DEFAULT_LIMITS: WebsiteLimits = {
  requestTimeoutMs: 8_000,
  totalTimeoutMs: 20_000,
  maxDocumentBytes: 1_000_000,
  maxStylesheetBytes: 500_000,
  maxRedirects: 5,
  maxStylesheets: 10,
}

/** Identifies the scanner honestly, so operators can block it if they wish. */
export const USER_AGENT = 'StackScan/0.1 (+https://github.com/FaranXali/WebStack-Detector)'

export const HTML_CONTENT_TYPES = ['text/html', 'application/xhtml+xml'] as const
export const CSS_CONTENT_TYPES = ['text/css'] as const

export interface RawResponse {
  status: number
  /** Lower-case header names. Repeated values are joined with a newline. */
  headers: Record<string, string>
  body: string
}

export interface SendOptions {
  maxBytes: number
  accept: string
  signal?: AbortSignal
}

/** Injectable transport, so redirect and size policy can be tested offline. */
export type HttpSend = (target: ValidatedTarget, options: SendOptions) => Promise<RawResponse>

export interface FetchedPage {
  requestedUrl: string
  finalUrl: string
  status: number
  headers: Record<string, string>
  contentType: string | null
  body: string
  redirects: string[]
}

export interface FetchResourceOptions {
  policy?: UrlPolicyOptions
  limits?: Partial<WebsiteLimits>
  signal?: AbortSignal
  /** Test seam; production uses the pinned undici transport. */
  send?: HttpSend
  accept: string
  maxBytes: number
  contentTypes: readonly string[]
  /** HTTPS → HTTP redirects are refused by default. */
  allowProtocolDowngrade?: boolean
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const DECODER = new TextDecoder('utf-8', { fatal: false })

export async function fetchResource(
  rawUrl: string,
  options: FetchResourceOptions,
): Promise<FetchedPage> {
  const limits = { ...DEFAULT_LIMITS, ...options.limits }
  const send = options.send ?? createHttpSend()
  const deadline = Date.now() + limits.totalTimeoutMs

  const requestedUrl = rawUrl.trim()
  const redirects: string[] = []
  let target = await validateTarget(requestedUrl, options.policy)

  for (;;) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) {
      throw new AppError('timeout', `The scan exceeded ${limits.totalTimeoutMs} ms.`, 504)
    }

    const response = await sendOrTranslateError(
      send,
      target,
      {
        maxBytes: options.maxBytes,
        accept: options.accept,
        signal: combineSignals(
          options.signal,
          AbortSignal.timeout(Math.min(remaining, limits.requestTimeoutMs)),
        ),
      },
      limits.requestTimeoutMs,
    )
    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers['location']
      if (location === undefined || location.length === 0) {
        throw new AppError('fetch_failed', 'The site returned a redirect without a location.', 502)
      }

      if (redirects.length >= limits.maxRedirects) {
        throw new AppError(
          'too_many_redirects',
          `The site redirected more than ${limits.maxRedirects} times.`,
          400,
        )
      }

      const next = new URL(location, target.url)
      if (
        target.url.protocol === 'https:' &&
        next.protocol === 'http:' &&
        options.allowProtocolDowngrade !== true
      ) {
        throw new AppError(
          'blocked_target',
          'Refusing to follow a redirect from HTTPS to HTTP.',
          400,
        )
      }

      redirects.push(next.toString())
      target = await validateTarget(next.toString(), options.policy)
      continue
    }

    if (response.status < 200 || response.status >= 300) {
      // A 4xx from the target is permanent for this scan: the page is missing,
      // forbidden or otherwise refusing us, and another attempt seconds later
      // sees the same answer. Keep the upstream status so the worker's retry
      // policy (4xx is not retried) applies. A 5xx is still a transient gateway
      // problem, so it stays a retryable 502.
      const clientError = response.status >= 400 && response.status < 500
      throw new AppError(
        'http_error',
        `The site returned HTTP ${response.status} for ${target.hostname}.`,
        clientError ? response.status : 502,
      )
    }

    const contentType = readContentType(response.headers['content-type'])

    if (
      contentType !== null &&
      !options.contentTypes.includes(contentType.mimeType.toLowerCase())
    ) {
      throw new AppError(
        'unsupported_content_type',
        `Expected ${options.contentTypes.join(' or ')}, received ${contentType.mimeType}.`,
        415,
      )
    }

    // The transport already caps while streaming; this also protects the fake
    // transport used by tests and any future transport that buffers first.
    if (response.body.length > options.maxBytes) {
      throw new AppError(
        'response_too_large',
        `The response exceeded ${formatBytes(options.maxBytes)}.`,
        413,
      )
    }

    return {
      requestedUrl,
      finalUrl: target.url.toString(),
      status: response.status,
      headers: response.headers,
      contentType: contentType?.mimeType ?? null,
      body: response.body,
      redirects,
    }
  }
}

function readContentType(value: string | undefined): { mimeType: string; charset?: string } | null {
  if (value === undefined || value.trim().length === 0) return null

  const [mimeType = '', ...parameters] = value.split(';').map((part) => part.trim())
  const charset = parameters
    .find((parameter) => parameter.toLowerCase().startsWith('charset='))
    ?.slice('charset='.length)

  return { mimeType, ...(charset === undefined ? {} : { charset }) }
}

function formatBytes(bytes: number): string {
  return bytes >= 1_000_000 ? `${bytes / 1_000_000} MB` : `${Math.round(bytes / 1000)} KB`
}

/**
 * Normalizes transport failures so every scenario uses the same error classes.
 *
 * This lives in the generic fetcher, not in the undici transport, because an
 * injected transport must behave like the production one for tests to mean
 * anything.
 */
async function sendOrTranslateError(
  send: HttpSend,
  target: ValidatedTarget,
  options: SendOptions,
  requestTimeoutMs: number,
): Promise<RawResponse> {
  try {
    return await send(target, options)
  } catch (error) {
    if (error instanceof AppError) throw error

    if (isAbortError(error)) {
      throw new AppError('timeout', `The site did not respond within ${requestTimeoutMs} ms.`, 504)
    }

    throw new AppError(
      'fetch_failed',
      `Could not fetch ${target.hostname}: ${toErrorMessage(error)}`,
      502,
    )
  }
}

function combineSignals(external: AbortSignal | undefined, timeout: AbortSignal): AbortSignal {
  return external === undefined ? timeout : AbortSignal.any([external, timeout])
}

/**
 * Builds the production transport: undici with a pinned DNS lookup.
 *
 * `lookup` is called by the connector for the socket, not by us; returning only
 * the addresses that passed validation is what prevents rebinding. IPv4 is
 * preferred when both families exist, matching common client behaviour and
 * avoiding a broken IPv6 path when IPv4 works.
 */
export function createHttpSend(): HttpSend {
  return async (target, options) => {
    const addresses = preferIpv4(target.addresses)
    const dispatcher = new Agent({
      connect: {
        // Node's connector calls this with `{ all: true }` for multi-address
        // attempts; otherwise it expects one address.
        lookup: createPinnedLookup(addresses),
      },
    })

    try {
      const response = await fetch(target.url, {
        dispatcher,
        redirect: 'manual',
        signal: options.signal,
        headers: {
          accept: options.accept,
          'accept-encoding': 'gzip, deflate, br',
          'user-agent': USER_AGENT,
        },
      })

      const headers: Record<string, string> = {}
      response.headers.forEach((value, key) => {
        headers[key.toLowerCase()] = value
      })

      const body = await readBoundedBody(response, options.maxBytes)
      return { status: response.status, headers, body }
    } finally {
      await dispatcher.close().catch(() => undefined)
    }
  }
}

function preferIpv4(addresses: readonly ResolvedAddress[]): ResolvedAddress[] {
  return [...addresses].sort((left, right) => left.family - right.family)
}

type LookupCallback = (
  error: NodeJS.ErrnoException | null,
  address: string | Array<{ address: string; family: number }>,
  family?: number,
) => void

/**
 * The slice of `ReadableStreamDefaultReader` used here.
 *
 * undici's response body is typed as `any` under the API's DOM-free tsconfig,
 * so the shape is declared to keep the byte accounting type-safe.
 */
interface ByteReader {
  read(): Promise<{ done: boolean; value?: Uint8Array }>
  cancel(): Promise<void>
  releaseLock(): void
}

/**
 * Returns only the addresses that passed policy validation, so the connector
 * cannot perform a second, unchecked DNS lookup (the rebinding window).
 */
function createPinnedLookup(
  addresses: readonly ResolvedAddress[],
): (hostname: string, options: { all?: boolean }, callback: LookupCallback) => void {
  return (_hostname, options, callback) => {
    if (options.all === true) {
      callback(
        null,
        addresses.map((item) => ({ address: item.address, family: item.family })),
      )
      return
    }

    const first = addresses[0]
    if (first === undefined) {
      callback(new Error('No validated address available'), '', 4)
      return
    }

    callback(null, first.address, first.family)
  }
}

async function readBoundedBody(
  response: Awaited<ReturnType<typeof fetch>>,
  maxBytes: number,
): Promise<string> {
  const declared = Number(response.headers.get('content-length') ?? Number.NaN)
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel()
    throw new AppError('response_too_large', `The response exceeded ${formatBytes(maxBytes)}.`, 413)
  }

  if (response.body === null) return ''

  const reader = response.body.getReader() as ByteReader
  const chunks: Uint8Array[] = []
  let total = 0

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (value === undefined) continue

      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel()
        throw new AppError(
          'response_too_large',
          `The response exceeded ${formatBytes(maxBytes)}.`,
          413,
        )
      }

      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  const joined = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    joined.set(chunk, offset)
    offset += chunk.byteLength
  }

  return DECODER.decode(joined)
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) ||
    (typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError')
  )
}
