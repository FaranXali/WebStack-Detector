import type {
  GitHubScanResult,
  ProbeResult,
  ScanFailure,
  ScanReport,
  ScanStatus,
  ScanSummary,
  ScanType,
  WebsiteScanResult,
} from '@stackscan/shared'
import { PrismaPg } from '@prisma/adapter-pg'
import { z } from 'zod'
import { PrismaClient, type Prisma } from '../generated/prisma/client.ts'
import { elapsedMs, withTimeout } from '../lib/async'
import { toErrorMessage } from '../lib/errors'
import { formatEndpoint } from '../lib/urls'
import { loadFingerprintRules, type FingerprintRuleLoad } from './fingerprint-rules'
import { buildDetectionInserts, buildScanMetadata, parseScanMetadata } from './scan-records'

const PROBE_TIMEOUT_MS = 2000

/**
 * Error codes that mean "nothing is listening / the name does not resolve",
 * which is a different problem from "credentials rejected" or "query is wrong".
 */
const UNREACHABLE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ETIMEDOUT',
  'P1001',
])

/**
 * Prisma 7 attaches the adapter's structured cause to the error metadata for
 * some failures, but types it as opaque and omits it for others. Parse rather
 * than assert a shape that varies by failure path.
 */
const driverAdapterErrorSchema = z.object({
  meta: z.object({
    driverAdapterError: z.object({
      cause: z.object({
        kind: z.string(),
        host: z.string().optional(),
        port: z.number().optional(),
      }),
    }),
  }),
})

const errorCodeSchema = z.object({ code: z.string() })

export interface CreateScanRecordInput {
  target: string
  scanType: ScanType
  /** Opaque guest cookie value; the schema requires exactly one owner. */
  guestId: string
}

export interface ClaimedScan {
  id: string
  target: string
  scanType: ScanType
  /** Null for a user-owned scan; Phase 9 adds those. */
  guestId: string | null
}

export interface ListScansOptions {
  /** 1–50, already validated by the route. */
  limit: number
  /** A scan id from a previous page; null for the first page. */
  cursor?: string
}

export interface ScanPage {
  scans: ScanSummary[]
  nextCursor: string | null
}

export interface DatabaseService {
  probe(): Promise<ProbeResult>
  /** Enabled fingerprint rules, validated. Used to build the detection engine. */
  loadFingerprintRules(): Promise<FingerprintRuleLoad>
  /** Creates a PENDING scan owned by a guest. */
  createScan(input: CreateScanRecordInput): Promise<{ id: string; createdAt: Date }>
  /** Returns a scan only when it belongs to this guest; otherwise null. */
  getScanForGuest(id: string, guestId: string): Promise<ScanReport | null>
  /** Guest-scoped history, newest first. A cursor from another guest yields no rows. */
  listScansForGuest(guestId: string, options: ListScansOptions): Promise<ScanPage>
  /**
   * Moves a scan to PROCESSING and returns what the worker needs.
   * Returns null when the scan does not exist or has already completed, which
   * makes a redelivered job a no-op instead of duplicate work.
   */
  claimScan(id: string): Promise<ClaimedScan | null>
  /** Replaces detections atomically and marks the scan COMPLETED. */
  completeScan(
    id: string,
    scanType: ScanType,
    result: WebsiteScanResult | GitHubScanResult,
  ): Promise<void>
  /** Marks a scan FAILED unless it already completed. */
  failScan(id: string, failure: ScanFailure): Promise<void>
  /** Retention: removes scans created before the cutoff. Returns the count. */
  deleteScansOlderThan(cutoff: Date): Promise<number>
  close(): Promise<void>
}

const RULES_LOAD_TIMEOUT_MS = 5_000

type ScanReportRow = Prisma.ScanGetPayload<{
  include: {
    detections: {
      include: {
        technology: {
          select: { id: true; slug: true; name: true; description: true; website: true }
        }
        evidence: true
      }
    }
  }
}>

const scanReportInclude = {
  detections: {
    // Strongest evidence first; the client renders the list as-is.
    orderBy: { confidenceScore: 'desc' },
    include: {
      technology: {
        select: { id: true, slug: true, name: true, description: true, website: true },
      },
      evidence: { orderBy: { createdAt: 'asc' } },
    },
  },
} as const

function toScanReport(row: ScanReportRow): ScanReport {
  return {
    id: row.id,
    type: row.scanType,
    status: row.status,
    target: row.target,
    createdAt: row.createdAt.toISOString(),
    startedAt: row.startedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    metadata: parseScanMetadata(row.metadata),
    error: row.errorCode === null ? null : { code: row.errorCode, message: row.error ?? '' },
    detections: row.detections.map((detection) => ({
      technology: detection.technology,
      version: detection.detectedVersion,
      confidence: {
        score: detection.confidenceScore,
        level: detection.confidenceLevel,
      },
      evidence: detection.evidence.map((evidence) => ({
        type: evidence.evidenceType,
        source: evidence.source,
        description: evidence.description,
        matchedValue: evidence.matchedValue,
      })),
    })),
  }
}

interface ScanSummaryRow {
  id: string
  scanType: ScanType
  status: ScanStatus
  target: string
  createdAt: Date
  completedAt: Date | null
  errorCode: string | null
  _count: { detections: number }
}

function toScanSummary(row: ScanSummaryRow): ScanSummary {
  return {
    id: row.id,
    type: row.scanType,
    status: row.status,
    target: row.target,
    createdAt: row.createdAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
    detectionCount: row._count.detections,
    errorCode: row.errorCode,
  }
}

function readDriverAdapterCause(
  error: unknown,
): { kind: string; host?: string; port?: number } | undefined {
  const parsed = driverAdapterErrorSchema.safeParse(error)
  return parsed.success ? parsed.data.meta.driverAdapterError.cause : undefined
}

function readErrorCode(error: unknown): string | undefined {
  const parsed = errorCodeSchema.safeParse(error)
  return parsed.success ? parsed.data.code : undefined
}

/**
 * Prisma's message for an unreachable server is mostly boilerplate, and can even
 * be empty. Prefer the structured cause, then the error code, and only fall back
 * to the driver message for genuinely different failures (bad credentials,
 * invalid query).
 */
export function describeDatabaseError(error: unknown, endpoint: string): string {
  const cause = readDriverAdapterCause(error)

  if (cause?.kind === 'DatabaseNotReachable') {
    const target = cause.host ? `${cause.host}:${cause.port ?? 5432}` : endpoint
    return `Can't reach database server at ${target}`
  }

  const code = readErrorCode(error)
  if (code && UNREACHABLE_CODES.has(code)) {
    return `Can't reach database server at ${endpoint}`
  }

  const message = toErrorMessage(error)
  return code && !message.includes(code) ? `${message} (${code})` : message
}

/**
 * Prisma 7 requires an explicit driver adapter and generates its client into the
 * repository, so this is the only place that knows how the client is built.
 */
export function createDatabaseService(connectionString: string): DatabaseService {
  const adapter = new PrismaPg({ connectionString })
  const client = new PrismaClient({ adapter })
  const endpoint = formatEndpoint(connectionString)

  return {
    async probe(): Promise<ProbeResult> {
      const startedAt = performance.now()

      try {
        // A real round trip, not a TCP handshake: proves credentials, database
        // selection and the query path all work.
        await withTimeout(client.$queryRaw`SELECT 1`, PROBE_TIMEOUT_MS, 'database probe')
        return { status: 'up', latencyMs: elapsedMs(startedAt), detail: 'SELECT 1', error: null }
      } catch (error) {
        return {
          status: 'down',
          latencyMs: elapsedMs(startedAt),
          detail: 'SELECT 1',
          error: describeDatabaseError(error, endpoint),
        }
      }
    },

    async loadFingerprintRules(): Promise<FingerprintRuleLoad> {
      // A scan must not hang on a stalled database: the API waits, then fails
      // with a clear 503 instead of holding the request open indefinitely.
      return withTimeout(loadFingerprintRules(client), RULES_LOAD_TIMEOUT_MS, 'rule loading')
    },

    async createScan(input: CreateScanRecordInput): Promise<{ id: string; createdAt: Date }> {
      return client.scan.create({
        data: {
          target: input.target,
          scanType: input.scanType,
          guestId: input.guestId,
          status: 'PENDING',
        },
        select: { id: true, createdAt: true },
      })
    },

    async getScanForGuest(id: string, guestId: string): Promise<ScanReport | null> {
      const row = await client.scan.findFirst({
        // Ownership is part of the filter, so another guest's scan is
        // indistinguishable from a missing one.
        where: { id, guestId },
        include: scanReportInclude,
      })

      return row === null ? null : toScanReport(row)
    },

    async listScansForGuest(guestId: string, options: ListScansOptions): Promise<ScanPage> {
      // The cursor is a scan id, so it must also belong to this guest. A
      // tampered cursor yields an empty page rather than another owner's data.
      const cursorRow =
        options.cursor === undefined
          ? null
          : await client.scan.findFirst({
              where: { id: options.cursor, guestId },
              select: { id: true, createdAt: true },
            })

      if (options.cursor !== undefined && cursorRow === null) {
        return { scans: [], nextCursor: null }
      }

      const where: Prisma.ScanWhereInput = { guestId }

      if (cursorRow !== null) {
        // Ties on createdAt are broken by id so a page boundary cannot repeat or
        // skip a row.
        where.OR = [
          { createdAt: { lt: cursorRow.createdAt } },
          { createdAt: cursorRow.createdAt, id: { lt: cursorRow.id } },
        ]
      }

      const rows = await client.scan.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        // One extra row proves whether another page exists without a count query.
        take: options.limit + 1,
        select: {
          id: true,
          scanType: true,
          status: true,
          target: true,
          createdAt: true,
          completedAt: true,
          errorCode: true,
          _count: { select: { detections: true } },
        },
      })

      const hasMore = rows.length > options.limit
      const page = hasMore ? rows.slice(0, options.limit) : rows

      return {
        scans: page.map(toScanSummary),
        nextCursor: hasMore ? (page[page.length - 1]?.id ?? null) : null,
      }
    },

    async claimScan(id: string): Promise<ClaimedScan | null> {
      const row = await client.scan.findUnique({
        where: { id },
        select: {
          id: true,
          target: true,
          scanType: true,
          guestId: true,
          status: true,
          startedAt: true,
        },
      })

      if (row === null || row.status === 'COMPLETED' || row.status === 'FAILED') return null

      await client.scan.update({
        where: { id },
        data: {
          status: 'PROCESSING',
          // Keep the first start time across retries; it is the scan's real age.
          startedAt: row.startedAt ?? new Date(),
          errorCode: null,
          error: null,
        },
      })

      return { id: row.id, target: row.target, scanType: row.scanType, guestId: row.guestId }
    },

    async completeScan(
      id: string,
      scanType: ScanType,
      result: WebsiteScanResult | GitHubScanResult,
    ): Promise<void> {
      const detections = buildDetectionInserts(result)
      const metadata = buildScanMetadata(scanType, result)

      await client.$transaction(async (tx) => {
        // Idempotent: a retry rewrites the result instead of accumulating rows.
        await tx.detection.deleteMany({ where: { scanId: id } })

        for (const detection of detections) {
          await tx.detection.create({
            data: {
              scanId: id,
              technologyId: detection.technologyId,
              detectedVersion: detection.detectedVersion,
              confidenceScore: detection.confidenceScore,
              confidenceLevel: detection.confidenceLevel,
              evidence: { create: detection.evidence },
            },
          })
        }

        await tx.scan.update({
          where: { id },
          data: {
            status: 'COMPLETED',
            completedAt: new Date(),
            metadata: metadata as unknown as Prisma.InputJsonValue,
            errorCode: null,
            error: null,
          },
        })
      })
    },

    async failScan(id: string, failure: ScanFailure): Promise<void> {
      // A late failure must not erase a completed report.
      await client.scan.updateMany({
        where: { id, status: { not: 'COMPLETED' } },
        data: {
          status: 'FAILED',
          completedAt: new Date(),
          errorCode: failure.code,
          error: failure.message,
        },
      })
    },

    async deleteScansOlderThan(cutoff: Date): Promise<number> {
      const result = await client.scan.deleteMany({ where: { createdAt: { lt: cutoff } } })
      return result.count
    },

    async close(): Promise<void> {
      await client.$disconnect()
    },
  }
}
