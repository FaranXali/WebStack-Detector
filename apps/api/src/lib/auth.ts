import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

/**
 * Session and OAuth-cookie helpers.
 *
 * A session cookie carries 256 bits of randomness. Only its SHA-256 hash is
 * stored in PostgreSQL, so a leaked table row cannot be replayed as a login.
 * Hashing is not salted because the token is already high-entropy; salting adds
 * a lookup problem without adding resistance to guessing.
 */

export const SESSION_COOKIE_NAME = 'stackscan_session'
export const OAUTH_STATE_COOKIE_NAME = 'stackscan_oauth_state'

/** The OAuth round trip is short; an abandoned attempt should not linger. */
export const OAUTH_STATE_MAX_AGE_SECONDS = 10 * 60

export function createOpaqueToken(): string {
  return randomBytes(32).toString('base64url')
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/** Constant-time comparison for short, attacker-supplied values such as state. */
export function safeEqual(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left)
  const rightBytes = Buffer.from(right)

  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes)
}
