import { describe, expect, it } from 'vitest'
import {
  isPrivateAddress,
  parseTargetUrl,
  validateTarget,
} from '../../src/scanner/website/url-policy'

const PUBLIC_IPV4 = '93.184.216.34'
const PUBLIC_IPV6 = '2606:2800:220:1:248:1893:25c8:1946'

function resolverFor(...addresses: Array<[string, 4 | 6]>) {
  return () => Promise.resolve(addresses.map(([address, family]) => ({ address, family })))
}

const publicResolver = resolverFor([PUBLIC_IPV4, 4])

describe('validateTarget', () => {
  it('rejects input that is not a complete URL', async () => {
    await expect(validateTarget('example.com')).rejects.toMatchObject({ code: 'invalid_url' })
    await expect(validateTarget('')).rejects.toMatchObject({ code: 'invalid_url' })
    await expect(validateTarget('   ')).rejects.toMatchObject({ code: 'invalid_url' })
  })

  it('rejects non-HTTP protocols', async () => {
    await expect(validateTarget('ftp://example.com/file')).rejects.toMatchObject({
      code: 'invalid_url',
    })
    await expect(validateTarget('file:///etc/passwd')).rejects.toMatchObject({
      code: 'invalid_url',
    })
    await expect(validateTarget('javascript:alert(1)')).rejects.toMatchObject({
      code: 'invalid_url',
    })
  })

  it('rejects credentials embedded in the URL', async () => {
    await expect(validateTarget('https://user:secret@example.com')).rejects.toMatchObject({
      code: 'invalid_url',
    })
  })

  it('rejects ports other than 80 and 443', async () => {
    await expect(validateTarget('http://example.com:8080')).rejects.toMatchObject({
      code: 'blocked_target',
    })
    await expect(validateTarget('http://example.com:22')).rejects.toMatchObject({
      code: 'blocked_target',
    })
  })

  it('allows an explicit 443 and 80', async () => {
    await expect(
      validateTarget('https://example.com:443', { resolver: publicResolver }),
    ).resolves.toBeDefined()
    await expect(
      validateTarget('http://example.com:80', { resolver: publicResolver }),
    ).resolves.toBeDefined()
  })

  it('blocks localhost and loopback literals', async () => {
    for (const url of [
      'http://localhost',
      'http://127.0.0.1',
      'http://127.1.2.3',
      'http://[::1]',
      'http://0.0.0.0',
    ]) {
      await expect(
        validateTarget(url, { resolver: resolverFor(['127.0.0.1', 4]) }),
      ).rejects.toMatchObject({ code: 'blocked_target' })
    }
  })

  it('blocks private, link-local, CGNAT and reserved IPv4 ranges', async () => {
    for (const address of [
      '10.1.2.3',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '198.18.0.1',
      '192.0.2.10',
      '224.0.0.1',
      '255.255.255.255',
    ]) {
      expect(isPrivateAddress(address)).toBe(true)
      await expect(
        validateTarget('https://example.com', { resolver: resolverFor([address, 4]) }),
      ).rejects.toMatchObject({ code: 'blocked_target' })
    }
  })

  it('blocks IPv6 loopback, ULA and link-local ranges', async () => {
    for (const address of ['::1', 'fd00::1', 'fc00::1', 'fe80::1', 'ff02::1', '2001:db8::1']) {
      expect(isPrivateAddress(address)).toBe(true)
      await expect(
        validateTarget('https://example.com', { resolver: resolverFor([address, 6]) }),
      ).rejects.toMatchObject({ code: 'blocked_target' })
    }
  })

  it('unwraps IPv4-mapped IPv6 addresses before checking', () => {
    expect(isPrivateAddress('::ffff:127.0.0.1')).toBe(true)
    expect(isPrivateAddress('::ffff:169.254.169.254')).toBe(true)
    expect(isPrivateAddress('::ffff:93.184.216.34')).toBe(false)
  })

  it('rejects a hostname when any DNS answer is private', async () => {
    await expect(
      validateTarget('https://mixed.example', {
        resolver: resolverFor(['93.184.216.34', 4], ['10.0.0.5', 4]),
      }),
    ).rejects.toMatchObject({ code: 'blocked_target' })
  })

  it('returns every validated address for the fetcher to pin', async () => {
    const target = await validateTarget('https://example.com/path#section', {
      resolver: resolverFor([PUBLIC_IPV4, 4], [PUBLIC_IPV6, 6]),
    })

    expect(target.addresses).toEqual([
      { address: PUBLIC_IPV4, family: 4 },
      { address: PUBLIC_IPV6, family: 6 },
    ])
    expect(target.hostname).toBe('example.com')
    // Fragments are never sent to a server.
    expect(target.url.hash).toBe('')
    expect(target.url.toString()).toBe('https://example.com/path')
  })

  it('normalizes a trailing dot and IPv6 brackets', async () => {
    const target = await validateTarget('https://example.com./', { resolver: publicResolver })
    expect(target.hostname).toBe('example.com')

    const literal = await validateTarget(`https://[${PUBLIC_IPV6}]/`, {
      allowPrivateAddresses: true,
    })
    expect(literal.hostname).toBe(PUBLIC_IPV6)
  })

  it('reports an unresolvable hostname without leaking resolver internals', async () => {
    await expect(
      validateTarget('https://missing.example', {
        resolver: () => Promise.reject(new Error('EAI_AGAIN internal-dns-01')),
      }),
    ).rejects.toMatchObject({
      code: 'host_not_found',
      message: 'Could not resolve missing.example.',
    })

    await expect(
      validateTarget('https://empty.example', { resolver: () => Promise.resolve([]) }),
    ).rejects.toMatchObject({ code: 'host_not_found' })
  })

  it('only bypasses address checks with the explicit test option', async () => {
    await expect(
      validateTarget('http://127.0.0.1:8080', {
        allowPrivateAddresses: true,
        allowedPorts: [8080],
      }),
    ).resolves.toBeDefined()
  })

  it('accepts a public hostname', async () => {
    const target = await validateTarget('https://example.com', { resolver: publicResolver })
    expect(target.addresses).toHaveLength(1)
  })
})

describe('parseTargetUrl', () => {
  it('normalises the URL without resolving DNS', () => {
    const parsed = parseTargetUrl('https://Example.com/path#section')

    expect(parsed.hostname).toBe('example.com')
    expect(parsed.url.toString()).toBe('https://example.com/path')
  })

  it('accepts a private address, leaving the SSRF decision to the scanner', () => {
    expect(parseTargetUrl('http://127.0.0.1').hostname).toBe('127.0.0.1')
  })

  it('rejects syntax the scanner would reject later', () => {
    expect(() => parseTargetUrl('example.com')).toThrow(/complete URL/)
    expect(() => parseTargetUrl('ftp://example.com')).toThrow(/http/)
    expect(() => parseTargetUrl('https://user:secret@example.com')).toThrow(/credentials/)
    expect(() => parseTargetUrl('https://example.com:8080')).toThrow(/ports/)
  })
})
