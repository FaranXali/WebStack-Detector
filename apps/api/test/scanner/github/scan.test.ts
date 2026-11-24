import type { GitHubScanResult } from '@stackscan/shared'
import { describe, expect, it } from 'vitest'
import { createDetectionEngine } from '../../../src/fingerprint/engine'
import type {
  GitHubTransport,
  GitHubTransportRequest,
  GitHubTransportResponse,
  GitHubTreeEntry,
} from '../../../src/scanner/github/client'
import { scanGitHub } from '../../../src/scanner/github/scan'
import { catalogueRules } from '../../fingerprint/test-catalogue'

const engine = createDetectionEngine(catalogueRules())

interface Fixture {
  files: Record<string, string>
  private?: boolean
  archived?: boolean
  truncated?: boolean
  extraEntries?: GitHubTreeEntry[]
  /** Overrides a contents response for one path. */
  contents?: (path: string) => GitHubTransportResponse | null
}

function response(body: unknown, status = 200): GitHubTransportResponse {
  return { status, headers: {}, body }
}

function fixtureTransport(fixture: Fixture): GitHubTransport {
  const entries: GitHubTreeEntry[] = [
    ...Object.entries(fixture.files).map(([path, content]) => ({
      path,
      type: 'blob',
      size: Buffer.byteLength(content),
    })),
    ...(fixture.extraEntries ?? []),
  ]

  const handle = (request: GitHubTransportRequest): GitHubTransportResponse => {
    if (request.path === '/repos/owner/repo') {
      return response({
        full_name: 'owner/repo',
        default_branch: 'main',
        language: 'TypeScript',
        private: fixture.private ?? false,
        archived: fixture.archived ?? false,
      })
    }

    if (request.path === '/repos/owner/repo/git/trees/main?recursive=1') {
      return response({ tree: entries, truncated: fixture.truncated ?? false })
    }

    const prefix = '/repos/owner/repo/contents/'
    if (request.path.startsWith(prefix)) {
      const path = decodeURIComponent(request.path.slice(prefix.length).split('?')[0] ?? '')
      const override = fixture.contents?.(path)
      if (override != null) return override

      const content = fixture.files[path]
      if (content === undefined) return response({ message: 'Not Found' }, 404)

      return response({
        type: 'file',
        path,
        encoding: 'base64',
        size: Buffer.byteLength(content),
        content: Buffer.from(content, 'utf8').toString('base64'),
      })
    }

    return response({ message: 'Not Found' }, 404)
  }

  return (request) => Promise.resolve(handle(request))
}

function slugs(result: GitHubScanResult): string[] {
  return result.detections.map((detection) => detection.technology.slug).sort()
}

const nextFixture: Fixture = {
  files: {
    'package.json': JSON.stringify({
      dependencies: {
        next: '14.2.0',
        react: '18.3.1',
        tailwindcss: '3.4.7',
        pg: '8.12.0',
      },
      engines: { node: '>=20' },
    }),
    '.env': 'DATABASE_URL=postgresql://app:secret@db.example.com:5432/app?sslmode=require',
    'tailwind.config.ts': 'export default { content: [] }',
    'app/page.tsx': "import Link from 'next/link'\nimport fs from 'node:fs'",
    'README.md': '# Demo',
  },
}

describe('scanGitHub', () => {
  it('detects frameworks, runtime and datastore from manifests, config and imports', async () => {
    const result = await scanGitHub('https://github.com/owner/repo', engine, {
      transport: fixtureTransport(nextFixture),
    })

    expect(slugs(result)).toEqual(['nextjs', 'nodejs', 'postgresql', 'react', 'tailwind-css'])
    expect(result.target).toMatchObject({
      requestedUrl: 'https://github.com/owner/repo',
      repositoryUrl: 'https://github.com/owner/repo',
      owner: 'owner',
      repo: 'repo',
      defaultBranch: 'main',
      language: 'TypeScript',
    })
    expect(result.resources).toEqual({
      analyzedFiles: ['package.json', '.env', 'tailwind.config.ts', 'app/page.tsx'],
      skippedFiles: 0,
      treeTruncated: false,
    })

    const next = result.detections.find((detection) => detection.technology.slug === 'nextjs')
    expect(next?.version.value).toBe('14.2.0')

    const tailwind = result.detections.find(
      (detection) => detection.technology.slug === 'tailwind-css',
    )
    expect(tailwind?.version.value).toBe('3.4.7')
    expect(tailwind?.confidence.level).toBe('HIGH')
  })

  it('never exposes credentials from a .env connection string', async () => {
    const result = await scanGitHub('https://github.com/owner/repo', engine, {
      transport: fixtureTransport(nextFixture),
    })

    const postgres = result.detections.find(
      (detection) => detection.technology.slug === 'postgresql',
    )
    const values = postgres?.evidence.map((entry) => entry.matchedValue) ?? []

    expect(values).toContain('DATABASE_URL=postgresql://db.example.com:5432/app')
    expect(JSON.stringify(result)).not.toContain('secret')
  })

  it('reports an anonymous scan and never invents detections for a plain repository', async () => {
    const result = await scanGitHub('https://github.com/owner/repo', engine, {
      transport: fixtureTransport({ files: { 'README.md': '# Hello' } }),
    })

    expect(result.detections).toEqual([])
    expect(result.resources.analyzedFiles).toEqual([])
    expect(result.warnings.join(' ')).toContain('without an access token')
    expect(result.warnings.join(' ')).toContain('No analyzable')
  })

  it('does not report the anonymous warning when a token is configured', async () => {
    const result = await scanGitHub('https://github.com/owner/repo', engine, {
      token: 'configured-token',
      transport: fixtureTransport({ files: { 'README.md': '# Hello' } }),
    })

    expect(result.warnings.join(' ')).not.toContain('without an access token')
  })

  it('rejects a private repository before downloading files', async () => {
    let fileRequests = 0
    const transport = fixtureTransport({ files: {}, private: true })
    const counting: GitHubTransport = (request) => {
      if (request.path.includes('/contents/')) fileRequests += 1
      return transport(request)
    }

    await expect(
      scanGitHub('https://github.com/owner/repo', engine, { transport: counting }),
    ).rejects.toMatchObject({ code: 'repo_private', statusCode: 400 })
    expect(fileRequests).toBe(0)
  })

  it('surfaces a truncated tree as a warning and in the resources', async () => {
    const result = await scanGitHub('https://github.com/owner/repo', engine, {
      transport: fixtureTransport({ ...nextFixture, truncated: true }),
    })

    expect(result.resources.treeTruncated).toBe(true)
    expect(result.warnings.join(' ')).toContain('truncated the file tree')
  })

  it('warns when a single file cannot be downloaded', async () => {
    const result = await scanGitHub('https://github.com/owner/repo', engine, {
      transport: fixtureTransport({
        files: { 'package.json': JSON.stringify({ dependencies: { react: '18.3.1' } }) },
        contents: (path) =>
          path === 'package.json' ? response({ message: 'Server error' }, 500) : null,
      }),
    })

    expect(result.resources.analyzedFiles).toEqual([])
    expect(result.resources.skippedFiles).toBe(1)
    expect(result.warnings.join(' ')).toContain('package.json')
  })

  it('stops instead of returning a partial report when the rate limit is hit', async () => {
    const transport = fixtureTransport({
      files: { 'package.json': JSON.stringify({ dependencies: { react: '18.3.1' } }) },
      contents: () => ({
        status: 403,
        headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1700000000' },
        body: { message: 'API rate limit exceeded' },
      }),
    })

    await expect(
      scanGitHub('https://github.com/owner/repo', engine, { transport }),
    ).rejects.toMatchObject({ code: 'github_rate_limited', statusCode: 503 })
  })

  it('skips a file whose real size exceeds the per-file cap', async () => {
    const result = await scanGitHub('https://github.com/owner/repo', engine, {
      transport: fixtureTransport({
        files: {},
        extraEntries: [{ path: 'package.json', type: 'blob', size: 10 }],
        contents: () => ({
          status: 200,
          headers: {},
          body: {
            type: 'file',
            path: 'package.json',
            encoding: 'base64',
            size: 500_000,
            content: Buffer.from('x'.repeat(300_000)).toString('base64'),
          },
        }),
      }),
    })

    expect(result.resources.analyzedFiles).toEqual([])
    expect(result.resources.skippedFiles).toBe(1)
    expect(result.warnings.join(' ')).toContain('larger than 256 KB')
  })

  it('stops at the total deadline and records the skipped files', async () => {
    const files: Record<string, string> = {}
    for (let index = 0; index < 5; index += 1) {
      files[`src/file-${String(index)}.ts`] = 'export const value = 1'
    }

    const result = await scanGitHub('https://github.com/owner/repo', engine, {
      totalTimeoutMs: 0,
      transport: fixtureTransport({ files }),
    })

    expect(result.resources.analyzedFiles).toEqual([])
    expect(result.resources.skippedFiles).toBe(5)
    expect(result.warnings.join(' ')).toContain('deadline (0 ms)')
  })

  it('bounds warnings when every file fails', async () => {
    const files: Record<string, string> = {}
    for (let index = 0; index < 15; index += 1) {
      files[`src/file-${String(index)}.ts`] = 'export const value = 1'
    }

    const result = await scanGitHub('https://github.com/owner/repo', engine, {
      transport: fixtureTransport({
        files,
        contents: () => response({ message: 'Server error' }, 500),
      }),
    })

    expect(result.warnings).toHaveLength(11)
    expect(result.warnings[10]).toContain('more issues were not reported')
  })

  it('rejects an invalid repository URL without making a request', async () => {
    let requests = 0
    const transport: GitHubTransport = () => {
      requests += 1
      return Promise.resolve(response({}))
    }

    await expect(
      scanGitHub('https://example.com/owner/repo', engine, { transport }),
    ).rejects.toMatchObject({ code: 'invalid_url' })
    expect(requests).toBe(0)
  })
})
