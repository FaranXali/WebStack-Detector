import type { ConfidenceLevel, ObservationType, TechnologyDetection } from './detection'

/**
 * Result of scanning a single web page.
 *
 * Deliberately explicit about what was inspected: a scan of one page is not a
 * scan of the site, and `warnings` says when a resource could not be fetched
 * instead of silently reducing coverage.
 */
export interface WebsiteScanTarget {
  requestedUrl: string
  /** URL after redirects; equals `requestedUrl` when there were none. */
  finalUrl: string
  status: number
  contentType: string | null
  /** Explicit redirect hops, in order. Bounded by the redirect limit. */
  redirects: string[]
}

export interface WebsiteScanResources {
  /** Script URLs referenced by the page. */
  scripts: string[]
  /** Stylesheet URLs referenced by the page. */
  stylesheets: string[]
  /** Stylesheets whose bodies were fetched and searched for markers. */
  stylesheetsInspected: number
}

export interface WebsiteScanResult {
  target: WebsiteScanTarget
  detections: TechnologyDetection[]
  resources: WebsiteScanResources
  /** Non-fatal problems, e.g. a stylesheet that timed out. */
  warnings: string[]
  durationMs: number
}

/** Metadata for a public repository that was analyzed without cloning it. */
export interface GitHubScanTarget {
  requestedUrl: string
  /** Canonical repository URL, derived from the validated input. */
  repositoryUrl: string
  owner: string
  repo: string
  defaultBranch: string
  /** GitHub's primary language, or null when GitHub reports none. */
  language: string | null
}

export interface GitHubScanResources {
  /** Files whose contents were downloaded and parsed, in selection order. */
  analyzedFiles: string[]
  /** Files the tree listed but the scan did not download. */
  skippedFiles: number
  /** True when GitHub truncated the recursive tree response. */
  treeTruncated: boolean
}

export interface GitHubScanResult {
  target: GitHubScanTarget
  detections: TechnologyDetection[]
  resources: GitHubScanResources
  /** Non-fatal problems, e.g. a file that could not be downloaded. */
  warnings: string[]
  durationMs: number
}

// ---------------------------------------------------------------------------
// Persisted scans
// ---------------------------------------------------------------------------

/** Mirrors Prisma's ScanType. Kept as strings so API payloads stay transport-safe. */
export const SCAN_TYPES = ['WEBSITE', 'GITHUB'] as const

export type ScanType = (typeof SCAN_TYPES)[number]

/** Mirrors Prisma's ScanStatus. */
export const SCAN_STATUSES = ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'] as const

export type ScanStatus = (typeof SCAN_STATUSES)[number]

export interface CreateScanRequest {
  type: ScanType
  target: string
}

export interface CreateScanResponse {
  id: string
  type: ScanType
  status: ScanStatus
  /** Canonical target that was stored, which may differ from the submitted text. */
  target: string
  createdAt: string
  /** Relative URL to poll for this scan. */
  statusUrl: string
}

/**
 * Evidence as it is stored in PostgreSQL.
 *
 * The live preview shape also carries the rule's weight and group, which are
 * scoring internals. History keeps what a report needs to explain itself: the
 * mechanism, where it was found, which rule matched, and the exact text.
 */
export interface PersistedEvidence {
  type: ObservationType
  /** Concrete origin: header name, script URL, manifest path, config file… */
  source: string
  /** Human-readable rule name, e.g. "Server header reports Next.js". */
  description: string
  /** The exact matched text. */
  matchedValue: string
}

export interface PersistedDetection {
  technology: {
    id: string
    slug: string
    name: string
    description: string | null
    website: string | null
  }
  /** Null when no version could be determined, or when candidates conflicted. */
  version: string | null
  confidence: {
    score: number
    level: ConfidenceLevel
  }
  evidence: PersistedEvidence[]
}

/**
 * Coverage metadata for a persisted scan.
 *
 * `kind` mirrors the scan type and lets a consumer narrow the union without
 * cross-referencing the parent report.
 */
export interface WebsiteScanMetadata {
  kind: 'WEBSITE'
  requestedUrl: string
  finalUrl: string
  status: number
  contentType: string | null
  redirects: string[]
  scripts: string[]
  stylesheets: string[]
  stylesheetsInspected: number
  warnings: string[]
  durationMs: number
}

export interface GitHubScanMetadata {
  kind: 'GITHUB'
  requestedUrl: string
  repositoryUrl: string
  owner: string
  repo: string
  defaultBranch: string
  language: string | null
  analyzedFiles: string[]
  skippedFiles: number
  treeTruncated: boolean
  warnings: string[]
  durationMs: number
}

export type ScanMetadata = WebsiteScanMetadata | GitHubScanMetadata

/** A failure that is safe to show to the scan's owner. */
export interface ScanFailure {
  /** Stable machine-readable code, e.g. `github_rate_limited`. */
  code: string
  /** Bounded, human-readable explanation. Never a stack trace. */
  message: string
}

export interface ScanReport {
  id: string
  type: ScanType
  status: ScanStatus
  /** Canonical target stored when the scan was created. */
  target: string
  createdAt: string
  startedAt: string | null
  completedAt: string | null
  metadata: ScanMetadata | null
  error: ScanFailure | null
  detections: PersistedDetection[]
}

/** One row in the scan history. Deliberately smaller than a full report. */
export interface ScanSummary {
  id: string
  type: ScanType
  status: ScanStatus
  target: string
  createdAt: string
  completedAt: string | null
  /** Number of technologies found; always 0 until the scan completes. */
  detectionCount: number
  /** Set only for terminal failures. */
  errorCode: string | null
}

export interface ScanListResponse {
  scans: ScanSummary[]
  /** Pass as `cursor` to fetch the next page; null on the last page. */
  nextCursor: string | null
}
