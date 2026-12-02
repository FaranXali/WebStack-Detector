import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

interface Manifest {
  manifest_version: number
  name: string
  version: string
  action: {
    default_popup: string
    default_icon: Record<string, string>
  }
  icons: Record<string, string>
  permissions?: string[]
  host_permissions?: string[]
  content_scripts?: unknown[]
  background?: unknown
}

// Vitest's jsdom environment reports an http `import.meta.url`, so resolve from
// the repository root instead. The suite is always run from the root workspace.
const extensionRoot = process.cwd().endsWith('extension')
  ? process.cwd()
  : resolve(process.cwd(), 'apps/extension')

const manifest = JSON.parse(
  readFileSync(resolve(extensionRoot, 'public/manifest.json'), 'utf8'),
) as Manifest

function readIcon(file: string): Buffer {
  return readFileSync(resolve(extensionRoot, 'public', file))
}

describe('extension manifest', () => {
  it('is a Manifest V3 extension with a popup', () => {
    expect(manifest.manifest_version).toBe(3)
    expect(manifest.name).toBe('StackScan')
    expect(manifest.action.default_popup).toBe('index.html')
  })

  it('requests only the activeTab permission', () => {
    expect(manifest.permissions).toEqual(['activeTab'])
    expect(manifest.host_permissions).toBeUndefined()
    expect(manifest.content_scripts).toBeUndefined()
    expect(manifest.background).toBeUndefined()
  })

  it.each([16, 32, 48, 128])('ships a %ipx PNG icon with matching dimensions', (size) => {
    const file = `icons/icon-${size}.png`
    expect(manifest.icons[String(size)]).toBe(file)
    expect(manifest.action.default_icon[String(size)]).toBe(file)

    const bytes = readIcon(file)
    expect(bytes.subarray(1, 4).toString('ascii')).toBe('PNG')
    expect(bytes.readUInt32BE(16)).toBe(size)
    expect(bytes.readUInt32BE(20)).toBe(size)
  })
})
