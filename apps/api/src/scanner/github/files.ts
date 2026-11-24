import type { GitHubTreeEntry } from './client'

/**
 * Chooses which repository files are worth downloading.
 *
 * The analyzer never clones: every file costs an API request, so selection is a
 * budget problem. Manifests prove dependencies and versions, config files prove
 * frameworks by path or content, and a bounded set of source files proves
 * imports. Tests, vendored code, build output and assets cannot help detection.
 */

export interface FileSelectionLimits {
  /** Hard cap for downloaded files, across all categories. */
  maxFiles: number
  maxManifests: number
  maxConfigs: number
  maxSourceFiles: number
  /** Largest single file the analyzer will decode. */
  maxFileBytes: number
  /** Combined tree-reported size budget. */
  maxTotalBytes: number
}

export const DEFAULT_FILE_LIMITS: FileSelectionLimits = {
  maxFiles: 40,
  maxManifests: 10,
  maxConfigs: 15,
  maxSourceFiles: 20,
  maxFileBytes: 256_000,
  maxTotalBytes: 2_000_000,
}

export interface SelectedFile {
  path: string
  /** Tree-reported size, when GitHub provided one. */
  size: number | null
}

export interface FileSelection {
  files: SelectedFile[]
  /** Candidates the scan did not download: budget and size limits. */
  skippedFiles: number
  warnings: string[]
}

type Category = 'manifest' | 'config' | 'source'

const MANIFEST_FILES = new Set([
  'package.json',
  'composer.json',
  'requirements.txt',
  'pyproject.toml',
  'pipfile',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
])

const CONFIG_FILES = new Set(['nest-cli.json', '.nvmrc', 'manage.py', 'artisan'])

const CONFIG_PATTERNS: ReadonlyArray<RegExp> = [
  /^vite\.config\.(?:js|ts|mjs|cjs|mts|cts)$/,
  /^webpack\.config\.(?:js|ts|mjs|cjs)$/,
  /^tailwind\.config\.(?:js|ts|mjs|cjs)$/,
  /^application(?:-[a-z0-9-]+)?\.(?:properties|ya?ml)$/,
  /^\.env(?:\.[a-z0-9._-]+)?$/,
  /^(?:docker-)?compose\.ya?ml$/,
]

const LOCKFILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'composer.lock',
  'pipfile.lock',
  'poetry.lock',
  'gemfile.lock',
  'cargo.lock',
])

const EXCLUDED_SEGMENTS = new Set([
  'node_modules',
  'vendor',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.output',
  '.git',
  '.venv',
  'venv',
  '__pycache__',
  'coverage',
  'target',
  'obj',
  '.idea',
  '.vscode',
  'test',
  'tests',
  '__tests__',
  'spec',
  'e2e',
  'fixtures',
  'docs',
  'examples',
  'samples',
])

const SOURCE_EXTENSIONS = new Set([
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'mts',
  'cts',
  'tsx',
  'py',
  'java',
  'kt',
  'php',
])

const BINARY_OR_NOISE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'avif',
  'ico',
  'svg',
  'woff',
  'woff2',
  'ttf',
  'eot',
  'otf',
  'mp4',
  'webm',
  'mp3',
  'wav',
  'pdf',
  'zip',
  'gz',
  'tgz',
  'tar',
  '7z',
  'map',
  'lock',
  'min.js',
  'min.css',
])

interface Candidate {
  entry: GitHubTreeEntry
  category: Category
  rank: number
  depth: number
}

export function selectRepositoryFiles(
  entries: readonly GitHubTreeEntry[],
  limits: Partial<FileSelectionLimits> = {},
): FileSelection {
  const effective: FileSelectionLimits = { ...DEFAULT_FILE_LIMITS, ...limits }
  const candidates: Candidate[] = []
  let oversized = 0
  let skippedFiles = 0

  for (const entry of entries) {
    if (entry.type !== 'blob') continue

    const category = categorize(entry.path)
    if (category === null) continue

    if (entry.size !== null && entry.size > effective.maxFileBytes) {
      oversized += 1
      skippedFiles += 1
      continue
    }

    candidates.push({
      entry,
      category,
      rank: categoryRank(entry.path, category),
      depth: entry.path.split('/').length,
    })
  }

  candidates.sort(
    (left, right) =>
      categoryOrder(left.category) - categoryOrder(right.category) ||
      left.rank - right.rank ||
      left.depth - right.depth ||
      left.entry.path.localeCompare(right.entry.path),
  )

  const files: SelectedFile[] = []
  const warnings: string[] = []
  const perCategory: Record<Category, number> = { manifest: 0, config: 0, source: 0 }
  const categoryLimits: Record<Category, number> = {
    manifest: effective.maxManifests,
    config: effective.maxConfigs,
    source: effective.maxSourceFiles,
  }
  let totalBytes = 0

  for (const candidate of candidates) {
    const size = candidate.entry.size

    if (
      files.length >= effective.maxFiles ||
      perCategory[candidate.category] >= categoryLimits[candidate.category]
    ) {
      skippedFiles += 1
      continue
    }

    // Tree sizes are advisory but good enough to avoid spending the request
    // budget on a repository that would exceed the combined byte cap.
    if (size !== null && totalBytes + size > effective.maxTotalBytes) {
      skippedFiles += 1
      continue
    }

    files.push({ path: candidate.entry.path, size })
    perCategory[candidate.category] += 1
    if (size !== null) totalBytes += size
  }

  if (files.length >= effective.maxFiles) {
    const analyzed = effective.maxFiles === 1 ? 'file was' : 'files were'
    const skipped = `${skippedFiles} ${skippedFiles === 1 ? 'file was' : 'files were'}`
    warnings.push(`Only ${effective.maxFiles} ${analyzed} analyzed; ${skipped} skipped.`)
  } else if (skippedFiles > 0) {
    warnings.push(
      `${skippedFiles} ${skippedFiles === 1 ? 'file was' : 'files were'} skipped by the file budget.`,
    )
  }

  if (oversized > 0) {
    warnings.push(
      `${oversized} ${oversized === 1 ? 'file was' : 'files were'} larger than ${Math.round(
        effective.maxFileBytes / 1000,
      )} KB and ${oversized === 1 ? 'was' : 'were'} skipped.`,
    )
  }

  return { files, skippedFiles, warnings }
}

function categoryOrder(category: Category): number {
  if (category === 'manifest') return 0
  if (category === 'config') return 1
  return 2
}

function categorize(path: string): Category | null {
  const segments = path.split('/').map((segment) => segment.toLowerCase())

  if (segments.some((segment) => EXCLUDED_SEGMENTS.has(segment))) return null

  const basename = segments[segments.length - 1] ?? ''
  const extension = readExtension(basename)

  if (basename.length === 0 || LOCKFILES.has(basename)) return null
  if (extension !== null && BINARY_OR_NOISE_EXTENSIONS.has(extension)) return null
  if (basename.endsWith('.d.ts')) return null

  if (MANIFEST_FILES.has(basename)) return 'manifest'
  if (CONFIG_FILES.has(basename)) return 'config'
  if (CONFIG_PATTERNS.some((pattern) => pattern.test(basename))) return 'config'
  if (extension !== null && SOURCE_EXTENSIONS.has(extension)) return 'source'

  return null
}

/** Lower rank means "more likely to prove something", within a category. */
function categoryRank(path: string, category: Category): number {
  const depth = path.split('/').length

  if (category === 'manifest') return depth === 1 ? 0 : 1

  if (category === 'config') {
    // Root-level framework config is the normal layout; nested configs are
    // usually examples or packages inside a monorepo.
    return depth === 1 ? 0 : 1
  }

  const basename = path.split('/').pop() ?? ''
  const dot = basename.indexOf('.')
  const stem = basename.slice(0, dot === -1 ? undefined : dot)

  if (['main', 'index', 'server', 'app', 'application'].includes(stem)) return 0
  if (/(^|\/)(src|app)\//.test(path)) return 1
  if (/(^|\/)lib\//.test(path)) return 2
  return 3
}

function readExtension(basename: string): string | null {
  if (basename.endsWith('.min.js')) return 'min.js'
  if (basename.endsWith('.min.css')) return 'min.css'

  const dot = basename.lastIndexOf('.')
  return dot <= 0 ? null : basename.slice(dot + 1)
}
