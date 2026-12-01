import type { ProbeResult } from '@stackscan/shared'
import { Redis } from 'ioredis'
import { elapsedMs, withTimeout } from '../lib/async'
import { toErrorMessage } from '../lib/errors'
import { formatEndpoint } from '../lib/urls'

const PROBE_TIMEOUT_MS = 2000
const CACHE_TIMEOUT_MS = 1000

export interface RedisService {
  probe(): Promise<ProbeResult>
  /**
   * Cache reads and writes fail open: a report must still be served from
   * PostgreSQL when Redis is unavailable. None of these throw.
   */
  getJson<T>(key: string): Promise<T | null>
  setJson(key: string, value: unknown, ttlSeconds: number): Promise<void>
  del(key: string): Promise<void>
  close(): Promise<void>
}

/**
 * ioredis reports connection-state failures with internal wording ("Stream isn't
 * writeable...", "Connection is closed."). Those describe an option or an
 * implementation detail rather than the situation, so translate them. Anything
 * else — NOAUTH, WRONGPASS, a real server error — is passed through untouched.
 */
const NOT_CONNECTED_HINTS = ['enableOfflineQueue', 'Connection is closed']

function describeRedisError(error: unknown, endpoint: string): string {
  const message = toErrorMessage(error)

  if (NOT_CONNECTED_HINTS.some((hint) => message.includes(hint))) {
    return `Not connected to Redis at ${endpoint}`
  }

  return message
}

export function createRedisService(url: string): RedisService {
  const endpoint = formatEndpoint(url)

  const client = new Redis(url, {
    // Connect on the first probe rather than at import time, so the API can boot
    // and report a down dependency instead of crashing.
    lazyConnect: true,
    connectTimeout: PROBE_TIMEOUT_MS,
    maxRetriesPerRequest: 1,
    // Without this, commands queue while disconnected and the probe would hang
    // until the timeout instead of reporting the failure promptly.
    enableOfflineQueue: false,
    retryStrategy: (attempt) => Math.min(attempt * 200, 2000),
  })

  // ioredis emits 'error' on every failed reconnect attempt. Without a listener
  // that would surface as an unhandled event and take the process down. The
  // failure is not swallowed: probe() reports it with the real message.
  client.on('error', () => undefined)

  return {
    async probe(): Promise<ProbeResult> {
      const startedAt = performance.now()

      try {
        if (client.status === 'wait') {
          await client.connect()
        }
        await withTimeout(client.ping(), PROBE_TIMEOUT_MS, 'redis probe')
        return { status: 'up', latencyMs: elapsedMs(startedAt), detail: 'PING', error: null }
      } catch (error) {
        return {
          status: 'down',
          latencyMs: elapsedMs(startedAt),
          detail: 'PING',
          error: describeRedisError(error, endpoint),
        }
      }
    },

    async getJson<T>(key: string): Promise<T | null> {
      try {
        if (client.status === 'end') return null
        if (client.status === 'wait') await client.connect()

        const raw = await withTimeout(client.get(key), CACHE_TIMEOUT_MS, 'redis cache read')
        return raw === null ? null : (JSON.parse(raw) as T)
      } catch {
        // Fail open: PostgreSQL is authoritative.
        return null
      }
    },

    async setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
      try {
        if (client.status === 'end') return
        if (client.status === 'wait') await client.connect()

        await withTimeout(
          client.set(key, JSON.stringify(value), 'EX', ttlSeconds),
          CACHE_TIMEOUT_MS,
          'redis cache write',
        )
      } catch {
        // Fail open: a missing cache entry only costs a database read.
      }
    },

    async del(key: string): Promise<void> {
      try {
        if (client.status === 'end') return
        if (client.status === 'wait') await client.connect()

        await withTimeout(client.del(key), CACHE_TIMEOUT_MS, 'redis cache delete')
      } catch {
        // Fail open: stale entries expire on their own.
      }
    },

    async close(): Promise<void> {
      if (client.status === 'end') return
      try {
        await client.quit()
      } catch {
        client.disconnect()
      }
    },
  }
}
