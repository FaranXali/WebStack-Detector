import type { Observation, WebsiteScanResult } from '@stackscan/shared'
import type { DetectionEngine } from '../../fingerprint/engine'
import { elapsedMs } from '../../lib/async'
import { AppError, toErrorMessage } from '../../lib/errors'
import { extractDocument } from './extractor'
import {
  CSS_CONTENT_TYPES,
  DEFAULT_LIMITS,
  fetchResource,
  HTML_CONTENT_TYPES,
  type HttpSend,
  type WebsiteLimits,
} from './fetcher'
import type { UrlPolicyOptions } from './url-policy'

/**
 * Runs a single-page website scan: fetch, extract, feed the shared engine.
 *
 * Synchronous by design for Phase 4. Phase 6 moves this same function into a
 * BullMQ worker unchanged; nothing here writes to the database, so a preview
 * cannot create a half-finished persisted scan.
 */
export interface ScanWebsiteOptions {
  /** URL policy overrides; the private-address escape hatch is test-only. */
  policy?: UrlPolicyOptions
  limits?: Partial<WebsiteLimits>
  /** Injecting the transport lets tests exercise policy without sockets. */
  send?: HttpSend
  /** Caller cancellation, combined with the scanner's own timeouts. */
  signal?: AbortSignal
}

/** A page can reference many broken assets; the response stays readable. */
const MAX_WARNINGS = 10

const DOCUMENT_ACCEPT = 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1'
const STYLESHEET_ACCEPT = 'text/css,*/*;q=0.1'

export async function scanWebsite(
  rawUrl: string,
  engine: DetectionEngine,
  options: ScanWebsiteOptions = {},
): Promise<WebsiteScanResult> {
  const startedAt = performance.now()
  const limits = { ...DEFAULT_LIMITS, ...options.limits }
  const deadline = Date.now() + limits.totalTimeoutMs

  const page = await fetchResource(rawUrl, {
    policy: options.policy,
    limits,
    signal: options.signal,
    send: options.send,
    accept: DOCUMENT_ACCEPT,
    maxBytes: limits.maxDocumentBytes,
    contentTypes: HTML_CONTENT_TYPES,
  })

  const extracted = extractDocument(page)
  const warnings = [...extracted.warnings]
  const observations: Observation[] = [...extracted.observations]

  const stylesheetUrls = extracted.stylesheets.slice(0, limits.maxStylesheets)
  if (extracted.stylesheets.length > stylesheetUrls.length) {
    warnings.push(
      `Only the first ${limits.maxStylesheets} stylesheets were inspected; the page references ${extracted.stylesheets.length}.`,
    )
  }

  const inspected = await inspectStylesheets(stylesheetUrls, observations, warnings, {
    policy: options.policy,
    limits,
    deadline,
    signal: options.signal,
    send: options.send,
  })

  return {
    target: {
      requestedUrl: page.requestedUrl,
      finalUrl: page.finalUrl,
      status: page.status,
      contentType: page.contentType,
      redirects: page.redirects,
    },
    detections: engine.detect('WEBSITE', observations),
    resources: {
      scripts: extracted.scripts,
      stylesheets: extracted.stylesheets,
      stylesheetsInspected: inspected,
    },
    warnings: boundWarnings(warnings),
    durationMs: elapsedMs(startedAt),
  }
}

interface StylesheetContext {
  policy: UrlPolicyOptions | undefined
  limits: WebsiteLimits
  deadline: number
  signal: AbortSignal | undefined
  send: HttpSend | undefined
}

/**
 * Fetches stylesheets in page order until the cap or the total deadline.
 *
 * Each URL becomes a CSS_SOURCE observation even when its body cannot be read:
 * an asset reference is still evidence, while content-based rules (Tailwind's
 * `--tw-` variables) only match when the body actually arrived.
 */
async function inspectStylesheets(
  urls: readonly string[],
  observations: Observation[],
  warnings: string[],
  context: StylesheetContext,
): Promise<number> {
  let inspected = 0

  for (const url of urls) {
    const remaining = context.deadline - Date.now()

    if (remaining <= 0) {
      warnings.push(
        `The scan deadline (${context.limits.totalTimeoutMs} ms) was reached before ${url} could be inspected.`,
      )
      observations.push({ type: 'CSS_SOURCE', url, source: url })
      continue
    }

    try {
      const stylesheet = await fetchResource(url, {
        policy: context.policy,
        // Shrink the fetch budget to what is left of the scan's budget.
        limits: { ...context.limits, totalTimeoutMs: remaining },
        signal: context.signal,
        send: context.send,
        accept: STYLESHEET_ACCEPT,
        maxBytes: context.limits.maxStylesheetBytes,
        contentTypes: CSS_CONTENT_TYPES,
      })

      inspected += 1
      observations.push({
        type: 'CSS_SOURCE',
        url: stylesheet.finalUrl,
        content: stylesheet.body,
        source: stylesheet.finalUrl,
      })
    } catch (error) {
      observations.push({ type: 'CSS_SOURCE', url, source: url })
      warnings.push(describeStylesheetFailure(url, error))
    }
  }

  return inspected
}

function describeStylesheetFailure(url: string, error: unknown): string {
  // Domain errors are authored for display. Transport errors can contain
  // internal details, so only their normalized message is kept, never a stack.
  if (error instanceof AppError) return `${url}: ${error.message}`

  return `${url}: ${toErrorMessage(error)}`
}

function boundWarnings(warnings: readonly string[]): string[] {
  if (warnings.length <= MAX_WARNINGS) return [...warnings]

  return [
    ...warnings.slice(0, MAX_WARNINGS),
    `…and ${warnings.length - MAX_WARNINGS} more issues were not reported.`,
  ]
}
