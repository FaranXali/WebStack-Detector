import type {
  CreateScanResponse,
  ScanListResponse,
  ScanReport,
  ScanSummary,
} from '@stackscan/shared'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '../src/app/App'

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as unknown as Response
}

type Handler = (path: string, init: RequestInit | undefined) => Response | Promise<Response>

/** Fetch accepts a string, a URL or a Request; the tests always pass a path. */
function requestPath(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.toString()
  return input.url
}

/** Routes requests by path and method, and records the calls for assertions. */
function stubFetch(handler: Handler) {
  const mock = vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
    Promise.resolve(handler(requestPath(input), init)),
  )
  vi.stubGlobal('fetch', mock)
  return mock
}

function summary(overrides: Partial<ScanSummary> = {}): ScanSummary {
  return {
    id: 'scan-1',
    type: 'WEBSITE',
    status: 'COMPLETED',
    target: 'https://example.com/',
    createdAt: '2026-01-01T00:00:00.000Z',
    completedAt: '2026-01-01T00:00:03.000Z',
    detectionCount: 1,
    errorCode: null,
    ...overrides,
  }
}

function completedReport(overrides: Partial<ScanReport> = {}): ScanReport {
  return {
    id: 'scan-1',
    type: 'WEBSITE',
    status: 'COMPLETED',
    target: 'https://example.com/',
    createdAt: '2026-01-01T00:00:00.000Z',
    startedAt: '2026-01-01T00:00:01.000Z',
    completedAt: '2026-01-01T00:00:03.000Z',
    metadata: {
      kind: 'WEBSITE',
      requestedUrl: 'https://example.com/',
      finalUrl: 'https://example.com/',
      status: 200,
      contentType: 'text/html',
      redirects: [],
      scripts: ['https://example.com/app.js'],
      stylesheets: [],
      stylesheetsInspected: 0,
      warnings: [],
      durationMs: 1900,
    },
    error: null,
    detections: [
      {
        technology: {
          id: 'tech-1',
          slug: 'nextjs',
          name: 'Next.js',
          description: 'React framework',
          website: 'https://nextjs.org',
        },
        version: '14.2.3',
        confidence: { score: 80, level: 'HIGH' },
        evidence: [
          {
            type: 'HTTP_HEADER',
            source: 'headers.x-powered-by',
            description: 'x-powered-by reports Next.js',
            matchedValue: 'Next.js 14.2.3',
          },
        ],
      },
    ],
    ...overrides,
  }
}

const created: CreateScanResponse = {
  id: 'scan-1',
  type: 'WEBSITE',
  status: 'PENDING',
  target: 'https://example.com/',
  createdAt: '2026-01-01T00:00:00.000Z',
  statusUrl: '/api/v1/scans/scan-1',
}

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState({}, '', '/')
})

describe('Scan form', () => {
  it('creates a scan and opens its report', async () => {
    window.history.replaceState({}, '', '/')

    const mock = stubFetch((path, init) => {
      if (path === '/api/v1/scans?limit=5') {
        return jsonResponse({ scans: [], nextCursor: null } satisfies ScanListResponse)
      }
      if (path === '/api/v1/scans' && init?.method === 'POST') {
        return jsonResponse(created, 202)
      }
      if (path === '/api/v1/scans/scan-1') {
        return jsonResponse(completedReport())
      }
      return jsonResponse({ error: { code: 'not_found', message: 'missing' } }, 404)
    })

    render(<App />)

    expect(await screen.findByText(/no scans yet/i)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Website URL'), {
      target: { value: 'https://example.com' },
    })
    fireEvent.click(screen.getByRole('button', { name: /scan target/i }))

    expect(
      await screen.findByRole('heading', { level: 1, name: 'example.com' }),
    ).toBeInTheDocument()

    const post = mock.mock.calls.find(([, init]) => init?.method === 'POST')
    expect(post).toBeDefined()
    const body = post?.[1]?.body
    expect(typeof body).toBe('string')
    expect(JSON.parse(body as string)).toEqual({
      type: 'WEBSITE',
      target: 'https://example.com',
    })
    expect(await screen.findByText('Next.js')).toBeInTheDocument()
  })

  it('shows the API error instead of navigating on a rejected target', async () => {
    window.history.replaceState({}, '', '/')

    stubFetch((path, init) => {
      if (path === '/api/v1/scans?limit=5') {
        return jsonResponse({ scans: [], nextCursor: null } satisfies ScanListResponse)
      }
      if (path === '/api/v1/scans' && init?.method === 'POST') {
        return jsonResponse(
          { error: { code: 'invalid_url', message: 'Enter a valid website URL.' } },
          400,
        )
      }
      return jsonResponse({ error: { code: 'not_found', message: 'missing' } }, 404)
    })

    render(<App />)
    await screen.findByText(/no scans yet/i)

    fireEvent.change(screen.getByLabelText('Website URL'), {
      target: { value: 'not a url' },
    })
    fireEvent.click(screen.getByRole('button', { name: /scan target/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a valid website URL.')
    expect(
      screen.getByRole('heading', { level: 1, name: 'Identify the stack.' }),
    ).toBeInTheDocument()
  })

  it('starts a handoff from the extension exactly once', async () => {
    window.history.replaceState({}, '', '/?target=https%3A%2F%2Fexample.com%2Fpricing&autostart=1')

    let postCount = 0
    const mock = stubFetch((path, init) => {
      if (path === '/api/v1/scans?limit=5') {
        return jsonResponse({ scans: [], nextCursor: null } satisfies ScanListResponse)
      }
      if (path === '/api/v1/scans' && init?.method === 'POST') {
        postCount += 1
        return jsonResponse(created, 202)
      }
      if (path === '/api/v1/scans/scan-1') {
        return jsonResponse(completedReport({ target: 'https://example.com/pricing' }))
      }
      return jsonResponse({ error: { code: 'not_found', message: 'missing' } }, 404)
    })

    render(
      <StrictMode>
        <App />
      </StrictMode>,
    )

    expect(
      await screen.findByRole('heading', { level: 1, name: 'example.com/pricing' }),
    ).toBeInTheDocument()
    expect(postCount).toBe(1)

    const post = mock.mock.calls.find(([, init]) => init?.method === 'POST')
    const body = post?.[1]?.body
    expect(typeof body).toBe('string')
    expect(JSON.parse(body as string)).toEqual({
      type: 'WEBSITE',
      target: 'https://example.com/pricing',
    })
  })

  it('prefills a handed-off target without starting it unasked', async () => {
    window.history.replaceState({}, '', '/?target=https%3A%2F%2Fexample.com%2Fpricing')

    const mock = stubFetch((path) => {
      if (path === '/api/v1/scans?limit=5') {
        return jsonResponse({ scans: [], nextCursor: null } satisfies ScanListResponse)
      }
      return jsonResponse({ error: { code: 'not_found', message: 'missing' } }, 404)
    })

    render(<App />)

    expect(await screen.findByLabelText('Website URL')).toHaveValue('https://example.com/pricing')
    await waitFor(() => {
      expect(mock).toHaveBeenCalledWith('/api/v1/scans?limit=5', expect.anything())
    })
    expect(mock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
  })
})

describe('Scan report', () => {
  it('renders detections, confidence and expandable evidence', async () => {
    window.history.replaceState({}, '', '/scans/scan-1')
    stubFetch(() => jsonResponse(completedReport()))

    render(<App />)

    expect(
      await screen.findByRole('heading', { level: 1, name: 'example.com' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /download pdf/i })).toHaveAttribute(
      'href',
      '/api/v1/scans/scan-1/report.pdf',
    )
    expect(screen.getByText('Next.js')).toBeInTheDocument()
    expect(screen.getByText('v14.2.3')).toBeInTheDocument()
    expect(screen.getByText('HIGH')).toBeInTheDocument()
    expect(screen.getByText('80/100')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Confidence 80 out of 100' })).toBeInTheDocument()

    const summaryToggle = screen.getByText('Evidence · 1')
    const details = summaryToggle.closest('details')
    expect(details).not.toBeNull()
    expect(details?.open).toBe(false)

    fireEvent.click(summaryToggle)

    expect(details?.open).toBe(true)
    expect(screen.getByText('headers.x-powered-by')).toBeInTheDocument()
    expect(screen.getByText('Next.js 14.2.3')).toBeInTheDocument()
    expect(screen.getByText('1 technology identified.')).toBeInTheDocument()
    expect(screen.getByText('1.9 s in the scanner')).toBeInTheDocument()
  })

  it('shows coverage warnings rather than hiding them', async () => {
    window.history.replaceState({}, '', '/scans/scan-1')
    stubFetch(() =>
      jsonResponse(
        completedReport({
          status: 'COMPLETED',
          metadata: {
            ...completedReport().metadata!,
            kind: 'WEBSITE',
            warnings: ['A stylesheet timed out.'],
          } as ScanReport['metadata'],
        }),
      ),
    )

    render(<App />)

    expect(await screen.findByText('1 warning')).toBeInTheDocument()
    expect(screen.getByText('A stylesheet timed out.')).toBeInTheDocument()
  })

  it('describes a failure with its stored code instead of an empty report', async () => {
    window.history.replaceState({}, '', '/scans/scan-1')
    stubFetch(() =>
      jsonResponse(
        completedReport({
          status: 'FAILED',
          target: 'https://github.com/owner/repo',
          type: 'GITHUB',
          metadata: null,
          detections: [],
          error: {
            code: 'github_rate_limited',
            message: 'The GitHub API quota is exhausted. Try again later.',
          },
        }),
      ),
    )

    render(<App />)

    expect(await screen.findByRole('heading', { level: 1, name: 'owner/repo' })).toBeInTheDocument()
    expect(screen.getByText('Scan failed · github_rate_limited')).toBeInTheDocument()
    expect(screen.getByText(/quota is exhausted/i)).toBeInTheDocument()
    expect(screen.queryByText(/technologies/i)).not.toBeInTheDocument()
  })

  it('explains an unreadable scan without pretending it is pending', async () => {
    window.history.replaceState({}, '', '/scans/scan-1')
    stubFetch(() => jsonResponse({ error: { code: 'not_found', message: 'Scan not found.' } }, 404))

    render(<App />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Scan not found.')
    expect(screen.getByRole('heading', { level: 1, name: 'Scan unavailable' })).toBeInTheDocument()
  })

  it('shows repository coverage and the analyzed file list', async () => {
    window.history.replaceState({}, '', '/scans/scan-1')
    stubFetch(() =>
      jsonResponse(
        completedReport({
          type: 'GITHUB',
          target: 'https://github.com/vercel/nextjs-subscription-payments',
          detections: [],
          metadata: {
            kind: 'GITHUB',
            requestedUrl: 'https://github.com/vercel/nextjs-subscription-payments',
            repositoryUrl: 'https://github.com/vercel/nextjs-subscription-payments',
            owner: 'vercel',
            repo: 'nextjs-subscription-payments',
            defaultBranch: 'main',
            language: 'TypeScript',
            analyzedFiles: ['package.json', 'next.config.js'],
            skippedFiles: 35,
            treeTruncated: false,
            warnings: [],
            durationMs: 2900,
          },
        }),
      ),
    )

    render(<App />)

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'vercel/nextjs-subscription-payments',
      }),
    ).toBeInTheDocument()
    expect(screen.getByText('main')).toBeInTheDocument()
    expect(screen.getByText('TypeScript')).toBeInTheDocument()
    expect(screen.getByText(/no implemented rule matched/i)).toBeInTheDocument()
    expect(screen.getByText('2.9 s')).toBeInTheDocument()

    fireEvent.click(screen.getByText('Show analyzed files'))

    expect(screen.getByText('package.json')).toBeInTheDocument()
    expect(screen.getByText('next.config.js')).toBeInTheDocument()
  })

  it('shows live progress without inventing a percentage', async () => {
    window.history.replaceState({}, '', '/scans/scan-1')
    stubFetch(() =>
      jsonResponse(
        completedReport({
          status: 'PROCESSING',
          startedAt: '2026-01-01T00:00:01.000Z',
          completedAt: null,
          metadata: null,
          detections: [],
        }),
      ),
    )

    render(<App />)

    expect(await screen.findByText('Scanning')).toBeInTheDocument()
    expect(screen.getByText('The worker is inspecting the target.')).toBeInTheDocument()
    expect(screen.getByText(/refreshing every 2 seconds/i)).toBeInTheDocument()
    expect(screen.queryByText(/%/)).not.toBeInTheDocument()
  })
})

describe('Scan history', () => {
  it('renders guest scans and appends the next page', async () => {
    window.history.replaceState({}, '', '/history')

    const first = summary({ id: 'scan-1', target: 'https://first.example.com/' })
    const second = summary({
      id: 'scan-2',
      target: 'https://second.example.com/',
      status: 'FAILED',
      detectionCount: 0,
      errorCode: 'timeout',
    })

    const mock = stubFetch((path) => {
      if (path === '/api/v1/scans?limit=20') {
        return jsonResponse({ scans: [first], nextCursor: 'scan-1' } satisfies ScanListResponse)
      }
      if (path === '/api/v1/scans?limit=20&cursor=scan-1') {
        return jsonResponse({ scans: [second], nextCursor: null } satisfies ScanListResponse)
      }
      return jsonResponse({ error: { code: 'not_found', message: 'missing' } }, 404)
    })

    render(<App />)

    expect(await screen.findByText('first.example.com')).toBeInTheDocument()
    expect(screen.getByText('Completed')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))

    expect(await screen.findByText('second.example.com')).toBeInTheDocument()
    expect(screen.getByText('Failed')).toBeInTheDocument()
    await waitFor(() => {
      expect(mock).toHaveBeenCalledWith('/api/v1/scans?limit=20&cursor=scan-1', expect.anything())
    })
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument()
  })

  it('offers an empty state that links to the scan form', async () => {
    window.history.replaceState({}, '', '/history')
    stubFetch(() => jsonResponse({ scans: [], nextCursor: null } satisfies ScanListResponse))

    render(<App />)

    expect(await screen.findByText(/no scans in this browser yet/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /scan a target/i })).toHaveAttribute('href', '/')
  })
})
