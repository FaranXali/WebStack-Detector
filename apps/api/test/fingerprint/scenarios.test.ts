import { describe, expect, it } from 'vitest'
import { createDetectionEngine } from '../../src/fingerprint/engine.ts'
import { SCENARIOS } from './scenarios.ts'
import { catalogueRules } from './test-catalogue.ts'

/**
 * Whole-stack accuracy fixtures. Each scenario asserts the complete set of
 * detections, so an unexpected technology is a failure — not just a missing one.
 */
const engine = createDetectionEngine(catalogueRules())

describe.each(SCENARIOS.map((scenario) => [scenario.name, scenario] as const))(
  '%s',
  (_name, scenario) => {
    const detections = engine.detect(scenario.source, scenario.observations)
    const actualSlugs = detections.map((detection) => detection.technology.slug).sort()
    const expectedSlugs = scenario.expected.map((expectation) => expectation.slug).sort()

    it('detects exactly the expected technologies', () => {
      expect(actualSlugs).toEqual(expectedSlugs)
    })

    it.each(scenario.expected.map((expectation) => [expectation.slug, expectation] as const))(
      'reports the expected confidence and version for %s',
      (slug, expectation) => {
        const detection = detections.find((item) => item.technology.slug === slug)
        expect(detection).toBeDefined()

        expect(detection?.confidence.level).toBe(expectation.level)

        if ('version' in expectation) {
          expect(detection?.version.value).toBe(expectation.version)
        }

        if (expectation.versionConflict !== undefined) {
          expect(detection?.version.conflict).toBe(expectation.versionConflict)
        }
      },
    )

    it('gives every detection evidence and a score in range', () => {
      for (const detection of detections) {
        expect(detection.evidence.length).toBeGreaterThan(0)
        expect(detection.confidence.score).toBeGreaterThanOrEqual(1)
        expect(detection.confidence.score).toBeLessThanOrEqual(100)
      }
    })
  },
)
