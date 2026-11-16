/**
 * Identity constants advertised by the API.
 *
 * SERVICE_VERSION is duplicated from apps/api/package.json on purpose: reading
 * package.json at runtime does not survive bundling. A test asserts the two stay
 * in sync, so drift is caught rather than trusted.
 */
export const SERVICE_NAME = 'stackscan-api'
export const SERVICE_VERSION = '0.1.0'

/** All product endpoints live under the versioned prefix. */
export const API_PREFIX = '/api/v1'
