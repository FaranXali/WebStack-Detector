import { API_PREFIX, type ApiErrorBody } from '@stackscan/shared'
import cookie from '@fastify/cookie'
import Fastify, { type FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { loadConfig, type AppConfig } from '../../src/config/env'
import { OAUTH_STATE_COOKIE_NAME, SESSION_COOKIE_NAME } from '../../src/lib/auth'
import { errorHandlerPlugin } from '../../src/plugins/error-handler'
import { authRoutes } from '../../src/routes/auth'
import { buildServer } from '../../src/server'
import type { AuthService, SignInResult } from '../../src/services/auth'
import type { DatabaseService } from '../../src/services/database'
import type { ScanQueueService } from '../../src/services/queue'
import type { RedisService } from '../../src/services/redis'

/**
 * HTTP hardening at the boundary.
 *
 * These tests assert behaviour a client can observe: security headers, the CORS
 * allowlist, rate limiting, body caps, the uniform error envelope and cookie
 * flags. They complement the per-module SSRF and authorization tests; they do
 * not replace them.
 */

const testConfig: AppConfig = loadConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://stackscan:stackscan@localhost:5432/stackscan',
  REDIS_URL: 'redis://localhost:6379',
  LOG_LEVEL: 'fatal',
  CORS_ORIGINS: 'http://localhost:5173,http://localhost:4173',
})

const database: DatabaseService = {
  probe: () => Promise.resolve({ status: 'up', latencyMs: 1, detail: 'SELECT 1', error: null }),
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

const redis: RedisService = {
  probe: () => Promise.resolve({ status: 'up', latencyMs: 1, detail: 'PING', error: null }),
  getJson: () => Promise.resolve(null),
  setJson: () => Promise.resolve(),
  del: () => Promise.resolve(),
  close: () => Promise.resolve(),
}

const queue: ScanQueueService = {
  enqueue: () => Promise.resolve(),
  scheduleRetention: () => Promise.resolve(),
  close: () => Promise.resolve(),
}

const signedIn: SignInResult = {
  user: { id: 'user-1', email: 'person@example.com', name: 'Person' },
  token: 'token-value',
  expiresAt: new Date(Date.now() + 86_400_000),
}

function authService(overrides: Partial<AuthService> = {}): AuthService {
  return {
    configured: true,
    authorizationUrl: (state) => `https://accounts.google.com/o/oauth2/v2/auth?state=${state}`,
    signIn: () => Promise.resolve(signedIn),
    resolveUser: () => Promise.resolve(signedIn.user),
    signOut: () => Promise.resolve(),
    ...overrides,
  }
}

let server: FastifyInstance | undefined

afterEach(async () => {
  await server?.close()
  server = undefined
})

async function start(config: AppConfig = testConfig): Promise<FastifyInstance> {
  server = await buildServer({
    config,
    services: { database, redis, queue },
  })
  return server
}

function setCookieHeader(response: { headers: Record<string, unknown> }): string {
  const value = response.headers['set-cookie']
  if (Array.isArray(value)) return value.join(';')
  return typeof value === 'string' ? value : ''
}

describe('HTTP hardening', () => {
  it('sets the baseline security headers on public routes', async () => {
    const app = await start()

    const response = await app.inject({ method: 'GET', url: '/health' })

    expect(response.statusCode).toBe(200)
    expect(response.headers['x-content-type-options']).toBe('nosniff')
    expect(response.headers['referrer-policy']).toBeDefined()
    expect(response.headers['content-security-policy']).toBeDefined()
    // The API is not meant to be framed by other origins.
    expect(response.headers['x-frame-options']).toBeDefined()
  })

  it('reflects only an allowed CORS origin and keeps credentials explicit', async () => {
    const app = await start()

    const response = await app.inject({
      method: 'OPTIONS',
      url: '/health',
      headers: {
        origin: 'http://localhost:5173',
        'access-control-request-method': 'GET',
      },
    })

    expect(response.statusCode).toBe(204)
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:5173')
    expect(response.headers['access-control-allow-credentials']).toBe('true')
  })

  it('does not grant CORS access to an unlisted origin', async () => {
    const app = await start()

    const response = await app.inject({
      method: 'OPTIONS',
      url: '/health',
      headers: {
        origin: 'https://attacker.example',
        'access-control-request-method': 'GET',
      },
    })

    expect(response.headers['access-control-allow-origin']).toBeUndefined()
  })

  it('returns the standard envelope when the global rate limit is exceeded', async () => {
    const strict = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://stackscan:stackscan@localhost:5432/stackscan',
      REDIS_URL: 'redis://localhost:6379',
      LOG_LEVEL: 'fatal',
      RATE_LIMIT_MAX: '1',
      RATE_LIMIT_WINDOW_MS: '60000',
    })
    const app = await start(strict)

    const first = await app.inject({ method: 'GET', url: '/health' })
    const second = await app.inject({ method: 'GET', url: '/health' })

    expect(first.statusCode).toBe(200)
    expect(second.statusCode).toBe(429)
    expect(second.json<ApiErrorBody>()).toMatchObject({ error: { code: 'rate_limited' } })
  })

  it('rejects a request body above the parser limit with payload_too_large', async () => {
    const app = await start()

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/scans',
      headers: { 'content-type': 'application/json' },
      // Fastify caps JSON bodies at 1 MiB by default.
      payload: JSON.stringify({
        type: 'WEBSITE',
        target: 'https://example.com',
        padding: 'x'.repeat(1_100_000),
      }),
    })

    expect(response.statusCode).toBe(413)
    expect(response.json<ApiErrorBody>()).toMatchObject({
      error: { code: 'payload_too_large' },
    })
  })

  it('returns the uniform envelope for an unknown route', async () => {
    const app = await start()

    const response = await app.inject({ method: 'GET', url: '/api/v1/does-not-exist' })

    expect(response.statusCode).toBe(404)
    const body = response.json<ApiErrorBody>()
    expect(body.error.code).toBe('not_found')
    expect(body.error.requestId).toBeTruthy()
  })
})

describe('authentication cookie flags', () => {
  const productionConfig: AppConfig = loadConfig({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://stackscan:stackscan@localhost:5432/stackscan',
    REDIS_URL: 'redis://localhost:6379',
    LOG_LEVEL: 'fatal',
    WEB_APP_URL: 'https://stackscan.example',
    GOOGLE_CLIENT_ID: 'client-id',
    GOOGLE_CLIENT_SECRET: 'client-secret',
    GOOGLE_REDIRECT_URI: 'https://api.stackscan.example/api/v1/auth/google/callback',
  })

  async function startAuth(auth: AuthService = authService()): Promise<FastifyInstance> {
    server = Fastify({ logger: false })
    server.decorate('config', productionConfig)
    server.decorate('auth', auth)
    await server.register(cookie)
    await server.register(errorHandlerPlugin)
    await server.register(authRoutes, { prefix: API_PREFIX })
    return server
  }

  it('marks the OAuth state cookie Secure in production', async () => {
    const app = await startAuth()

    const response = await app.inject({ method: 'GET', url: '/api/v1/auth/google' })

    const cookieHeader = setCookieHeader(response)
    expect(cookieHeader).toContain(`${OAUTH_STATE_COOKIE_NAME}=`)
    expect(cookieHeader).toContain('HttpOnly')
    expect(cookieHeader).toContain('SameSite=Lax')
    expect(cookieHeader).toContain('Secure')
    expect(cookieHeader).toContain(`Path=${API_PREFIX}/auth`)
  })

  it('marks the session cookie HttpOnly, SameSite=Lax and Secure in production', async () => {
    const app = await startAuth()

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/google/callback?code=code-1&state=state-1',
      cookies: { [OAUTH_STATE_COOKIE_NAME]: 'state-1' },
    })

    expect(response.statusCode).toBe(302)
    const cookieHeader = setCookieHeader(response)
    expect(cookieHeader).toContain(`${SESSION_COOKIE_NAME}=token-value`)
    expect(cookieHeader).toContain('HttpOnly')
    expect(cookieHeader).toContain('SameSite=Lax')
    expect(cookieHeader).toContain('Secure')
    expect(cookieHeader).toContain('Path=/')
    // 30 days, from the default session TTL.
    expect(cookieHeader).toContain('Max-Age=2592000')
  })
})
