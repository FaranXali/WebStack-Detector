import type { Observation } from '@stackscan/shared'
import { describe, expect, it } from 'vitest'
import { compileRule } from '../../src/fingerprint/matcher.ts'
import {
  parseFingerprintRule,
  resolveRule,
  type RuleConfigInput,
} from '../../src/fingerprint/rule-schema.ts'

function makeRule(input: RuleConfigInput) {
  return resolveRule(parseFingerprintRule(input), {
    id: 'rule-1',
    technology: { id: 'tech-1', slug: 'test-tech', name: 'Test Tech' },
  })
}

function matches(input: RuleConfigInput, observations: Observation[]) {
  return compileRule(makeRule(input)).match(observations)
}

describe('HTTP_HEADER matching', () => {
  it('matches on presence when no pattern is declared', () => {
    const result = matches(
      {
        name: 'presence',
        type: 'HTTP_HEADER',
        source: 'WEBSITE',
        header: 'x-nextjs-cache',
      },
      [{ type: 'HTTP_HEADER', name: 'x-nextjs-cache', value: 'HIT', source: 'headers' }],
    )

    expect(result).toEqual([{ matchedValue: 'HIT', source: 'headers', version: null }])
  })

  it('ignores a different header and a non-matching value', () => {
    const rule: RuleConfigInput = {
      name: 'express',
      type: 'HTTP_HEADER',
      source: 'WEBSITE',
      header: 'x-powered-by',
      pattern: '^Express$',
    }

    expect(
      matches(rule, [{ type: 'HTTP_HEADER', name: 'server', value: 'Express', source: 'h' }]),
    ).toHaveLength(0)
    expect(
      matches(rule, [{ type: 'HTTP_HEADER', name: 'x-powered-by', value: 'PHP/8.3', source: 'h' }]),
    ).toHaveLength(0)
  })

  it('is case-insensitive by default', () => {
    expect(
      matches(
        {
          name: 'express',
          type: 'HTTP_HEADER',
          source: 'WEBSITE',
          header: 'x-powered-by',
          pattern: '^express$',
        },
        [{ type: 'HTTP_HEADER', name: 'x-powered-by', value: 'Express', source: 'headers' }],
      ),
    ).toHaveLength(1)
  })

  it('captures a version from the header pattern', () => {
    const [match] = matches(
      {
        name: 'php',
        type: 'HTTP_HEADER',
        source: 'WEBSITE',
        header: 'x-powered-by',
        pattern: '^PHP/(\\d+\\.\\d+(?:\\.\\d+)?)',
        version: { from: 'match', group: 1 },
      },
      [{ type: 'HTTP_HEADER', name: 'x-powered-by', value: 'PHP/8.3.7', source: 'headers' }],
    )

    expect(match?.version).toBe('8.3.7')
  })
})

describe('HTML_PATTERN matching', () => {
  it('returns the matched text and a captured version', () => {
    const [match] = matches(
      {
        name: 'angular',
        type: 'HTML_PATTERN',
        source: 'WEBSITE',
        pattern: 'ng-version="(\\d+\\.\\d+\\.\\d+)',
        version: { from: 'match', group: 1 },
      },
      [
        {
          type: 'HTML_PATTERN',
          html: '<app-root ng-version="17.3.0"></app-root>',
          source: 'https://example.com/',
        },
      ],
    )

    expect(match).toEqual({
      matchedValue: 'ng-version="17.3.0',
      source: 'https://example.com/',
      version: '17.3.0',
    })
  })

  it('does not scan observations of another type', () => {
    expect(
      matches(
        { name: 'html', type: 'HTML_PATTERN', source: 'WEBSITE', pattern: 'data-reactroot' },
        [{ type: 'JS_GLOBAL', name: 'React', source: 'window' }],
      ),
    ).toHaveLength(0)
  })

  it('captures nothing when the group does not participate', () => {
    const [match] = matches(
      {
        name: 'optional-group',
        type: 'HTML_PATTERN',
        source: 'WEBSITE',
        pattern: '(?:ng-version="(\\d+\\.\\d+\\.\\d+))?<body>',
        version: { from: 'match', group: 1 },
      },
      [{ type: 'HTML_PATTERN', html: '<body>', source: 'page' }],
    )

    expect(match?.version).toBeNull()
  })
})

describe('JS_GLOBAL matching', () => {
  it('is exact and case-sensitive', () => {
    const rule: RuleConfigInput = {
      name: 'react-global',
      type: 'JS_GLOBAL',
      source: 'WEBSITE',
      global: 'React',
    }

    expect(matches(rule, [{ type: 'JS_GLOBAL', name: 'React', source: 'window' }])).toHaveLength(1)
    expect(matches(rule, [{ type: 'JS_GLOBAL', name: 'react', source: 'window' }])).toHaveLength(0)
  })
})

describe('SCRIPT_SOURCE matching', () => {
  it('matches a URL and extracts a version from it', () => {
    const [match] = matches(
      {
        name: 'jquery',
        type: 'SCRIPT_SOURCE',
        source: 'BOTH',
        pattern: 'jquery-(\\d+\\.\\d+(?:\\.\\d+)?)(?:\\.min)?\\.js',
        version: { from: 'extract', pattern: 'jquery-(\\d+\\.\\d+(?:\\.\\d+)?)', group: 1 },
      },
      [
        {
          type: 'SCRIPT_SOURCE',
          url: 'https://code.jquery.com/jquery-3.7.1.min.js',
          source: 'https://example.com/',
        },
      ],
    )

    expect(match?.version).toBe('3.7.1')
  })

  it('does not match a lookalike asset', () => {
    expect(
      matches(
        {
          name: 'react',
          type: 'SCRIPT_SOURCE',
          source: 'BOTH',
          pattern: '(?:^|[/@._-])react(?:-dom)?(?:[.@/_-]|$)',
        },
        [
          {
            type: 'SCRIPT_SOURCE',
            url: 'https://example.com/assets/preact.min.js',
            source: 'https://example.com/',
          },
        ],
      ),
    ).toHaveLength(0)
  })

  it('bounds the matched value', () => {
    const [match] = matches(
      { name: 'any', type: 'SCRIPT_SOURCE', source: 'BOTH', pattern: 'assets' },
      [
        {
          type: 'SCRIPT_SOURCE',
          url: `https://example.com/assets/${'x'.repeat(500)}.js`,
          source: 'https://example.com/',
        },
      ],
    )

    expect(match?.matchedValue.length).toBe(200)
  })
})

describe('CSS_SOURCE matching', () => {
  const rule: RuleConfigInput = {
    name: 'tailwind',
    type: 'CSS_SOURCE',
    source: 'BOTH',
    pattern: '\\.css(?:\\?|$)',
    contentPattern: '--tw-',
  }

  it('requires both the URL and the fetched content', () => {
    expect(
      matches(rule, [
        {
          type: 'CSS_SOURCE',
          url: 'https://example.com/app.css',
          source: 'https://example.com/app.css',
        },
      ]),
    ).toHaveLength(0)

    expect(
      matches(rule, [
        {
          type: 'CSS_SOURCE',
          url: 'https://example.com/app.css',
          content: '.p-4{--tw-padding:1rem}',
          source: 'https://example.com/app.css',
        },
      ]),
    ).toHaveLength(1)
  })

  it('rejects content that does not contain the marker', () => {
    expect(
      matches(rule, [
        {
          type: 'CSS_SOURCE',
          url: 'https://example.com/app.css',
          content: '.container{max-width:960px}',
          source: 'https://example.com/app.css',
        },
      ]),
    ).toHaveLength(0)
  })
})

describe('DEPENDENCY_MANIFEST matching', () => {
  const rule: RuleConfigInput = {
    name: 'react',
    type: 'DEPENDENCY_MANIFEST',
    source: 'GITHUB',
    file: '(^|/)package\\.json$',
    dependency: 'React',
    version: { from: 'dependency' },
  }

  it('compares the dependency case-insensitively and returns its version', () => {
    const [match] = matches(rule, [
      {
        type: 'DEPENDENCY_MANIFEST',
        file: 'package.json',
        dependency: 'react',
        version: '18.2.0',
        source: 'package.json',
      },
    ])

    expect(match).toEqual({ matchedValue: 'react', source: 'package.json', version: '18.2.0' })
  })

  it('rejects the wrong manifest and unknown version constraints', () => {
    expect(
      matches(rule, [
        {
          type: 'DEPENDENCY_MANIFEST',
          file: 'composer.json',
          dependency: 'react',
          version: '18.2.0',
          source: 'composer.json',
        },
      ]),
    ).toHaveLength(0)

    const [rangeMatch] = matches(rule, [
      {
        type: 'DEPENDENCY_MANIFEST',
        file: 'nested/package.json',
        dependency: 'react',
        version: '^18.2.0',
        source: 'nested/package.json',
      },
    ])

    expect(rangeMatch?.version).toBeNull()
  })

  it('supports dependency patterns', () => {
    const patternRule: RuleConfigInput = {
      name: 'spring',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: 'pom\\.xml$',
      dependencyPattern: '^spring-boot-starter',
    }

    expect(
      matches(patternRule, [
        {
          type: 'DEPENDENCY_MANIFEST',
          file: 'pom.xml',
          dependency: 'spring-boot-starter-web',
          version: '3.3.0',
          source: 'pom.xml',
        },
      ]),
    ).toHaveLength(1)
  })
})

describe('SOURCE_IMPORT and FRAMEWORK_CONFIG matching', () => {
  it('matches an import specifier', () => {
    expect(
      matches({ name: 'nest', type: 'SOURCE_IMPORT', source: 'GITHUB', specifier: '^@nestjs/' }, [
        {
          type: 'SOURCE_IMPORT',
          specifier: '@nestjs/common',
          file: 'src/app.module.ts',
          source: 'src/app.module.ts',
        },
      ]),
    ).toHaveLength(1)
  })

  it('requires the file, key and value patterns to agree', () => {
    const rule: RuleConfigInput = {
      name: 'postgres-env',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)\\.env$',
      keyPattern: '^DATABASE_URL$',
      valuePattern: '^postgres(?:ql)?://',
    }

    expect(
      matches(rule, [
        {
          type: 'FRAMEWORK_CONFIG',
          file: '.env',
          key: 'DATABASE_URL',
          value: 'postgresql://localhost/app',
          source: '.env',
        },
      ]),
    ).toHaveLength(1)

    expect(
      matches(rule, [
        {
          type: 'FRAMEWORK_CONFIG',
          file: '.env',
          key: 'DATABASE_URL',
          value: 'mysql://localhost/app',
          source: '.env',
        },
      ]),
    ).toHaveLength(0)

    expect(
      matches(rule, [
        {
          type: 'FRAMEWORK_CONFIG',
          file: '.env.local',
          key: 'DATABASE_URL',
          value: 'postgresql://localhost/app',
          source: '.env.local',
        },
      ]),
    ).toHaveLength(0)
  })
})
