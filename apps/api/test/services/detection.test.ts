import { describe, expect, it } from 'vitest'
import type { GitHubTransport } from '../../src/scanner/github/client'
import { createDetectionService } from '../../src/services/detection'
import { catalogueRules } from '../fingerprint/test-catalogue'

describe('createDetectionService', () => {
  it('fails with a 503 when the database has no rules', async () => {
    const service = createDetectionService(() => Promise.resolve({ rules: [], invalid: [] }))

    await expect(service.detect('WEBSITE', [])).rejects.toMatchObject({
      code: 'rules_unavailable',
      statusCode: 503,
    })
  })

  it('reports a database failure without hanging the request', async () => {
    const service = createDetectionService(() =>
      Promise.reject(new Error("Can't reach database server at localhost:5432")),
    )

    const error: unknown = await service.detect('WEBSITE', []).catch((reason: unknown) => reason)

    expect(error).toMatchObject({ code: 'rules_unavailable' })
    expect(error instanceof Error ? error.message : '').toContain('localhost:5432')
  })

  it('loads rules once and reuses the compiled engine', async () => {
    let loads = 0
    const service = createDetectionService(() => {
      loads += 1
      return Promise.resolve({ rules: catalogueRules(), invalid: [] })
    })

    await service.detect('WEBSITE', [])
    await service.detect('WEBSITE', [])
    await service.detect('GITHUB', [])

    expect(loads).toBe(1)
  })

  it('reloads rules after the TTL expires', async () => {
    let loads = 0
    let clock = 0
    const service = createDetectionService(
      () => {
        loads += 1
        return Promise.resolve({ rules: catalogueRules(), invalid: [] })
      },
      { ruleTtlMs: 1_000, now: () => clock },
    )

    await service.detect('WEBSITE', [])
    clock = 500
    await service.detect('WEBSITE', [])
    expect(loads).toBe(1)

    clock = 1_001
    await service.detect('WEBSITE', [])
    expect(loads).toBe(2)
  })

  it('shares one load between concurrent scans', async () => {
    let loads = 0
    const service = createDetectionService(() => {
      loads += 1
      return Promise.resolve({ rules: catalogueRules(), invalid: [] })
    })

    await Promise.all([service.detect('WEBSITE', []), service.detect('WEBSITE', [])])

    expect(loads).toBe(1)
  })

  it('analyzes GitHub repositories with the configured scanner options', async () => {
    const transport: GitHubTransport = (request) => {
      if (request.path === '/repos/owner/repo') {
        return Promise.resolve({
          status: 200,
          headers: {},
          body: {
            full_name: 'owner/repo',
            default_branch: 'main',
            language: null,
            private: true,
            archived: false,
          },
        })
      }

      return Promise.resolve({ status: 404, headers: {}, body: null })
    }

    const service = createDetectionService(
      () => Promise.resolve({ rules: catalogueRules(), invalid: [] }),
      { githubScanner: { transport } },
    )

    await expect(service.scanGitHub('https://github.com/owner/repo')).rejects.toMatchObject({
      code: 'repo_private',
      statusCode: 400,
    })
  })
})
