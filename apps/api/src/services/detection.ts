import type {
  GitHubScanResult,
  Observation,
  ScanSource,
  TechnologyDetection,
  WebsiteScanResult,
} from '@stackscan/shared'
import { createDetectionEngine, type DetectionEngine } from '../fingerprint/engine'
import type { FingerprintRule } from '../fingerprint/rule-schema'
import { AppError, toErrorMessage } from '../lib/errors'
import { scanGitHub, type GitHubScanOptions } from '../scanner/github/scan'
import type { ScanWebsiteOptions } from '../scanner/website/scan'
import { scanWebsite } from '../scanner/website/scan'

/**
 * Owns the detection engine and the website scanner for the API.
 *
 * Rules live in PostgreSQL and can change while the process is running, so the
 * engine is cached rather than rebuilt per request, but the cache expires.
 * Loading is lazy: the API must still start (and report readiness) when the
 * database is unavailable, so a missing rule set is a request error, not a
 * startup failure.
 */
export interface DetectionService {
  /** Scans one page and returns detections, evidence and coverage metadata. */
  scanWebsite(rawUrl: string, options?: ScanWebsiteOptions): Promise<WebsiteScanResult>
  /** Analyzes a public GitHub repository without cloning it. */
  scanGitHub(rawUrl: string, options?: GitHubScanOptions): Promise<GitHubScanResult>
  /** Feeds pre-normalized observations through the shared engine. */
  detect(source: ScanSource, observations: readonly Observation[]): Promise<TechnologyDetection[]>
}

export interface DetectionServiceOptions {
  /** How long a loaded rule set is reused. Defaults to five minutes. */
  ruleTtlMs?: number
  /** Scanner overrides; production uses the defaults from `fetcher.ts`. */
  scanner?: ScanWebsiteOptions
  /** GitHub analyzer overrides, including the deployment's token. */
  githubScanner?: GitHubScanOptions
  /** Injectable clock, so cache expiry can be tested without waiting. */
  now?: () => number
}

const DEFAULT_RULE_TTL_MS = 5 * 60_000

interface RuleCache {
  engine: DetectionEngine
  loadedAt: number
}

export function createDetectionService(
  loadRules: () => Promise<{ rules: FingerprintRule[]; invalid: unknown[] }>,
  options: DetectionServiceOptions = {},
): DetectionService {
  const ruleTtlMs = options.ruleTtlMs ?? DEFAULT_RULE_TTL_MS
  const now = options.now ?? Date.now
  let cache: RuleCache | null = null
  let pending: Promise<DetectionEngine> | null = null

  async function getEngine(): Promise<DetectionEngine> {
    if (cache !== null && now() - cache.loadedAt < ruleTtlMs) return cache.engine

    // Concurrent scans share one rule load instead of stampeding the database.
    pending ??= loadEngine().finally(() => {
      pending = null
    })

    return pending
  }

  async function loadEngine(): Promise<DetectionEngine> {
    let loaded: { rules: FingerprintRule[]; invalid: unknown[] }

    try {
      loaded = await loadRules()
    } catch (error) {
      throw new AppError(
        'rules_unavailable',
        `Fingerprint rules could not be loaded: ${toErrorMessage(error)}`,
        503,
      )
    }

    if (loaded.rules.length === 0) {
      throw new AppError(
        'rules_unavailable',
        'No enabled fingerprint rules are available. Seed the database before scanning.',
        503,
      )
    }

    const engine = createDetectionEngine(loaded.rules)
    cache = { engine, loadedAt: now() }
    return engine
  }

  return {
    async scanWebsite(rawUrl, scanOptions) {
      const engine = await getEngine()
      return scanWebsite(rawUrl, engine, { ...options.scanner, ...scanOptions })
    },

    async scanGitHub(rawUrl, scanOptions) {
      const engine = await getEngine()
      return scanGitHub(rawUrl, engine, { ...options.githubScanner, ...scanOptions })
    },

    async detect(source, observations) {
      const engine = await getEngine()
      return engine.detect(source, observations)
    },
  }
}
