import { describe, expect, it } from 'vitest'
import { createDetectionEngine } from '../../src/fingerprint/engine'
import { catalogueRules } from '../fingerprint/test-catalogue'
import { ACCURACY_CORPUS } from './corpus'
import { evaluateAccuracy, formatAccuracy } from './metrics'

/**
 * Aggregate accuracy over the labelled corpus.
 *
 * The exact-set test is the strict one; precision and recall state the same
 * result in the vocabulary the blueprint asks for, so a future case that only
 * swaps one technology for another cannot hide behind an unchanged match count.
 */

const engine = createDetectionEngine(catalogueRules())

const report = evaluateAccuracy(
  ACCURACY_CORPUS.map((testCase) => ({
    name: testCase.name,
    expected: testCase.expected,
    actual: engine
      .detect(testCase.source, testCase.observations)
      .map((detection) => detection.technology.slug),
  })),
)

describe('detection accuracy corpus', () => {
  it('covers both sources and includes hard negatives', () => {
    expect(ACCURACY_CORPUS.length).toBeGreaterThanOrEqual(30)
    expect(new Set(ACCURACY_CORPUS.map((testCase) => testCase.source))).toEqual(
      new Set(['WEBSITE', 'GITHUB']),
    )
    expect(
      ACCURACY_CORPUS.filter((testCase) => testCase.expected.length === 0).length,
    ).toBeGreaterThanOrEqual(4)
  })

  it('meets the precision budget', () => {
    expect(report.precision, formatAccuracy(report)).toBeGreaterThanOrEqual(0.95)
  })

  it('meets the recall budget', () => {
    expect(report.recall, formatAccuracy(report)).toBeGreaterThanOrEqual(0.95)
  })

  it('classifies every case exactly, with no swapped detections', () => {
    const mismatches = report.outcomes
      .filter((outcome) => outcome.falsePositives.length > 0 || outcome.falseNegatives.length > 0)
      .map((outcome) => ({
        case: outcome.name,
        falsePositives: outcome.falsePositives,
        falseNegatives: outcome.falseNegatives,
      }))

    expect(mismatches).toEqual([])
  })

  it('has no false positives on the hard-negative cases', () => {
    const negatives = report.outcomes.filter((outcome) => outcome.expected.length === 0)
    const falsePositives = negatives.flatMap((outcome) =>
      outcome.falsePositives.map((slug) => `${outcome.name}: ${slug}`),
    )

    expect(falsePositives).toEqual([])
  })

  it('reports the measured summary', () => {
    // The summary is part of the phase record: it shows the corpus actually
    // measured rather than a threshold that happened to pass.
    console.info(`detection accuracy: ${formatAccuracy(report)}`)
    expect(report.cases).toBe(ACCURACY_CORPUS.length)
    expect(report.exactMatchRate).toBe(1)
  })
})
