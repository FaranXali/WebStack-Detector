import { fetch } from 'undici'
import { z } from 'zod'
import { AppError, toErrorMessage } from '../../lib/errors'

/**
 * Minimal GitHub REST client.
 *
 * Only three endpoints are needed, all on `api.github.com`: repository
 * metadata, a recursive tree, and individual file contents. Requests are made
 * without cloning and without following repository-supplied links, so the
 * analyzed content never decides where the next request goes.
 */

export const GITHUB_API_ORIGIN = 'https://api.github.com'
export const GITHUB_API_VERSION = '2022-11-28'
export const USER_AGENT = 'StackScan/0.1 (+https://github.com/FaranXali/WebStack-Detector)'

export interface GitHubLimits {
  /** Per-request deadline. */
  requestTimeoutMs: number
  /** Cap for a JSON API response, enforced while streaming. */
  maxApiBytes: number
  /** Largest file the analyzer will decode. */
  maxFileBytes: number
}

export const DEFAULT_GITHUB_LIMITS: GitHubLimits = {
  requestTimeoutMs: 10_000,
  maxApiBytes: 4_000_000,
  maxFileBytes: 256_000,
}

export interface GitHubTransportRequest {
  /** Absolute API path including the query string, e.g. `/repos/o/r/git/trees/main`. */
  path: string
  accept: string
  maxBytes: number
}

export interface GitHubTransportResponse {
  status: number
  /** Lower-case header names. */
  headers: Record<string, string>
  /** Parsed JSON, or null for an empty body. */
  body: unknown
}

export type GitHubTransport = (request: GitHubTransportRequest) => Promise<GitHubTransportResponse>

/** Raw HTTP layer, injectable so redirect and error policy are testable offline. */
export interface RawHttpResponse {
  status: number
  headers: Record<string, string>
  body: string
}

export type RawHttpRequest = (
  url: string,
  headers: Record<string, string>,
  maxBytes: number,
) => Promise<RawHttpResponse>

export interface GitHubClient {
  getRepository(owner: string, repo: string): Promise<GitHubRepository>
  getTree(owner: string, repo: string, ref: string): Promise<GitHubTree>
  getFile(owner: string, repo: string, path: string, ref: string): Promise<GitHubFile>
}

export interface GitHubRepository {
  fullName: string
  defaultBranch: string
  language: string | null
  private: boolean
  archived: boolean
}

export interface GitHubTreeEntry {
  path: string
  type: string
  size: number | null
}

export interface GitHubTree {
  entries: GitHubTreeEntry[]
  truncated: boolean
}

export interface GitHubFile {
  path: string
  content: string
}

const REDIRECT_STATUSES = new Set([301, 302, 307, 308])
const DECODER = new TextDecoder('utf-8', { fatal: false })

const repositorySchema = z.object({
  full_name: z.string().min(1),
  default_branch: z.string().min(1),
  language: z.string().nullable().optional(),
  private: z.boolean(),
  archived: z.boolean().optional(),
})

const treeSchema = z.object({
  tree: z.array(
    z.object({
      path: z.string().min(1),
      type: z.string(),
      size: z.number().optional(),
    }),
  ),
  truncated: z.boolean().optional(),
})

const contentsSchema = z.object({
  type: z.string(),
  encoding: z.string().optional(),
  content: z.string().optional(),
  size: z.number().optional(),
  path: z.string().min(1),
})

/**
 * Builds the production transport with an optional token.
 *
 * The token is added only to the Authorization header of requests to the fixed
 * API origin. It is never put in a URL, a log message or an error message.
 */
export function createGitHubTransport(options: {
  token?: string | null
  limits?: Partial<GitHubLimits>
  /** Test seam for the raw HTTP layer. */
  request?: RawHttpRequest
}): GitHubTransport {
  const limits = { ...DEFAULT_GITHUB_LIMITS, ...options.limits }
  const trimmedToken = options.token?.trim() ?? ''
  const token = trimmedToken.length > 0 ? trimmedToken : null
  const request = options.request ?? createUndiciRequest(limits.requestTimeoutMs)

  return async (transportRequest) => {
    const headers: Record<string, string> = {
      accept: transportRequest.accept,
      'x-github-api-version': GITHUB_API_VERSION,
      'user-agent': USER_AGENT,
    }

    if (token !== null) headers['authorization'] = `Bearer ${token}`

    const maxBytes = Math.min(transportRequest.maxBytes, limits.maxApiBytes)
    let response = await request(
      new URL(transportRequest.path, GITHUB_API_ORIGIN).toString(),
      headers,
      maxBytes,
    )

    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers['location']

      if (location === undefined) {
        throw new AppError(
          'github_unavailable',
          'GitHub returned a redirect without a location.',
          502,
        )
      }

      // Only GitHub's own API may be followed. A redirect is not trusted just
      // because it came from a trusted server.
      const target = new URL(location, GITHUB_API_ORIGIN)
      if (
        target.protocol !== 'https:' ||
        target.hostname !== 'api.github.com' ||
        (target.port.length > 0 && target.port !== '443')
      ) {
        throw new AppError('github_unavailable', 'GitHub returned an unexpected redirect.', 502)
      }

      response = await request(target.toString(), headers, maxBytes)
    }

    const trimmed = response.body.trim()
    let body: unknown = null

    if (trimmed.length > 0) {
      try {
        body = JSON.parse(trimmed)
      } catch {
        throw new AppError(
          'github_unavailable',
          'GitHub returned a response that is not JSON.',
          502,
        )
      }
    }

    return { status: response.status, headers: response.headers, body }
  }
}

function createUndiciRequest(timeoutMs: number): RawHttpRequest {
  return async (url, headers, maxBytes) => {
    let response: Awaited<ReturnType<typeof fetch>>

    try {
      response = await fetch(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
        headers,
      })
    } catch (error) {
      if (isAbortError(error)) {
        throw new AppError('timeout', `GitHub did not respond within ${timeoutMs} ms.`, 504)
      }

      throw new AppError(
        'github_unavailable',
        `Could not reach GitHub: ${toErrorMessage(error)}`,
        502,
      )
    }

    const collected: Record<string, string> = {}
    response.headers.forEach((value, key) => {
      collected[key.toLowerCase()] = value
    })

    const body = await readBoundedBody(response, maxBytes)

    return { status: response.status, headers: collected, body }
  }
}

interface ByteReader {
  read(): Promise<{ done: boolean; value?: Uint8Array }>
  cancel(): Promise<void>
  releaseLock(): void
}

async function readBoundedBody(
  response: Awaited<ReturnType<typeof fetch>>,
  maxBytes: number,
): Promise<string> {
  const declared = Number(response.headers.get('content-length') ?? Number.NaN)
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel()
    throw new AppError('github_response_too_large', 'GitHub returned an oversized response.', 502)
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
          'github_response_too_large',
          'GitHub returned an oversized response.',
          502,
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

export function createGitHubClient(
  transport: GitHubTransport,
  limits: Partial<GitHubLimits> = {},
): GitHubClient {
  const maxFileBytes = limits.maxFileBytes ?? DEFAULT_GITHUB_LIMITS.maxFileBytes

  return {
    async getRepository(owner, repo) {
      const response = await transport({
        path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
        accept: 'application/vnd.github+json',
        maxBytes: 1_000_000,
      })

      assertSuccess(response, `repository ${owner}/${repo}`)

      const parsed = repositorySchema.safeParse(response.body)
      if (!parsed.success) {
        throw new AppError(
          'github_unavailable',
          `GitHub returned unexpected repository data for ${owner}/${repo}.`,
          502,
        )
      }

      return {
        fullName: parsed.data.full_name,
        defaultBranch: parsed.data.default_branch,
        language: parsed.data.language ?? null,
        private: parsed.data.private,
        archived: parsed.data.archived ?? false,
      }
    },

    async getTree(owner, repo, ref) {
      const response = await transport({
        path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(ref)}?recursive=1`,
        accept: 'application/vnd.github+json',
        maxBytes: DEFAULT_GITHUB_LIMITS.maxApiBytes,
      })

      assertSuccess(response, `the file tree of ${owner}/${repo}`)

      const parsed = treeSchema.safeParse(response.body)
      if (!parsed.success) {
        throw new AppError(
          'github_unavailable',
          `GitHub returned unexpected file tree data for ${owner}/${repo}.`,
          502,
        )
      }

      return {
        entries: parsed.data.tree.map((entry) => ({
          path: entry.path,
          type: entry.type,
          size: entry.size ?? null,
        })),
        truncated: parsed.data.truncated ?? false,
      }
    },

    async getFile(owner, repo, path, ref) {
      const response = await transport({
        path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`,
        accept: 'application/vnd.github+json',
        maxBytes: maxFileBytes * 2,
      })

      assertSuccess(response, `file ${path}`)

      const parsed = contentsSchema.safeParse(response.body)
      if (!parsed.success || parsed.data.type !== 'file') {
        throw new AppError('file_unavailable', `GitHub did not return a file for ${path}.`, 502)
      }

      if (parsed.data.size !== undefined && parsed.data.size > maxFileBytes) {
        throw new AppError(
          'file_too_large',
          `${path} is larger than ${Math.round(maxFileBytes / 1000)} KB.`,
          413,
        )
      }

      if (parsed.data.encoding !== 'base64' || parsed.data.content === undefined) {
        throw new AppError(
          'file_unavailable',
          `GitHub did not return readable content for ${path}.`,
          502,
        )
      }

      const content = Buffer.from(parsed.data.content, 'base64').toString('utf8')
      if (Buffer.byteLength(content, 'utf8') > maxFileBytes) {
        throw new AppError(
          'file_too_large',
          `${path} is larger than ${Math.round(maxFileBytes / 1000)} KB.`,
          413,
        )
      }

      return { path, content }
    },
  }
}

function encodePath(path: string): string {
  return path
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

function assertSuccess(response: GitHubTransportResponse, subject: string): void {
  if (response.status >= 200 && response.status < 300) return

  if (response.status === 404) {
    throw new AppError('repo_not_found', `GitHub could not find ${subject}.`, 404)
  }

  if (response.status === 401) {
    // The token is a server-side deployment detail; the client must not learn
    // that it exists, only that the analyzer cannot use GitHub right now.
    throw new AppError('github_auth_failed', 'GitHub rejected the configured credentials.', 503)
  }

  if (response.status === 403 || response.status === 429) {
    const remaining = response.headers['x-ratelimit-remaining']

    if (remaining === '0' || response.status === 429) {
      throw new AppError('github_rate_limited', rateLimitMessage(response.headers), 503)
    }

    throw new AppError(
      'github_unavailable',
      `GitHub refused the request (HTTP ${response.status}).`,
      502,
    )
  }

  throw new AppError(
    'github_unavailable',
    `GitHub returned HTTP ${response.status} while reading ${subject}.`,
    502,
  )
}

function rateLimitMessage(headers: Record<string, string>): string {
  const reset = Number(headers['x-ratelimit-reset'] ?? Number.NaN)

  if (Number.isFinite(reset) && reset > 0) {
    const date = new Date(reset * 1000)
    return `GitHub's API rate limit was reached. It resets at ${date.toISOString()}.`
  }

  return "GitHub's API rate limit was reached. Try again later."
}
