import { describe, expect, it } from 'vitest'
import { createOpaqueToken, hashToken, safeEqual } from '../../src/lib/auth'

describe('session token helpers', () => {
  it('creates a 256-bit URL-safe token', () => {
    const token = createOpaqueToken()

    // 32 random bytes in base64url are 43 characters with no padding.
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(createOpaqueToken()).not.toBe(token)
  })

  it('hashes deterministically so a lookup can find the stored row', () => {
    const token = createOpaqueToken()

    expect(hashToken(token)).toBe(hashToken(token))
    expect(hashToken(token)).toMatch(/^[a-f0-9]{64}$/)
    expect(hashToken(token)).not.toBe(token)
  })

  it('compares equal strings and rejects different lengths or values', () => {
    expect(safeEqual('state-value', 'state-value')).toBe(true)
    expect(safeEqual('state-value', 'state-valuf')).toBe(false)
    expect(safeEqual('short', 'a longer value')).toBe(false)
    expect(safeEqual('', '')).toBe(true)
  })
})
