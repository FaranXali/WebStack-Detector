import type { AuthUser } from '@stackscan/shared'
import type { AppConfig } from '../config/env'
import { createOpaqueToken, hashToken } from '../lib/auth'
import { AppError } from '../lib/errors'
import type { DatabaseService } from './database'
import type { GoogleOAuthClient } from './google-oauth'

/**
 * Sign-in orchestration.
 *
 * The service owns the session token, but not the HTTP cookie: routes set and
 * clear cookies so this module stays testable without a Fastify request.
 */

export interface SignInResult {
  user: AuthUser
  /** Raw token; only the hash is persisted. */
  token: string
  expiresAt: Date
}

export interface AuthService {
  /** False when Google OAuth is not configured; routes return 503. */
  configured: boolean
  authorizationUrl(state: string): string | null
  signIn(code: string, guestId: string | null): Promise<SignInResult>
  resolveUser(token: string): Promise<AuthUser | null>
  signOut(token: string): Promise<void>
}

export interface AuthServiceDependencies {
  config: Pick<AppConfig, 'googleOAuth' | 'sessionTtlDays'>
  google: GoogleOAuthClient | null
  database: Pick<
    DatabaseService,
    | 'upsertUserByGoogle'
    | 'createSession'
    | 'findUserBySessionHash'
    | 'deleteSession'
    | 'mergeGuestScans'
  >
}

export function createAuthService({
  config,
  google,
  database,
}: AuthServiceDependencies): AuthService {
  const configured = config.googleOAuth !== null && google !== null

  return {
    configured,

    authorizationUrl(state: string): string | null {
      return google?.authorizationUrl(state) ?? null
    },

    async signIn(code: string, guestId: string | null): Promise<SignInResult> {
      if (google === null) {
        throw new AppError('auth_unavailable', 'Sign-in is not configured on this server.', 503)
      }

      const identity = await google.exchangeCode(code)
      const user = await database.upsertUserByGoogle(identity)

      if (user === null) {
        throw new AppError(
          'account_conflict',
          'This email is already linked to a different sign-in identity.',
          409,
        )
      }

      // The guest's existing scans follow them into the account. The CHECK
      // constraint still sees exactly one owner because both columns change in
      // the same UPDATE.
      if (guestId !== null) {
        await database.mergeGuestScans(guestId, user.id)
      }

      const token = createOpaqueToken()
      const expiresAt = new Date(Date.now() + config.sessionTtlDays * 24 * 60 * 60 * 1000)
      await database.createSession({ userId: user.id, tokenHash: hashToken(token), expiresAt })

      return { user, token, expiresAt }
    },

    async resolveUser(token: string): Promise<AuthUser | null> {
      // A cookie value outside this shape cannot be a token this service issued;
      // reject before hashing to avoid pointless database reads.
      if (token.length < 20 || token.length > 200) return null
      return database.findUserBySessionHash(hashToken(token))
    },

    async signOut(token: string): Promise<void> {
      if (token.length < 20 || token.length > 200) return
      await database.deleteSession(hashToken(token))
    },
  }
}
