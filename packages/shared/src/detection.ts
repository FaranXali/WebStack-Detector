/**
 * The contract between the scanners and the fingerprint engine.
 *
 * Both the website scanner and the GitHub analyzer reduce whatever they fetched
 * into the observation shapes below. The engine never sees raw HTML, a GitHub
 * tree or an HTTP response, which is what allows one rule set to serve both
 * inputs and keeps detection testable without any network access.
 *
 * These types are transport-safe on purpose: a detection result is intended to
 * become an API payload, so it contains no class instances, functions or dates.
 */

/** The eight mechanisms from blueprint §6. Mirrors Prisma's FingerprintType. */
export const OBSERVATION_TYPES = [
  'HTTP_HEADER',
  'HTML_PATTERN',
  'JS_GLOBAL',
  'SCRIPT_SOURCE',
  'CSS_SOURCE',
  'DEPENDENCY_MANIFEST',
  'SOURCE_IMPORT',
  'FRAMEWORK_CONFIG',
] as const

export type ObservationType = (typeof OBSERVATION_TYPES)[number]

/** Inputs a rule can apply to. Mirrors Prisma's FingerprintSource minus BOTH. */
export const SCAN_SOURCES = ['WEBSITE', 'GITHUB'] as const

export type ScanSource = (typeof SCAN_SOURCES)[number]

export const CONFIDENCE_LEVELS = ['HIGH', 'MEDIUM', 'LOW'] as const

export type ConfidenceLevel = (typeof CONFIDENCE_LEVELS)[number]

interface ObservationBase {
  /**
   * Concrete origin of the observation, shown as the evidence "source":
   * `headers.x-powered-by`, a script URL, `package.json`, `src/app/page.tsx`.
   */
  source: string
}

export interface HeaderObservation extends ObservationBase {
  type: 'HTTP_HEADER'
  /** Lower-case header name. */
  name: string
  value: string
}

export interface HtmlObservation extends ObservationBase {
  type: 'HTML_PATTERN'
  /** Markup to scan. Scanners cap its length before it reaches the engine. */
  html: string
}

export interface JsGlobalObservation extends ObservationBase {
  type: 'JS_GLOBAL'
  /** Global variable present at runtime, e.g. `React`. Case-sensitive. */
  name: string
}

export interface ScriptObservation extends ObservationBase {
  type: 'SCRIPT_SOURCE'
  url: string
}

export interface CssObservation extends ObservationBase {
  type: 'CSS_SOURCE'
  url: string
  /** Stylesheet body when the scanner fetched it. Used only by rules that ask. */
  content?: string
}

export interface ManifestObservation extends ObservationBase {
  type: 'DEPENDENCY_MANIFEST'
  /** Manifest path, e.g. `package.json`, `requirements.txt`. */
  file: string
  dependency: string
  /** Declared version, when the manifest states one. */
  version: string | null
}

export interface SourceImportObservation extends ObservationBase {
  type: 'SOURCE_IMPORT'
  /** Module specifier as written, e.g. `@nestjs/common`, `node:fs`. */
  specifier: string
  /** File that performs the import. */
  file: string
}

export interface FrameworkConfigObservation extends ObservationBase {
  type: 'FRAMEWORK_CONFIG'
  /** Config file path, e.g. `vite.config.ts`, `application.yml`. */
  file: string
  /** Configuration key or section, when the scanner extracted one. */
  key: string
  /** Value or raw fragment associated with the key. */
  value: string
}

export type Observation =
  | HeaderObservation
  | HtmlObservation
  | JsGlobalObservation
  | ScriptObservation
  | CssObservation
  | ManifestObservation
  | SourceImportObservation
  | FrameworkConfigObservation

/** One reason the engine believes a technology is present. */
export interface DetectionEvidence {
  /** Rule id, so the row can be linked back to Fingerprint on persistence. */
  fingerprintId: string
  fingerprintName: string
  type: ObservationType
  /** Correlation key: rules in one group count once toward the score. */
  group: string
  weight: number
  /** The exact matched text, bounded so evidence stays displayable. */
  matchedValue: string
  /** Concrete origin from the observation. */
  source: string
  version: string | null
}

/**
 * Version reporting is deliberately explicit about what is unknown.
 * `value` is null when nothing was captured or when candidates disagreed;
 * `conflict` says which of the two happened.
 */
export interface DetectionVersion {
  value: string | null
  conflict: boolean
  /** Distinct versions seen, sorted. Empty when no reliable version was found. */
  candidates: string[]
}

export interface TechnologyDetection {
  technology: {
    /** Database id of the technology. */
    id: string
    slug: string
    name: string
  }
  version: DetectionVersion
  /** Heuristic score (0-100) and its band, not a probability. */
  confidence: {
    score: number
    level: ConfidenceLevel
  }
  evidence: DetectionEvidence[]
}
