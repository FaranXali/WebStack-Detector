import type { CreateScanResponse, ScanReport, WebsiteScanResult } from '@stackscan/shared'
import { PrismaPg } from '@prisma/adapter-pg'
import type { FastifyInstance } from 'fastify'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadConfig, type AppConfig } from '../../src/config/env'
import { GUEST_COOKIE_NAME } from '../../src/lib/guest'
import { PrismaClient } from '../../src/generated/prisma/client.ts'
import { buildServer } from '../../src/server'
import type { AuthService } from '../../src/services/auth'
import { createDatabaseService } from '../../src/services/database'
import type { DetectionService } from '../../src/services/detection'
import type { ScanQueueService } from '../../src/services/queue'
import type { RedisService } from '../../src/services/redis'
import { createScanProcessor } from '../../src/worker/processor'
import { resetDatabase, TEST_CONNECTION_STRING } from './reset.ts'

/**
 * End-to-end integration: a real HTTP request creates a row in PostgreSQL, the
 * queue receives its id, the processor completes it, and the report and PDF are
 * then readable by the same guest cookie.
 *
 * Only the network scanners and the queue transport are stubbed. Everything
 * between the route and the database is the production code path.
 */

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: TEST_CONNECTION_STRING }),
})
const database = createDatabaseService(TEST_CONNECTION_STRING)

const config: AppConfig = loadConfig({
  NODE_ENV: 'test',
  DATABASE_URL: TEST_CONNECTION_STRING,
  REDIS_URL: 'redis://localhost:6379',
  LOG_LEVEL: 'fatal',
  WEB_APP_URL: 'http://localhost:5173',
})

const redis: RedisService = {
  probe: () => Promise.resolve({ status: 'up', latencyMs: 1, detail: 'PING', error: null }),
  getJson: () => Promise.resolve(null),
  setJson: () => Promise.resolve(),
  del: () => Promise.resolve(),
  close: () => Promise.resolve(),
}

const auth: AuthService = {
  configured: false,
  authorizationUrl: () => null,
  signIn: () => Promise.reject(new Error('not configured in this test')),
  resolveUser: () => Promise.resolve(null),
  signOut: () => Promise.resolve(),
}

let server: FastifyInstance | undefined
let enqueued: string[] = []
let scanResult: WebsiteScanResult | null = null

const queue: ScanQueueService = {
  enqueue: (scanId) => {
    enqueued.push(scanId)
    return Promise.resolve()
  },
  scheduleRetention: () => Promise.resolve(),
  close: () => Promise.resolve(),
}

const detection: DetectionService = {
  scanWebsite: () => {
    if (scanResult === null) throw new Error('the test did not configure a scan result')
    return Promise.resolve(scanResult)
  },
  scanGitHub: () => Promise.reject(new Error('not used')),
  detect: () => Promise.resolve([]),
}

beforeEach(async () => {
  await resetDatabase(prisma)
  enqueued = []
  scanResult = null
  server = await buildServer({
    config,
    services: { database, redis, queue, detection, auth },
  })
})

afterEach(async () => {
  await server?.close()
  server = undefined
})

afterAll(async () => {
  await Promise.allSettled([database.close(), prisma.$disconnect()])
})

function guestCookie(response: { headers: Record<string, unknown> }): string {
  const value = response.headers['set-cookie']
  const header = Array.isArray(value) ? value.join(';') : typeof value === 'string' ? value : ''
  const match = new RegExp(`${GUEST_COOKIE_NAME}=([a-f0-9]{64})`).exec(header)
  if (match?.[1] === undefined) throw new Error('the response did not issue a guest cookie')
  return match[1]
}

async function seedDetection(): Promise<{ technologyId: string; fingerprintId: string }> {
  const technology = await prisma.technology.create({
    data: { slug: 'react', name: 'React' },
    select: { id: true },
  })
  const fingerprint = await prisma.fingerprint.create({
    data: {
      technologyId: technology.id,
      name: 'react-runtime-global',
      type: 'JS_GLOBAL',
      source: 'WEBSITE',
      configuration: { global: 'React' },
    },
    select: { id: true },
  })
  return { technologyId: technology.id, fingerprintId: fingerprint.id }
}

function result(technologyId: string, fingerprintId: string): WebsiteScanResult {
  return {
    target: {
      requestedUrl: 'https://example.com',
      finalUrl: 'https://example.com/',
      status: 200,
      contentType: 'text/html',
      redirects: [],
    },
    detections: [
      {
        technology: { id: technologyId, slug: 'react', name: 'React' },
        version: { value: '18.2.0', conflict: false, candidates: ['18.2.0'] },
        confidence: { score: 80, level: 'HIGH' },
        evidence: [
          {
            fingerprintId,
            fingerprintName: 'react-runtime-global',
            type: 'JS_GLOBAL',
            group: 'runtime',
            weight: 80,
            matchedValue: 'React',
            source: 'window',
            version: null,
          },
        ],
      },
    ],
    resources: { scripts: [], stylesheets: [], stylesheetsInspected: 0 },
    warnings: [],
    durationMs: 5,
  }
}

describe('scan report flow', () => {
  it('moves a scan from HTTP creation to a readable PDF', async () => {
    const app = server
    if (app === undefined) throw new Error('server was not started')
    const { technologyId, fingerprintId } = await seedDetection()
    scanResult = result(technologyId, fingerprintId)

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/scans',
      payload: { type: 'WEBSITE', target: 'https://example.com' },
    })

    expect(created.statusCode).toBe(202)
    const body = created.json<CreateScanResponse>()
    const guestId = guestCookie(created)
    expect(enqueued).toEqual([body.id])

    // The PDF is not available until the worker has produced a completed report.
    const earlyPdf = await app.inject({
      method: 'GET',
      url: `/api/v1/scans/${body.id}/report.pdf`,
      cookies: { [GUEST_COOKIE_NAME]: guestId },
    })
    expect(earlyPdf.statusCode).toBe(409)

    const processor = createScanProcessor({ database, detection })
    await processor.process(body.id, { attemptsMade: 0, maxAttempts: 3 })

    const reportResponse = await app.inject({
      method: 'GET',
      url: `/api/v1/scans/${body.id}`,
      cookies: { [GUEST_COOKIE_NAME]: guestId },
    })
    expect(reportResponse.statusCode).toBe(200)
    const report = reportResponse.json<ScanReport>()
    expect(report).toMatchObject({
      id: body.id,
      status: 'COMPLETED',
      target: 'https://example.com/',
    })
    expect(report.detections).toHaveLength(1)
    expect(report.detections[0]).toMatchObject({
      technology: { slug: 'react', name: 'React' },
      version: '18.2.0',
      confidence: { level: 'HIGH' },
    })

    const pdf = await app.inject({
      method: 'GET',
      url: `/api/v1/scans/${body.id}/report.pdf`,
      cookies: { [GUEST_COOKIE_NAME]: guestId },
    })
    expect(pdf.statusCode).toBe(200)
    expect(pdf.headers['content-type']).toContain('application/pdf')
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-')

    const history = await app.inject({
      method: 'GET',
      url: '/api/v1/scans?limit=20',
      cookies: { [GUEST_COOKIE_NAME]: guestId },
    })
    expect(history.statusCode).toBe(200)
    expect(history.json<{ scans: Array<{ id: string; detectionCount: number }> }>().scans).toEqual([
      expect.objectContaining({ id: body.id, detectionCount: 1 }),
    ])
  })

  it('keeps the completed report invisible to another guest cookie', async () => {
    const app = server
    if (app === undefined) throw new Error('server was not started')
    const { technologyId, fingerprintId } = await seedDetection()
    scanResult = result(technologyId, fingerprintId)

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/scans',
      payload: { type: 'WEBSITE', target: 'https://example.com' },
    })
    const body = created.json<CreateScanResponse>()

    const processor = createScanProcessor({ database, detection })
    await processor.process(body.id, { attemptsMade: 0, maxAttempts: 3 })

    const otherGuest = 'b'.repeat(64)
    const report = await app.inject({
      method: 'GET',
      url: `/api/v1/scans/${body.id}`,
      cookies: { [GUEST_COOKIE_NAME]: otherGuest },
    })
    const pdf = await app.inject({
      method: 'GET',
      url: `/api/v1/scans/${body.id}/report.pdf`,
      cookies: { [GUEST_COOKIE_NAME]: otherGuest },
    })

    expect(report.statusCode).toBe(404)
    expect(pdf.statusCode).toBe(404)
  })
})
