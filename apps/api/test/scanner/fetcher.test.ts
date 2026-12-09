import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import {
  fetchResource,
  HTML_CONTENT_TYPES,
  type HttpSend,
  type RawResponse,
} from '../../src/scanner/website/fetcher'

const PUBLIC_IPV4 = '93.184.216.34'

const publicResolver = () => Promise.resolve([{ address: PUBLIC_IPV4, family: 4 as const }])

const baseOptions = {
  policy: { resolver: publicResolver },
  accept: 'text/html',
  maxBytes: 1_000,
  contentTypes: HTML_CONTENT_TYPES,
  limits: { requestTimeoutMs: 1_000, totalTimeoutMs: 2_000 },
}

function response(overrides: Partial<RawResponse> = {}): RawResponse {
  return {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
    body: '<html>ok</html>',
    ...overrides,
  }
}

let server: Server | undefined

afterEach(async () => {
  if (server === undefined) return
  await new Promise<void>((resolve, reject) => {
    server?.close((error) => (error ? reject(error) : resolve()))
  })
  server = undefined
})

describe('fetchResource', () => {
  it('returns the document, headers and normalized URL', async () => {
    const send: HttpSend = () =>
      Promise.resolve(response({ headers: { 'content-type': 'text/html' } }))

    const page = await fetchResource('https://example.com', { ...baseOptions, send })

    expect(page).toMatchObject({
      requestedUrl: 'https://example.com',
      finalUrl: 'https://example.com/',
      status: 200,
      contentType: 'text/html',
      body: '<html>ok</html>',
      redirects: [],
    })
  })

  it('follows a relative redirect and re-validates the new target', async () => {
    const seen: string[] = []
    const send: HttpSend = (target) => {
      seen.push(target.url.toString())
      return Promise.resolve(
        target.url.pathname === '/'
          ? response({ status: 302, headers: { location: '/next' } })
          : response(),
      )
    }

    const page = await fetchResource('https://example.com/', { ...baseOptions, send })

    expect(seen).toEqual(['https://example.com/', 'https://example.com/next'])
    expect(page.finalUrl).toBe('https://example.com/next')
    expect(page.redirects).toEqual(['https://example.com/next'])
  })

  it('blocks a redirect to a private address', async () => {
    const send: HttpSend = () =>
      Promise.resolve(response({ status: 302, headers: { location: 'http://127.0.0.1/admin' } }))

    await expect(
      fetchResource('https://example.com/', { ...baseOptions, send }),
    ).rejects.toMatchObject({ code: 'blocked_target' })
  })

  it('refuses an HTTPS to HTTP downgrade redirect', async () => {
    const send: HttpSend = () =>
      Promise.resolve(response({ status: 302, headers: { location: 'http://example.com/' } }))

    await expect(
      fetchResource('https://example.com/', { ...baseOptions, send }),
    ).rejects.toMatchObject({ code: 'blocked_target' })
  })

  it('permits a downgrade only when explicitly allowed', async () => {
    const send: HttpSend = (target) =>
      Promise.resolve(
        target.url.protocol === 'https:'
          ? response({ status: 302, headers: { location: 'http://example.com/' } })
          : response(),
      )

    const page = await fetchResource('https://example.com/', {
      ...baseOptions,
      send,
      allowProtocolDowngrade: true,
    })

    expect(page.finalUrl).toBe('http://example.com/')
  })

  it('stops after the redirect limit', async () => {
    let calls = 0
    const send: HttpSend = () => {
      calls += 1
      return Promise.resolve(
        response({ status: 302, headers: { location: `/hop-${String(calls)}` } }),
      )
    }

    await expect(
      fetchResource('https://example.com/', {
        ...baseOptions,
        send,
        limits: { ...baseOptions.limits, maxRedirects: 2 },
      }),
    ).rejects.toMatchObject({ code: 'too_many_redirects' })

    expect(calls).toBe(3)
  })

  it('rejects a redirect without a location', async () => {
    const send: HttpSend = () => Promise.resolve(response({ status: 301 }))

    await expect(
      fetchResource('https://example.com/', { ...baseOptions, send }),
    ).rejects.toMatchObject({ code: 'fetch_failed' })
  })

  it('rejects a client-error response with the target status', async () => {
    const send: HttpSend = () => Promise.resolve(response({ status: 404 }))

    await expect(
      fetchResource('https://example.com/', { ...baseOptions, send }),
    ).rejects.toMatchObject({ code: 'http_error', statusCode: 404 })
  })

  it('rejects a server-error response as a retryable gateway error', async () => {
    const send: HttpSend = () => Promise.resolve(response({ status: 503 }))

    await expect(
      fetchResource('https://example.com/', { ...baseOptions, send }),
    ).rejects.toMatchObject({ code: 'http_error', statusCode: 502 })
  })

  it('rejects content types it cannot detect from', async () => {
    const send: HttpSend = () =>
      Promise.resolve(response({ headers: { 'content-type': 'application/json' } }))

    await expect(
      fetchResource('https://example.com/', { ...baseOptions, send }),
    ).rejects.toMatchObject({ code: 'unsupported_content_type', statusCode: 415 })
  })

  it('accepts a missing content type and reports it as null', async () => {
    const send: HttpSend = () => Promise.resolve(response({ headers: {} }))
    const page = await fetchResource('https://example.com/', { ...baseOptions, send })
    expect(page.contentType).toBeNull()
  })

  it('rejects a body larger than the byte cap', async () => {
    const send: HttpSend = () => Promise.resolve(response({ body: 'x'.repeat(2_000) }))

    await expect(
      fetchResource('https://example.com/', { ...baseOptions, send, maxBytes: 1_000 }),
    ).rejects.toMatchObject({ code: 'response_too_large', statusCode: 413 })
  })

  it('reports a timeout when the transport aborts', async () => {
    const send: HttpSend = (_target, options) =>
      new Promise((_resolve, reject) => {
        options.signal?.addEventListener(
          'abort',
          () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
          { once: true },
        )
      })

    await expect(
      fetchResource('https://example.com/', {
        ...baseOptions,
        send,
        limits: { requestTimeoutMs: 20, totalTimeoutMs: 500 },
      }),
    ).rejects.toMatchObject({ code: 'timeout', statusCode: 504 })
  })

  it('fails fast when the total budget is already exhausted', async () => {
    const send: HttpSend = () => Promise.resolve(response())

    await expect(
      fetchResource('https://example.com/', {
        ...baseOptions,
        send,
        limits: { requestTimeoutMs: 1_000, totalTimeoutMs: 0 },
      }),
    ).rejects.toMatchObject({ code: 'timeout' })
  })

  it('wraps unexpected transport failures as a gateway error', async () => {
    const send: HttpSend = () => Promise.reject(new Error('socket hang up'))

    await expect(
      fetchResource('https://example.com/', { ...baseOptions, send }),
    ).rejects.toMatchObject({
      code: 'fetch_failed',
      statusCode: 502,
    })
  })

  describe('production transport', () => {
    async function listen(): Promise<{ url: string; port: number }> {
      server = createServer((_request, reply) => {
        reply.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        reply.end('<html><body>fixture</body></html>')
      })

      await new Promise<void>((resolve) => {
        server?.listen(0, '127.0.0.1', resolve)
      })

      const port = (server.address() as AddressInfo).port
      return { url: `http://127.0.0.1:${String(port)}/`, port }
    }

    it('fetches through undici with a pinned validated address', async () => {
      const { url, port } = await listen()

      const page = await fetchResource(url, {
        ...baseOptions,
        policy: { allowPrivateAddresses: true, allowedPorts: [port] },
      })

      expect(page.status).toBe(200)
      expect(page.body).toContain('fixture')
      expect(page.contentType).toBe('text/html')
    })

    it('still blocks private addresses without the test escape hatch', async () => {
      const { url, port } = await listen()

      await expect(
        fetchResource(url, { ...baseOptions, policy: { allowedPorts: [port] } }),
      ).rejects.toMatchObject({ code: 'blocked_target' })
    })
  })
})
