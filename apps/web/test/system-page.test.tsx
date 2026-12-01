import type { SystemOverview } from '@stackscan/shared'
import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../src/app/App'

const overview: SystemOverview = {
  service: {
    name: 'stackscan-api',
    version: '0.1.0',
    environment: 'test',
    nodeVersion: 'v26.8.2',
    startedAt: '2026-11-16T08:30:00.000Z',
    uptimeSeconds: 95,
  },
  dependencies: {
    database: { status: 'up', latencyMs: 3, detail: 'SELECT 1', error: null },
    redis: { status: 'up', latencyMs: 1, detail: 'PING', error: null },
  },
}

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as unknown as Response
}

describe('System screen', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/system')
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(jsonResponse(overview))),
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    window.history.replaceState({}, '', '/')
  })

  it('renders the shell landmarks and the page heading', async () => {
    render(<App />)

    expect(screen.getByRole('link', { name: /skip to content/i })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: /workspace/i })).toBeInTheDocument()
    expect(screen.getByRole('main')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'System' })).toBeInTheDocument()

    // Wait for the first request so the test does not finish mid-update.
    expect(await screen.findByText('SELECT 1')).toBeInTheDocument()
  })

  it('shows measured dependency state from the API response', async () => {
    render(<App />)

    expect(await screen.findByText('2 / 2 dependencies up')).toBeInTheDocument()
    expect(screen.getByText('3 ms')).toBeInTheDocument()
    expect(screen.getByText('1 ms')).toBeInTheDocument()
    expect(screen.getByText('v0.1.0')).toBeInTheDocument()
    expect(screen.getByText('1m 35s')).toBeInTheDocument()
    expect(screen.getAllByText('up')).toHaveLength(3)
  })

  it('does not present failure time as probe latency', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          jsonResponse({
            ...overview,
            dependencies: {
              database: {
                status: 'down',
                latencyMs: 147,
                detail: 'SELECT 1',
                error: "Can't reach database server at localhost:5432/stackscan",
              },
              redis: overview.dependencies.redis,
            },
          }),
        ),
      ),
    )

    render(<App />)

    expect(await screen.findByText('down')).toBeInTheDocument()
    expect(screen.getByText('1 / 2 dependencies up')).toBeInTheDocument()
    // The 147 ms is time until the failure, not a round trip.
    expect(screen.queryByText('147 ms')).not.toBeInTheDocument()
    expect(screen.getByText('1 ms')).toBeInTheDocument()
  })

  it('explains an unreachable API instead of showing fabricated values', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    )

    render(<App />)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/api unreachable/i)
    expect(alert).toHaveTextContent('Failed to fetch')
    // Runtime values stay blank rather than pretending to be current.
    expect(screen.getAllByText('—').length).toBeGreaterThan(0)
    // Dependencies were never probed, so they must not claim to be up or down.
    expect(screen.getAllByText('unknown')).toHaveLength(2)
    expect(screen.getAllByText('not probed — the API did not answer')).toHaveLength(2)
  })

  it('distinguishes a gateway failure from an API error response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: false,
          status: 502,
          // Vite's proxy returns an HTML/empty body, not our JSON envelope.
          json: () => Promise.reject(new SyntaxError('Unexpected token <')),
        } as unknown as Response),
      ),
    )

    render(<App />)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/the api is not responding \(gateway returned http 502\)/i)
  })
})
