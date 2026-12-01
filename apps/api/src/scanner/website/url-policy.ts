import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import { AppError } from '../../lib/errors'

/**
 * Outbound request policy for the website scanner.
 *
 * This module is the only place that decides whether an address may be
 * contacted. It is deliberately independent of HTTP: validation returns the
 * resolved addresses so the fetcher can pin the connection to exactly what was
 * checked, which closes the DNS-rebinding window between validation and use.
 */

export interface ResolvedAddress {
  address: string
  family: 4 | 6
}

export type DnsResolver = (hostname: string) => Promise<ResolvedAddress[]>

export interface UrlPolicyOptions {
  /** Ports the scanner may contact. Defaults to 80 and 443. */
  allowedPorts?: readonly number[]
  /** Injectable for tests; must not be exposed as configuration. */
  resolver?: DnsResolver
  /**
   * Test-only escape hatch for a local fixture server. Never wire this to an
   * environment variable: it disables the SSRF address checks.
   */
  allowPrivateAddresses?: boolean
}

export interface ValidatedTarget {
  url: URL
  hostname: string
  /** Every address DNS returned, all of which passed the policy. */
  addresses: ResolvedAddress[]
}

export const MAX_URL_LENGTH = 2048
export const DEFAULT_ALLOWED_PORTS = [80, 443] as const

const BLOCKED_IPV4: ReadonlyArray<readonly [string, number]> = [
  ['0.0.0.0', 8], // "this network"
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, cloud metadata
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.88.99.0', 24], // deprecated 6to4 relay
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, includes broadcast
]

const BLOCKED_IPV6: ReadonlyArray<readonly [string, number]> = [
  ['::', 128], // unspecified
  ['::1', 128], // loopback
  ['64:ff9b::', 96], // NAT64
  ['100::', 64], // discard-only
  ['2001::', 32], // Teredo
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['ff00::', 8], // multicast
]

const blockedIpv4 = new BlockList()
for (const [network, prefix] of BLOCKED_IPV4) blockedIpv4.addSubnet(network, prefix, 'ipv4')

const blockedIpv6 = new BlockList()
for (const [network, prefix] of BLOCKED_IPV6) blockedIpv6.addSubnet(network, prefix, 'ipv6')

export const systemResolver: DnsResolver = async (hostname) => {
  const results = await lookup(hostname, { all: true, verbatim: true })

  return results.map((result) => ({
    address: result.address,
    family: result.family === 6 ? 6 : 4,
  }))
}

/**
 * True when an address is not publicly routable.
 *
 * Node's BlockList understands the subnet arithmetic, including IPv6. IPv4
 * mapped IPv6 (`::ffff:127.0.0.1`) is unwrapped and checked as IPv4, because a
 * connection to the mapped form reaches the IPv4 address.
 */
export function isPrivateAddress(address: string): boolean {
  if (address.includes('%')) return true

  const family = isIP(address)
  if (family === 4) return blockedIpv4.check(address, 'ipv4')
  if (family === 6) {
    const mapped = readMappedIpv4(address)
    if (mapped !== null) return blockedIpv4.check(mapped, 'ipv4')
    return blockedIpv6.check(address, 'ipv6')
  }

  // Not an IP address: the caller should have resolved it first.
  return true
}

function readMappedIpv4(address: string): string | null {
  const match = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address)
  return match?.[1] ?? null
}

export interface ParsedTarget {
  /** URL with fragments removed and no credentials. */
  url: URL
  /** Lower-cased hostname without IPv6 brackets or a trailing dot. */
  hostname: string
}

/**
 * Syntax-level validation, with no DNS lookup.
 *
 * The API uses this to reject a malformed target before creating a scan row.
 * The worker still runs the full `validateTarget`, because only the scanner
 * knows which addresses the name resolves to at the moment it connects.
 */
export function parseTargetUrl(
  rawUrl: string,
  options: Pick<UrlPolicyOptions, 'allowedPorts'> = {},
): ParsedTarget {
  const trimmed = rawUrl.trim()

  if (trimmed.length === 0) {
    throw new AppError('invalid_url', 'Enter a URL to scan.', 400)
  }

  if (trimmed.length > MAX_URL_LENGTH) {
    throw new AppError('invalid_url', `URLs must be ${MAX_URL_LENGTH} characters or fewer.`, 400)
  }

  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    throw new AppError(
      'invalid_url',
      'Enter a complete URL including http:// or https://, for example https://example.com.',
      400,
    )
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new AppError('invalid_url', 'Only http:// and https:// URLs can be scanned.', 400)
  }

  if (url.username.length > 0 || url.password.length > 0) {
    throw new AppError('invalid_url', 'URLs containing credentials cannot be scanned.', 400)
  }

  // Fragments are never sent to a server and would only show up in evidence.
  url.hash = ''

  const allowedPorts = options.allowedPorts ?? DEFAULT_ALLOWED_PORTS
  const port = url.port.length > 0 ? Number(url.port) : url.protocol === 'https:' ? 443 : 80

  if (!allowedPorts.includes(port)) {
    throw new AppError(
      'blocked_target',
      `Only ports ${allowedPorts.join(', ')} can be scanned.`,
      400,
    )
  }

  const hostname = normalizeHostname(url.hostname)
  if (hostname.length === 0) {
    throw new AppError('invalid_url', 'The URL does not contain a hostname.', 400)
  }

  return { url, hostname }
}

/**
 * Validates a URL and resolves it to addresses that may be contacted.
 *
 * Every returned address is checked; a hostname with one public and one private
 * answer is rejected rather than raced, because which answer wins is not ours to
 * predict.
 */
export async function validateTarget(
  rawUrl: string,
  options: UrlPolicyOptions = {},
): Promise<ValidatedTarget> {
  const { url, hostname } = parseTargetUrl(rawUrl, options)

  const literalFamily = isIP(hostname)
  let addresses: ResolvedAddress[]

  if (literalFamily === 4 || literalFamily === 6) {
    addresses = [{ address: hostname, family: literalFamily === 6 ? 6 : 4 }]
  } else {
    const resolver = options.resolver ?? systemResolver

    try {
      addresses = await resolver(hostname)
    } catch {
      // Deliberately generic: the resolver's message can include internal DNS
      // details and is not useful to the client.
      throw new AppError('host_not_found', `Could not resolve ${hostname}.`, 400)
    }
  }

  if (addresses.length === 0) {
    throw new AppError('host_not_found', `Could not resolve ${hostname}.`, 400)
  }

  if (options.allowPrivateAddresses !== true) {
    for (const address of addresses) {
      if (isPrivateAddress(address.address)) {
        throw new AppError(
          'blocked_target',
          'This URL resolves to a private, loopback or reserved address and cannot be scanned.',
          400,
        )
      }
    }
  }

  return { url, hostname, addresses }
}

function normalizeHostname(hostname: string): string {
  // `URL.hostname` keeps IPv6 brackets; DNS and BlockList do not want them.
  return hostname
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
    .toLowerCase()
}
