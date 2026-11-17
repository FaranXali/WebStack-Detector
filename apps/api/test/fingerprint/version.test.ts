import { describe, expect, it } from 'vitest'
import { normalizeVersion, resolveVersion } from '../../src/fingerprint/version.ts'

describe('normalizeVersion', () => {
  it('accepts pinned versions, with or without a leading v', () => {
    expect(normalizeVersion('18.2.0')).toBe('18.2.0')
    expect(normalizeVersion('v18.2.0')).toBe('18.2.0')
    expect(normalizeVersion(' 20.14.0 ')).toBe('20.14.0')
    expect(normalizeVersion('8')).toBe('8')
    expect(normalizeVersion('5.0.0-rc.1')).toBe('5.0.0-rc.1')
    expect(normalizeVersion('1.0.0+build.5')).toBe('1.0.0+build.5')
  })

  it('refuses constraints and labels instead of inventing a version', () => {
    expect(normalizeVersion('^18.2.0')).toBeNull()
    expect(normalizeVersion('~1.4')).toBeNull()
    expect(normalizeVersion('>=4.1')).toBeNull()
    expect(normalizeVersion('latest')).toBeNull()
    expect(normalizeVersion('workspace:*')).toBeNull()
    expect(normalizeVersion('')).toBeNull()
    expect(normalizeVersion(null)).toBeNull()
  })
})

describe('resolveVersion', () => {
  it('reports unknown when nothing was captured', () => {
    expect(resolveVersion([])).toEqual({ value: null, conflict: false, candidates: [] })
  })

  it('reports a single version', () => {
    expect(
      resolveVersion([
        { version: '18.2.0', origin: 'react-script' },
        { version: '18.2.0', origin: 'react-manifest' },
      ]),
    ).toEqual({ value: '18.2.0', conflict: false, candidates: ['18.2.0'] })
  })

  it('flags a conflict and keeps candidates instead of picking one', () => {
    expect(
      resolveVersion([
        { version: '3.7.1', origin: 'jquery-script' },
        { version: '3.6.0', origin: 'legacy-script' },
      ]),
    ).toEqual({ value: null, conflict: true, candidates: ['3.6.0', '3.7.1'] })
  })
})
