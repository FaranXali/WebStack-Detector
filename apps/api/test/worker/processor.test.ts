import type { GitHubScanResult, WebsiteScanResult } from '@stackscan/shared'
import { describe, expect, it, vi } from 'vitest'
import { AppError, PermanentScanError } from '../../src/lib/errors'
import type { ClaimedScan, DatabaseService } from '../../src/services/database'
import type { DetectionService } from '../../src/services/detection'
import { classifyScanFailure, createScanProcessor } from '../../src/worker/processor'

const guestId = 'a'.repeat(64)

const claimed: ClaimedScan = {
  id: 'scan-1',
  target: 'https://example.com',
  scanType: 'WEBSITE',
  userId: null,
  guestId,
}

const websiteResult: WebsiteScanResult = {
  target: {
    requestedUrl: 'https://example.com',
    finalUrl: 'https://example.com/',
    status: 200,
    contentType: 'text/html',
    redirects: [],
  },
  detections: [],
  resources: { scripts: [], stylesheets: [], stylesheetsInspected: 0 },
  warnings: [],
  durationMs: 5,
}

const githubResult: GitHubScanResult = {
  target: {
    requestedUrl: 'https://github.com/vercel/next.js',
    repositoryUrl: 'https://github.com/vercel/next.js',
    owner: 'vercel',
    repo: 'next.js',
    defaultBranch: 'canary',
    language: 'TypeScript',
  },
  detections: [],
  resources: { analyzedFiles: ['package.json'], skippedFiles: 0, treeTruncated: false },
  warnings: [],
  durationMs: 20,
}

function fakeDatabase(overrides: Partial<DatabaseService> = {}): DatabaseService {
  return {
    probe: () => Promise.resolve({ status: 'up', latencyMs: 1, detail: 'SELECT 1', error: null }),
    loadFingerprintRules: () => Promise.resolve({ rules: [], invalid: [] }),
    createScan: () => Promise.resolve({ id: 'scan-1', createdAt: new Date(0) }),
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
    ...overrides,
  }
}

function fakeDetection(overrides: Partial<DetectionService> = {}): DetectionService {
  return {
    scanWebsite: () => Promise.resolve(websiteResult),
    scanGitHub: () => Promise.reject(new Error('not used')),
    detect: () => Promise.resolve([]),
    ...overrides,
  }
}

const firstAttempt = { attemptsMade: 0, maxAttempts: 3 }
const finalAttempt = { attemptsMade: 2, maxAttempts: 3 }

describe('createScanProcessor', () => {
  it('does nothing when the scan cannot be claimed', async () => {
    const scanWebsite = vi.fn(() => Promise.resolve(websiteResult))
    const completeScan = vi.fn(() => Promise.resolve())
    const processor = createScanProcessor({
      database: fakeDatabase({ claimScan: () => Promise.resolve(null), completeScan }),
      detection: fakeDetection({ scanWebsite }),
    })

    await processor.process('scan-1', firstAttempt)

    expect(scanWebsite).not.toHaveBeenCalled()
    expect(completeScan).not.toHaveBeenCalled()
  })

  it('completes a website scan and invalidates the owner-scoped cache', async () => {
    const completeScan = vi.fn(() => Promise.resolve())
    const del = vi.fn(() => Promise.resolve())
    const processor = createScanProcessor({
      database: fakeDatabase({ claimScan: () => Promise.resolve(claimed), completeScan }),
      detection: fakeDetection(),
      cache: { del },
    })

    await processor.process('scan-1', firstAttempt)

    expect(completeScan).toHaveBeenCalledWith('scan-1', 'WEBSITE', websiteResult)
    expect(del).toHaveBeenCalledWith(`stackscan:scan:guest:${guestId}:scan-1`)
  })

  it('routes a GitHub scan to the GitHub analyzer', async () => {
    const scanGitHub = vi.fn(() => Promise.resolve(githubResult))
    const completeScan = vi.fn(() => Promise.resolve())
    const processor = createScanProcessor({
      database: fakeDatabase({
        claimScan: () => Promise.resolve({ ...claimed, scanType: 'GITHUB' }),
        completeScan,
      }),
      detection: fakeDetection({ scanGitHub }),
    })

    await processor.process('scan-1', firstAttempt)

    expect(scanGitHub).toHaveBeenCalledWith('https://example.com')
    expect(completeScan).toHaveBeenCalledWith('scan-1', 'GITHUB', githubResult)
  })

  it('records a permanent failure and stops retrying', async () => {
    const failure = new AppError('invalid_url', 'Only https URLs can be analyzed.', 400)
    const failScan = vi.fn(() => Promise.resolve())
    const del = vi.fn(() => Promise.resolve())
    const processor = createScanProcessor({
      database: fakeDatabase({ claimScan: () => Promise.resolve(claimed), failScan }),
      detection: fakeDetection({ scanWebsite: () => Promise.reject(failure) }),
      cache: { del },
    })

    await expect(processor.process('scan-1', firstAttempt)).rejects.toBeInstanceOf(
      PermanentScanError,
    )

    expect(failScan).toHaveBeenCalledWith('scan-1', {
      code: 'invalid_url',
      message: 'Only https URLs can be analyzed.',
    })
    expect(del).toHaveBeenCalledTimes(1)
  })

  it('rethrows a transient failure without marking it failed before the last attempt', async () => {
    const failure = new AppError('timeout', 'The scan timed out.', 504)
    const failScan = vi.fn(() => Promise.resolve())
    const processor = createScanProcessor({
      database: fakeDatabase({ claimScan: () => Promise.resolve(claimed), failScan }),
      detection: fakeDetection({ scanWebsite: () => Promise.reject(failure) }),
    })

    await expect(processor.process('scan-1', firstAttempt)).rejects.toBe(failure)
    expect(failScan).not.toHaveBeenCalled()
  })

  it('records a transient failure on the final attempt', async () => {
    const failure = new AppError('timeout', 'The scan timed out.', 504)
    const failScan = vi.fn(() => Promise.resolve())
    const processor = createScanProcessor({
      database: fakeDatabase({ claimScan: () => Promise.resolve(claimed), failScan }),
      detection: fakeDetection({ scanWebsite: () => Promise.reject(failure) }),
    })

    await expect(processor.process('scan-1', finalAttempt)).rejects.toBe(failure)
    expect(failScan).toHaveBeenCalledWith('scan-1', {
      code: 'timeout',
      message: 'The scan timed out.',
    })
  })
})

describe('classifyScanFailure', () => {
  it('does not retry a rate limit even though GitHub reports it as 503', () => {
    expect(
      classifyScanFailure(new AppError('github_rate_limited', 'Rate limit reached.', 503)),
    ).toEqual({
      failure: { code: 'github_rate_limited', message: 'Rate limit reached.' },
      retryable: false,
    })
  })

  it('retries server-side failures', () => {
    expect(
      classifyScanFailure(new AppError('github_unavailable', 'GitHub is unavailable.', 502)),
    ).toEqual({
      failure: { code: 'github_unavailable', message: 'GitHub is unavailable.' },
      retryable: true,
    })
  })

  it('does not retry a target that refuses the request with a 4xx', () => {
    expect(
      classifyScanFailure(
        new AppError('http_error', 'The site returned HTTP 403 for example.com.', 403),
      ),
    ).toEqual({
      failure: { code: 'http_error', message: 'The site returned HTTP 403 for example.com.' },
      retryable: false,
    })
  })

  it('retries a target server error', () => {
    expect(
      classifyScanFailure(
        new AppError('http_error', 'The site returned HTTP 500 for example.com.', 502),
      ),
    ).toEqual({
      failure: { code: 'http_error', message: 'The site returned HTTP 500 for example.com.' },
      retryable: true,
    })
  })

  it('wraps an unexpected error as a retryable scan failure', () => {
    expect(classifyScanFailure(new Error('socket hang up'))).toEqual({
      failure: { code: 'scan_failed', message: 'socket hang up' },
      retryable: true,
    })
  })
})
