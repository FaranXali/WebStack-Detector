import { PrismaPg } from '@prisma/adapter-pg'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { PrismaClient } from '../../src/generated/prisma/client.ts'
import { hashToken } from '../../src/lib/auth'
import { createDatabaseService } from '../../src/services/database'
import { resetDatabase, TEST_CONNECTION_STRING } from './reset.ts'

/**
 * Authentication persistence: Google identities, opaque sessions, guest-to-user
 * scan transfer and the ownership rules that must hold in PostgreSQL itself.
 *
 * Run with `npm run test:db`.
 */
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: TEST_CONNECTION_STRING }),
})
const service = createDatabaseService(TEST_CONNECTION_STRING)

const guestId = 'd'.repeat(64)

beforeEach(async () => {
  await resetDatabase(prisma)
})

afterAll(async () => {
  await Promise.allSettled([service.close(), prisma.$disconnect()])
})

const identity = {
  googleId: 'google-1',
  email: 'person@example.com',
  name: 'Person',
}

function futureDate(days = 30): Date {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000)
}

describe('Google user upsert', () => {
  it('creates a user on first sign-in and reuses the row afterwards', async () => {
    const created = await service.upsertUserByGoogle(identity)

    expect(created).toMatchObject({ email: 'person@example.com', name: 'Person' })

    const again = await service.upsertUserByGoogle({ ...identity, name: 'New Name' })

    expect(again?.id).toBe(created?.id)
    const row = await prisma.user.findUniqueOrThrow({ where: { id: created?.id ?? '' } })
    expect(row.name).toBe('New Name')
    expect(row.googleId).toBe('google-1')
  })

  it('links an existing email that has no Google identity yet', async () => {
    const existing = await prisma.user.create({
      data: { email: 'person@example.com', name: 'Local' },
      select: { id: true },
    })

    const linked = await service.upsertUserByGoogle(identity)

    expect(linked?.id).toBe(existing.id)
    const row = await prisma.user.findUniqueOrThrow({ where: { id: existing.id } })
    expect(row.googleId).toBe('google-1')
  })

  it('refuses to attach a second Google identity to one email', async () => {
    await service.upsertUserByGoogle(identity)

    await expect(
      service.upsertUserByGoogle({ ...identity, googleId: 'google-2' }),
    ).resolves.toBeNull()
  })
})

describe('sessions', () => {
  it('stores only a hash and resolves it to the user', async () => {
    const user = await service.upsertUserByGoogle(identity)
    const tokenHash = hashToken('raw-token')

    await service.createSession({ userId: user?.id ?? '', tokenHash, expiresAt: futureDate() })

    await expect(service.findUserBySessionHash(tokenHash)).resolves.toMatchObject({
      id: user?.id,
    })

    const row = await prisma.session.findUniqueOrThrow({ where: { tokenHash } })
    expect(row.tokenHash).not.toContain('raw-token')
  })

  it('does not resolve an expired session', async () => {
    const user = await service.upsertUserByGoogle(identity)
    const tokenHash = hashToken('expired-token')

    await service.createSession({
      userId: user?.id ?? '',
      tokenHash,
      expiresAt: new Date(Date.now() - 1_000),
    })

    await expect(service.findUserBySessionHash(tokenHash)).resolves.toBeNull()
  })

  it('deletes one session on sign-out and leaves others alone', async () => {
    const user = await service.upsertUserByGoogle(identity)
    const first = hashToken('first-token')
    const second = hashToken('second-token')

    await service.createSession({
      userId: user?.id ?? '',
      tokenHash: first,
      expiresAt: futureDate(),
    })
    await service.createSession({
      userId: user?.id ?? '',
      tokenHash: second,
      expiresAt: futureDate(),
    })

    await service.deleteSession(first)

    await expect(service.findUserBySessionHash(first)).resolves.toBeNull()
    await expect(service.findUserBySessionHash(second)).resolves.toMatchObject({ id: user?.id })
  })

  it('removes only expired rows during housekeeping', async () => {
    const user = await service.upsertUserByGoogle(identity)
    const expired = hashToken('expired')
    const live = hashToken('live')

    await service.createSession({
      userId: user?.id ?? '',
      tokenHash: expired,
      expiresAt: new Date(Date.now() - 1_000),
    })
    await service.createSession({
      userId: user?.id ?? '',
      tokenHash: live,
      expiresAt: futureDate(),
    })

    await expect(service.deleteExpiredSessions(new Date())).resolves.toBe(1)
    await expect(prisma.session.count()).resolves.toBe(1)
  })

  it('deletes sessions when the user is deleted', async () => {
    const user = await service.upsertUserByGoogle(identity)
    await service.createSession({
      userId: user?.id ?? '',
      tokenHash: hashToken('token'),
      expiresAt: futureDate(),
    })

    await prisma.user.delete({ where: { id: user?.id ?? '' } })

    await expect(prisma.session.count()).resolves.toBe(0)
  })
})

describe('guest scan merge and owner scoping', () => {
  it('moves every guest scan in one update the CHECK constraint accepts', async () => {
    const first = await service.createScan({
      target: 'https://example.com/',
      scanType: 'WEBSITE',
      guestId,
    })
    const second = await service.createScan({
      target: 'https://github.com/example/repo',
      scanType: 'GITHUB',
      guestId,
    })

    const user = await service.upsertUserByGoogle(identity)
    const moved = await service.mergeGuestScans(guestId, user?.id ?? '')

    expect(moved).toBe(2)

    const rows = await prisma.scan.findMany({ where: { id: { in: [first.id, second.id] } } })
    expect(rows).toHaveLength(2)
    for (const row of rows) {
      expect(row.userId).toBe(user?.id)
      expect(row.guestId).toBeNull()
    }
  })

  it('returns a merged scan to the account and not to the old guest', async () => {
    const created = await service.createScan({
      target: 'https://example.com/',
      scanType: 'WEBSITE',
      guestId,
    })
    const user = await service.upsertUserByGoogle(identity)
    await service.mergeGuestScans(guestId, user?.id ?? '')

    await expect(
      service.getScanForOwner(created.id, { kind: 'user', userId: user?.id ?? '' }),
    ).resolves.toMatchObject({ id: created.id })
    await expect(
      service.getScanForOwner(created.id, { kind: 'guest', guestId }),
    ).resolves.toBeNull()
  })

  it('scopes history to the owner', async () => {
    const user = await service.upsertUserByGoogle(identity)
    await service.createScan({
      target: 'https://example.com/',
      scanType: 'WEBSITE',
      guestId,
    })
    await service.createScan({
      target: 'https://github.com/example/repo',
      scanType: 'GITHUB',
      userId: user?.id ?? '',
    })

    const guestPage = await service.listScansForOwner({ kind: 'guest', guestId }, { limit: 20 })
    const userPage = await service.listScansForOwner(
      { kind: 'user', userId: user?.id ?? '' },
      { limit: 20 },
    )

    expect(guestPage.scans).toHaveLength(1)
    expect(guestPage.scans[0]?.type).toBe('WEBSITE')
    expect(userPage.scans).toHaveLength(1)
    expect(userPage.scans[0]?.type).toBe('GITHUB')
  })

  it('does not follow a cursor that belongs to another owner', async () => {
    const user = await service.upsertUserByGoogle(identity)
    const guestScan = await service.createScan({
      target: 'https://example.com/',
      scanType: 'WEBSITE',
      guestId,
    })

    await expect(
      service.listScansForOwner(
        { kind: 'user', userId: user?.id ?? '' },
        { limit: 20, cursor: guestScan.id },
      ),
    ).resolves.toEqual({ scans: [], nextCursor: null })
  })
})
