import type { ProbeResult } from '@stackscan/shared'
import { PrismaPg } from '@prisma/adapter-pg'
import { z } from 'zod'
import { PrismaClient } from '../generated/prisma/client.ts'
import { elapsedMs, withTimeout } from '../lib/async'
import { toErrorMessage } from '../lib/errors'
import { formatEndpoint } from '../lib/urls'
import { loadFingerprintRules, type FingerprintRuleLoad } from './fingerprint-rules'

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

export interface DatabaseService {
  probe(): Promise<ProbeResult>
  /** Enabled fingerprint rules, validated. Used to build the detection engine. */
  loadFingerprintRules(): Promise<FingerprintRuleLoad>
  close(): Promise<void>
}

const RULES_LOAD_TIMEOUT_MS = 5_000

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

    async close(): Promise<void> {
      await client.$disconnect()
    },
  }
}
