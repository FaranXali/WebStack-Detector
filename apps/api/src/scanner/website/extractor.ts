import type { Observation } from '@stackscan/shared'
import { parse, type HTMLElement } from 'node-html-parser'
import type { FetchedPage } from './fetcher'

/**
 * Turns one fetched document into normalized observations.
 *
 * This is the only module that understands HTML. The engine receives headers,
 * markup and resolved resource URLs, so a change in markup handling cannot
 * change scoring rules.
 */

/** Resources beyond this are not reported; a page is not a crawl. */
export const MAX_RESOURCES = 200

/**
 * `set-cookie` is not markup metadata: it is authentication material that may
 * belong to the person who submitted the URL. It must never reach the detection
 * engine, a log line or an API response.
 */
const OMITTED_HEADERS = new Set(['set-cookie', 'set-cookie2'])

export interface ExtractedDocument {
  observations: Observation[]
  /** Absolute, de-duplicated script URLs found in the page. */
  scripts: string[]
  /** Absolute, de-duplicated stylesheet URLs found in the page. */
  stylesheets: string[]
  /** Non-fatal extraction notes, e.g. resource lists were truncated. */
  warnings: string[]
}

export function extractDocument(page: FetchedPage): ExtractedDocument {
  const warnings: string[] = []
  const observations: Observation[] = []

  for (const [name, value] of Object.entries(page.headers)) {
    if (OMITTED_HEADERS.has(name)) continue
    observations.push({ type: 'HTTP_HEADER', name, value, source: `headers.${name}` })
  }

  // `blockTextElements` keeps `<script>` and `<style>` bodies as text instead
  // of parsing their contents as markup, which would corrupt the document.
  const root = parse(page.body, {
    comment: false,
    blockTextElements: { script: true, style: true, noscript: true },
  })

  const base = readBaseUrl(root, page.finalUrl)

  const scripts = collectResources(
    root.querySelectorAll('script[src]'),
    'src',
    base,
    'script',
    warnings,
  )

  const stylesheets = collectResources(
    root.querySelectorAll('link[href]').filter((element) =>
      // `rel` is a space-separated token list: `preload stylesheet` counts,
      // and so does `alternate stylesheet`.
      element.getAttribute('rel')?.toLowerCase().split(/\s+/).includes('stylesheet'),
    ),
    'href',
    base,
    'stylesheet',
    warnings,
  )

  // The raw document is one observation. Rules search markup for framework
  // markers such as `__NEXT_DATA__` or `ng-version="17.2.0"`, and the engine
  // caps the size before matching.
  observations.push({ type: 'HTML_PATTERN', html: page.body, source: page.finalUrl })

  for (const url of scripts) {
    observations.push({ type: 'SCRIPT_SOURCE', url, source: url })
  }

  // Stylesheets are emitted by the scan step, not here: it knows whether the
  // body was fetched and must not create a second observation without content
  // for the same URL.
  return { observations, scripts, stylesheets, warnings }
}

/**
 * Notes that the document declares a different base URL.
 *
 * Following `<base href>` matters for relative asset paths, but only an absolute
 * http(s) base is usable; anything else falls back to the final document URL.
 */
function readBaseUrl(root: HTMLElement, documentUrl: string): string {
  const href = root.querySelector('base[href]')?.getAttribute('href')?.trim()

  if (href === undefined || href.length === 0) return documentUrl

  try {
    const candidate = new URL(href, documentUrl)
    return candidate.protocol === 'http:' || candidate.protocol === 'https:'
      ? candidate.toString()
      : documentUrl
  } catch {
    return documentUrl
  }
}

function collectResources(
  elements: readonly HTMLElement[],
  attribute: 'src' | 'href',
  baseUrl: string,
  label: 'script' | 'stylesheet',
  warnings: string[],
): string[] {
  const urls = new Set<string>()

  for (const element of elements) {
    const raw = element.getAttribute(attribute)?.trim()
    if (raw === undefined || raw.length === 0) continue

    let resolved: URL
    try {
      resolved = new URL(raw, baseUrl)
    } catch {
      continue
    }

    // `data:`, `blob:` and `javascript:` resources cannot be fetched by the
    // scanner; including them would only add unfetchable evidence.
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue

    resolved.hash = ''
    urls.add(resolved.toString())

    if (urls.size >= MAX_RESOURCES) {
      warnings.push(
        `Only the first ${MAX_RESOURCES} ${label} URLs were considered; the page references more.`,
      )
      break
    }
  }

  return [...urls]
}
