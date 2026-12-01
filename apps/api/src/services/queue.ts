import { Queue } from 'bullmq'
import { withTimeout } from '../lib/async'

/**
 * The scan queue.
 *
 * A job carries only the scan id. The worker reads the target from PostgreSQL,
 * so a malformed or tampered queue entry cannot make it fetch an arbitrary URL.
 */

export const SCAN_QUEUE_NAME = 'stackscan-scans'
export const SCAN_JOB_NAME = 'scan'
export const RETENTION_JOB_NAME = 'retention'
export const RETENTION_SCHEDULER_ID = 'daily-retention'
/** 03:00 every day, server local time. */
export const RETENTION_CRON = '0 3 * * *'

export const SCAN_JOB_ATTEMPTS = 3
export const SCAN_JOB_BACKOFF_MS = 5_000

/** A producer must fail promptly instead of waiting for Redis to return. */
const ENQUEUE_TIMEOUT_MS = 5_000

export interface ScanJobData {
  scanId: string
}

export interface RetentionJobData {
  kind: 'retention'
}

export type ScanQueueJob = ScanJobData | RetentionJobData

export interface ScanQueueService {
  enqueue(scanId: string): Promise<void>
  /** Idempotent: registering the same scheduler twice updates it. */
  scheduleRetention(): Promise<void>
  close(): Promise<void>
}

export function createScanQueue(redisUrl: string): ScanQueueService {
  let queue: Queue<ScanQueueJob> | null = null

  function getQueue(): Queue<ScanQueueJob> {
    if (queue !== null) return queue

    queue = new Queue<ScanQueueJob>(SCAN_QUEUE_NAME, {
      connection: {
        url: redisUrl,
        // The API must not queue commands while Redis is down: enqueue has to
        // fail so the scan can be marked unavailable instead of hanging.
        enableOfflineQueue: false,
        maxRetriesPerRequest: 1,
        connectTimeout: 2_000,
      },
      defaultJobOptions: {
        attempts: SCAN_JOB_ATTEMPTS,
        backoff: { type: 'exponential', delay: SCAN_JOB_BACKOFF_MS },
        // Keep enough history to debug a failure, without growing Redis forever.
        removeOnComplete: { age: 3_600, count: 1_000 },
        removeOnFail: { age: 86_400, count: 1_000 },
      },
    })

    // ioredis emits 'error' on every failed reconnect attempt. Without a
    // listener that becomes an unhandled event; enqueue still reports failure.
    queue.on('error', () => undefined)

    return queue
  }

  return {
    async enqueue(scanId: string): Promise<void> {
      const job = await withTimeout(
        getQueue().add(SCAN_JOB_NAME, { scanId }, { jobId: scanId }),
        ENQUEUE_TIMEOUT_MS,
        'enqueue scan',
      )

      // A missing id means BullMQ considered the job a duplicate. The scan id
      // is the job id, so this only happens if the same scan was enqueued twice.
      if (job.id === undefined) {
        throw new Error(`Scan ${scanId} could not be enqueued.`)
      }
    },

    async scheduleRetention(): Promise<void> {
      await withTimeout(
        getQueue().upsertJobScheduler(
          RETENTION_SCHEDULER_ID,
          { pattern: RETENTION_CRON },
          {
            name: RETENTION_JOB_NAME,
            data: { kind: 'retention' },
            opts: { removeOnComplete: { age: 86_400, count: 10 }, removeOnFail: { age: 604_800 } },
          },
        ),
        ENQUEUE_TIMEOUT_MS,
        'schedule retention',
      )
    },

    async close(): Promise<void> {
      if (queue === null) return
      await queue.close()
      queue = null
    },
  }
}
