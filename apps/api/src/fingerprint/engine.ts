import type {
  DetectionEvidence,
  Observation,
  ObservationType,
  ScanSource,
  TechnologyDetection,
} from '@stackscan/shared'
import {
  assertThresholds,
  DEFAULT_THRESHOLDS,
  scoreEvidence,
  type ConfidenceThresholds,
} from './confidence'
import { compileRule, type CompiledRule } from './matcher'
import { normalizeObservations, type NormalizeOptions } from './normalize'
import type { FingerprintRule } from './rule-schema'
import { resolveVersion, type VersionCandidate } from './version'

export interface DetectionEngineOptions {
  /** Overrides the mechanism defaults for every rule of that type. */
  weights?: Partial<Record<ObservationType, number>>
  thresholds?: ConfidenceThresholds
  /** How many matched observations to keep as evidence per rule. */
  maxEvidencePerRule?: number
  /** Size caps applied before matching. */
  normalization?: NormalizeOptions
}

export interface DetectionEngine {
  /** Number of compiled rules, useful for diagnostics and the System screen. */
  readonly ruleCount: number
  detect(source: ScanSource, observations: readonly Observation[]): TechnologyDetection[]
}

interface Aggregate {
  rule: FingerprintRule
  evidence: DetectionEvidence[]
  candidates: VersionCandidate[]
}

const DEFAULT_MAX_EVIDENCE_PER_RULE = 3

/**
 * A pure, synchronous detector. It performs no I/O and imports nothing from
 * Prisma, Fastify or the scanners, which is what makes it shared by both inputs
 * and testable with plain objects.
 */
export function createDetectionEngine(
  rules: readonly FingerprintRule[],
  options: DetectionEngineOptions = {},
): DetectionEngine {
  const thresholds = options.thresholds ?? DEFAULT_THRESHOLDS
  assertThresholds(thresholds)

  const weightOverrides = options.weights ?? {}
  for (const [type, weight] of Object.entries(weightOverrides)) {
    if (weight === undefined) continue

    if (!Number.isInteger(weight) || weight < 1 || weight > 100) {
      throw new RangeError(`Invalid weight for ${type}: ${String(weight)} (expected 1-100)`)
    }
  }

  const maxEvidencePerRule = options.maxEvidencePerRule ?? DEFAULT_MAX_EVIDENCE_PER_RULE
  if (!Number.isInteger(maxEvidencePerRule) || maxEvidencePerRule < 1) {
    throw new RangeError('maxEvidencePerRule must be a positive integer')
  }

  const compiled: CompiledRule[] = rules.map(compileRule)

  return {
    ruleCount: compiled.length,

    detect(source: ScanSource, observations: readonly Observation[]): TechnologyDetection[] {
      const normalized = normalizeObservations(observations, options.normalization)
      const byType = groupByType(normalized)
      const aggregates = new Map<string, Aggregate>()

      for (const { rule, match } of compiled) {
        // A BOTH rule applies to both scanners; everything else is targeted.
        if (rule.source !== 'BOTH' && rule.source !== source) continue

        const relevant = byType.get(rule.type)
        if (relevant === undefined) continue

        const matches = match(relevant)
        if (matches.length === 0) continue

        let aggregate = aggregates.get(rule.technology.id)
        if (aggregate === undefined) {
          aggregate = { rule, evidence: [], candidates: [] }
          aggregates.set(rule.technology.id, aggregate)
        }

        const weight = weightOverrides[rule.type] ?? rule.weight

        for (const matched of matches.slice(0, maxEvidencePerRule)) {
          aggregate.evidence.push({
            fingerprintId: rule.id,
            fingerprintName: rule.name,
            type: rule.type,
            group: rule.group,
            weight,
            matchedValue: matched.matchedValue,
            source: matched.source,
            version: matched.version,
          })
        }

        // Versions come from every match, not only the ones kept as evidence:
        // a conflict must not disappear because evidence was truncated.
        for (const matched of matches) {
          if (matched.version !== null) {
            aggregate.candidates.push({
              version: matched.version,
              origin: `${rule.name} (${matched.source})`,
            })
          }
        }
      }

      const detections: TechnologyDetection[] = []

      for (const aggregate of aggregates.values()) {
        const confidence = scoreEvidence(aggregate.evidence, thresholds)

        detections.push({
          technology: aggregate.rule.technology,
          version: resolveVersion(aggregate.candidates),
          confidence,
          evidence: aggregate.evidence.sort(
            (left, right) =>
              right.weight - left.weight ||
              left.fingerprintName.localeCompare(right.fingerprintName),
          ),
        })
      }

      return detections.sort(
        (left, right) =>
          right.confidence.score - left.confidence.score ||
          left.technology.name.localeCompare(right.technology.name),
      )
    },
  }
}

function groupByType(observations: readonly Observation[]): Map<ObservationType, Observation[]> {
  const groups = new Map<ObservationType, Observation[]>()

  for (const observation of observations) {
    const existing = groups.get(observation.type)
    if (existing === undefined) {
      groups.set(observation.type, [observation])
    } else {
      existing.push(observation)
    }
  }

  return groups
}
