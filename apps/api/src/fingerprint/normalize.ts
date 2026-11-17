import type { Observation } from '@stackscan/shared'

/**
 * Scanners hand the engine observations, not raw responses. Normalization is the
 * last place where sizes and duplicates are bounded, so a pathological page or
 * repository cannot turn one scan into unbounded work or an enormous report.
 */
export const MAX_OBSERVATIONS = 5_000
export const MAX_HTML_LENGTH = 1_000_000
export const MAX_CSS_LENGTH = 500_000
/** Single scalar fields (header values, specifiers, config values). */
export const MAX_FIELD_LENGTH = 4_000

export interface NormalizeOptions {
  maxObservations?: number
  maxHtmlLength?: number
  maxCssLength?: number
  maxFieldLength?: number
}

interface Limits {
  maxObservations: number
  maxHtmlLength: number
  maxCssLength: number
  maxFieldLength: number
}

function resolveLimits(options: NormalizeOptions): Limits {
  return {
    maxObservations: options.maxObservations ?? MAX_OBSERVATIONS,
    maxHtmlLength: options.maxHtmlLength ?? MAX_HTML_LENGTH,
    maxCssLength: options.maxCssLength ?? MAX_CSS_LENGTH,
    maxFieldLength: options.maxFieldLength ?? MAX_FIELD_LENGTH,
  }
}

function truncate(value: string, limit: number): string {
  return value.length <= limit ? value : value.slice(0, limit)
}

function clean(value: string, limit: number): string {
  return truncate(value.trim(), limit)
}

/**
 * Lower-cases header names, trims fields, truncates oversized bodies, drops empty
 * observations and de-duplicates identical ones. Order is preserved so the first
 * N evidence entries stay predictable.
 */
export function normalizeObservations(
  input: readonly Observation[],
  options: NormalizeOptions = {},
): Observation[] {
  const limits = resolveLimits(options)
  const seen = new Set<string>()
  const result: Observation[] = []

  for (const observation of input) {
    const normalized = normalizeObservation(observation, limits)
    if (normalized === null) continue

    const key = observationKey(normalized)
    if (seen.has(key)) continue

    seen.add(key)
    result.push(normalized)

    if (result.length >= limits.maxObservations) break
  }

  return result
}

function normalizeObservation(observation: Observation, limits: Limits): Observation | null {
  switch (observation.type) {
    case 'HTTP_HEADER': {
      const name = observation.name.trim().toLowerCase()
      if (name.length === 0) return null

      return {
        type: 'HTTP_HEADER',
        name,
        value: clean(observation.value, limits.maxFieldLength),
        source: clean(observation.source, limits.maxFieldLength),
      }
    }

    case 'HTML_PATTERN': {
      const html = truncate(observation.html, limits.maxHtmlLength)
      if (html.trim().length === 0) return null

      return {
        type: 'HTML_PATTERN',
        html,
        source: clean(observation.source, limits.maxFieldLength),
      }
    }

    case 'JS_GLOBAL': {
      const name = clean(observation.name, limits.maxFieldLength)
      if (name.length === 0) return null

      return { type: 'JS_GLOBAL', name, source: clean(observation.source, limits.maxFieldLength) }
    }

    case 'SCRIPT_SOURCE': {
      const url = clean(observation.url, limits.maxFieldLength)
      if (url.length === 0) return null

      return {
        type: 'SCRIPT_SOURCE',
        url,
        source: clean(observation.source, limits.maxFieldLength),
      }
    }

    case 'CSS_SOURCE': {
      const url = clean(observation.url, limits.maxFieldLength)
      if (url.length === 0) return null

      const content =
        observation.content === undefined || observation.content.trim().length === 0
          ? undefined
          : truncate(observation.content, limits.maxCssLength)

      return {
        type: 'CSS_SOURCE',
        url,
        // exactOptionalPropertyTypes is off, so omitting the key is the same as
        // undefined here; omitting keeps the observation serializable.
        ...(content === undefined ? {} : { content }),
        source: clean(observation.source, limits.maxFieldLength),
      }
    }

    case 'DEPENDENCY_MANIFEST': {
      const file = clean(observation.file, limits.maxFieldLength)
      const dependency = clean(observation.dependency, limits.maxFieldLength)
      if (file.length === 0 || dependency.length === 0) return null

      const version =
        observation.version === null || observation.version.trim().length === 0
          ? null
          : clean(observation.version, limits.maxFieldLength)

      return {
        type: 'DEPENDENCY_MANIFEST',
        file,
        dependency,
        version,
        source: clean(observation.source, limits.maxFieldLength),
      }
    }

    case 'SOURCE_IMPORT': {
      const specifier = clean(observation.specifier, limits.maxFieldLength)
      if (specifier.length === 0) return null

      return {
        type: 'SOURCE_IMPORT',
        specifier,
        file: clean(observation.file, limits.maxFieldLength),
        source: clean(observation.source, limits.maxFieldLength),
      }
    }

    case 'FRAMEWORK_CONFIG': {
      const file = clean(observation.file, limits.maxFieldLength)
      if (file.length === 0) return null

      return {
        type: 'FRAMEWORK_CONFIG',
        file,
        key: clean(observation.key, limits.maxFieldLength),
        value: clean(observation.value, limits.maxFieldLength),
        source: clean(observation.source, limits.maxFieldLength),
      }
    }
  }
}

function observationKey(observation: Observation): string {
  switch (observation.type) {
    case 'HTTP_HEADER':
      return ['H', observation.name, observation.value, observation.source].join('\u0000')
    case 'HTML_PATTERN':
      // Hashing the whole document would still read it; the source identifies
      // the document, and scanners emit one HTML observation per document.
      return ['M', observation.source, observation.html.length].join('\u0000')
    case 'JS_GLOBAL':
      return ['J', observation.name, observation.source].join('\u0000')
    case 'SCRIPT_SOURCE':
      return ['S', observation.url, observation.source].join('\u0000')
    case 'CSS_SOURCE':
      return ['C', observation.url, observation.content?.length ?? 0, observation.source].join(
        '\u0000',
      )
    case 'DEPENDENCY_MANIFEST':
      return [
        'D',
        observation.file,
        observation.dependency,
        observation.version ?? '',
        observation.source,
      ].join('\u0000')
    case 'SOURCE_IMPORT':
      return ['I', observation.specifier, observation.file, observation.source].join('\u0000')
    case 'FRAMEWORK_CONFIG':
      return ['F', observation.file, observation.key, observation.value, observation.source].join(
        '\u0000',
      )
  }
}

/** Bounds a value for display in evidence rows. */
export function truncateMatchedValue(value: string, limit = 200): string {
  const trimmed = value.trim()
  return trimmed.length <= limit ? trimmed : `${trimmed.slice(0, limit - 1)}…`
}
