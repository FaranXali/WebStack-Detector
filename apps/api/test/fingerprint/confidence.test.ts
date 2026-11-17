import { describe, expect, it } from 'vitest'
import {
  assertThresholds,
  confidenceLevel,
  DEFAULT_THRESHOLDS,
  DEFAULT_WEIGHTS,
  scoreEvidence,
} from '../../src/fingerprint/confidence.ts'

describe('scoreEvidence', () => {
  it('scores zero when there is no evidence', () => {
    expect(scoreEvidence([])).toEqual({ score: 0, level: 'LOW' })
  })

  it('counts a correlation group once, at its highest weight', () => {
    const result = scoreEvidence([
      { group: 'react-markup', weight: 20 },
      { group: 'react-markup', weight: 35 },
      { group: 'react-script', weight: 25 },
    ])

    expect(result.score).toBe(60)
    expect(result.level).toBe('MEDIUM')
  })

  it('caps the score at 100', () => {
    expect(
      scoreEvidence([
        { group: 'a', weight: 45 },
        { group: 'b', weight: 45 },
        { group: 'c', weight: 45 },
      ]).score,
    ).toBe(100)
  })

  it('maps scores to the documented bands', () => {
    expect(scoreEvidence([{ group: 'a', weight: 69 }]).level).toBe('MEDIUM')
    expect(scoreEvidence([{ group: 'a', weight: 70 }]).level).toBe('HIGH')
    expect(scoreEvidence([{ group: 'a', weight: 39 }]).level).toBe('LOW')
    expect(scoreEvidence([{ group: 'a', weight: 40 }]).level).toBe('MEDIUM')
  })

  it('honours custom thresholds', () => {
    const relaxed = { high: 40, medium: 20 }
    expect(scoreEvidence([{ group: 'a', weight: 45 }], relaxed).level).toBe('HIGH')
    expect(scoreEvidence([{ group: 'a', weight: 25 }], relaxed).level).toBe('MEDIUM')
  })
})

describe('confidenceLevel', () => {
  it('uses the default bands', () => {
    expect(confidenceLevel(0)).toBe('LOW')
    expect(confidenceLevel(DEFAULT_THRESHOLDS.medium)).toBe('MEDIUM')
    expect(confidenceLevel(DEFAULT_THRESHOLDS.high)).toBe('HIGH')
  })
})

describe('assertThresholds', () => {
  it('accepts an ordered range', () => {
    expect(() => assertThresholds({ high: 70, medium: 40 })).not.toThrow()
  })

  it('rejects inverted, non-integer or out-of-range thresholds', () => {
    expect(() => assertThresholds({ high: 40, medium: 70 })).toThrow(RangeError)
    expect(() => assertThresholds({ high: 70, medium: 0 })).toThrow(RangeError)
    expect(() => assertThresholds({ high: 101, medium: 40 })).toThrow(RangeError)
    expect(() => assertThresholds({ high: 70.5, medium: 40 })).toThrow(RangeError)
    expect(() => assertThresholds({ high: 70, medium: 70 })).toThrow(RangeError)
  })
})

describe('weights', () => {
  it('ranks explicit declarations above markup markers', () => {
    expect(DEFAULT_WEIGHTS.DEPENDENCY_MANIFEST).toBeGreaterThan(DEFAULT_WEIGHTS.HTML_PATTERN)
    expect(DEFAULT_WEIGHTS.JS_GLOBAL).toBeGreaterThan(DEFAULT_WEIGHTS.HTML_PATTERN)
    expect(DEFAULT_WEIGHTS.HTTP_HEADER).toBeGreaterThan(DEFAULT_WEIGHTS.SCRIPT_SOURCE)
  })
})
