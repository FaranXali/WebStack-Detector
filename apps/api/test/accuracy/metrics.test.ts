import { describe, expect, it } from 'vitest'
import { evaluateAccuracy, formatAccuracy } from './metrics'

describe('evaluateAccuracy', () => {
  it('scores a perfect classification as 100% precision and recall', () => {
    const report = evaluateAccuracy([
      { name: 'perfect', expected: ['react', 'nextjs'], actual: ['nextjs', 'react'] },
    ])

    expect(report).toMatchObject({
      cases: 1,
      truePositives: 2,
      falsePositives: 0,
      falseNegatives: 0,
      precision: 1,
      recall: 1,
      f1: 1,
      exactMatches: 1,
      exactMatchRate: 1,
    })
    expect(formatAccuracy(report)).toContain('precision 100.0%')
  })

  it('counts an unexpected detection as a false positive', () => {
    const report = evaluateAccuracy([{ name: 'over-detect', expected: [], actual: ['bootstrap'] }])

    expect(report).toMatchObject({
      truePositives: 0,
      falsePositives: 1,
      falseNegatives: 0,
      precision: 0,
      // No expected technologies means nothing could be missed.
      recall: 1,
      f1: 0,
      exactMatches: 0,
    })
  })

  it('counts a missing detection as a false negative', () => {
    const report = evaluateAccuracy([{ name: 'under-detect', expected: ['wordpress'], actual: [] }])

    expect(report).toMatchObject({
      truePositives: 0,
      falsePositives: 0,
      falseNegatives: 1,
      precision: 1,
      recall: 0,
      f1: 0,
      exactMatches: 0,
    })
  })

  it('computes precision, recall and F1 for a mixed case', () => {
    const report = evaluateAccuracy([{ name: 'mixed', expected: ['a', 'b'], actual: ['b', 'c'] }])

    expect(report.truePositives).toBe(1)
    expect(report.falsePositives).toBe(1)
    expect(report.falseNegatives).toBe(1)
    expect(report.precision).toBe(0.5)
    expect(report.recall).toBe(0.5)
    expect(report.f1).toBe(0.5)
  })

  it('deduplicates repeated slugs before scoring', () => {
    const report = evaluateAccuracy([
      { name: 'duplicates', expected: ['a', 'a'], actual: ['a', 'a', 'b'] },
    ])

    expect(report.truePositives).toBe(1)
    expect(report.falsePositives).toBe(1)
    expect(report.falseNegatives).toBe(0)
  })

  it('defines an empty corpus as vacuously perfect', () => {
    const report = evaluateAccuracy([])

    expect(report).toMatchObject({
      cases: 0,
      precision: 1,
      recall: 1,
      exactMatchRate: 1,
    })
  })
})
