import type { Observation } from '@stackscan/shared'
import { describe, expect, it } from 'vitest'
import { createDetectionEngine } from '../../src/fingerprint/engine.ts'
import {
  parseFingerprintRule,
  resolveRule,
  type RuleConfigInput,
} from '../../src/fingerprint/rule-schema.ts'

let counter = 0

function makeRule(slug: string, input: RuleConfigInput) {
  counter += 1

  return resolveRule(parseFingerprintRule(input), {
    id: `rule-${String(counter)}`,
    technology: { id: `tech:${slug}`, slug, name: slug },
  })
}

function header(name: string, value: string): Observation {
  return { type: 'HTTP_HEADER', name, value, source: `headers.${name}` }
}

function script(url: string): Observation {
  return { type: 'SCRIPT_SOURCE', url, source: 'https://example.com/' }
}

describe('createDetectionEngine', () => {
  it('exposes the compiled rule count', () => {
    const engine = createDetectionEngine([
      makeRule('a', { name: 'a', type: 'JS_GLOBAL', source: 'WEBSITE', global: 'A' }),
      makeRule('b', { name: 'b', type: 'JS_GLOBAL', source: 'GITHUB', global: 'B' }),
    ])

    expect(engine.ruleCount).toBe(2)
  })

  it('returns nothing for empty or unrelated observations', () => {
    const engine = createDetectionEngine([
      makeRule('react', {
        name: 'react-global',
        type: 'JS_GLOBAL',
        source: 'WEBSITE',
        global: 'React',
      }),
    ])

    expect(engine.detect('WEBSITE', [])).toEqual([])
    expect(engine.detect('WEBSITE', [header('server', 'nginx')])).toEqual([])
  })

  it('applies rules according to their source', () => {
    const engine = createDetectionEngine([
      makeRule('express', {
        name: 'express-header',
        type: 'HTTP_HEADER',
        source: 'WEBSITE',
        header: 'x-powered-by',
        pattern: '^Express$',
      }),
      makeRule('express-gh', {
        name: 'express-manifest',
        type: 'DEPENDENCY_MANIFEST',
        source: 'GITHUB',
        file: 'package\\.json$',
        dependency: 'express',
      }),
      makeRule('both', { name: 'both-rule', type: 'JS_GLOBAL', source: 'BOTH', global: 'Both' }),
    ])

    const observations: Observation[] = [
      header('x-powered-by', 'Express'),
      { type: 'JS_GLOBAL', name: 'Both', source: 'window' },
    ]

    const website = engine.detect('WEBSITE', observations)
    expect(website.map((detection) => detection.technology.slug).sort()).toEqual([
      'both',
      'express',
    ])

    const github = engine.detect('GITHUB', observations)
    expect(github.map((detection) => detection.technology.slug)).toEqual(['both'])
  })

  it('keeps at most three evidence rows per rule but scores the rule once', () => {
    const engine = createDetectionEngine([
      makeRule('nextjs', {
        name: 'next-static',
        type: 'SCRIPT_SOURCE',
        source: 'WEBSITE',
        pattern: '/_next/static/',
      }),
    ])

    const [detection] = engine.detect(
      'WEBSITE',
      Array.from({ length: 5 }, (_, index) =>
        script(`https://example.com/_next/static/${String(index)}.js`),
      ),
    )

    expect(detection?.evidence).toHaveLength(3)
    expect(detection?.confidence).toEqual({ score: 25, level: 'LOW' })
  })

  it('de-duplicates identical observations before matching', () => {
    const engine = createDetectionEngine([
      makeRule('jquery', {
        name: 'jquery-script',
        type: 'SCRIPT_SOURCE',
        source: 'WEBSITE',
        pattern: 'jquery',
      }),
    ])

    const duplicated = script('https://example.com/jquery-3.7.1.min.js')
    const [detection] = engine.detect('WEBSITE', [duplicated, duplicated])

    expect(detection?.evidence).toHaveLength(1)
  })

  it('counts two rules in one group once toward the score', () => {
    const engine = createDetectionEngine([
      makeRule('react', {
        name: 'react-markup-a',
        type: 'HTML_PATTERN',
        source: 'WEBSITE',
        pattern: 'data-reactroot',
        group: 'react-markup',
      }),
      makeRule('react', {
        name: 'react-markup-b',
        type: 'HTML_PATTERN',
        source: 'WEBSITE',
        pattern: 'data-reactid',
        group: 'react-markup',
      }),
    ])

    const [detection] = engine.detect('WEBSITE', [
      { type: 'HTML_PATTERN', html: 'data-reactroot data-reactid', source: 'page' },
    ])

    expect(detection?.evidence).toHaveLength(2)
    // Both weight 20, same group: 20, not 40.
    expect(detection?.confidence.score).toBe(20)
  })

  it('sorts detections by score, then name', () => {
    const engine = createDetectionEngine([
      makeRule('weak', { name: 'weak', type: 'JS_GLOBAL', source: 'WEBSITE', global: 'Weak' }),
      makeRule('strong', {
        name: 'strong',
        type: 'JS_GLOBAL',
        source: 'WEBSITE',
        global: 'Strong',
        weight: 80,
      }),
    ])

    const detections = engine.detect('WEBSITE', [
      { type: 'JS_GLOBAL', name: 'Weak', source: 'window' },
      { type: 'JS_GLOBAL', name: 'Strong', source: 'window' },
    ])

    expect(detections.map((detection) => detection.technology.slug)).toEqual(['strong', 'weak'])
  })

  it('reports conflicting versions with null and candidates', () => {
    const engine = createDetectionEngine([
      makeRule('jquery', {
        name: 'jquery-script',
        type: 'SCRIPT_SOURCE',
        source: 'WEBSITE',
        pattern: 'jquery-(\\d+\\.\\d+\\.\\d+)',
        version: { from: 'match', group: 1 },
      }),
    ])

    const [detection] = engine.detect('WEBSITE', [
      script('https://example.com/jquery-3.7.1.min.js'),
      script('https://example.com/legacy/jquery-3.6.0.min.js'),
    ])

    expect(detection?.version).toEqual({
      value: null,
      conflict: true,
      candidates: ['3.6.0', '3.7.1'],
    })
  })

  it('allows weights and thresholds to be tuned without touching rules', () => {
    const rule = makeRule('express', {
      name: 'express-header',
      type: 'HTTP_HEADER',
      source: 'WEBSITE',
      header: 'x-powered-by',
      pattern: '^Express$',
    })

    const defaultEngine = createDetectionEngine([rule])
    const tunedEngine = createDetectionEngine([rule], {
      weights: { HTTP_HEADER: 90 },
      thresholds: { high: 90, medium: 50 },
    })

    const observations = [header('x-powered-by', 'Express')]

    expect(defaultEngine.detect('WEBSITE', observations)[0]?.confidence).toEqual({
      score: 30,
      level: 'LOW',
    })
    expect(tunedEngine.detect('WEBSITE', observations)[0]?.confidence).toEqual({
      score: 90,
      level: 'HIGH',
    })
  })

  it('rejects invalid configuration instead of scoring nonsense', () => {
    const rule = makeRule('express', {
      name: 'express-header',
      type: 'HTTP_HEADER',
      source: 'WEBSITE',
      header: 'x-powered-by',
    })

    expect(() => createDetectionEngine([rule], { weights: { HTTP_HEADER: 0 } })).toThrow(RangeError)
    expect(() => createDetectionEngine([rule], { weights: { HTTP_HEADER: 101 } })).toThrow(
      RangeError,
    )
    expect(() => createDetectionEngine([rule], { thresholds: { high: 30, medium: 40 } })).toThrow(
      RangeError,
    )
    expect(() => createDetectionEngine([rule], { maxEvidencePerRule: 0 })).toThrow(RangeError)
  })

  it('keeps one detection per technology even with several rules', () => {
    const engine = createDetectionEngine([
      makeRule('react', { name: 'a', type: 'JS_GLOBAL', source: 'WEBSITE', global: 'React' }),
      makeRule('react', {
        name: 'b',
        type: 'HTML_PATTERN',
        source: 'WEBSITE',
        pattern: 'data-reactroot',
      }),
    ])

    const detections = engine.detect('WEBSITE', [
      { type: 'JS_GLOBAL', name: 'React', source: 'window' },
      { type: 'HTML_PATTERN', html: 'data-reactroot', source: 'page' },
    ])

    expect(detections).toHaveLength(1)
    expect(detections[0]?.evidence).toHaveLength(2)
    expect(detections[0]?.confidence).toEqual({ score: 55, level: 'MEDIUM' })
  })
})
