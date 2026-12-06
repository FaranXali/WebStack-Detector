import type { CreateScanResponse, ScanFailure, ScanReport, ScanSummary } from '@stackscan/shared'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadConfig, type AppConfig } from '../../src/config/env'
import { SESSION_COOKIE_NAME } from '../../src/lib/auth'
import { buildServer } from '../../src/server'
import type { AuthService } from '../../src/services/auth'
import type { DatabaseService } from '../../src/services/database'
import type { DetectionService } from '../../src/services/detection'
import type { ScanQueueService } from '../../src/services/queue'
import type { RedisService } from '../../src/services/redis'
import {
  createScanService,
  type CreateScanInput,
  type CreatedScan,
  type ScanService,
} from '../../src/services/scans'

const config: AppConfig = loadConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://stackscan:stackscan@localhost:5432/stackscan',
  REDIS_URL: 'redis://localhost:6379',
  LOG_LEVEL: 'fatal',
})

const guestId = 'b'.repeat(64)
const guestOwner = { kind: 'guest', guestId } as const
const userId = 'user-1'
const userOwner = { kind: 'user', userId } as const

function authService(overrides: Partial<AuthService> = {}): AuthService {
  return {
    configured: true,
    authorizationUrl: () => null,
    signIn: () => Promise.reject(new Error('not used')),
    resolveUser: () => Promise.resolve(null),
    signOut: () => Promise.resolve(),
    ...overrides,
  }
}

const database: DatabaseService = {
  probe: () => Promise.resolve({ status: 'up', latencyMs: 1, detail: 'SELECT 1', error: null }),
  loadFingerprintRules: () => Promise.resolve({ rules: [], invalid: [] }),
  createScan: () => Promise.resolve({ id: 'scan-1', createdAt: new Date(0) }),
  getScanForGuest: () => Promise.resolve(null),
  listScansForGuest: () => Promise.resolve({ scans: [], nextCursor: null }),
  claimScan: () => Promise.resolve(null),
  completeScan: () => Promise.resolve(),
  failScan: () => Promise.resolve(),
  deleteScansOlderThan: () => Promise.resolve(0),
  getScanForOwner: () => Promise.resolve(null),
  listScansForOwner: () => Promise.resolve({ scans: [], nextCursor: null }),
  upsertUserByGoogle: () => Promise.resolve(null),
  createSession: () => Promise.resolve(),
  findUserBySessionHash: () => Promise.resolve(null),
  deleteSession: () => Promise.resolve(),
  mergeGuestScans: () => Promise.resolve(0),
  deleteExpiredSessions: () => Promise.resolve(0),
  close: () => Promise.resolve(),
}

const redis: RedisService = {
  probe: () => Promise.resolve({ status: 'up', latencyMs: 1, detail: 'PING', error: null }),
  getJson: () => Promise.resolve(null),
  setJson: () => Promise.resolve(),
  del: () => Promise.resolve(),
  close: () => Promise.resolve(),
}

const detection: DetectionService = {
  scanWebsite: () => Promise.reject(new Error('not used')),
  scanGitHub: () => Promise.reject(new Error('not used')),
  detect: () => Promise.resolve([]),
}

const queue: ScanQueueService = {
  enqueue: () => Promise.resolve(),
  scheduleRetention: () => Promise.resolve(),
  close: () => Promise.resolve(),
}

function createdScan(input: CreateScanInput): CreatedScan {
  return {
    id: 'scan-1',
    type: input.type,
    status: 'PENDING',
    target: input.target,
    createdAt: new Date(0).toISOString(),
  }
}

function fakeScans(overrides: Partial<ScanService> = {}): ScanService {
  return {
    create: (input) => Promise.resolve(createdScan(input)),
    get: () => Promise.resolve(null),
    list: () => Promise.resolve({ scans: [], nextCursor: null }),
    ...overrides,
  }
}

function createMock() {
  return vi.fn((input: CreateScanInput) => Promise.resolve(createdScan(input)))
}

function report(overrides: Partial<ScanReport> = {}): ScanReport {
  return {
    id: 'scan-1',
    type: 'WEBSITE',
    status: 'PENDING',
    target: 'https://example.com/',
    createdAt: '2026-01-01T00:00:00.000Z',
    startedAt: null,
    completedAt: null,
    metadata: null,
    error: null,
    detections: [],
    ...overrides,
  }
}

function summary(overrides: Partial<ScanSummary> = {}): ScanSummary {
  return {
    id: 'scan-1',
    type: 'WEBSITE',
    status: 'COMPLETED',
    target: 'https://example.com/',
    createdAt: '2026-01-01T00:00:00.000Z',
    completedAt: '2026-01-01T00:00:01.000Z',
    detectionCount: 3,
    errorCode: null,
    ...overrides,
  }
}

let server: FastifyInstance | undefined

afterEach(async () => {
  await server?.close()
  server = undefined
})

async function start(
  services: { scans?: ScanService; auth?: AuthService } = {},
): Promise<FastifyInstance> {
  server = await buildServer({
    config,
    services: {
      database,
      redis,
      detection,
      queue,
      scans: services.scans ?? fakeScans(),
      auth: services.auth ?? authService(),
    },
  })
  return server
}

function setCookieHeader(response: { headers: Record<string, unknown> }): string {
  const value = response.headers['set-cookie']
  if (Array.isArray(value)) return value.join(';')
  return typeof value === 'string' ? value : ''
}

describe('POST /api/v1/scans', () => {
  it('creates a scan, returns 202 and issues a guest cookie', async () => {
    const create = createMock()
    const app = await start({ scans: fakeScans({ create }) })

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/scans',
      payload: { type: 'WEBSITE', target: 'https://example.com/page#section' },
    })

    expect(response.statusCode).toBe(202)
    expect(response.headers.location).toBe('/api/v1/scans/scan-1')

    const body = response.json<CreateScanResponse>()
    expect(body).toEqual({
      id: 'scan-1',
      type: 'WEBSITE',
      status: 'PENDING',
      target: 'https://example.com/page',
      createdAt: '1970-01-01T00:00:00.000Z',
      statusUrl: '/api/v1/scans/scan-1',
    })

    const cookie = setCookieHeader(response)
    expect(cookie).toContain('stackscan_guest=')
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('SameSite=Lax')

    const input = create.mock.calls[0]?.[0]
    const owner = input?.owner
    expect(owner?.kind).toBe('guest')
    expect(owner?.kind === 'guest' ? owner.guestId : '').toMatch(/^[a-f0-9]{64}$/)
  })

  it('reuses a valid guest cookie instead of issuing another', async () => {
    const create = createMock()
    const app = await start({ scans: fakeScans({ create }) })

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/scans',
      payload: { type: 'WEBSITE', target: 'https://example.com' },
      cookies: { stackscan_guest: guestId },
    })

    expect(response.statusCode).toBe(202)
    expect(response.headers['set-cookie']).toBeUndefined()
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ owner: guestOwner }))
  })

  it('canonicalises a GitHub repository URL', async () => {
    const create = createMock()
    const app = await start({ scans: fakeScans({ create }) })

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/scans',
      payload: { type: 'GITHUB', target: 'https://github.com/owner/repo.git' },
    })

    expect(response.statusCode).toBe(202)
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ target: 'https://github.com/owner/repo' }),
    )
  })

  it('rejects an invalid type without creating a scan', async () => {
    const create = createMock()
    const app = await start({ scans: fakeScans({ create }) })

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/scans',
      payload: { type: 'DATABASE', target: 'https://example.com' },
    })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ error: { code: 'invalid_request' } })
    expect(create).not.toHaveBeenCalled()
  })

  it('rejects unknown fields', async () => {
    const app = await start()

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/scans',
      payload: { type: 'WEBSITE', target: 'https://example.com', depth: 2 },
    })

    expect(response.statusCode).toBe(400)
  })

  it('rejects a malformed URL before creating a scan', async () => {
    const create = createMock()
    const app = await start({ scans: fakeScans({ create }) })

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/scans',
      payload: { type: 'WEBSITE', target: 'not a url' },
    })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ error: { code: 'invalid_url' } })
    expect(create).not.toHaveBeenCalled()
  })

  it('marks the scan failed and returns 503 when the queue is unavailable', async () => {
    const failScan = vi.fn((id: string, failure: ScanFailure) => {
      // The assertion below reads the recorded arguments.
      void id
      void failure
      return Promise.resolve()
    })
    const scans = createScanService({
      database: { ...database, failScan },
      queue: { enqueue: () => Promise.reject(new Error('redis down')) },
      cache: redis,
    })
    const app = await start({ scans })

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/scans',
      payload: { type: 'WEBSITE', target: 'https://example.com' },
    })

    expect(response.statusCode).toBe(503)
    expect(response.json()).toMatchObject({ error: { code: 'queue_unavailable' } })

    const failure = failScan.mock.calls[0]?.[1]
    expect(failure?.code).toBe('queue_unavailable')
    expect(failure?.message).toContain('Background processing')
  })
})

describe('GET /api/v1/scans/:id', () => {
  it('returns an in-progress report with a polling hint', async () => {
    const get = vi.fn(() => Promise.resolve(report()))
    const app = await start({ scans: fakeScans({ get }) })

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/scans/scan-1',
      cookies: { stackscan_guest: guestId },
    })

    expect(response.statusCode).toBe(200)
    expect(response.headers['retry-after']).toBe('2')
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json<ScanReport>()).toMatchObject({ id: 'scan-1', status: 'PENDING' })
    expect(get).toHaveBeenCalledWith('scan-1', guestOwner)
  })

  it('returns a completed report without a polling hint', async () => {
    const app = await start({
      scans: fakeScans({ get: () => Promise.resolve(report({ status: 'COMPLETED' })) }),
    })

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/scans/scan-1',
      cookies: { stackscan_guest: guestId },
    })

    expect(response.statusCode).toBe(200)
    expect(response.headers['retry-after']).toBeUndefined()
    expect(response.headers['cache-control']).toBe('no-store')
  })

  it('returns 404 when no guest cookie is present', async () => {
    const get = vi.fn(() => Promise.resolve(report()))
    const app = await start({ scans: fakeScans({ get }) })

    const response = await app.inject({ method: 'GET', url: '/api/v1/scans/scan-1' })

    expect(response.statusCode).toBe(404)
    expect(get).not.toHaveBeenCalled()
  })

  it('returns 404 for another guest, without revealing the scan exists', async () => {
    const app = await start({ scans: fakeScans({ get: () => Promise.resolve(null) }) })

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/scans/scan-1',
      cookies: { stackscan_guest: 'c'.repeat(64) },
    })

    expect(response.statusCode).toBe(404)
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } })
  })

  it('returns 404 for a malformed scan id', async () => {
    const get = vi.fn(() => Promise.resolve(report()))
    const app = await start({ scans: fakeScans({ get }) })

    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/scans/${'x'.repeat(65)}`,
      cookies: { stackscan_guest: guestId },
    })

    expect(response.statusCode).toBe(404)
    expect(get).not.toHaveBeenCalled()
  })

  it('prefers the session account over the guest cookie', async () => {
    const get = vi.fn(() => Promise.resolve(report()))
    const app = await start({
      scans: fakeScans({ get }),
      auth: authService({
        resolveUser: () => Promise.resolve({ id: userId, email: 'p@example.com', name: null }),
      }),
    })

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/scans/scan-1',
      cookies: { [SESSION_COOKIE_NAME]: 'session-token', stackscan_guest: guestId },
    })

    expect(response.statusCode).toBe(200)
    expect(get).toHaveBeenCalledWith('scan-1', userOwner)
  })

  it('falls back to the guest cookie when the session has expired', async () => {
    const get = vi.fn(() => Promise.resolve(report()))
    const app = await start({ scans: fakeScans({ get }) })

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/scans/scan-1',
      cookies: { [SESSION_COOKIE_NAME]: 'expired-token', stackscan_guest: guestId },
    })

    expect(response.statusCode).toBe(200)
    expect(get).toHaveBeenCalledWith('scan-1', guestOwner)
  })
})

describe('GET /api/v1/scans/:id/report.pdf', () => {
  it('returns a PDF for a completed report', async () => {
    const app = await start({
      scans: fakeScans({ get: () => Promise.resolve(report({ status: 'COMPLETED' })) }),
    })

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/scans/scan-1/report.pdf',
      cookies: { stackscan_guest: guestId },
    })

    expect(response.statusCode).toBe(200)
    expect(response.headers['content-type']).toBe('application/pdf')
    expect(response.headers['content-disposition']).toContain('stackscan-scan-1.pdf')
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.rawPayload.subarray(0, 5).toString()).toBe('%PDF-')
  })

  it('returns 409 for a pending scan', async () => {
    const app = await start({
      scans: fakeScans({ get: () => Promise.resolve(report({ status: 'PENDING' })) }),
    })

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/scans/scan-1/report.pdf',
      cookies: { stackscan_guest: guestId },
    })

    expect(response.statusCode).toBe(409)
    expect(response.json()).toMatchObject({ error: { code: 'report_not_ready' } })
  })

  it('returns 404 for another owner', async () => {
    const app = await start({ scans: fakeScans({ get: () => Promise.resolve(null) }) })

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/scans/scan-1/report.pdf',
      cookies: { stackscan_guest: 'c'.repeat(64) },
    })

    expect(response.statusCode).toBe(404)
  })

  it('returns 404 without any owner cookie', async () => {
    const get = vi.fn(() => Promise.resolve(report({ status: 'COMPLETED' })))
    const app = await start({ scans: fakeScans({ get }) })

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/scans/scan-1/report.pdf',
    })

    expect(response.statusCode).toBe(404)
    expect(get).not.toHaveBeenCalled()
  })
})

describe('GET /api/v1/scans', () => {
  it('returns an empty page when no guest cookie is present', async () => {
    const list = vi.fn(() => Promise.resolve({ scans: [summary()], nextCursor: null }))
    const app = await start({ scans: fakeScans({ list }) })

    const response = await app.inject({ method: 'GET', url: '/api/v1/scans' })

    expect(response.statusCode).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json()).toEqual({ scans: [], nextCursor: null })
    expect(response.headers['set-cookie']).toBeUndefined()
    expect(list).not.toHaveBeenCalled()
  })

  it('returns the guest history with the default page size', async () => {
    const list = vi.fn(() => Promise.resolve({ scans: [summary()], nextCursor: null }))
    const app = await start({ scans: fakeScans({ list }) })

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/scans',
      cookies: { stackscan_guest: guestId },
    })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ scans: [summary()], nextCursor: null })
    expect(list).toHaveBeenCalledWith(guestOwner, { limit: 20 })
  })

  it('passes a limit and cursor through to the service', async () => {
    const list = vi.fn(() => Promise.resolve({ scans: [summary()], nextCursor: 'scan-9' }))
    const app = await start({ scans: fakeScans({ list }) })

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/scans?limit=5&cursor=scan-4',
      cookies: { stackscan_guest: guestId },
    })

    expect(response.statusCode).toBe(200)
    expect(list).toHaveBeenCalledWith(guestOwner, { limit: 5, cursor: 'scan-4' })
    expect(response.json()).toMatchObject({ nextCursor: 'scan-9' })
  })

  it.each(['0', '51', 'two'])('rejects an out-of-range limit of %s', async (limit) => {
    const list = vi.fn(() => Promise.resolve({ scans: [], nextCursor: null }))
    const app = await start({ scans: fakeScans({ list }) })

    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/scans?limit=${limit}`,
      cookies: { stackscan_guest: guestId },
    })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ error: { code: 'invalid_request' } })
    expect(list).not.toHaveBeenCalled()
  })

  it('rejects unknown query parameters', async () => {
    const app = await start()

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/scans?offset=10',
      cookies: { stackscan_guest: guestId },
    })

    expect(response.statusCode).toBe(400)
  })
})
