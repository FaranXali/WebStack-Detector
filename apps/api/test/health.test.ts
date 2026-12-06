import type {
  ApiErrorBody,
  LivenessResponse,
  ProbeResult,
  ReadinessResponse,
  SystemOverview,
} from '@stackscan/shared'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { loadConfig, type AppConfig } from '../src/config/env'
import { buildServer } from '../src/server'
import type { DatabaseService } from '../src/services/database'
import type { RedisService } from '../src/services/redis'

const config: AppConfig = loadConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://stackscan:stackscan@localhost:5432/stackscan',
  REDIS_URL: 'redis://localhost:6379',
  LOG_LEVEL: 'fatal',
})

const ok = (detail: string): ProbeResult => ({
  status: 'up',
  latencyMs: 2,
  detail,
  error: null,
})

const failed = (detail: string, error: string): ProbeResult => ({
  status: 'down',
  latencyMs: 0,
  detail,
  error,
})

function database(result: ProbeResult): DatabaseService {
  return {
    probe: () => Promise.resolve(result),
    loadFingerprintRules: () => Promise.resolve({ rules: [], invalid: [] }),
    createScan: () => Promise.resolve({ id: 'scan-test', createdAt: new Date(0) }),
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
}

function redis(result: ProbeResult): RedisService {
  return {
    probe: () => Promise.resolve(result),
    getJson: () => Promise.resolve(null),
    setJson: () => Promise.resolve(),
    del: () => Promise.resolve(),
    close: () => Promise.resolve(),
  }
}

let server: FastifyInstance | undefined

afterEach(async () => {
  await server?.close()
  server = undefined
})

async function start(dependencies: {
  database: ProbeResult
  redis: ProbeResult
}): Promise<FastifyInstance> {
  server = await buildServer({
    config,
    services: {
      database: database(dependencies.database),
      redis: redis(dependencies.redis),
    },
  })
  return server
}

describe('GET /health', () => {
  it('reports liveness without touching dependencies', async () => {
    // Both dependencies are down: liveness must still be 200, otherwise a
    // database outage would cause a healthy process to be restarted.
    const app = await start({
      database: failed('SELECT 1', 'connection refused'),
      redis: failed('PING', 'connection refused'),
    })

    const response = await app.inject({ method: 'GET', url: '/health' })

    expect(response.statusCode).toBe(200)
    const body = response.json<LivenessResponse>()
    expect(body).toMatchObject({ status: 'ok', service: 'stackscan-api', version: '0.1.0' })
    expect(typeof body.uptimeSeconds).toBe('number')
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false)
  })
})

describe('GET /health/ready', () => {
  it('returns 200 with both dependencies up', async () => {
    const app = await start({ database: ok('SELECT 1'), redis: ok('PING') })

    const response = await app.inject({ method: 'GET', url: '/health/ready' })

    expect(response.statusCode).toBe(200)
    expect(response.json<ReadinessResponse>()).toMatchObject({
      status: 'ok',
      dependencies: {
        database: { status: 'up', detail: 'SELECT 1' },
        redis: { status: 'up', detail: 'PING' },
      },
    })
  })

  it('returns 503 and names the failing dependency', async () => {
    const app = await start({
      database: ok('SELECT 1'),
      redis: failed('PING', 'connect ECONNREFUSED 127.0.0.1:6379'),
    })

    const response = await app.inject({ method: 'GET', url: '/health/ready' })

    expect(response.statusCode).toBe(503)
    const body = response.json<ReadinessResponse>()
    expect(body.status).toBe('degraded')
    expect(body.dependencies.database.status).toBe('up')
    expect(body.dependencies.redis).toMatchObject({
      status: 'down',
      error: 'connect ECONNREFUSED 127.0.0.1:6379',
    })
  })
})

describe('GET /api/v1/system', () => {
  it('returns measured runtime facts and live dependency state', async () => {
    const app = await start({ database: ok('SELECT 1'), redis: ok('PING') })

    const response = await app.inject({ method: 'GET', url: '/api/v1/system' })

    expect(response.statusCode).toBe(200)
    const body = response.json<SystemOverview>()
    expect(body.service).toMatchObject({
      name: 'stackscan-api',
      version: '0.1.0',
      environment: 'test',
      nodeVersion: process.version,
    })
    expect(body.dependencies.redis.status).toBe('up')
  })
})

describe('error envelope', () => {
  it('returns the shared error shape for unknown routes', async () => {
    const app = await start({ database: ok('SELECT 1'), redis: ok('PING') })

    const response = await app.inject({ method: 'GET', url: '/api/v1/does-not-exist' })

    expect(response.statusCode).toBe(404)
    const body = response.json<ApiErrorBody>()
    expect(body.error.code).toBe('not_found')
    expect(typeof body.error.requestId).toBe('string')
  })

  it('applies security headers to responses', async () => {
    const app = await start({ database: ok('SELECT 1'), redis: ok('PING') })

    const response = await app.inject({ method: 'GET', url: '/health' })

    expect(response.headers['x-content-type-options']).toBe('nosniff')
    expect(response.headers['x-frame-options']).toBeDefined()
  })
})
