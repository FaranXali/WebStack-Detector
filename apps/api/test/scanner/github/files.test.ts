import { describe, expect, it } from 'vitest'
import type { GitHubTreeEntry } from '../../../src/scanner/github/client'
import { DEFAULT_FILE_LIMITS, selectRepositoryFiles } from '../../../src/scanner/github/files'

function blob(path: string, size = 100): GitHubTreeEntry {
  return { path, type: 'blob', size }
}

describe('selectRepositoryFiles', () => {
  it('prioritizes manifests, then configuration, then source', () => {
    const selection = selectRepositoryFiles([
      blob('src/index.ts'),
      blob('tailwind.config.ts'),
      blob('packages/api/package.json'),
      blob('package.json'),
    ])

    expect(selection.files.map((file) => file.path)).toEqual([
      'package.json',
      'packages/api/package.json',
      'tailwind.config.ts',
      'src/index.ts',
    ])
  })

  it('puts root files before nested files within a category', () => {
    const selection = selectRepositoryFiles([
      blob('apps/web/src/page.tsx'),
      blob('src/page.tsx'),
      blob('apps/web/vite.config.ts'),
      blob('vite.config.ts'),
    ])

    expect(selection.files.map((file) => file.path)).toEqual([
      'vite.config.ts',
      'apps/web/vite.config.ts',
      'src/page.tsx',
      'apps/web/src/page.tsx',
    ])
  })

  it('excludes vendored code, build output, tests, lockfiles and assets', () => {
    const selection = selectRepositoryFiles([
      blob('node_modules/pkg/index.js'),
      blob('vendor/autoload.php'),
      blob('dist/index.js'),
      blob('build/index.js'),
      blob('.next/server/page.js'),
      blob('tests/example.test.ts'),
      blob('__tests__/app.tsx'),
      blob('docs/example.ts'),
      blob('package-lock.json'),
      blob('yarn.lock'),
      blob('logo.png'),
      blob('vendor.min.js'),
      blob('types.d.ts'),
      blob('src/index.ts'),
    ])

    expect(selection.files.map((file) => file.path)).toEqual(['src/index.ts'])
  })

  it('recognizes every supported configuration file shape', () => {
    const selection = selectRepositoryFiles([
      blob('docker-compose.yml'),
      blob('application-prod.yml'),
      blob('.env.production'),
      blob('webpack.config.js'),
      blob('vite.config.mjs'),
      blob('nest-cli.json'),
      blob('.nvmrc'),
      blob('manage.py'),
      blob('artisan'),
      blob('requirements.txt'),
      blob('build.gradle.kts'),
    ])

    expect(selection.files.map((file) => file.path)).toEqual(
      expect.arrayContaining([
        'requirements.txt',
        'build.gradle.kts',
        'docker-compose.yml',
        'application-prod.yml',
        '.env.production',
        'webpack.config.js',
        'vite.config.mjs',
        'nest-cli.json',
        '.nvmrc',
        'manage.py',
        'artisan',
      ]),
    )
    expect(selection.files).toHaveLength(11)
  })

  it('ignores tree entries that are not blobs', () => {
    const selection = selectRepositoryFiles([
      { path: 'src', type: 'tree', size: null },
      blob('src/index.ts'),
    ])

    expect(selection.files.map((file) => file.path)).toEqual(['src/index.ts'])
  })

  it('enforces the per-category cap and reports the skipped files', () => {
    const entries = Array.from({ length: 5 }, (_, index) => blob(`package-${String(index)}.json`))
    // Only package.json is a manifest; the numbered files are not analyzable.
    entries.push(
      blob('package.json'),
      blob('composer.json'),
      blob('requirements.txt'),
      blob('pyproject.toml'),
    )

    const selection = selectRepositoryFiles(entries, { maxManifests: 2 })

    expect(selection.files).toHaveLength(2)
    expect(selection.skippedFiles).toBe(2)
    expect(selection.warnings.join(' ')).toContain('skipped')
  })

  it('enforces the overall file cap and says how many files were skipped', () => {
    const selection = selectRepositoryFiles(
      [blob('package.json'), blob('composer.json'), blob('requirements.txt')],
      { maxFiles: 1 },
    )

    expect(selection.files).toHaveLength(1)
    expect(selection.skippedFiles).toBe(2)
    expect(selection.warnings[0]).toContain('Only 1 file was analyzed')
    expect(selection.warnings[0]).toContain('2 files were skipped')
  })

  it('skips files larger than the per-file limit', () => {
    const selection = selectRepositoryFiles([blob('package.json', 300_000)], {
      maxFileBytes: 256_000,
    })

    expect(selection.files).toHaveLength(0)
    expect(selection.skippedFiles).toBe(1)
    expect(selection.warnings.join(' ')).toContain('larger than 256 KB')
  })

  it('stops before exceeding the combined byte budget', () => {
    const selection = selectRepositoryFiles(
      [blob('docker-compose.yml', 800), blob('application.yml', 800), blob('vite.config.ts', 800)],
      { maxTotalBytes: 1_000 },
    )

    expect(selection.files).toHaveLength(1)
    expect(selection.skippedFiles).toBe(2)
    expect(selection.warnings.join(' ')).toContain('skipped')
  })

  it('returns no files for a repository with nothing analyzable', () => {
    const selection = selectRepositoryFiles([blob('README.md'), blob('LICENSE')])

    expect(selection.files).toEqual([])
    expect(selection.skippedFiles).toBe(0)
    expect(selection.warnings).toEqual([])
  })

  it('uses the documented defaults', () => {
    expect(DEFAULT_FILE_LIMITS).toMatchObject({
      maxFiles: 40,
      maxManifests: 10,
      maxConfigs: 15,
      maxSourceFiles: 20,
      maxFileBytes: 256_000,
      maxTotalBytes: 2_000_000,
    })
  })
})
