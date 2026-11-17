import type { DetectionVersion } from '@stackscan/shared'

/**
 * Version handling follows one rule from the blueprint: report a version only
 * when the evidence contains one, and say so when evidence disagrees.
 *
 * Ranges (`^18.2.0`, `>=4.1`) are not versions. They describe a constraint, so
 * they resolve to "unknown" rather than a number that was never observed.
 */
const PINNED_VERSION = /^\d+(?:\.\d+){0,3}(?:[-+][0-9A-Za-z.-]+)?$/

export interface VersionCandidate {
  version: string
  /** Where the version came from: rule name plus observation source. */
  origin: string
}

/** Normalizes one captured string. Returns null rather than guessing. */
export function normalizeVersion(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim()
  if (!trimmed) return null

  const withoutPrefix = trimmed.replace(/^[vV]/, '')
  return PINNED_VERSION.test(withoutPrefix) ? withoutPrefix : null
}

/**
 * Collapses candidates into a reportable version.
 *
 * - none captured        → unknown, no conflict
 * - one distinct version → that version
 * - two or more distinct → unknown, conflict flagged, candidates preserved
 *
 * Identical versions observed several times are not a conflict; they are the
 * same fact seen twice.
 */
export function resolveVersion(candidates: readonly VersionCandidate[]): DetectionVersion {
  const distinct = [...new Set(candidates.map((candidate) => candidate.version))].sort()

  if (distinct.length === 0) {
    return { value: null, conflict: false, candidates: [] }
  }

  if (distinct.length === 1) {
    return { value: distinct[0] ?? null, conflict: false, candidates: distinct }
  }

  return { value: null, conflict: true, candidates: distinct }
}
