import { describe, expect, it } from 'vitest'
import { createDetectionEngine } from '../../src/fingerprint/engine.ts'
import { FINGERPRINT_RULES } from '../../src/fingerprint/catalogue/index.ts'
import { RULE_FIXTURES } from './rule-fixtures.ts'
import { catalogueRules } from './test-catalogue.ts'

/**
 * Every catalogue rule must have a fixture and must actually fire. This is the
 * enforcement behind "only report technologies supported by implemented and
 * tested detection rules" (blueprint §6).
 */
const rules = catalogueRules()

describe('catalogue fixtures', () => {
  it('contains exactly one fixture per rule', () => {
    const expected = FINGERPRINT_RULES.map(
      (definition) => `${definition.technologySlug}/${definition.rule.name}`,
    ).sort()

    expect(Object.keys(RULE_FIXTURES).sort()).toEqual(expected)
  })

  it('has one rule object per definition', () => {
    expect(rules).toHaveLength(FINGERPRINT_RULES.length)
  })

  it.each(
    FINGERPRINT_RULES.map((definition, index) => {
      const key = `${definition.technologySlug}/${definition.rule.name}`
      return [key, rules[index], definition.technologySlug] as const
    }),
  )('%s detects %s', (key, rule, slug) => {
    const fixture = RULE_FIXTURES[key]
    expect(fixture, `missing fixture: ${key}`).toBeDefined()
    if (fixture === undefined || rule === undefined) return

    const engine = createDetectionEngine([rule])
    const sources = rule.source === 'BOTH' ? (['WEBSITE', 'GITHUB'] as const) : [rule.source]

    for (const source of sources) {
      const detections = engine.detect(source, [fixture.observation])

      expect(detections, `${key} produced no detection for ${source}`).toHaveLength(1)

      const detection = detections[0]
      expect(detection?.technology.slug).toBe(slug)
      expect(detection?.evidence.map((item) => item.fingerprintName)).toContain(rule.name)

      if (fixture.version !== undefined) {
        expect(detection?.version.value, `${key} version`).toBe(fixture.version)
        expect(detection?.version.conflict).toBe(false)
      } else {
        expect(detection?.version.value, `${key} should not invent a version`).toBeNull()
      }
    }
  })
})
