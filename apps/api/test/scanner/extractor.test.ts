import { describe, expect, it } from 'vitest'
import { extractDocument, MAX_RESOURCES } from '../../src/scanner/website/extractor'
import type { FetchedPage } from '../../src/scanner/website/fetcher'

function page(overrides: Partial<FetchedPage> = {}): FetchedPage {
  return {
    requestedUrl: 'https://example.com/',
    finalUrl: 'https://example.com/',
    status: 200,
    headers: { 'content-type': 'text/html', server: 'nginx/1.25.3' },
    contentType: 'text/html',
    body: '<html><body>hello</body></html>',
    redirects: [],
    ...overrides,
  }
}

describe('extractDocument', () => {
  it('emits one observation per response header and the raw document', () => {
    const extracted = extractDocument(
      page({
        headers: { 'content-type': 'text/html', 'x-powered-by': 'Express', server: 'nginx' },
      }),
    )

    const headers = extracted.observations.filter((item) => item.type === 'HTTP_HEADER')
    expect(headers).toHaveLength(3)
    expect(headers).toContainEqual({
      type: 'HTTP_HEADER',
      name: 'x-powered-by',
      value: 'Express',
      source: 'headers.x-powered-by',
    })

    const html = extracted.observations.filter((item) => item.type === 'HTML_PATTERN')
    expect(html).toHaveLength(1)
    expect(html[0]).toMatchObject({ source: 'https://example.com/' })
  })

  it('never forwards cookies as evidence', () => {
    const extracted = extractDocument(
      page({
        headers: {
          'content-type': 'text/html',
          'set-cookie': 'session=super-secret; HttpOnly',
        },
      }),
    )

    const headerNames = extracted.observations
      .filter((item) => item.type === 'HTTP_HEADER')
      .map((item) => item.name)

    expect(headerNames).toEqual(['content-type'])
  })

  it('resolves relative script and stylesheet URLs against the document', () => {
    const extracted = extractDocument(
      page({
        body: `
          <html><head>
            <link rel="stylesheet" href="/assets/app.css?v=2">
            <link rel="preload stylesheet" href="https://cdn.example.com/vendor.css">
            <link rel="icon" href="/favicon.ico">
          </head><body>
            <script src="/_next/static/chunks/main.js"></script>
            <script src="https://cdn.example.com/lib.js#hash"></script>
          </body></html>`,
      }),
    )

    expect(extracted.stylesheets).toEqual([
      'https://example.com/assets/app.css?v=2',
      'https://cdn.example.com/vendor.css',
    ])
    expect(extracted.scripts).toEqual([
      'https://example.com/_next/static/chunks/main.js',
      'https://cdn.example.com/lib.js',
    ])

    const scripts = extracted.observations.filter((item) => item.type === 'SCRIPT_SOURCE')
    expect(scripts).toHaveLength(2)
  })

  it('honours a base href for relative resources', () => {
    const extracted = extractDocument(
      page({
        body: `<html><head><base href="https://static.example.net/app/">
          <script src="main.js"></script></head></html>`,
      }),
    )

    expect(extracted.scripts).toEqual(['https://static.example.net/app/main.js'])
  })

  it('ignores a base href that is not HTTP', () => {
    const extracted = extractDocument(
      page({
        body: `<html><head><base href="javascript:alert(1)">
          <script src="main.js"></script></head></html>`,
      }),
    )

    expect(extracted.scripts).toEqual(['https://example.com/main.js'])
  })

  it('deduplicates repeated resources and skips unfetchable schemes', () => {
    const extracted = extractDocument(
      page({
        body: `<html><body>
          <script src="/app.js"></script>
          <script src="/app.js"></script>
          <script src="data:text/javascript,alert(1)"></script>
          <script src="mailto:someone@example.com"></script>
        </body></html>`,
      }),
    )

    expect(extracted.scripts).toEqual(['https://example.com/app.js'])
  })

  it('caps the number of resources and says so', () => {
    const scripts = Array.from(
      { length: MAX_RESOURCES + 10 },
      (_value, index) => `<script src="/asset-${String(index)}.js"></script>`,
    ).join('')

    const extracted = extractDocument(page({ body: `<html><body>${scripts}</body></html>` }))

    expect(extracted.scripts).toHaveLength(MAX_RESOURCES)
    expect(extracted.warnings.join(' ')).toContain(`first ${MAX_RESOURCES}`)
  })

  it('survives malformed markup', () => {
    const extracted = extractDocument(
      page({ body: '<html><head><link rel=stylesheet href=/a.css><body><div>' }),
    )

    expect(extracted.stylesheets).toEqual(['https://example.com/a.css'])
  })
})
