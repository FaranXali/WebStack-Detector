import { describe, expect, it } from 'vitest'
import {
  createGitHubClient,
  createGitHubTransport,
  type GitHubTransport,
  type GitHubTransportResponse,
  type RawHttpRequest,
  type RawHttpResponse,
} from '../../../src/scanner/github/client'

interface RawCall {
  url: string
  headers: Record<string, string>
  maxBytes: number
}

interface FakeRaw {
  request: RawHttpRequest
  calls: RawCall[]
}

function fakeRaw(handler: (call: RawCall) => RawHttpResponse | Promise<RawHttpResponse>): FakeRaw {
  const calls: RawCall[] = []

  return {
    calls,
    request: (url, headers, maxBytes) => {
      const call = { url, headers, maxBytes }
      calls.push(call)
      return Promise.resolve(handler(call))
    },
  }
}

function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): RawHttpResponse {
  return { status, headers, body: JSON.stringify(body) }
}

function fixedTransport(response: GitHubTransportResponse): GitHubTransport {
  return () => Promise.resolve(response)
}

describe('createGitHubTransport', () => {
  it('calls the fixed API origin with GitHub headers and a bearer token', async () => {
    const raw = fakeRaw(() => jsonResponse({ ok: true }))
    const transport = createGitHubTransport({ token: 'secret-token', request: raw.request })

    await transport({
      path: '/repos/owner/repo',
      accept: 'application/vnd.github+json',
      maxBytes: 5_000,
    })

    expect(raw.calls).toHaveLength(1)
    expect(raw.calls[0]?.url).toBe('https://api.github.com/repos/owner/repo')
    expect(raw.calls[0]?.headers).toMatchObject({
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      authorization: 'Bearer secret-token',
    })
    expect(raw.calls[0]?.headers['user-agent']).toContain('StackScan')
    expect(raw.calls[0]?.maxBytes).toBe(5_000)
  })

  it('omits the authorization header when the token is absent or empty', async () => {
    for (const token of [undefined, null, '', '   ']) {
      const raw = fakeRaw(() => jsonResponse({}))
      const transport = createGitHubTransport({ token, request: raw.request })

      await transport({ path: '/repos/o/r', accept: 'application/vnd.github+json', maxBytes: 100 })

      expect(raw.calls[0]?.headers['authorization']).toBeUndefined()
    }
  })

  it('caps maxBytes at the configured API response limit', async () => {
    const raw = fakeRaw(() => jsonResponse({}))
    const transport = createGitHubTransport({
      limits: { maxApiBytes: 1_000 },
      request: raw.request,
    })

    await transport({ path: '/repos/o/r', accept: 'application/vnd.github+json', maxBytes: 50_000 })

    expect(raw.calls[0]?.maxBytes).toBe(1_000)
  })

  it('follows a redirect that stays on api.github.com', async () => {
    let call = 0
    const raw = fakeRaw(() => {
      call += 1
      if (call === 1) {
        return { status: 302, headers: { location: '/repos/o/r' }, body: '' }
      }
      return jsonResponse({ ok: true })
    })
    const transport = createGitHubTransport({ request: raw.request })

    const response = await transport({
      path: '/repos/o/r',
      accept: 'application/vnd.github+json',
      maxBytes: 100,
    })

    expect(response.body).toEqual({ ok: true })
    expect(raw.calls.map((entry) => entry.url)).toEqual([
      'https://api.github.com/repos/o/r',
      'https://api.github.com/repos/o/r',
    ])
  })

  it('refuses a redirect to another host', async () => {
    const raw = fakeRaw(() => ({
      status: 302,
      headers: { location: 'https://evil.example/repos/o/r' },
      body: '',
    }))
    const transport = createGitHubTransport({ request: raw.request })

    await expect(
      transport({ path: '/repos/o/r', accept: 'application/vnd.github+json', maxBytes: 100 }),
    ).rejects.toMatchObject({ code: 'github_unavailable', statusCode: 502 })
    expect(raw.calls).toHaveLength(1)
  })

  it('refuses a redirect without a location', async () => {
    const raw = fakeRaw(() => ({ status: 301, headers: {}, body: '' }))
    const transport = createGitHubTransport({ request: raw.request })

    await expect(
      transport({ path: '/repos/o/r', accept: 'application/vnd.github+json', maxBytes: 100 }),
    ).rejects.toMatchObject({ code: 'github_unavailable' })
  })

  it('treats malformed JSON as an upstream failure', async () => {
    const raw = fakeRaw(() => ({ status: 200, headers: {}, body: 'not json' }))
    const transport = createGitHubTransport({ request: raw.request })

    await expect(
      transport({ path: '/repos/o/r', accept: 'application/vnd.github+json', maxBytes: 100 }),
    ).rejects.toMatchObject({ code: 'github_unavailable', statusCode: 502 })
  })

  it('returns null for an empty body', async () => {
    const raw = fakeRaw(() => ({ status: 204, headers: {}, body: '   ' }))
    const transport = createGitHubTransport({ request: raw.request })

    const response = await transport({
      path: '/repos/o/r',
      accept: 'application/vnd.github+json',
      maxBytes: 100,
    })

    expect(response.status).toBe(204)
    expect(response.body).toBeNull()
  })
})

describe('createGitHubClient', () => {
  it('reads repository metadata', async () => {
    const transport = fixedTransport({
      status: 200,
      headers: {},
      body: {
        full_name: 'vercel/next.js',
        default_branch: 'canary',
        language: 'TypeScript',
        private: false,
        archived: false,
      },
    })

    const repository = await createGitHubClient(transport).getRepository('vercel', 'next.js')

    expect(repository).toEqual({
      fullName: 'vercel/next.js',
      defaultBranch: 'canary',
      language: 'TypeScript',
      private: false,
      archived: false,
    })
  })

  it('reports a missing repository as repo_not_found', async () => {
    const transport = fixedTransport({ status: 404, headers: {}, body: { message: 'Not Found' } })

    await expect(
      createGitHubClient(transport).getRepository('owner', 'missing'),
    ).rejects.toMatchObject({ code: 'repo_not_found', statusCode: 404 })
  })

  it('does not reveal whether the token is invalid', async () => {
    const transport = fixedTransport({
      status: 401,
      headers: {},
      body: { message: 'Bad credentials' },
    })

    await expect(
      createGitHubClient(transport).getRepository('owner', 'repo'),
    ).rejects.toMatchObject({ code: 'github_auth_failed', statusCode: 503 })
  })

  it('maps an exhausted rate limit with the reset time', async () => {
    const transport = fixedTransport({
      status: 403,
      headers: {
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': '1700000000',
      },
      body: { message: 'API rate limit exceeded' },
    })

    await expect(
      createGitHubClient(transport).getRepository('owner', 'repo'),
    ).rejects.toMatchObject({
      code: 'github_rate_limited',
      statusCode: 503,
    })

    const error: unknown = await createGitHubClient(transport)
      .getRepository('owner', 'repo')
      .catch((reason: unknown) => reason)
    expect(error instanceof Error ? error.message : '').toContain('2023-11-14T22:13:20.000Z')
  })

  it('maps HTTP 429 to the rate-limit error even without headers', async () => {
    const transport = fixedTransport({ status: 429, headers: {}, body: null })

    await expect(
      createGitHubClient(transport).getRepository('owner', 'repo'),
    ).rejects.toMatchObject({ code: 'github_rate_limited' })
  })

  it('treats a 403 with remaining quota as an upstream failure', async () => {
    const transport = fixedTransport({
      status: 403,
      headers: { 'x-ratelimit-remaining': '42' },
      body: { message: 'Forbidden' },
    })

    await expect(
      createGitHubClient(transport).getRepository('owner', 'repo'),
    ).rejects.toMatchObject({ code: 'github_unavailable', statusCode: 502 })
  })

  it('treats a server error as an upstream failure', async () => {
    const transport = fixedTransport({ status: 500, headers: {}, body: null })

    await expect(
      createGitHubClient(transport).getRepository('owner', 'repo'),
    ).rejects.toMatchObject({ code: 'github_unavailable' })
  })

  it('rejects unexpected repository payloads', async () => {
    const transport = fixedTransport({ status: 200, headers: {}, body: { full_name: 42 } })

    await expect(
      createGitHubClient(transport).getRepository('owner', 'repo'),
    ).rejects.toMatchObject({ code: 'github_unavailable' })
  })

  it('reads a recursive tree and reports truncation', async () => {
    const transport = fixedTransport({
      status: 200,
      headers: {},
      body: {
        tree: [
          { path: 'package.json', type: 'blob', size: 500 },
          { path: 'src', type: 'tree' },
        ],
        truncated: true,
      },
    })

    const tree = await createGitHubClient(transport).getTree('owner', 'repo', 'main')

    expect(tree).toEqual({
      entries: [
        { path: 'package.json', type: 'blob', size: 500 },
        { path: 'src', type: 'tree', size: null },
      ],
      truncated: true,
    })
  })

  it('decodes file contents and encodes each path segment', async () => {
    const request: Array<{ path: string }> = []
    const transport: GitHubTransport = (transportRequest) => {
      request.push(transportRequest)
      return Promise.resolve({
        status: 200,
        headers: {},
        body: {
          type: 'file',
          path: 'src/app/page.tsx',
          encoding: 'base64',
          size: 21,
          content: Buffer.from('export default function Page() {}').toString('base64'),
        },
      })
    }

    const file = await createGitHubClient(transport).getFile(
      'owner',
      'repo',
      'src/app/page.tsx',
      'main',
    )

    expect(file).toEqual({ path: 'src/app/page.tsx', content: 'export default function Page() {}' })
    expect(request[0]?.path).toBe('/repos/owner/repo/contents/src/app/page.tsx?ref=main')
  })

  it('refuses a file above the configured size', async () => {
    const transport = fixedTransport({
      status: 200,
      headers: {},
      body: {
        type: 'file',
        path: 'package.json',
        encoding: 'base64',
        size: 500,
        content: Buffer.from('x'.repeat(500)).toString('base64'),
      },
    })

    await expect(
      createGitHubClient(transport, { maxFileBytes: 100 }).getFile(
        'owner',
        'repo',
        'package.json',
        'main',
      ),
    ).rejects.toMatchObject({ code: 'file_too_large', statusCode: 413 })
  })

  it('refuses a contents response that is not a file', async () => {
    const transport = fixedTransport({
      status: 200,
      headers: {},
      body: { type: 'dir', path: 'src' },
    })

    await expect(
      createGitHubClient(transport).getFile('owner', 'repo', 'src', 'main'),
    ).rejects.toMatchObject({ code: 'file_unavailable' })
  })

  it('refuses a contents response without base64 content', async () => {
    const transport = fixedTransport({
      status: 200,
      headers: {},
      body: { type: 'file', path: 'package.json', size: 10 },
    })

    await expect(
      createGitHubClient(transport).getFile('owner', 'repo', 'package.json', 'main'),
    ).rejects.toMatchObject({ code: 'file_unavailable' })
  })
})
