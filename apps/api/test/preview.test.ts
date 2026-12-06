import type { GitHubScanResult, WebsiteScanResult } from '@stackscan/shared'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { loadConfig, type AppConfig } from '../src/config/env'
import { AppError } from '../src/lib/errors'
import { buildServer } from '../src/server'
import type { DatabaseService } from '../src/services/database'
import type { DetectionService } from '../src/services/detection'
import type { RedisService } from '../src/services/redis'

const config: AppConfig = loadConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://stackscan:stackscan@localhost:5432/stackscan',
  REDIS_URL: 'redis://localhost:6379',
  LOG_LEVEL: 'fatal',
})

const database: DatabaseService = {
  probe: () => Promise.resolve({ status: 'up', latencyMs: 1, detail: 'SELECT 1', error: null }),
  loadFingerprintRules: () => Promise.resolve({ rules: [], invalid: [] }),
  createScan: () => Promise.resolve({ id: 'scan-test', createdAt: new Date(0) }),
  getScanForGuest: () => Promise.resolve(null),
  listScansForGuest: () => Promise.resolve({ scans: [], nextCursor: null }),
  claimScan: () => Promise.resolve(null),
  completeScan: () => Promise.resolve(),
  failScan: () => Promise.resolve(),
  deleteScansOlderThan: () => Promise.resolve(0),
  getScanForOwner: () => Promise.resolve(null),
  listScansForOwner: () => Promise.resolve({ scans: [], nextCursor: null }),
  upsertUserByGoogle: () => Promise.resolve(null),
  createSession: () => Promise.resolve(),
  findUserBySessionHash: () => Promise.resolve(null),
  deleteSession: () => Promise.resolve(),
  mergeGuestScans: () => Promise.resolve(0),
  deleteExpiredSessions: () => Promise.resolve(0),
  close: () => Promise.resolve(),
}

const redis: RedisService = {
  probe: () => Promise.resolve({ status: 'up', latencyMs: 1, detail: 'PING', error: null }),
  getJson: () => Promise.resolve(null),
  setJson: () => Promise.resolve(),
  del: () => Promise.resolve(),
  close: () => Promise.resolve(),
}

function scanResult(requestedUrl: string): WebsiteScanResult {
  return {
    target: {
      requestedUrl,
      finalUrl: requestedUrl,
      status: 200,
      contentType: 'text/html',
      redirects: [],
    },
    detections: [],
    resources: { scripts: [], stylesheets: [], stylesheetsInspected: 0 },
    warnings: [],
    durationMs: 3,
  }
}

function githubResult(requestedUrl: string): GitHubScanResult {
  return {
    target: {
      requestedUrl,
      repositoryUrl: requestedUrl,
      owner: 'vercel',
      repo: 'next.js',
      defaultBranch: 'canary',
      language: 'TypeScript',
    },
    detections: [],
    resources: { analyzedFiles: ['package.json'], skippedFiles: 0, treeTruncated: false },
    warnings: [],
    durationMs: 4,
  }
}

function detectionService(
  scanWebsite: DetectionService['scanWebsite'] = (url) => Promise.resolve(scanResult(url)),
  scanGitHub: DetectionService['scanGitHub'] = (url) => Promise.resolve(githubResult(url)),
): DetectionService {
  return {
    scanWebsite,
    scanGitHub,
    detect: () => Promise.resolve([]),
  }
}

let server: FastifyInstance | undefined

afterEach(async () => {
  await server?.close()
  server = undefined
})

async function start(detection: DetectionService = detectionService()): Promise<FastifyInstance> {
  server = await buildServer({
    config,
    services: { database, redis, detection },
  })
  return server
}

describe('POST /api/v1/preview/website', () => {
  it('scans the requested URL and returns a preview', async () => {
    const app = await start()

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/preview/website',
      payload: { url: 'https://example.com' },
    })

    expect(response.statusCode).toBe(200)
    const body = response.json<WebsiteScanResult>()
    expect(body.target.requestedUrl).toBe('https://example.com')
    expect(body.detections).toEqual([])
  })

  it('rejects a body without a url', async () => {
    const app = await start()

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/preview/website',
      payload: {},
    })

    const body = response.json<{ error: { code: string; message: string } }>()

    expect(response.statusCode).toBe(400)
    expect(body.error.code).toBe('invalid_request')
    expect(body.error.message).toContain('expected string')
  })

  it('rejects unknown fields instead of ignoring them', async () => {
    const app = await start()

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/preview/website',
      payload: { url: 'https://example.com', depth: 3 },
    })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ error: { code: 'invalid_request' } })
  })

  it('rejects a non-string url', async () => {
    const app = await start()

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/preview/website',
      payload: { url: 42 },
    })

    expect(response.statusCode).toBe(400)
  })

  it('surfaces domain errors with their own code', async () => {
    const app = await start(
      detectionService(() =>
        Promise.reject(
          new AppError(
            'blocked_target',
            'This URL resolves to a private, loopback or reserved address and cannot be scanned.',
            400,
          ),
        ),
      ),
    )

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/preview/website',
      payload: { url: 'http://127.0.0.1' },
    })

    const body = response.json<{ error: { code: string; message: string } }>()

    expect(response.statusCode).toBe(400)
    expect(body.error.code).toBe('blocked_target')
    expect(body.error.message).toContain('private')
  })

  it('returns 503 when fingerprint rules are unavailable', async () => {
    const app = await start(
      detectionService(() =>
        Promise.reject(new AppError('rules_unavailable', 'No enabled fingerprint rules.', 503)),
      ),
    )

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/preview/website',
      payload: { url: 'https://example.com' },
    })

    expect(response.statusCode).toBe(503)
    expect(response.json()).toMatchObject({ error: { code: 'rules_unavailable' } })
  })

  it('applies the stricter per-route rate limit', async () => {
    const app = await start()

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/preview/website',
        payload: { url: 'https://example.com' },
      })
      expect(response.statusCode).toBe(200)
    }

    const limited = await app.inject({
      method: 'POST',
      url: '/api/v1/preview/website',
      payload: { url: 'https://example.com' },
    })

    expect(limited.statusCode).toBe(429)
    expect(limited.json()).toMatchObject({ error: { code: 'rate_limited' } })
  })
})

describe('POST /api/v1/preview/github', () => {
  it('analyzes the requested repository and returns a preview', async () => {
    const app = await start()

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/preview/github',
      payload: { url: 'https://github.com/vercel/next.js' },
    })

    expect(response.statusCode).toBe(200)
    const body = response.json<GitHubScanResult>()
    expect(body.target.owner).toBe('vercel')
    expect(body.target.repo).toBe('next.js')
    expect(body.resources.analyzedFiles).toEqual(['package.json'])
  })

  it('rejects a body without a url and unknown fields', async () => {
    const app = await start()

    const missing = await app.inject({
      method: 'POST',
      url: '/api/v1/preview/github',
      payload: {},
    })
    const extra = await app.inject({
      method: 'POST',
      url: '/api/v1/preview/github',
      payload: { url: 'https://github.com/vercel/next.js', branch: 'main' },
    })

    expect(missing.statusCode).toBe(400)
    expect(missing.json()).toMatchObject({ error: { code: 'invalid_request' } })
    expect(extra.statusCode).toBe(400)
    expect(extra.json()).toMatchObject({ error: { code: 'invalid_request' } })
  })

  it('surfaces analyzer errors with their own code', async () => {
    const app = await start(
      detectionService(undefined, () =>
        Promise.reject(
          new AppError(
            'repo_private',
            'Private repositories are not supported. Make the repository public to analyze it.',
            400,
          ),
        ),
      ),
    )

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/preview/github',
      payload: { url: 'https://github.com/owner/private-repo' },
    })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ error: { code: 'repo_private' } })
  })

  it('applies the stricter per-route rate limit', async () => {
    const app = await start()

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/preview/github',
        payload: { url: 'https://github.com/vercel/next.js' },
      })
      expect(response.statusCode).toBe(200)
    }

    const limited = await app.inject({
      method: 'POST',
      url: '/api/v1/preview/github',
      payload: { url: 'https://github.com/vercel/next.js' },
    })

    expect(limited.statusCode).toBe(429)
  })
})
