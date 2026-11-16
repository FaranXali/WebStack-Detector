import { readFileSync } from 'node:fs'
import { SERVICE_VERSION } from '@stackscan/shared'
import { describe, expect, it } from 'vitest'

interface PackageManifest {
  version: string
}

/**
 * SERVICE_VERSION is a constant because package.json cannot be read reliably at
 * runtime once the API is bundled. This test is the thing that keeps the two
 * from drifting apart.
 */
describe('advertised service version', () => {
  it('matches the API package manifest', () => {
    const manifest = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as PackageManifest

    expect(SERVICE_VERSION).toBe(manifest.version)
  })
})
