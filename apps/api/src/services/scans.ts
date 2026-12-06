import type { ScanReport, ScanStatus, ScanType } from '@stackscan/shared'
import { AppError } from '../lib/errors'
import type { ScanOwner } from '../lib/owner'
import type { DatabaseService, ListScansOptions, ScanPage } from './database'
import type { ScanQueueService } from './queue'
import { REPORT_CACHE_TTL_SECONDS, reportCacheKey } from './report-cache'
import type { RedisService } from './redis'

/** What the API needs to return a 202 without reading the row back. */
export interface CreatedScan {
  id: string
  type: ScanType
  status: ScanStatus
  target: string
  createdAt: string
}

export interface CreateScanInput {
  type: ScanType
  /** Already canonicalised and syntax-validated by the route. */
  target: string
  owner: ScanOwner
}

export interface ScanService {
  create(input: CreateScanInput): Promise<CreatedScan>
  /**
   * Returns null when the scan does not exist *or* belongs to another owner.
   * The two cases are deliberately indistinguishable.
   */
  get(id: string, owner: ScanOwner): Promise<ScanReport | null>
  /** Newest-first history for one owner. */
  list(owner: ScanOwner, options: ListScansOptions): Promise<ScanPage>
}

export interface ScanServiceDependencies {
  database: Pick<
    DatabaseService,
    'createScan' | 'failScan' | 'getScanForOwner' | 'listScansForOwner'
  >
  queue: Pick<ScanQueueService, 'enqueue'>
  cache: Pick<RedisService, 'getJson' | 'setJson'>
}

const QUEUE_UNAVAILABLE_MESSAGE =
  'Background processing is unavailable right now. Please try again shortly.'

export function createScanService({
  database,
  queue,
  cache,
}: ScanServiceDependencies): ScanService {
  return {
    async create(input: CreateScanInput): Promise<CreatedScan> {
      const scan = await database.createScan({
        target: input.target,
        scanType: input.type,
        ...(input.owner.kind === 'user'
          ? { userId: input.owner.userId }
          : { guestId: input.owner.guestId }),
      })

      try {
        await queue.enqueue(scan.id)
      } catch {
        // A PENDING row with no job would poll forever. Record a visible
        // failure, then tell the client the request did not start.
        await database
          .failScan(scan.id, { code: 'queue_unavailable', message: QUEUE_UNAVAILABLE_MESSAGE })
          .catch(() => undefined)

        throw new AppError('queue_unavailable', QUEUE_UNAVAILABLE_MESSAGE, 503)
      }

      return {
        id: scan.id,
        type: input.type,
        status: 'PENDING',
        target: input.target,
        createdAt: scan.createdAt.toISOString(),
      }
    },

    async get(id: string, owner: ScanOwner): Promise<ScanReport | null> {
      // The owner is part of the key: a report cached for one owner must never
      // be served to another.
      const key = reportCacheKey(id, owner)
      const cached = await cache.getJson<ScanReport>(key)

      if (cached !== null && isTerminal(cached.status)) return cached

      const report = await database.getScanForOwner(id, owner)
      if (report === null) return null

      // In-progress reports change too quickly to cache.
      if (isTerminal(report.status)) {
        await cache.setJson(key, report, REPORT_CACHE_TTL_SECONDS)
      }

      return report
    },

    async list(owner: ScanOwner, options: ListScansOptions): Promise<ScanPage> {
      // History is deliberately uncached: a new scan, or a scan finishing,
      // must be visible on the next request.
      return database.listScansForOwner(owner, options)
    },
  }
}

function isTerminal(status: ScanStatus): boolean {
  return status === 'COMPLETED' || status === 'FAILED'
}
