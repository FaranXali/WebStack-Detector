import { describe, expect, it } from 'vitest'
import { FINGERPRINT_RULES } from '../../src/fingerprint/catalogue/index.ts'
import {
  parseFingerprintDefinition,
  parseFingerprintRule,
  resolveRule,
  type RuleConfigInput,
} from '../../src/fingerprint/rule-schema.ts'

function valid(partial: Partial<RuleConfigInput> = {}): RuleConfigInput {
  return {
    name: 'test-rule',
    type: 'HTML_PATTERN',
    source: 'WEBSITE',
    pattern: 'data-test',
    ...partial,
  } as RuleConfigInput
}

describe('rule schema', () => {
  it('accepts a minimal rule and applies no hidden defaults', () => {
    const parsed = parseFingerprintRule(valid())

    expect(parsed).toMatchObject({
      name: 'test-rule',
      type: 'HTML_PATTERN',
      source: 'WEBSITE',
      pattern: 'data-test',
    })
    expect(parsed.weight).toBeUndefined()
    expect(parsed.group).toBeUndefined()
  })

  it('rejects a header rule whose name is not lower-case', () => {
    expect(() =>
      parseFingerprintRule(
        valid({ type: 'HTTP_HEADER', header: 'X-Powered-By', pattern: undefined }),
      ),
    ).toThrow(/lower-case/)
  })

  it('rejects a pattern that is not a valid regular expression', () => {
    expect(() => parseFingerprintRule(valid({ pattern: '([a-z' }))).toThrow(
      /valid regular expression/,
    )
  })

  it('rejects a pattern that only fails with the executed flags', () => {
    expect(() => parseFingerprintRule(valid({ pattern: '\\p{Letter}', flags: 'u' }))).not.toThrow()
    expect(() => parseFingerprintRule(valid({ pattern: '\\-', flags: 'u' }))).toThrow(
      /is not a valid regular expression with flags/,
    )
  })

  it('rejects unknown fields instead of silently dropping a typo', () => {
    expect(() => parseFingerprintRule({ ...valid(), patern: 'oops' })).toThrow()
  })

  it('rejects weights outside 1-100', () => {
    expect(() => parseFingerprintRule(valid({ weight: 0 }))).toThrow()
    expect(() => parseFingerprintRule(valid({ weight: 101 }))).toThrow()
  })

  it('requires a manifest rule to name a dependency', () => {
    expect(() =>
      parseFingerprintRule({
        name: 'manifest-rule',
        type: 'DEPENDENCY_MANIFEST',
        source: 'GITHUB',
        file: 'package\\.json$',
      }),
    ).toThrow(/dependency or dependencyPattern/)
  })

  it('requires a pattern before a version can be captured from a match', () => {
    expect(() =>
      parseFingerprintRule({
        name: 'header-without-pattern',
        type: 'HTTP_HEADER',
        source: 'WEBSITE',
        header: 'server',
        version: { from: 'match', group: 1 },
      }),
    ).toThrow(/needs a pattern/)
  })

  it('allows extraction without a rule pattern', () => {
    const parsed = parseFingerprintRule({
      name: 'header-extract',
      type: 'HTTP_HEADER',
      source: 'WEBSITE',
      header: 'server',
      version: { from: 'extract', pattern: 'Python/(\\d+)', group: 1 },
    })

    expect(parsed.version).toEqual({ from: 'extract', pattern: 'Python/(\\d+)', group: 1 })
  })

  it('parses every catalogue rule', () => {
    for (const definition of FINGERPRINT_RULES) {
      expect(() => parseFingerprintRule(definition.rule)).not.toThrow()
    }
  })
})

describe('rule definition parsing', () => {
  it('keeps optional defaults out of the stored configuration', () => {
    const definition = {
      technologySlug: 'react',
      rule: {
        name: 'react-manifest',
        type: 'DEPENDENCY_MANIFEST' as const,
        source: 'GITHUB' as const,
        file: 'package\\.json$',
        dependency: 'react',
      },
    }

    const columns = parseFingerprintDefinition(definition)

    expect(columns).toMatchObject({
      name: 'react-manifest',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
    })
    expect(columns.configuration).toEqual({
      file: 'package\\.json$',
      dependency: 'react',
    })
    // Columns must not be duplicated inside JSONB.
    expect(columns.configuration).not.toHaveProperty('name')
    expect(columns.configuration).not.toHaveProperty('type')
  })
})

describe('rule resolution', () => {
  it('falls back to the mechanism weight and the rule name as group', () => {
    const rule = resolveRule(parseFingerprintRule(valid()), {
      id: 'rule-1',
      technology: { id: 'tech-1', slug: 'react', name: 'React' },
    })

    expect(rule.weight).toBe(20)
    expect(rule.group).toBe('test-rule')
  })

  it('keeps an explicit weight and group', () => {
    const rule = resolveRule(parseFingerprintRule(valid({ weight: 55, group: 'markup' })), {
      id: 'rule-1',
      technology: { id: 'tech-1', slug: 'react', name: 'React' },
    })

    expect(rule.weight).toBe(55)
    expect(rule.group).toBe('markup')
  })
})
