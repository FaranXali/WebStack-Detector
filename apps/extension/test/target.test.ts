import { describe, expect, it } from 'vitest'
import { describePage } from '../src/target'

describe('describePage', () => {
  it('accepts an http(s) page and normalizes it', () => {
    expect(describePage('https://example.com')).toEqual({
      kind: 'scannable',
      url: 'https://example.com/',
      host: 'example.com',
      label: 'example.com',
    })

    expect(describePage('http://localhost:3000/docs?q=1')).toEqual({
      kind: 'scannable',
      url: 'http://localhost:3000/docs?q=1',
      host: 'localhost:3000',
      label: 'localhost:3000/docs',
    })
  })

  it('keeps the path in the compact label', () => {
    expect(describePage('https://example.com/pricing')).toMatchObject({
      kind: 'scannable',
      label: 'example.com/pricing',
    })
  })

  it.each([
    'chrome://extensions/',
    'chrome-extension://abcdefghijklmnop/index.html',
    'file:///C:/Users/example/page.html',
    'about:blank',
    'data:text/html,hello',
    'mailto:hello@example.com',
  ])('refuses a non-web URL of %s', (url) => {
    const target = describePage(url)

    expect(target.kind).toBe('unsupported')
    if (target.kind === 'unsupported') {
      expect(target.reason).toContain('cannot be fetched')
    }
  })

  it('refuses URLs with credentials', () => {
    const target = describePage('https://user:secret@example.com/')

    expect(target).toEqual({
      kind: 'unsupported',
      reason: 'URLs containing credentials cannot be scanned.',
    })
  })

  it('refuses a missing, malformed or oversized URL', () => {
    expect(describePage(undefined).kind).toBe('unsupported')
    expect(describePage('not a url').kind).toBe('unsupported')

    const oversized = `https://example.com/${'a'.repeat(2_048)}`
    expect(describePage(oversized)).toEqual({
      kind: 'unsupported',
      reason: 'The URL is longer than the scanner accepts.',
    })
  })
})
