import type { ConfidenceLevel, ObservationType } from '@stackscan/shared'

/**
 * Confidence is a heuristic weight of the evidence, not a probability.
 *
 * The starting weights rank mechanisms by how hard the signal is to inherit or
 * fake: a manifest declaration is explicit, an HTML marker can be copied or left
 * behind by a template. They are defaults, not truth — override them per rule or
 * per engine when reality disagrees.
 */
export const DEFAULT_WEIGHTS: Record<ObservationType, number> = {
  DEPENDENCY_MANIFEST: 45,
  SOURCE_IMPORT: 35,
  FRAMEWORK_CONFIG: 35,
  JS_GLOBAL: 35,
  HTTP_HEADER: 30,
  SCRIPT_SOURCE: 25,
  CSS_SOURCE: 25,
  HTML_PATTERN: 20,
}

export interface ConfidenceThresholds {
  /** At or above this score the detection is HIGH. */
  high: number
  /** At or above this score (and below `high`) the detection is MEDIUM. */
  medium: number
}

export const DEFAULT_THRESHOLDS: ConfidenceThresholds = {
  high: 70,
  medium: 40,
}

export interface ScoredEvidence {
  group: string
  weight: number
}

export interface ConfidenceResult {
  score: number
  level: ConfidenceLevel
}

/**
 * Sums the best weight per correlation group, capped at 100.
 *
 * Grouping is what stops correlated proof from inflating a score: forty script
 * URLs matching one Next.js rule, or three rules that all read the same markup,
 * count once.
 */
export function scoreEvidence(
  evidence: readonly ScoredEvidence[],
  thresholds: ConfidenceThresholds = DEFAULT_THRESHOLDS,
): ConfidenceResult {
  const bestByGroup = new Map<string, number>()

  for (const item of evidence) {
    const current = bestByGroup.get(item.group) ?? 0
    if (item.weight > current) {
      bestByGroup.set(item.group, item.weight)
    }
  }

  let score = 0
  for (const weight of bestByGroup.values()) {
    score += weight
  }

  const bounded = Math.min(100, Math.max(0, Math.round(score)))

  return { score: bounded, level: confidenceLevel(bounded, thresholds) }
}

export function confidenceLevel(
  score: number,
  thresholds: ConfidenceThresholds = DEFAULT_THRESHOLDS,
): ConfidenceLevel {
  if (score >= thresholds.high) return 'HIGH'
  if (score >= thresholds.medium) return 'MEDIUM'
  return 'LOW'
}

/** Throws on a configuration that would make levels unreachable or inverted. */
export function assertThresholds(thresholds: ConfidenceThresholds): void {
  const { high, medium } = thresholds

  if (!Number.isInteger(high) || !Number.isInteger(medium)) {
    throw new RangeError('Confidence thresholds must be integers')
  }

  if (medium < 1 || high > 100 || medium >= high) {
    throw new RangeError(
      `Invalid confidence thresholds: medium ${medium}, high ${high}. ` +
        'Expected 1 <= medium < high <= 100.',
    )
  }
}
