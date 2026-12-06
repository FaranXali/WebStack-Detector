import type { WebsiteScanResult } from '@stackscan/shared'
import { PrismaPg } from '@prisma/adapter-pg'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { PrismaClient } from '../../src/generated/prisma/client.ts'
import { createDatabaseService } from '../../src/services/database'
import { resetDatabase, TEST_CONNECTION_STRING } from './reset.ts'

/**
 * Behaviour that only a real PostgreSQL can prove: state transitions,
 * idempotent persistence, ownership filtering, cascades and retention.
 *
 * Run with `npm run test:db`.
 */
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: TEST_CONNECTION_STRING }),
})
const service = createDatabaseService(TEST_CONNECTION_STRING)

const guestId = 'a'.repeat(64)

beforeEach(async () => {
  await resetDatabase(prisma)
})

afterAll(async () => {
  await Promise.allSettled([service.close(), prisma.$disconnect()])
})

async function createTechnology(slug = 'react', name = 'React'): Promise<{ id: string }> {
  return prisma.technology.create({ data: { slug, name }, select: { id: true } })
}

async function createFingerprint(technologyId: string): Promise<{ id: string }> {
  return prisma.fingerprint.create({
    data: {
      technologyId,
      name: 'package.json dependency',
      type: 'DEPENDENCY_MANIFEST',
      source: 'BOTH',
      configuration: { file: 'package.json', dependency: 'react' },
    },
    select: { id: true },
  })
}

function websiteResult(technologyId: string, fingerprintId: string | null): WebsiteScanResult {
  return {
    target: {
      requestedUrl: 'https://example.com',
      finalUrl: 'https://example.com/',
      status: 200,
      contentType: 'text/html',
      redirects: [],
    },
    detections: [
      {
        technology: { id: technologyId, slug: 'react', name: 'React' },
        version: { value: '18.2.0', conflict: false, candidates: ['18.2.0'] },
        confidence: { score: 80, level: 'HIGH' },
        evidence: [
          {
            fingerprintId: fingerprintId ?? 'unused',
            fingerprintName: 'package.json dependency',
            type: 'DEPENDENCY_MANIFEST',
            group: 'manifest',
            weight: 80,
            matchedValue: 'react',
            source: 'package.json',
            version: '18.2.0',
          },
        ],
      },
    ],
    resources: { scripts: [], stylesheets: [], stylesheetsInspected: 0 },
    warnings: ['A stylesheet timed out.'],
    durationMs: 12,
  }
}

describe('scan ownership and lifecycle', () => {
  it('creates a PENDING scan owned by a guest', async () => {
    const created = await service.createScan({
      target: 'https://example.com/',
      scanType: 'WEBSITE',
      guestId,
    })

    const row = await prisma.scan.findUnique({ where: { id: created.id } })
    expect(row).toMatchObject({
      status: 'PENDING',
      target: 'https://example.com/',
      scanType: 'WEBSITE',
      guestId,
      startedAt: null,
      completedAt: null,
      errorCode: null,
      error: null,
      metadata: null,
    })
  })

  it('returns a scan only to its owner', async () => {
    const created = await service.createScan({
      target: 'https://example.com/',
      scanType: 'WEBSITE',
      guestId,
    })

    await expect(service.getScanForGuest(created.id, guestId)).resolves.toMatchObject({
      id: created.id,
      status: 'PENDING',
      detections: [],
    })
    await expect(service.getScanForGuest(created.id, 'b'.repeat(64))).resolves.toBeNull()
    await expect(service.getScanForGuest('missing', guestId)).resolves.toBeNull()
  })

  it('claims a scan once and preserves the first start time across retries', async () => {
    const created = await service.createScan({
      target: 'https://example.com/',
      scanType: 'WEBSITE',
      guestId,
    })

    await expect(service.claimScan(created.id)).resolves.toEqual({
      id: created.id,
      target: 'https://example.com/',
      scanType: 'WEBSITE',
      userId: null,
      guestId,
    })

    const first = await prisma.scan.findUniqueOrThrow({ where: { id: created.id } })
    expect(first.status).toBe('PROCESSING')
    expect(first.startedAt).not.toBeNull()

    await service.claimScan(created.id)
    const second = await prisma.scan.findUniqueOrThrow({ where: { id: created.id } })
    expect(second.startedAt).toEqual(first.startedAt)
  })

  it('does not claim a scan that already failed', async () => {
    const created = await service.createScan({
      target: 'https://example.com/',
      scanType: 'WEBSITE',
      guestId,
    })
    await service.failScan(created.id, { code: 'invalid_url', message: 'Bad URL.' })

    await expect(service.claimScan(created.id)).resolves.toBeNull()
  })
})

describe('persisting a completed scan', () => {
  it('stores detections, evidence and coverage metadata', async () => {
    const technology = await createTechnology()
    const fingerprint = await createFingerprint(technology.id)
    const created = await service.createScan({
      target: 'https://example.com/',
      scanType: 'WEBSITE',
      guestId,
    })

    await service.claimScan(created.id)
    await service.completeScan(created.id, 'WEBSITE', websiteResult(technology.id, fingerprint.id))

    const row = await prisma.scan.findUniqueOrThrow({ where: { id: created.id } })
    expect(row.status).toBe('COMPLETED')
    expect(row.completedAt).not.toBeNull()
    expect(row.errorCode).toBeNull()
    expect(row.error).toBeNull()

    const report = await service.getScanForGuest(created.id, guestId)
    expect(report?.status).toBe('COMPLETED')
    expect(report?.metadata).toMatchObject({
      kind: 'WEBSITE',
      finalUrl: 'https://example.com/',
      warnings: ['A stylesheet timed out.'],
      durationMs: 12,
    })
    expect(report?.detections).toHaveLength(1)
    expect(report?.detections[0]).toMatchObject({
      technology: { id: technology.id, slug: 'react', name: 'React' },
      version: '18.2.0',
      confidence: { score: 80, level: 'HIGH' },
      evidence: [
        {
          type: 'DEPENDENCY_MANIFEST',
          source: 'package.json',
          description: 'package.json dependency',
          matchedValue: 'react',
        },
      ],
    })

    const evidence = await prisma.evidence.findFirstOrThrow()
    expect(evidence.fingerprintId).toBe(fingerprint.id)
  })

  it('replaces detections on a repeated completion instead of duplicating them', async () => {
    const technology = await createTechnology()
    const fingerprint = await createFingerprint(technology.id)
    const created = await service.createScan({
      target: 'https://example.com/',
      scanType: 'WEBSITE',
      guestId,
    })
    const first = websiteResult(technology.id, fingerprint.id)

    await service.completeScan(created.id, 'WEBSITE', first)
    await service.completeScan(created.id, 'WEBSITE', {
      ...first,
      detections: [
        {
          ...first.detections[0]!,
          version: { value: '19.0.0', conflict: false, candidates: ['19.0.0'] },
        },
      ],
    })

    await expect(prisma.detection.count({ where: { scanId: created.id } })).resolves.toBe(1)
    await expect(prisma.evidence.count()).resolves.toBe(1)

    const report = await service.getScanForGuest(created.id, guestId)
    expect(report?.detections[0]?.version).toBe('19.0.0')
  })

  it('completes a scan with no detections and no metadata warnings', async () => {
    const created = await service.createScan({
      target: 'https://example.com/',
      scanType: 'WEBSITE',
      guestId,
    })

    await service.completeScan(created.id, 'WEBSITE', {
      ...websiteResult('unused', null),
      detections: [],
      warnings: [],
    })

    const report = await service.getScanForGuest(created.id, guestId)
    expect(report?.status).toBe('COMPLETED')
    expect(report?.detections).toEqual([])
    expect(report?.metadata).toMatchObject({ kind: 'WEBSITE', warnings: [] })
  })
})

describe('failures', () => {
  it('records a safe code and message', async () => {
    const created = await service.createScan({
      target: 'https://example.com/',
      scanType: 'WEBSITE',
      guestId,
    })

    await service.failScan(created.id, { code: 'timeout', message: 'The scan timed out.' })

    const report = await service.getScanForGuest(created.id, guestId)
    expect(report?.status).toBe('FAILED')
    expect(report?.error).toEqual({ code: 'timeout', message: 'The scan timed out.' })
    expect(report?.completedAt).not.toBeNull()
  })

  it('does not overwrite a completed report with a late failure', async () => {
    const created = await service.createScan({
      target: 'https://example.com/',
      scanType: 'WEBSITE',
      guestId,
    })

    await service.completeScan(created.id, 'WEBSITE', {
      ...websiteResult('unused', null),
      detections: [],
    })
    await service.failScan(created.id, { code: 'timeout', message: 'Late failure.' })

    const row = await prisma.scan.findUniqueOrThrow({ where: { id: created.id } })
    expect(row.status).toBe('COMPLETED')
    expect(row.errorCode).toBeNull()
  })
})

describe('history', () => {
  async function scanAt(target: string, createdAt: string, owner = guestId): Promise<string> {
    const row = await prisma.scan.create({
      data: { target, scanType: 'WEBSITE', guestId: owner, createdAt: new Date(createdAt) },
      select: { id: true },
    })
    return row.id
  }

  it("lists only the requesting guest's scans, newest first", async () => {
    const older = await scanAt('https://older.example.com/', '2026-01-01T00:00:00.000Z')
    const newer = await scanAt('https://newer.example.com/', '2026-01-02T00:00:00.000Z')
    await scanAt('https://other.example.com/', '2026-01-03T00:00:00.000Z', 'b'.repeat(64))

    const page = await service.listScansForGuest(guestId, { limit: 20 })

    expect(page.scans.map((scan) => scan.id)).toEqual([newer, older])
    expect(page.nextCursor).toBeNull()
    expect(page.scans[0]).toMatchObject({ target: 'https://newer.example.com/', detectionCount: 0 })
  })

  it('paginates with a cursor without repeating or dropping a row', async () => {
    const ids: string[] = []
    for (let index = 0; index < 5; index += 1) {
      ids.push(await scanAt(`https://example.com/${index}`, `2026-01-01T00:00:0${index}.000Z`))
    }

    const first = await service.listScansForGuest(guestId, { limit: 2 })
    expect(first.scans.map((scan) => scan.id)).toEqual([ids[4], ids[3]])
    expect(first.nextCursor).toBe(ids[3])

    const second = await service.listScansForGuest(guestId, {
      limit: 2,
      cursor: first.nextCursor ?? undefined,
    })
    expect(second.scans.map((scan) => scan.id)).toEqual([ids[2], ids[1]])
    expect(second.nextCursor).toBe(ids[1])

    const last = await service.listScansForGuest(guestId, {
      limit: 2,
      cursor: second.nextCursor ?? undefined,
    })
    expect(last.scans.map((scan) => scan.id)).toEqual([ids[0]])
    expect(last.nextCursor).toBeNull()
  })

  it('breaks timestamp ties deterministically', async () => {
    const sameInstant = '2026-01-01T00:00:00.000Z'
    const ids = [
      await scanAt('https://a.example.com/', sameInstant),
      await scanAt('https://b.example.com/', sameInstant),
      await scanAt('https://c.example.com/', sameInstant),
    ]

    const seen: string[] = []
    let cursor: string | undefined
    for (let page = 0; page < 3; page += 1) {
      const result = await service.listScansForGuest(guestId, { limit: 1, cursor })
      seen.push(...result.scans.map((scan) => scan.id))
      cursor = result.nextCursor ?? undefined
      if (result.nextCursor === null) break
    }

    expect(seen).toHaveLength(3)
    expect(new Set(seen)).toEqual(new Set(ids))
  })

  it("returns an empty page for another guest's cursor", async () => {
    await scanAt('https://mine.example.com/', '2026-01-01T00:00:00.000Z')
    const theirs = await scanAt(
      'https://theirs.example.com/',
      '2026-01-02T00:00:00.000Z',
      'b'.repeat(64),
    )

    const page = await service.listScansForGuest(guestId, { limit: 20, cursor: theirs })

    expect(page).toEqual({ scans: [], nextCursor: null })
  })

  it('reports detection counts and failure codes without loading detections', async () => {
    const technology = await createTechnology()
    const fingerprint = await createFingerprint(technology.id)
    const completed = await service.createScan({
      target: 'https://completed.example.com/',
      scanType: 'WEBSITE',
      guestId,
    })
    await service.completeScan(
      completed.id,
      'WEBSITE',
      websiteResult(technology.id, fingerprint.id),
    )

    const failed = await service.createScan({
      target: 'https://failed.example.com/',
      scanType: 'WEBSITE',
      guestId,
    })
    await service.failScan(failed.id, { code: 'timeout', message: 'The scan timed out.' })

    const page = await service.listScansForGuest(guestId, { limit: 20 })
    const byId = new Map(page.scans.map((scan) => [scan.id, scan]))

    expect(byId.get(completed.id)).toMatchObject({ status: 'COMPLETED', detectionCount: 1 })
    expect(byId.get(failed.id)).toMatchObject({
      status: 'FAILED',
      detectionCount: 0,
      errorCode: 'timeout',
    })
  })
})

describe('retention', () => {
  it('deletes only scans older than the cutoff and cascades their results', async () => {
    const technology = await createTechnology()
    const old = await prisma.scan.create({
      data: {
        target: 'https://old.example.com/',
        scanType: 'WEBSITE',
        guestId,
        createdAt: new Date('2020-01-01T00:00:00.000Z'),
      },
      select: { id: true },
    })
    await prisma.detection.create({
      data: {
        scanId: old.id,
        technologyId: technology.id,
        confidenceScore: 80,
        confidenceLevel: 'HIGH',
        evidence: {
          create: {
            evidenceType: 'DEPENDENCY_MANIFEST',
            source: 'package.json',
            description: 'package.json dependency',
            matchedValue: 'react',
          },
        },
      },
    })

    const fresh = await service.createScan({
      target: 'https://fresh.example.com/',
      scanType: 'WEBSITE',
      guestId,
    })

    await expect(service.deleteScansOlderThan(new Date('2021-01-01T00:00:00.000Z'))).resolves.toBe(
      1,
    )

    await expect(prisma.scan.findUnique({ where: { id: old.id } })).resolves.toBeNull()
    await expect(prisma.detection.count()).resolves.toBe(0)
    await expect(prisma.evidence.count()).resolves.toBe(0)
    await expect(prisma.scan.findUnique({ where: { id: fresh.id } })).resolves.not.toBeNull()
  })
})
