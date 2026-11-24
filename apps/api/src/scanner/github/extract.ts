import type { Observation } from '@stackscan/shared'
import type { GitHubFile } from './client'

/**
 * Converts repository files into normalized observations.
 *
 * Repository content is untrusted input. Nothing here executes, evaluates or
 * resolves a path: files are parsed as data with size-bounded regular
 * expressions, and anything that cannot be parsed becomes a warning rather than
 * a failed scan.
 */

export interface ExtractedRepository {
  observations: Observation[]
  warnings: string[]
}

/** A hard stop even before the engine's own 5,000-observation cap. */
const MAX_OBSERVATIONS = 4_000
const MAX_DEPENDENCIES = 300
const MAX_IMPORTS_PER_FILE = 60
const MAX_CONFIG_LINES = 200

interface Dependency {
  name: string
  version: string | null
}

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

/** Only these keys are useful for detection; every other `.env` value is ignored. */
const ENV_KEYS = new Set([
  'DATABASE_URL',
  'REDIS_URL',
  'REDIS_URI',
  'MONGO_URI',
  'MONGODB_URI',
  'MONGO_URL',
  'MONGODB_URL',
])

export function extractRepositoryObservations(files: readonly GitHubFile[]): ExtractedRepository {
  const observations: Observation[] = []
  const warnings: string[] = []
  const seen = new Set<string>()
  let observationCapReported = false

  const add = (observation: Observation): void => {
    if (observations.length >= MAX_OBSERVATIONS) {
      if (!observationCapReported) {
        observationCapReported = true
        warnings.push(
          `Only the first ${MAX_OBSERVATIONS} observations were analyzed; the remaining files contributed nothing.`,
        )
      }
      return
    }

    const key = observationKey(observation)
    if (seen.has(key)) return
    seen.add(key)
    observations.push(observation)
  }

  for (const file of files) {
    const originalBasename = file.path.split('/').pop() ?? ''
    const basename = originalBasename.toLowerCase()
    const extension = readExtension(basename)
    let parsedAsManifest = false

    try {
      switch (basename) {
        case 'package.json':
          parsedAsManifest = parsePackageJson(file, add)
          break
        case 'composer.json':
          parsedAsManifest = parseComposer(file, add)
          break
        case 'requirements.txt':
          parsedAsManifest = parseRequirementsFile(file, add)
          break
        case 'pyproject.toml':
          parsedAsManifest = parsePyproject(file, add)
          break
        case 'pipfile':
          parsedAsManifest = parsePipfile(file, add)
          break
        case 'pom.xml':
          parsedAsManifest = parsePom(file, add)
          break
        case 'build.gradle':
        case 'build.gradle.kts':
          parsedAsManifest = parseGradle(file, add)
          break
        default:
          break
      }
    } catch {
      warnings.push(`Could not parse ${file.path}; it was skipped.`)
    }

    if (parsedAsManifest && isPathOnlyManifest(basename)) {
      // Maven, Gradle and Python project files are also path evidence on their
      // own; their contents prove dependencies separately.
      addConfig(add, file.path, '', originalBasename)
    }

    if (isEnvFile(basename)) {
      parseEnvFile(file, add)
    } else if (isComposeFile(basename)) {
      parseComposeFile(file, add)
    } else if (isPathOnlyConfig(basename)) {
      addConfig(add, file.path, '', originalBasename)
    }

    if (extension !== null && SOURCE_EXTENSIONS.has(extension)) {
      extractImports(file, extension, add)
    }
  }

  return { observations, warnings }
}

// ---------------------------------------------------------------------------
// Manifests
// ---------------------------------------------------------------------------

type AddObservation = (observation: Observation) => void

function addDependency(add: AddObservation, file: string, dependency: Dependency): void {
  add({
    type: 'DEPENDENCY_MANIFEST',
    file,
    dependency: dependency.name,
    version: dependency.version,
    source: file,
  })
}

function addConfig(add: AddObservation, file: string, key: string, value: string): void {
  add({ type: 'FRAMEWORK_CONFIG', file, key, value, source: file })
}

function parsePackageJson(file: GitHubFile, add: AddObservation): boolean {
  const parsed: unknown = JSON.parse(file.content)
  if (!isRecord(parsed)) throw new Error('not an object')

  let added = 0

  for (const section of [
    'dependencies',
    'devDependencies',
    'peerDependencies',
    'optionalDependencies',
  ]) {
    if (added >= MAX_DEPENDENCIES) break

    const group = parsed[section]
    if (!isRecord(group)) continue

    for (const [name, version] of Object.entries(group)) {
      if (added >= MAX_DEPENDENCIES) break
      if (typeof version !== 'string') continue
      addDependency(add, file.path, { name, version })
      added += 1
    }
  }

  const engines = parsed['engines']
  if (isRecord(engines) && typeof engines['node'] === 'string') {
    // The rule matches a value containing the word "node"; prefixing the range
    // keeps this observation readable as evidence.
    addConfig(add, file.path, 'engines.node', `node ${engines['node']}`)
  }

  return true
}

function parseComposer(file: GitHubFile, add: AddObservation): boolean {
  const parsed: unknown = JSON.parse(file.content)
  if (!isRecord(parsed)) throw new Error('not an object')

  let added = 0

  for (const section of ['require', 'require-dev']) {
    if (added >= MAX_DEPENDENCIES) break

    const group = parsed[section]
    if (!isRecord(group)) continue

    for (const [name, version] of Object.entries(group)) {
      if (added >= MAX_DEPENDENCIES) break
      if (typeof version !== 'string') continue
      addDependency(add, file.path, { name: name.toLowerCase(), version })
      added += 1
    }
  }

  return true
}

function parseRequirementsFile(file: GitHubFile, add: AddObservation): boolean {
  let count = 0

  for (const rawLine of file.content.split(/\r?\n/)) {
    if (count >= MAX_DEPENDENCIES) break

    const line = rawLine.replace(/\s+#.*$/, '').trim()
    if (line.length === 0 || line.startsWith('#')) continue
    // Options (`-r`, `--index-url`) and direct URL installs are not names.
    if (line.startsWith('-') || /^(?:git\+|https?:|file:)/i.test(line)) continue

    const dependency = parseRequirementSpec(line)
    if (dependency === null) continue

    addDependency(add, file.path, dependency)
    count += 1
  }

  return true
}

function parseRequirementSpec(spec: string): Dependency | null {
  const withoutMarker = spec.split(';')[0]?.trim() ?? ''
  const match = /^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]*])?\s*(.*)$/.exec(withoutMarker)
  if (match === null) return null

  const name = match[1]
  if (name === undefined) return null

  const remainder = match[2] ?? ''
  // Only an exact equality is a version. `>=2.9`, `~=3.0.3` and `==5.*` are
  // constraints, and recording a number from them would fabricate a fact.
  const exact = /^(?:===|==)\s*([0-9][0-9A-Za-z.+_-]*)\s*$/.exec(remainder)
  const version = exact?.[1] ?? null

  return { name: name.toLowerCase(), version }
}

/**
 * Turns a package-manager constraint into a version only when it is exact.
 * `==5.0.6` is a pinned version; `^3.0.0` and `>=2.9` are ranges, and reporting
 * a number from them would be a guess.
 */
function versionFromSpec(raw: string): string | null {
  const trimmed = raw.trim()
  if (trimmed.length === 0 || trimmed === '*') return null

  const exact = /^(?:===|==)\s*([0-9][0-9A-Za-z.+_-]*)/.exec(trimmed)
  if (exact?.[1] !== undefined) return exact[1]

  return /^[0-9]/.test(trimmed) ? trimmed : null
}

function parsePyproject(file: GitHubFile, add: AddObservation): boolean {
  const content = file.content
  let added = 0

  // PEP 621: dependencies / optional-dependencies arrays of PEP 508 strings.
  for (const match of content.matchAll(/dependencies\s*=\s*\[([\s\S]*?)]/g)) {
    const block = match[1] ?? ''

    for (const quoted of block.matchAll(/["']([^"']+)["']/g)) {
      const spec = quoted[1]
      if (spec === undefined || added >= MAX_DEPENDENCIES) continue

      const dependency = parseRequirementSpec(spec)
      if (dependency === null) continue

      addDependency(add, file.path, dependency)
      added += 1
    }
  }

  // Poetry: [tool.poetry.dependencies] and its group variants.
  const sectionPattern = /^\[tool\.poetry(?:\.group\.[^.\]]+)?\.dependencies]\s*$/gm

  for (const section of content.matchAll(sectionPattern)) {
    const start = (section.index ?? 0) + section[0].length
    const rest = content.slice(start)
    const nextSection = rest.search(/^\[/m)
    const block = nextSection === -1 ? rest : rest.slice(0, nextSection)

    for (const line of block.split(/\r?\n/)) {
      if (added >= MAX_DEPENDENCIES) break

      const match = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*=\s*(.*)$/.exec(line)
      if (match === null) continue

      const name = match[1]
      if (name === undefined || name === 'python') continue

      const value = match[2] ?? ''
      const quoted = /["']([^"']+)["']/.exec(value)?.[1]
      const version = quoted === undefined ? null : versionFromSpec(quoted)

      addDependency(add, file.path, { name: name.toLowerCase(), version })
      added += 1
    }
  }

  return true
}

function parsePipfile(file: GitHubFile, add: AddObservation): boolean {
  const lines = file.content.split(/\r?\n/)
  let inPackages = false
  let added = 0

  for (const line of lines) {
    const trimmed = line.trim()

    if (trimmed.startsWith('[')) {
      inPackages = /^\[(?:dev-packages|packages)]$/i.test(trimmed)
      continue
    }

    if (!inPackages || added >= MAX_DEPENDENCIES) continue

    const match = /^([A-Za-z0-9][A-Za-z0-9._-]*)\s*=\s*(.*)$/.exec(trimmed)
    if (match === null) continue

    const name = match[1]
    if (name === undefined) continue

    const rawVersion = (match[2] ?? '').replace(/^["']|["']$/g, '').trim()
    const version = versionFromSpec(rawVersion)

    addDependency(add, file.path, { name: name.toLowerCase(), version })
    added += 1
  }

  return true
}

function parsePom(file: GitHubFile, add: AddObservation): boolean {
  let added = 0

  for (const block of file.content.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g)) {
    if (added >= MAX_DEPENDENCIES) break

    const body = block[1] ?? ''
    const groupId = readXmlTag(body, 'groupId')
    const artifactId = readXmlTag(body, 'artifactId')
    if (groupId === null || artifactId === null) continue

    const rawVersion = readXmlTag(body, 'version')
    const version = rawVersion !== null && !rawVersion.includes('${') ? rawVersion : null

    addDependency(add, file.path, { name: `${groupId}:${artifactId}`, version })
    added += 1
  }

  return true
}

function readXmlTag(xml: string, tag: string): string | null {
  return new RegExp(`<${tag}>\\s*([^<]+?)\\s*</${tag}>`).exec(xml)?.[1] ?? null
}

function parseGradle(file: GitHubFile, add: AddObservation): boolean {
  const pattern =
    /^\s*(?:implementation|api|compileOnly|runtimeOnly|testImplementation|annotationProcessor|classpath)\s*\(?\s*['"]([^'"]+)['"]/gm
  let added = 0

  for (const match of file.content.matchAll(pattern)) {
    if (added >= MAX_DEPENDENCIES) break

    const coordinate = match[1]
    if (coordinate === undefined) continue

    const parts = coordinate.split(':')
    if (parts.length < 2) continue

    const name = `${parts[0] ?? ''}:${parts[1] ?? ''}`
    const rawVersion = parts[2] ?? ''
    const version = rawVersion.length > 0 && !rawVersion.includes('$') ? rawVersion : null

    addDependency(add, file.path, { name, version })
    added += 1
  }

  return true
}

// ---------------------------------------------------------------------------
// Configuration files
// ---------------------------------------------------------------------------

function isEnvFile(basename: string): boolean {
  return basename === '.env' || basename.startsWith('.env.')
}

/** Manifests that a path-only fingerprint rule also recognizes. */
function isPathOnlyManifest(basename: string): boolean {
  return (
    basename === 'requirements.txt' ||
    basename === 'pyproject.toml' ||
    basename === 'pipfile' ||
    basename === 'pom.xml' ||
    basename === 'build.gradle' ||
    basename === 'build.gradle.kts'
  )
}

function isComposeFile(basename: string): boolean {
  return /^(?:docker-)?compose\.ya?ml$/.test(basename)
}

function isPathOnlyConfig(basename: string): boolean {
  return (
    basename === '.nvmrc' ||
    basename === 'manage.py' ||
    basename === 'artisan' ||
    basename === 'nest-cli.json' ||
    /^vite\.config\./.test(basename) ||
    /^webpack\.config\./.test(basename) ||
    /^tailwind\.config\./.test(basename) ||
    /^application(?:-[a-z0-9-]+)?\.(?:properties|ya?ml)$/.test(basename)
  )
}

/**
 * `.env` files commonly contain live secrets. Only keys that can identify a
 * service are read, and connection strings are stripped of credentials, query
 * parameters and fragments before they can become evidence.
 */
function parseEnvFile(file: GitHubFile, add: AddObservation): void {
  for (const rawLine of file.content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (line.length === 0 || line.startsWith('#')) continue

    const separator = line.indexOf('=')
    if (separator <= 0) continue

    const key = line
      .slice(0, separator)
      .replace(/^export\s+/i, '')
      .trim()
      .toUpperCase()
    if (!ENV_KEYS.has(key)) continue

    const rawValue = line
      .slice(separator + 1)
      .trim()
      .replace(/^["']|["']$/g, '')

    addConfig(add, file.path, key, redactConnectionString(rawValue))
  }
}

function redactConnectionString(value: string): string {
  try {
    const url = new URL(value)
    if (!/^(?:postgres|postgresql|redis|rediss|mongodb|mongodb\+srv):$/.test(url.protocol)) {
      return '***'
    }

    url.username = ''
    url.password = ''
    url.search = ''
    url.hash = ''
    return url.toString()
  } catch {
    // Not a URL: do not risk echoing whatever it is.
    return '***'
  }
}

/**
 * Compose files prove service choice through image and service names. They also
 * frequently hard-code credentials, so secret-bearing lines are dropped and
 * each remaining line is a separate observation for readable evidence.
 */
function parseComposeFile(file: GitHubFile, add: AddObservation): void {
  let lines = 0

  for (const rawLine of file.content.split(/\r?\n/)) {
    if (lines >= MAX_CONFIG_LINES) break

    const line = rawLine.trim()
    if (line.length === 0 || line.startsWith('#')) continue
    // Secret-bearing assignments are dropped entirely. Connection URLs are
    // dropped too: even without a password they routinely carry tokens in the
    // query string, and the image or service name already proves the datastore.
    if (/(?:password|secret|token|api[_-]?key)\s*[:=]/i.test(line)) continue
    if (line.includes('://')) continue

    addConfig(add, file.path, '', line)
    lines += 1
  }
}

// ---------------------------------------------------------------------------
// Source imports
// ---------------------------------------------------------------------------

function extractImports(file: GitHubFile, extension: string, add: AddObservation): void {
  const specifiers = new Set<string>()
  const content = file.content

  const collect = (pattern: RegExp, group = 1): void => {
    for (const match of content.matchAll(pattern)) {
      const specifier = match[group]?.trim()
      if (specifier === undefined || specifier.length === 0) continue
      if (specifier.startsWith('.') || specifier.startsWith('/')) continue
      if (specifier.startsWith('#')) continue

      specifiers.add(specifier)
      if (specifiers.size >= MAX_IMPORTS_PER_FILE) return
    }
  }

  if (['js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx'].includes(extension)) {
    // Named imports, side-effect imports, CommonJS requires, dynamic imports and
    // re-exports. The patterns stop at a quote or semicolon so one statement
    // cannot swallow another.
    collect(/\bimport\s+[^;'"`]*?\bfrom\s*["']([^"']+)["']/g)
    collect(/\bimport\s*["']([^"']+)["']/g)
    collect(/\brequire\s*\(\s*["']([^"']+)["']\s*\)/g)
    collect(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)
    collect(/\bexport\s+(?:\*|\{[^}]*\})\s*from\s*["']([^"']+)["']/g)
  } else if (extension === 'py') {
    collect(/^\s*from\s+([A-Za-z_][\w.]*)\s+import\b/gm)
    for (const match of content.matchAll(
      /^\s*import\s+([A-Za-z_][\w.]*(?:\s*,\s*[A-Za-z_][\w.]*)*)/gm,
    )) {
      const list = match[1]
      if (list === undefined) continue

      for (const name of list.split(',')) {
        const specifier = name.trim()
        if (specifier.length === 0) continue
        specifiers.add(specifier)
        if (specifiers.size >= MAX_IMPORTS_PER_FILE) break
      }
    }
  } else if (extension === 'java' || extension === 'kt') {
    collect(/^\s*import\s+(?:static\s+)?([\w.]+)/gm)
  } else if (extension === 'php') {
    collect(/^\s*use\s+([A-Za-z0-9_\\]+)/gm)
  }

  for (const specifier of specifiers) {
    add({ type: 'SOURCE_IMPORT', specifier, file: file.path, source: file.path })
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function readExtension(basename: string): string | null {
  const dot = basename.lastIndexOf('.')
  return dot <= 0 ? null : basename.slice(dot + 1)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function observationKey(observation: Observation): string {
  switch (observation.type) {
    case 'DEPENDENCY_MANIFEST':
      return ['M', observation.file, observation.dependency, observation.version ?? ''].join(
        '\u0000',
      )
    case 'FRAMEWORK_CONFIG':
      return ['F', observation.file, observation.key, observation.value].join('\u0000')
    case 'SOURCE_IMPORT':
      return ['I', observation.file, observation.specifier].join('\u0000')
    default:
      return [observation.type, observation.source].join('\u0000')
  }
}
