import { API_PREFIX, type ApiErrorBody, type SessionResponse } from '@stackscan/shared'
import cookie from '@fastify/cookie'
import Fastify, { type FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadConfig, type AppConfig } from '../../src/config/env'
import { OAUTH_STATE_COOKIE_NAME, SESSION_COOKIE_NAME } from '../../src/lib/auth'
import { errorHandlerPlugin } from '../../src/plugins/error-handler'
import { authRoutes } from '../../src/routes/auth'
import type { AuthService, SignInResult } from '../../src/services/auth'

const config: AppConfig = loadConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://stackscan:stackscan@localhost:5432/stackscan',
  REDIS_URL: 'redis://localhost:6379',
  LOG_LEVEL: 'fatal',
  WEB_APP_URL: 'http://localhost:5173',
})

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

function unconfigured(): AuthService {
  return authService({ configured: false, authorizationUrl: () => null })
}

let server: FastifyInstance | undefined

afterEach(async () => {
  await server?.close()
  server = undefined
})

async function start(auth: AuthService): Promise<FastifyInstance> {
  server = Fastify({ logger: false })
  server.decorate('config', config)
  server.decorate('auth', auth)
  await server.register(cookie)
  await server.register(errorHandlerPlugin)
  await server.register(authRoutes, { prefix: API_PREFIX })
  return server
}

function setCookieHeader(response: { headers: Record<string, unknown> }): string {
  const value = response.headers['set-cookie']
  if (Array.isArray(value)) return value.join(';')
  return typeof value === 'string' ? value : ''
}

describe('GET /api/v1/auth/google', () => {
  it('returns 503 when OAuth is not configured', async () => {
    const app = await start(unconfigured())

    const response = await app.inject({ method: 'GET', url: '/api/v1/auth/google' })

    expect(response.statusCode).toBe(503)
    expect(response.json<ApiErrorBody>()).toMatchObject({ error: { code: 'auth_unavailable' } })
  })

  it('redirects to Google and stores the state in a scoped cookie', async () => {
    const app = await start(authService())

    const response = await app.inject({ method: 'GET', url: '/api/v1/auth/google' })

    expect(response.statusCode).toBe(302)
    expect(response.headers.location).toContain('https://accounts.google.com/')

    const cookieHeader = setCookieHeader(response)
    expect(cookieHeader).toContain(`${OAUTH_STATE_COOKIE_NAME}=`)
    expect(cookieHeader).toContain('HttpOnly')
    expect(cookieHeader).toContain('SameSite=Lax')
    expect(cookieHeader).toContain(`Path=${API_PREFIX}/auth`)

    const state = cookieHeader.split(';')[0]?.split('=')[1]
    expect(response.headers.location).toContain(`state=${state}`)
  })
})

describe('GET /api/v1/auth/google/callback', () => {
  it('rejects a callback without the state cookie', async () => {
    const signIn = vi.fn()
    const app = await start(authService({ signIn }))

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/google/callback?code=code-1&state=state-1',
    })

    expect(response.statusCode).toBe(400)
    expect(response.json<ApiErrorBody>()).toMatchObject({ error: { code: 'invalid_oauth_state' } })
    expect(signIn).not.toHaveBeenCalled()
  })

  it('rejects a mismatched state before exchanging the code', async () => {
    const signIn = vi.fn()
    const app = await start(authService({ signIn }))

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/google/callback?code=code-1&state=attacker-state',
      cookies: { [OAUTH_STATE_COOKIE_NAME]: 'expected-state' },
    })

    expect(response.statusCode).toBe(400)
    expect(signIn).not.toHaveBeenCalled()
  })

  it('redirects with a denied marker when Google reports cancellation', async () => {
    const signIn = vi.fn()
    const app = await start(authService({ signIn }))

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/google/callback?error=access_denied&state=state-1',
      cookies: { [OAUTH_STATE_COOKIE_NAME]: 'state-1' },
    })

    expect(response.statusCode).toBe(302)
    expect(response.headers.location).toBe('http://localhost:5173/account?auth=denied')
    expect(signIn).not.toHaveBeenCalled()
  })

  it('signs in, sets the session cookie and redirects to the account page', async () => {
    const signIn = vi.fn(() => Promise.resolve(signedIn))
    const app = await start(authService({ signIn }))

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/google/callback?code=code-1&state=state-1',
      cookies: {
        [OAUTH_STATE_COOKIE_NAME]: 'state-1',
        stackscan_guest: 'b'.repeat(64),
      },
    })

    expect(response.statusCode).toBe(302)
    expect(response.headers.location).toBe('http://localhost:5173/account?auth=ok')
    expect(signIn).toHaveBeenCalledWith('code-1', 'b'.repeat(64))

    const cookies = setCookieHeader(response)
    expect(cookies).toContain(`${SESSION_COOKIE_NAME}=token-value`)
    expect(cookies).toContain('HttpOnly')
    expect(cookies).toContain('SameSite=Lax')
  })

  it('redirects with an error marker instead of leaking the failure', async () => {
    const app = await start(
      authService({ signIn: () => Promise.reject(new Error('token endpoint down')) }),
    )

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/google/callback?code=code-1&state=state-1',
      cookies: { [OAUTH_STATE_COOKIE_NAME]: 'state-1' },
    })

    expect(response.statusCode).toBe(302)
    expect(response.headers.location).toBe('http://localhost:5173/account?auth=error')
  })
})

describe('GET /api/v1/auth/me', () => {
  it('returns an anonymous session without a cookie', async () => {
    const app = await start(authService())

    const response = await app.inject({ method: 'GET', url: '/api/v1/auth/me' })

    expect(response.statusCode).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.json<SessionResponse>()).toEqual({ user: null, configured: true })
  })

  it('returns the signed-in user', async () => {
    const app = await start(authService())

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      cookies: { [SESSION_COOKIE_NAME]: 'token-value' },
    })

    expect(response.json<SessionResponse>()).toEqual({
      user: signedIn.user,
      configured: true,
    })
  })

  it('clears a cookie whose session has expired', async () => {
    const app = await start(authService({ resolveUser: () => Promise.resolve(null) }))

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      cookies: { [SESSION_COOKIE_NAME]: 'expired-token' },
    })

    expect(response.json<SessionResponse>()).toEqual({ user: null, configured: true })
    expect(setCookieHeader(response)).toContain(`${SESSION_COOKIE_NAME}=;`)
  })
})

describe('POST /api/v1/auth/logout', () => {
  it('deletes the session and clears the cookie', async () => {
    const signOut = vi.fn(() => Promise.resolve())
    const app = await start(authService({ signOut }))

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      cookies: { [SESSION_COOKIE_NAME]: 'token-value' },
    })

    expect(response.statusCode).toBe(204)
    expect(signOut).toHaveBeenCalledWith('token-value')
    expect(setCookieHeader(response)).toContain(`${SESSION_COOKIE_NAME}=;`)
  })
})
