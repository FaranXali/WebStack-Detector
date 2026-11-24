import { describe, expect, it } from 'vitest'
import {
  MAX_REPOSITORY_URL_LENGTH,
  parseRepositoryUrl,
} from '../../../src/scanner/github/repository'

describe('parseRepositoryUrl', () => {
  it('parses a repository root and canonicalizes it', () => {
    expect(parseRepositoryUrl(' https://github.com/vercel/next.js ')).toEqual({
      requestedUrl: 'https://github.com/vercel/next.js',
      repositoryUrl: 'https://github.com/vercel/next.js',
      owner: 'vercel',
      repo: 'next.js',
    })
  })

  it('accepts www.github.com and a clone-style .git suffix', () => {
    expect(parseRepositoryUrl('https://www.github.com/owner/repo.git')).toMatchObject({
      repositoryUrl: 'https://github.com/owner/repo',
      owner: 'owner',
      repo: 'repo',
    })
  })

  it('ignores a query string and fragment on the repository root', () => {
    expect(parseRepositoryUrl('https://github.com/owner/repo?tab=readme#readme')).toMatchObject({
      owner: 'owner',
      repo: 'repo',
    })
  })

  it('allows an explicit 443 port', () => {
    expect(parseRepositoryUrl('https://github.com:443/owner/repo')).toMatchObject({
      owner: 'owner',
      repo: 'repo',
    })
  })

  it.each([
    ['', 'empty input'],
    ['not a url', 'not a URL'],
    ['http://github.com/owner/repo', 'plain HTTP'],
    ['ftp://github.com/owner/repo', 'non-HTTP protocol'],
    ['https://gitlab.com/owner/repo', 'another host'],
    ['https://github.com.evil.example/owner/repo', 'lookalike host'],
    ['https://user:pass@github.com/owner/repo', 'credentials'],
    ['https://github.com:8443/owner/repo', 'non-standard port'],
    ['https://github.com/owner', 'missing repository'],
    ['https://github.com/owner/repo/tree/main', 'branch link'],
    ['https://github.com/owner/repo/blob/main/README.md', 'file link'],
    ['https://github.com/owner/repo/issues', 'a non-repository page'],
    ['https://github.com/-owner/repo', 'owner starting with a hyphen'],
    ['https://github.com/owner/.', 'dot repository'],
    ['https://github.com/owner/..', 'dot-dot repository'],
  ])('rejects %s (%s)', (url) => {
    expect(() => parseRepositoryUrl(url)).toThrow(/.+/)
  })

  it('rejects a URL longer than the limit', () => {
    const url = `https://github.com/owner/${'a'.repeat(MAX_REPOSITORY_URL_LENGTH)}`

    expect(() => parseRepositoryUrl(url)).toThrow(/characters or fewer/)
  })

  it('returns an AppError with a 400 status for invalid input', () => {
    try {
      parseRepositoryUrl('https://example.com/owner/repo')
      expect.unreachable('expected parsing to fail')
    } catch (error) {
      expect(error).toMatchObject({ code: 'invalid_url', statusCode: 400 })
    }
  })
})
