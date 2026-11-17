import type { Observation } from '@stackscan/shared'
import { describe, expect, it } from 'vitest'
import {
  normalizeObservations,
  truncateMatchedValue,
  type NormalizeOptions,
} from '../../src/fingerprint/normalize.ts'

function normalize(observations: Observation[], options?: NormalizeOptions): Observation[] {
  return normalizeObservations(observations, options)
}

describe('normalizeObservations', () => {
  it('lower-cases header names and trims values', () => {
    const [header] = normalize([
      { type: 'HTTP_HEADER', name: 'X-Powered-By', value: '  Express  ', source: 'headers' },
    ])

    expect(header).toEqual({
      type: 'HTTP_HEADER',
      name: 'x-powered-by',
      value: 'Express',
      source: 'headers',
    })
  })

  it('drops empty observations', () => {
    expect(
      normalize([
        { type: 'HTTP_HEADER', name: '   ', value: '', source: 'headers' },
        { type: 'HTML_PATTERN', html: '   ', source: 'https://example.com/' },
        { type: 'JS_GLOBAL', name: '', source: 'window' },
        {
          type: 'DEPENDENCY_MANIFEST',
          file: '',
          dependency: 'react',
          version: null,
          source: 'package.json',
        },
      ]),
    ).toEqual([])
  })

  it('de-duplicates identical observations but keeps different origins', () => {
    const result = normalize([
      { type: 'SCRIPT_SOURCE', url: 'https://example.com/a.js', source: 'page' },
      { type: 'SCRIPT_SOURCE', url: 'https://example.com/a.js', source: 'page' },
      { type: 'SCRIPT_SOURCE', url: 'https://example.com/a.js', source: 'other-page' },
    ])

    expect(result).toHaveLength(2)
  })

  it('truncates HTML and CSS bodies to the configured limits', () => {
    const [html] = normalize([{ type: 'HTML_PATTERN', html: 'x'.repeat(100), source: 'page' }], {
      maxHtmlLength: 10,
    })

    const [css] = normalize(
      [
        {
          type: 'CSS_SOURCE',
          url: 'https://example.com/a.css',
          content: 'y'.repeat(100),
          source: 'https://example.com/a.css',
        },
      ],
      { maxCssLength: 5 },
    )

    expect(html?.type === 'HTML_PATTERN' ? html.html.length : 0).toBe(10)
    expect(css?.type === 'CSS_SOURCE' ? css.content?.length : 0).toBe(5)
  })

  it('omits empty stylesheet content so content rules cannot match air', () => {
    const [css] = normalize([
      {
        type: 'CSS_SOURCE',
        url: 'https://example.com/a.css',
        content: '   ',
        source: 'https://example.com/a.css',
      },
    ])

    expect(css).toEqual({
      type: 'CSS_SOURCE',
      url: 'https://example.com/a.css',
      source: 'https://example.com/a.css',
    })
  })

  it('bounds scalar fields and the total observation count', () => {
    const [header] = normalize(
      [{ type: 'HTTP_HEADER', name: 'server', value: 'v'.repeat(50), source: 'headers' }],
      { maxFieldLength: 8 },
    )
    expect(header?.type === 'HTTP_HEADER' ? header.value.length : 0).toBe(8)

    const many: Observation[] = Array.from({ length: 10 }, (_, index) => ({
      type: 'JS_GLOBAL',
      name: `global${String(index)}`,
      source: 'window',
    }))
    expect(normalize(many, { maxObservations: 4 })).toHaveLength(4)
  })

  it('normalizes manifest versions and keeps unknown as null', () => {
    const [withVersion, withoutVersion] = normalize([
      {
        type: 'DEPENDENCY_MANIFEST',
        file: 'package.json',
        dependency: '  react ',
        version: ' 18.2.0 ',
        source: 'package.json',
      },
      {
        type: 'DEPENDENCY_MANIFEST',
        file: 'package.json',
        dependency: 'next',
        version: '   ',
        source: 'package.json',
      },
    ])

    expect(withVersion).toMatchObject({ dependency: 'react', version: '18.2.0' })
    expect(withoutVersion).toMatchObject({ dependency: 'next', version: null })
  })
})

describe('truncateMatchedValue', () => {
  it('keeps short values intact and marks long ones', () => {
    expect(truncateMatchedValue(' React ')).toBe('React')

    const truncated = truncateMatchedValue('x'.repeat(500), 20)
    expect(truncated).toHaveLength(20)
    expect(truncated.endsWith('…')).toBe(true)
  })
})
