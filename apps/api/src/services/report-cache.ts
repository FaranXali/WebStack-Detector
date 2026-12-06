import { ownerCacheSegment } from '../lib/owner'
import type { ScanOwner } from '../lib/owner'

/** Cache key and TTL shared by the API (writes) and the worker (invalidates). */
export const REPORT_CACHE_TTL_SECONDS = 60

/**
 * The owner is part of the key. A cached report must never cross owners, even
 * if a scan id leaks; user and guest ids live in separate namespaces.
 */
export function reportCacheKey(scanId: string, owner: ScanOwner): string {
  return `stackscan:scan:${ownerCacheSegment(owner)}:${scanId}`
}
