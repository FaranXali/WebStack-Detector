import { AppError } from '../../lib/errors'

/**
 * GitHub repository URL parsing.
 *
 * The analyzer only accepts repository roots. A link to a file or a branch is a
 * different intent and silently scanning the whole repository instead would be
 * surprising, so those are rejected with a hint.
 */

export const MAX_REPOSITORY_URL_LENGTH = 2048

export interface GitHubRepositoryTarget {
  /** The URL exactly as submitted, after trimming. */
  requestedUrl: string
  /** Canonical form used for API calls and display. */
  repositoryUrl: string
  owner: string
  repo: string
}

// GitHub account names: alphanumeric or hyphen, cannot start or end with a
// hyphen, at most 39 characters.
const OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/
const REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/

export function parseRepositoryUrl(rawUrl: string): GitHubRepositoryTarget {
  const trimmed = rawUrl.trim()

  if (trimmed.length === 0) {
    throw new AppError('invalid_url', 'Enter a GitHub repository URL.', 400)
  }

  if (trimmed.length > MAX_REPOSITORY_URL_LENGTH) {
    throw new AppError(
      'invalid_url',
      `URLs must be ${MAX_REPOSITORY_URL_LENGTH} characters or fewer.`,
      400,
    )
  }

  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    throw new AppError(
      'invalid_url',
      'Enter a complete URL such as https://github.com/owner/repository.',
      400,
    )
  }

  if (url.protocol !== 'https:') {
    throw new AppError('invalid_url', 'Only https:// GitHub URLs can be analyzed.', 400)
  }

  if (url.username.length > 0 || url.password.length > 0) {
    throw new AppError('invalid_url', 'URLs containing credentials cannot be analyzed.', 400)
  }

  const hostname = url.hostname.toLowerCase()
  if (hostname !== 'github.com' && hostname !== 'www.github.com') {
    throw new AppError(
      'invalid_url',
      'Only repositories hosted on github.com can be analyzed.',
      400,
    )
  }

  if (url.port.length > 0 && url.port !== '443') {
    throw new AppError('invalid_url', 'Only the standard HTTPS port can be used.', 400)
  }

  const segments = url.pathname
    .split('/')
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0)

  if (segments.length !== 2) {
    throw new AppError(
      'invalid_url',
      'Link to the repository root, for example https://github.com/owner/repository. Branch and file links are not supported.',
      400,
    )
  }

  const [rawOwner, rawRepo] = segments as [string, string]
  const owner = rawOwner
  // `git clone` URLs end in `.git`; accepting that spelling is harmless and
  // avoids a confusing rejection for a URL that clearly names a repository.
  const repo = rawRepo.endsWith('.git') ? rawRepo.slice(0, -'.git'.length) : rawRepo

  if (!OWNER_PATTERN.test(owner)) {
    throw new AppError('invalid_url', `"${owner}" is not a valid GitHub account name.`, 400)
  }

  if (!REPO_PATTERN.test(repo) || repo === '.' || repo === '..') {
    throw new AppError('invalid_url', `"${rawRepo}" is not a valid GitHub repository name.`, 400)
  }

  return {
    requestedUrl: trimmed,
    repositoryUrl: `https://github.com/${owner}/${repo}`,
    owner,
    repo,
  }
}
