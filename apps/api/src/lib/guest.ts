import { randomBytes } from 'node:crypto'

/**
 * Guest ownership.
 *
 * Until Phase 9 adds authentication, a scan belongs to an opaque random token
 * stored in an HttpOnly cookie. The token is the owner key: there is no payload
 * to sign, and guessing a 256-bit value is not feasible. The database CHECK
 * constraint still requires exactly one owner (user or guest).
 */

export const GUEST_COOKIE_NAME = 'stackscan_guest'

/** One year, in seconds. */
export const GUEST_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60

const GUEST_ID_PATTERN = /^[a-f0-9]{64}$/

export function createGuestId(): string {
  return randomBytes(32).toString('hex')
}

export function isValidGuestId(value: unknown): value is string {
  return typeof value === 'string' && GUEST_ID_PATTERN.test(value)
}
