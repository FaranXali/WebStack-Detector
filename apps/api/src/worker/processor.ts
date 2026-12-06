import type { ScanFailure } from '@stackscan/shared'
import { AppError, PermanentScanError, toErrorMessage } from '../lib/errors'
import { ownerFromScan } from '../lib/owner'
import type { DatabaseService } from '../services/database'
import type { DetectionService } from '../services/detection'
import { reportCacheKey } from '../services/report-cache'
import type { RedisService } from '../services/redis'

/**
 * Codes that will not succeed on a retry within the retry budget.
 *
 * Rate limiting is included: GitHub's reset window is measured in minutes or
 * hours, while the three attempts complete in seconds. Authentication is a
 * configuration problem. A missing repository will not appear in 15 seconds.
 */
const PERMANENT_CODES = new Set(['github_rate_limited', 'github_auth_failed', 'repo_not_found'])

export interface FailureClassification {
  failure: ScanFailure
  retryable: boolean
}

export function classifyScanFailure(error: unknown): FailureClassification {
  if (error instanceof AppError) {
    const clientError = error.statusCode >= 400 && error.statusCode < 500
    return {
      failure: { code: error.code, message: error.message },
      retryable: !clientError && !PERMANENT_CODES.has(error.code),
    }
  }

  return {
    failure: { code: 'scan_failed', message: toErrorMessage(error) },
    // An unexpected failure may be transient (a dropped connection, a database
    // restart). Retrying is bounded, and the final attempt records the reason.
    retryable: true,
  }
}

export interface ProcessScanContext {
  /** Zero-based attempt count supplied by the queue. */
  attemptsMade: number
  maxAttempts: number
}

export interface ScanProcessor {
  process(scanId: string, context: ProcessScanContext): Promise<void>
}

export interface ScanProcessorOptions {
  database: DatabaseService
  detection: DetectionService
  /** Injected so the processor can be tested without Redis. */
  cache?: Pick<RedisService, 'del'> | null
}

type ReportCache = Pick<RedisService, 'del'>

/**
 * A terminal report may already be cached. Deleting by the owner-scoped key
 * keeps a poller from seeing the previous state for the cache TTL.
 */
async function deleteCachedReport(
  cache: ReportCache | null,
  scan: { id: string; userId: string | null; guestId: string | null },
): Promise<void> {
  if (cache === null) return

  const owner = ownerFromScan(scan)
  if (owner === null) return

  await cache.del(reportCacheKey(scan.id, owner))
}

export function createScanProcessor({
  database,
  detection,
  cache = null,
}: ScanProcessorOptions): ScanProcessor {
  return {
    async process(scanId: string, context: ProcessScanContext): Promise<void> {
      const scan = await database.claimScan(scanId)

      // Missing, completed or already-failed scans are not reprocessed. This is
      // what makes a redelivered job safe.
      if (scan === null) return

      try {
        const result =
          scan.scanType === 'GITHUB'
            ? await detection.scanGitHub(scan.target)
            : await detection.scanWebsite(scan.target)

        await database.completeScan(scan.id, scan.scanType, result)
        await deleteCachedReport(cache, scan)
      } catch (error) {
        const { failure, retryable } = classifyScanFailure(error)
        const finalAttempt = context.attemptsMade + 1 >= context.maxAttempts

        if (!retryable || finalAttempt) {
          await database.failScan(scan.id, failure)
          await deleteCachedReport(cache, scan)
        }

        if (retryable) throw error
        throw new PermanentScanError(failure.code, failure.message)
      }
    },
  }
}
