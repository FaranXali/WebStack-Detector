import type { GitHubScanResult, Observation } from '@stackscan/shared'
import type { DetectionEngine } from '../../fingerprint/engine'
import { elapsedMs } from '../../lib/async'
import { AppError, toErrorMessage } from '../../lib/errors'
import {
  createGitHubClient,
  createGitHubTransport,
  DEFAULT_GITHUB_LIMITS,
  type GitHubClient,
  type GitHubFile,
  type GitHubLimits,
  type GitHubTransport,
} from './client'
import { extractRepositoryObservations } from './extract'
import {
  DEFAULT_FILE_LIMITS,
  selectRepositoryFiles,
  type FileSelectionLimits,
  type SelectedFile,
} from './files'
import { parseRepositoryUrl } from './repository'

/**
 * Runs a repository analysis: metadata, recursive tree, selected file downloads,
 * extraction, then the shared fingerprint engine.
 *
 * Nothing is cloned and nothing is written to disk. Every request has its own
 * timeout and every file has a byte cap, so a large or hostile repository can
 * only make the scan slower within fixed bounds. The returned result records
 * what was actually inspected, because a partial analysis must not look
 * complete.
 */
export interface GitHubScanOptions {
  /** Optional token; absent means GitHub's anonymous rate limit. */
  token?: string | null
  /** Per-request timeout and byte caps. */
  limits?: Partial<GitHubLimits>
  /** How many files are worth downloading. */
  selectionLimits?: Partial<FileSelectionLimits>
  /** Overall deadline for metadata, tree and file downloads. */
  totalTimeoutMs?: number
  /** Parallel contents requests. Bounded to keep the rate limit reasonable. */
  concurrency?: number
  /** Test seam: replaces the HTTP transport entirely. */
  transport?: GitHubTransport
}

export const DEFAULT_GITHUB_SCAN = {
  totalTimeoutMs: 30_000,
  concurrency: 4,
} as const

const MAX_CONCURRENCY = 8
/** A partial scan can produce many per-file problems; the response stays short. */
const MAX_WARNINGS = 10

export async function scanGitHub(
  rawUrl: string,
  engine: DetectionEngine,
  options: GitHubScanOptions = {},
): Promise<GitHubScanResult> {
  const startedAt = performance.now()
  const repository = parseRepositoryUrl(rawUrl)
  const trimmedToken = options.token?.trim() ?? ''
  const token = trimmedToken.length > 0 ? trimmedToken : null
  const limits = { ...DEFAULT_GITHUB_LIMITS, ...options.limits }
  const selectionLimits = { ...DEFAULT_FILE_LIMITS, ...options.selectionLimits }
  const totalTimeoutMs = options.totalTimeoutMs ?? DEFAULT_GITHUB_SCAN.totalTimeoutMs
  const concurrency = Math.max(
    1,
    Math.min(MAX_CONCURRENCY, options.concurrency ?? DEFAULT_GITHUB_SCAN.concurrency),
  )
  const deadline = Date.now() + totalTimeoutMs

  const transport = options.transport ?? createGitHubTransport({ token, limits })
  const client = createGitHubClient(transport, limits)

  const metadata = await client.getRepository(repository.owner, repository.repo)

  if (metadata.private) {
    throw new AppError(
      'repo_private',
      'Private repositories are not supported. Make the repository public to analyze it.',
      400,
    )
  }

  const warnings: string[] = []

  if (token === null) {
    warnings.push(
      'GitHub was queried without an access token, so the anonymous 60 requests/hour limit applies. A scan may be incomplete if that limit is reached.',
    )
  }

  if (metadata.archived) {
    warnings.push('This repository is archived; its dependencies may be outdated.')
  }

  const tree = await client.getTree(repository.owner, repository.repo, metadata.defaultBranch)

  if (tree.truncated) {
    warnings.push(
      'GitHub truncated the file tree because the repository is very large, so only part of it could be inspected.',
    )
  }

  const selection = selectRepositoryFiles(tree.entries, selectionLimits)
  warnings.push(...selection.warnings)

  if (selection.files.length === 0) {
    warnings.push('No analyzable dependency, configuration or source files were found.')
  }

  const downloads = await downloadSelectedFiles(
    client,
    repository.owner,
    repository.repo,
    metadata.defaultBranch,
    selection.files,
    {
      deadline,
      totalTimeoutMs,
      concurrency,
    },
  )

  warnings.push(...downloads.warnings)

  const extracted = extractRepositoryObservations(downloads.files)
  warnings.push(...extracted.warnings)

  const observations: Observation[] = extracted.observations

  return {
    target: {
      requestedUrl: repository.requestedUrl,
      repositoryUrl: repository.repositoryUrl,
      owner: repository.owner,
      repo: repository.repo,
      defaultBranch: metadata.defaultBranch,
      language: metadata.language,
    },
    detections: engine.detect('GITHUB', observations),
    resources: {
      analyzedFiles: downloads.files.map((file) => file.path),
      skippedFiles: selection.skippedFiles + downloads.failed,
      treeTruncated: tree.truncated,
    },
    warnings: boundWarnings(warnings),
    durationMs: elapsedMs(startedAt),
  }
}

interface DownloadContext {
  deadline: number
  totalTimeoutMs: number
  concurrency: number
}

interface DownloadResult {
  /** Downloaded files in selection order, not completion order. */
  files: GitHubFile[]
  /** Files that were selected but could not be read. */
  failed: number
  warnings: string[]
}

/**
 * Downloads selected files with a small worker pool.
 *
 * Results are stored by index so evidence order follows the selection order and
 * a slow request cannot reshuffle the report. Rate limiting and authentication
 * failures abort the whole scan; an individual missing or oversized file only
 * becomes a warning.
 */
async function downloadSelectedFiles(
  client: GitHubClient,
  owner: string,
  repo: string,
  ref: string,
  selected: readonly SelectedFile[],
  context: DownloadContext,
): Promise<DownloadResult> {
  const results: Array<GitHubFile | null> = Array.from({ length: selected.length }, () => null)
  const warnings: string[] = []
  let next = 0
  let failed = 0
  let deadlineReported = false
  // A property, not a local: the assignment happens inside a worker closure, and
  // a plain `let` would be flow-narrowed to its initializer here.
  const state: { fatal: { code: string; message: string; statusCode: number } | null } = {
    fatal: null,
  }

  const worker = async (): Promise<void> => {
    for (;;) {
      if (state.fatal !== null) return

      const index = next
      next += 1
      if (index >= selected.length) return

      const file = selected[index]
      if (file === undefined) return

      if (Date.now() >= context.deadline) {
        failed += 1
        if (!deadlineReported) {
          deadlineReported = true
          warnings.push(
            `The scan deadline (${context.totalTimeoutMs} ms) was reached before every selected file could be read.`,
          )
        }
        continue
      }

      try {
        results[index] = await client.getFile(owner, repo, file.path, ref)
      } catch (error) {
        if (
          error instanceof AppError &&
          (error.code === 'github_rate_limited' || error.code === 'github_auth_failed')
        ) {
          state.fatal = { code: error.code, message: error.message, statusCode: error.statusCode }
          return
        }

        failed += 1
        warnings.push(describeFileFailure(file.path, error))
      }
    }
  }

  const workers = Array.from({ length: Math.min(context.concurrency, selected.length) }, () =>
    worker(),
  )

  await Promise.all(workers)

  // The rate limit is a property of the whole scan, not of one file: returning a
  // partial report here would present a misleading result.
  if (state.fatal !== null) {
    throw new AppError(state.fatal.code, state.fatal.message, state.fatal.statusCode)
  }

  return {
    files: results.filter((file): file is GitHubFile => file !== null),
    failed,
    warnings,
  }
}

function describeFileFailure(path: string, error: unknown): string {
  if (error instanceof AppError) return `${path}: ${error.message}`

  return `${path}: ${toErrorMessage(error)}`
}

function boundWarnings(warnings: readonly string[]): string[] {
  if (warnings.length <= MAX_WARNINGS) return [...warnings]

  return [
    ...warnings.slice(0, MAX_WARNINGS),
    `…and ${warnings.length - MAX_WARNINGS} more issues were not reported.`,
  ]
}
