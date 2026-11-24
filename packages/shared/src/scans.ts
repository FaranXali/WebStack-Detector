import type { TechnologyDetection } from './detection'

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
