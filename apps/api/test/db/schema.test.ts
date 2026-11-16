import { PrismaPg } from '@prisma/adapter-pg'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { CATEGORIES, TECHNOLOGIES, seed } from '../../prisma/seed.ts'
import { PrismaClient } from '../../src/generated/prisma/client.ts'

/**
 * These tests verify the rules that only PostgreSQL can enforce: CHECK
 * constraints, uniqueness, cascade behaviour and the idempotent seed.
 *
 * Run with `npm run test:db`, which creates `stackscan_test` and applies the
 * migrations first. They are excluded from `npm test` on purpose.
 */
const connectionString =
  process.env['TEST_DATABASE_URL'] ??
  'postgresql://stackscan:stackscan@localhost:5432/stackscan_test'

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) })

const TABLES = [
  'Evidence',
  'Detection',
  'Fingerprint',
  'TechnologyCategory',
  'Subcategory',
  'Category',
  'Technology',
  'Scan',
  'User',
] as const

beforeEach(async () => {
  const list = TABLES.map((table) => `"${table}"`).join(', ')
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`)
})

afterAll(async () => {
  await prisma.$disconnect()
})

function createTechnology(slug = 'react', name = 'React'): Promise<{ id: string }> {
  return prisma.technology.create({
    data: { slug, name },
    select: { id: true },
  })
}

function createGuestScan(target = 'https://example.com'): Promise<{ id: string }> {
  return prisma.scan.create({
    data: { target, scanType: 'WEBSITE', guestId: 'guest-test' },
    select: { id: true },
  })
}

function createDetection(
  scanId: string,
  technologyId: string,
  confidenceScore = 80,
): Promise<{ id: string }> {
  return prisma.detection.create({
    data: { scanId, technologyId, confidenceScore, confidenceLevel: 'HIGH' },
    select: { id: true },
  })
}

describe('scan ownership', () => {
  it('rejects a scan with neither a user nor a guest id', async () => {
    await expect(
      prisma.scan.create({ data: { target: 'https://example.com', scanType: 'WEBSITE' } }),
    ).rejects.toThrow(/Scan_owner_exactly_one/)
  })

  it('rejects a scan with both a user and a guest id', async () => {
    const user = await prisma.user.create({ data: { email: 'owner@example.com' } })

    await expect(
      prisma.scan.create({
        data: {
          target: 'https://example.com',
          scanType: 'WEBSITE',
          userId: user.id,
          guestId: 'guest-test',
        },
      }),
    ).rejects.toThrow(/Scan_owner_exactly_one/)
  })

  it('accepts a guest-owned scan', async () => {
    await expect(createGuestScan()).resolves.toHaveProperty('id')
  })

  it('accepts a user-owned scan', async () => {
    const user = await prisma.user.create({ data: { email: 'owner@example.com' } })

    await expect(
      prisma.scan.create({
        data: {
          target: 'https://github.com/example/repo',
          scanType: 'GITHUB',
          userId: user.id,
        },
      }),
    ).resolves.toHaveProperty('id')
  })
})

describe('detection constraints', () => {
  it('allows one detection per technology per scan', async () => {
    const technology = await createTechnology()
    const scan = await createGuestScan()
    await createDetection(scan.id, technology.id)

    await expect(createDetection(scan.id, technology.id)).rejects.toMatchObject({ code: 'P2002' })
  })

  it('rejects a confidence score outside 0-100', async () => {
    const technology = await createTechnology()
    const scan = await createGuestScan()

    await expect(createDetection(scan.id, technology.id, 101)).rejects.toThrow(
      /Detection_confidence_score_range/,
    )

    // The boundary values are valid.
    const detection = await createDetection(scan.id, technology.id, 0)
    await expect(
      prisma.detection.update({
        where: { id: detection.id },
        data: { confidenceScore: 100 },
      }),
    ).resolves.toHaveProperty('confidenceScore', 100)
    await expect(
      prisma.detection.update({
        where: { id: detection.id },
        data: { confidenceScore: -1 },
      }),
    ).rejects.toThrow(/Detection_confidence_score_range/)
  })
})

describe('cascade behaviour', () => {
  it('deletes detections and evidence with the scan but preserves the catalogue', async () => {
    const technology = await createTechnology()
    const scan = await createGuestScan()
    const detection = await createDetection(scan.id, technology.id)
    const fingerprint = await prisma.fingerprint.create({
      data: {
        technologyId: technology.id,
        name: 'Server header reports React',
        type: 'HTTP_HEADER',
        source: 'WEBSITE',
        configuration: { header: 'x-powered-by', pattern: '^React' },
      },
    })

    await prisma.evidence.create({
      data: {
        detectionId: detection.id,
        fingerprintId: fingerprint.id,
        evidenceType: 'HTTP_HEADER',
        source: 'headers.x-powered-by',
        description: 'x-powered-by header matched the React pattern',
        matchedValue: 'React',
      },
    })

    await prisma.scan.delete({ where: { id: scan.id } })

    await expect(prisma.detection.count()).resolves.toBe(0)
    await expect(prisma.evidence.count()).resolves.toBe(0)
    await expect(prisma.technology.count()).resolves.toBe(1)
    await expect(prisma.fingerprint.count()).resolves.toBe(1)
  })

  it('keeps evidence when its fingerprint is deleted', async () => {
    const technology = await createTechnology()
    const scan = await createGuestScan()
    const detection = await createDetection(scan.id, technology.id)
    const fingerprint = await prisma.fingerprint.create({
      data: {
        technologyId: technology.id,
        name: 'Temporary rule',
        type: 'HTML_PATTERN',
        source: 'BOTH',
        configuration: { pattern: 'data-reactroot' },
      },
    })

    const evidence = await prisma.evidence.create({
      data: {
        detectionId: detection.id,
        fingerprintId: fingerprint.id,
        evidenceType: 'HTML_PATTERN',
        source: 'html',
        description: 'Root element carried the React marker',
        matchedValue: 'data-reactroot',
      },
    })

    await prisma.fingerprint.delete({ where: { id: fingerprint.id } })

    const remaining = await prisma.evidence.findUnique({ where: { id: evidence.id } })
    expect(remaining?.fingerprintId).toBeNull()
  })

  it('refuses to delete a technology that is referenced by a detection', async () => {
    const technology = await createTechnology()
    const scan = await createGuestScan()
    await createDetection(scan.id, technology.id)

    await expect(prisma.technology.delete({ where: { id: technology.id } })).rejects.toMatchObject({
      code: 'P2003',
    })
  })
})

describe('seed data', () => {
  it('is idempotent and classifies every technology', async () => {
    await seed(prisma)
    await seed(prisma)

    const subcategoryCount = CATEGORIES.reduce(
      (total, category) => total + category.subcategories.length,
      0,
    )

    await expect(prisma.technology.count()).resolves.toBe(TECHNOLOGIES.length)
    await expect(prisma.category.count()).resolves.toBe(CATEGORIES.length)
    await expect(prisma.subcategory.count()).resolves.toBe(subcategoryCount)
    await expect(prisma.technologyCategory.count()).resolves.toBe(TECHNOLOGIES.length)

    const react = await prisma.technology.findUnique({
      where: { slug: 'react' },
      include: { categories: { include: { category: true, subcategory: true } } },
    })

    expect(react?.categories).toHaveLength(1)
    expect(react?.categories[0]?.category.name).toBe('Frontend')
    expect(react?.categories[0]?.subcategory?.name).toBe('UI library')
  })
})
