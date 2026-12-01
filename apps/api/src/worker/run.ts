import type { AppConfig } from '../config/env'
import { PermanentScanError } from '../lib/errors'
import { createLogger } from '../lib/logger'
import { createDatabaseService } from '../services/database'
import { createDetectionService } from '../services/detection'
import {
  RETENTION_JOB_NAME,
  SCAN_QUEUE_NAME,
  createScanQueue,
  type ScanJobData,
  type ScanQueueJob,
} from '../services/queue'
import { createRedisService } from '../services/redis'
import { createScanProcessor } from './processor'
import { retentionCutoff } from './retention'

import { UnrecoverableError, Worker } from 'bullmq'

/** A scan may legitimately take ~30 s; the lock must outlive it comfortably. */
const LOCK_DURATION_MS = 120_000
const STALLED_INTERVAL_MS = 30_000

/**
 * Starts the background worker and resolves once it is connected.
 *
 * The process stays alive until SIGINT/SIGTERM. Shutdown waits for an active
 * scan to finish before closing the database, so a deploy does not truncate a
 * report halfway through persistence.
 */
export async function startWorker(config: AppConfig): Promise<void> {
  const logger = createLogger(config)
  const database = createDatabaseService(config.databaseUrl)
  const cache = createRedisService(config.redisUrl)
  const queue = createScanQueue(config.redisUrl)

  const detection = createDetectionService(() => database.loadFingerprintRules(), {
    githubScanner: { token: config.githubToken },
  })
  const processor = createScanProcessor({ database, detection, cache })

  const worker = new Worker<ScanQueueJob, void, string>(
    SCAN_QUEUE_NAME,
    async (job) => {
      if (job.name === RETENTION_JOB_NAME) {
        const cutoff = retentionCutoff(new Date())
        const removed = await database.deleteScansOlderThan(cutoff)
        logger.info({ removed, cutoff: cutoff.toISOString() }, 'retention pass finished')
        return
      }

      const data = job.data as ScanJobData

      try {
        await processor.process(data.scanId, {
          attemptsMade: job.attemptsMade,
          maxAttempts: job.opts.attempts ?? 1,
        })
      } catch (error) {
        // The processor already recorded the failure; this only tells BullMQ
        // that another attempt would be wasted.
        if (error instanceof PermanentScanError) {
          throw new UnrecoverableError(error.message)
        }
        throw error
      }
    },
    {
      connection: {
        url: config.redisUrl,
        // Required by BullMQ for blocking commands.
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
      },
      concurrency: config.workerConcurrency,
      lockDuration: LOCK_DURATION_MS,
      stalledInterval: STALLED_INTERVAL_MS,
      maxStalledCount: 1,
    },
  )

  worker.on('completed', (job) => {
    logger.info({ jobId: job.id, name: job.name }, 'job completed')
  })

  worker.on('failed', (job, error) => {
    logger.warn({ jobId: job?.id, name: job?.name, err: error }, 'job failed')
  })

  worker.on('error', (error) => {
    logger.error({ err: error }, 'worker connection error')
  })

  logger.info({ queue: SCAN_QUEUE_NAME }, 'StackScan worker connecting')
  await worker.waitUntilReady()

  // Retention is housekeeping, not a reason to refuse work.
  try {
    await queue.scheduleRetention()
  } catch (error) {
    logger.warn({ err: error }, 'retention schedule could not be registered')
  }

  logger.info(
    { queue: SCAN_QUEUE_NAME, concurrency: config.workerConcurrency },
    'StackScan worker listening',
  )

  let shuttingDown = false

  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return
    shuttingDown = true
    logger.info({ signal }, 'Shutting down StackScan worker')

    try {
      // Waits for the active job; the queue and database must outlive it.
      await worker.close()
      await queue.close()
      await cache.close()
      await database.close()
      logger.flush()
      process.exit(0)
    } catch (error) {
      logger.error({ err: error }, 'Graceful worker shutdown failed')
      process.exit(1)
    }
  }

  process.on('SIGINT', () => {
    void shutdown('SIGINT')
  })
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM')
  })
}
