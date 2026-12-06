import type { AuthUser } from '@stackscan/shared'
import { describe, expect, it, vi } from 'vitest'
import { hashToken } from '../../src/lib/auth'
import { createAuthService } from '../../src/services/auth'
import type { GoogleIdentity, GoogleOAuthClient } from '../../src/services/google-oauth'

const user: AuthUser = { id: 'user-1', email: 'person@example.com', name: 'Person' }

const identity: GoogleIdentity = {
  googleId: 'google-1',
  email: 'person@example.com',
  name: 'Person',
}

function google(overrides: Partial<GoogleOAuthClient> = {}): GoogleOAuthClient {
  return {
    authorizationUrl: (state) => `https://accounts.google.com/auth?state=${state}`,
    exchangeCode: () => Promise.resolve(identity),
    ...overrides,
  }
}

function database(overrides: Record<string, unknown> = {}) {
  return {
    upsertUserByGoogle: vi.fn(() => Promise.resolve(user)),
    createSession: vi.fn<
      (input: { userId: string; tokenHash: string; expiresAt: Date }) => Promise<void>
    >(() => Promise.resolve()),
    findUserBySessionHash: vi.fn(() => Promise.resolve(user)),
    deleteSession: vi.fn(() => Promise.resolve()),
    mergeGuestScans: vi.fn(() => Promise.resolve(0)),
    ...overrides,
  }
}

const config = {
  googleOAuth: {
    clientId: 'client-id',
    clientSecret: 'client-secret',
    redirectUri: 'http://localhost:3000/api/v1/auth/google/callback',
  },
  sessionTtlDays: 30,
}

describe('auth service', () => {
  it('reports itself unconfigured when Google is absent', () => {
    const service = createAuthService({
      config: { ...config, googleOAuth: null },
      google: null,
      database: database(),
    })

    expect(service.configured).toBe(false)
    expect(service.authorizationUrl('state')).toBeNull()
  })

  it('throws 503 when sign-in is attempted without Google', async () => {
    const service = createAuthService({
      config: { ...config, googleOAuth: null },
      google: null,
      database: database(),
    })

    await expect(service.signIn('code', null)).rejects.toMatchObject({
      code: 'auth_unavailable',
      statusCode: 503,
    })
  })

  it('signs in, merges the guest and stores only the token hash', async () => {
    const db = database()
    const service = createAuthService({ config, google: google(), database: db })

    const result = await service.signIn('code-1', 'a'.repeat(64))

    expect(result.user).toEqual(user)
    expect(result.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(db.upsertUserByGoogle).toHaveBeenCalledWith(identity)
    expect(db.mergeGuestScans).toHaveBeenCalledWith('a'.repeat(64), 'user-1')
    expect(db.createSession).toHaveBeenCalledOnce()

    const session = db.createSession.mock.calls[0]![0]
    expect(session.userId).toBe('user-1')
    expect(session.tokenHash).toBe(hashToken(result.token))
    expect(session.tokenHash).not.toBe(result.token)
    expect(session.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 24 * 60 * 60 * 1000)
  })

  it('does not merge scans when the visitor never had a guest cookie', async () => {
    const db = database()
    const service = createAuthService({ config, google: google(), database: db })

    await service.signIn('code-1', null)

    expect(db.mergeGuestScans).not.toHaveBeenCalled()
  })

  it('refuses an account that is linked to another Google identity', async () => {
    const db = database({ upsertUserByGoogle: vi.fn(() => Promise.resolve(null)) })
    const service = createAuthService({ config, google: google(), database: db })

    await expect(service.signIn('code-1', null)).rejects.toMatchObject({
      code: 'account_conflict',
      statusCode: 409,
    })
    expect(db.createSession).not.toHaveBeenCalled()
  })

  it('resolves a plausible token by hash and rejects junk without a query', async () => {
    const db = database()
    const service = createAuthService({ config, google: google(), database: db })
    const token = 't'.repeat(43)

    await expect(service.resolveUser(token)).resolves.toEqual(user)
    expect(db.findUserBySessionHash).toHaveBeenCalledWith(hashToken(token))

    await expect(service.resolveUser('too-short')).resolves.toBeNull()
    await expect(service.resolveUser('x'.repeat(201))).resolves.toBeNull()
    expect(db.findUserBySessionHash).toHaveBeenCalledTimes(1)
  })

  it('deletes the session on sign-out and ignores malformed cookies', async () => {
    const db = database()
    const service = createAuthService({ config, google: google(), database: db })
    const token = 't'.repeat(43)

    await service.signOut(token)
    expect(db.deleteSession).toHaveBeenCalledWith(hashToken(token))

    await service.signOut('short')
    expect(db.deleteSession).toHaveBeenCalledTimes(1)
  })
})
