import { describe, expect, it } from 'vitest'
import { createDetectionEngine } from '../../src/fingerprint/engine'
import { scanWebsite } from '../../src/scanner/website/scan'
import type { HttpSend, RawResponse } from '../../src/scanner/website/fetcher'
import { catalogueRules } from '../fingerprint/test-catalogue'

const engine = createDetectionEngine(catalogueRules())

const PUBLIC_IPV4 = '93.184.216.34'

/** Maps every host except `blocked.example` to a public address. */
function resolver(hostname: string) {
  if (hostname === 'blocked.example') {
    return Promise.resolve([{ address: '127.0.0.1', family: 4 as const }])
  }

  return Promise.resolve([{ address: PUBLIC_IPV4, family: 4 as const }])
}

const policy = { resolver }

const NEXT_PAGE = `<!doctype html>
<html><head>
  <script src="/_next/static/chunks/main.js"></script>
  <link rel="stylesheet" href="/_next/static/css/app.css">
</head><body>
  <div id="__NEXT_DATA__"></div>
  <h1>Hello</h1>
</body></html>`

const TAILWIND_CSS = ':root{--tw-ring-color:rgba(0,0,0,.1)}.flex{display:flex}'

function sendFor(routes: Record<string, RawResponse | (() => RawResponse)>): HttpSend {
  return (target) => {
    const key = `${target.url.pathname}${target.url.search}`
    const route = routes[key]

    if (route === undefined) {
      return Promise.resolve({
        status: 404,
        headers: { 'content-type': 'text/plain' },
        body: 'not found',
      })
    }

    return Promise.resolve(typeof route === 'function' ? route() : route)
  }
}

const html = (body: string, headers: Record<string, string> = {}): RawResponse => ({
  status: 200,
  headers: { 'content-type': 'text/html', ...headers },
  body,
})

const css = (body: string): RawResponse => ({
  status: 200,
  headers: { 'content-type': 'text/css' },
  body,
})

describe('scanWebsite', () => {
  it('detects Next.js and Tailwind from one page', async () => {
    const send = sendFor({
      '/': html(NEXT_PAGE, { 'x-nextjs-cache': 'HIT' }),
      '/_next/static/css/app.css': css(TAILWIND_CSS),
    })

    const result = await scanWebsite('https://fixture.test/', engine, { policy, send })

    const slugs = result.detections.map((detection) => detection.technology.slug)
    expect(slugs).toContain('nextjs')
    expect(slugs).toContain('tailwind-css')

    const next = result.detections.find((detection) => detection.technology.slug === 'nextjs')
    expect(next?.confidence.level).toBe('HIGH')
    expect(next?.evidence.map((item) => item.type)).toEqual(
      expect.arrayContaining(['HTTP_HEADER', 'HTML_PATTERN', 'SCRIPT_SOURCE']),
    )

    const tailwind = result.detections.find(
      (detection) => detection.technology.slug === 'tailwind-css',
    )
    expect(tailwind?.evidence[0]?.source).toBe('https://fixture.test/_next/static/css/app.css')

    expect(result.resources).toEqual({
      scripts: ['https://fixture.test/_next/static/chunks/main.js'],
      stylesheets: ['https://fixture.test/_next/static/css/app.css'],
      stylesheetsInspected: 1,
    })
    expect(result.target).toMatchObject({
      requestedUrl: 'https://fixture.test/',
      finalUrl: 'https://fixture.test/',
      status: 200,
      contentType: 'text/html',
      redirects: [],
    })
    expect(result.warnings).toEqual([])
    expect(result.durationMs).toBeGreaterThanOrEqual(0)
  })

  it('does not infer a framework from a plain page', async () => {
    const send = sendFor({ '/': html('<html><body><h1>Hello</h1></body></html>') })

    const result = await scanWebsite('https://fixture.test/', engine, { policy, send })

    expect(result.detections).toEqual([])
    expect(result.warnings).toEqual([])
  })

  it('reports a referenced asset even when its body cannot be fetched', async () => {
    const send = sendFor({
      '/': html(
        '<html><head><link rel="stylesheet" href="/css/bootstrap.min.css"></head><body></body></html>',
      ),
      '/css/bootstrap.min.css': () => ({
        status: 500,
        headers: { 'content-type': 'text/html' },
        body: 'boom',
      }),
    })

    const result = await scanWebsite('https://fixture.test/', engine, { policy, send })

    expect(result.detections.map((detection) => detection.technology.slug)).toContain('bootstrap')
    expect(result.resources.stylesheetsInspected).toBe(0)
    expect(result.warnings).toHaveLength(1)
    expect(result.warnings[0]).toContain('bootstrap.min.css')
  })

  it('stops at the stylesheet cap and reports the truncation', async () => {
    const links = [1, 2, 3]
      .map((index) => `<link rel="stylesheet" href="/style-${String(index)}.css">`)
      .join('')

    const send = sendFor({
      '/': html(`<html><head>${links}</head><body></body></html>`),
      '/style-1.css': css('body{}'),
      '/style-2.css': css('body{}'),
    })

    const result = await scanWebsite('https://fixture.test/', engine, {
      policy,
      send,
      limits: { maxStylesheets: 2 },
    })

    expect(result.resources.stylesheets).toHaveLength(3)
    expect(result.resources.stylesheetsInspected).toBe(2)
    expect(result.warnings.join(' ')).toContain('Only the first 2 stylesheets')
  })

  it('blocks a stylesheet on a private host without failing the scan', async () => {
    const send = sendFor({
      '/': html(
        '<html><head><link rel="stylesheet" href="https://blocked.example/app.css"></head><body></body></html>',
      ),
    })

    const result = await scanWebsite('https://fixture.test/', engine, { policy, send })

    expect(result.resources.stylesheetsInspected).toBe(0)
    expect(result.warnings).toHaveLength(1)
    expect(result.warnings[0]).toContain('blocked.example')
  })

  it('follows the document redirect and reports the final URL', async () => {
    const send: HttpSend = (target) =>
      Promise.resolve(
        target.url.pathname === '/start'
          ? { status: 301, headers: { location: '/landing' }, body: '' }
          : html('<html><body>landing</body></html>'),
      )

    const result = await scanWebsite('https://fixture.test/start', engine, { policy, send })

    expect(result.target.finalUrl).toBe('https://fixture.test/landing')
    expect(result.target.redirects).toEqual(['https://fixture.test/landing'])
  })
})
