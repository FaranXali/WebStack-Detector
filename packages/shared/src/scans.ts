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
