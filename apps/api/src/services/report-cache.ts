/** Cache key and TTL shared by the API (writes) and the worker (invalidates). */
export const REPORT_CACHE_TTL_SECONDS = 60

export function reportCacheKey(scanId: string, guestId: string): string {
  return `stackscan:scan:${guestId}:${scanId}`
}
