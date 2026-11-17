import type { Observation } from '@stackscan/shared'
import type { FingerprintRule } from './rule-schema'
import { truncateMatchedValue } from './normalize'
import { normalizeVersion } from './version'

/**
 * A single observation that satisfied a rule. Values are bounded here, before
 * they become evidence rows or API payloads.
 */
export interface RuleMatch {
  matchedValue: string
  /** Concrete origin of the observation. */
  source: string
  version: string | null
}

export interface CompiledRule {
  rule: FingerprintRule
  /**
   * Observations are pre-grouped by type by the engine, so a rule only ever sees
   * the mechanism it targets.
   *
   * Declared as a property, not a method: the engine destructures it, and a
   * method signature would lose its `this` binding.
   */
  match: (observations: readonly Observation[]) => RuleMatch[]
}

type VersionSpec = NonNullable<FingerprintRule['version']>

/**
 * Compiles every pattern once, at engine construction. A rule that cannot be
 * compiled is a programming error and fails loudly here rather than silently
 * producing no detections.
 */
export function compileRule(rule: FingerprintRule): CompiledRule {
  const extract =
    rule.version?.from === 'extract' ? compile(rule.version.pattern, undefined) : undefined

  switch (rule.type) {
    case 'HTTP_HEADER': {
      const pattern = rule.pattern === undefined ? undefined : compile(rule.pattern, rule.flags)
      return { rule, match: (observations) => matchHeaders(rule, observations, pattern, extract) }
    }

    case 'HTML_PATTERN': {
      const pattern = compile(rule.pattern, rule.flags)
      return { rule, match: (observations) => matchHtml(rule, observations, pattern, extract) }
    }

    case 'JS_GLOBAL':
      return { rule, match: (observations) => matchGlobals(rule, observations) }

    case 'SCRIPT_SOURCE': {
      const pattern = compile(rule.pattern, rule.flags)
      return { rule, match: (observations) => matchScripts(rule, observations, pattern, extract) }
    }

    case 'CSS_SOURCE': {
      const pattern = compile(rule.pattern, rule.flags)
      const content =
        rule.contentPattern === undefined ? undefined : compile(rule.contentPattern, rule.flags)
      return {
        rule,
        match: (observations) => matchStylesheets(rule, observations, pattern, content, extract),
      }
    }

    case 'DEPENDENCY_MANIFEST': {
      const file = compile(rule.file, undefined)
      const dependency =
        rule.dependencyPattern === undefined
          ? undefined
          : compile(rule.dependencyPattern, undefined)
      return { rule, match: (observations) => matchManifests(rule, observations, file, dependency) }
    }

    case 'SOURCE_IMPORT': {
      const specifier = compile(rule.specifier, rule.flags)
      return { rule, match: (observations) => matchImports(rule, observations, specifier, extract) }
    }

    case 'FRAMEWORK_CONFIG': {
      const file = compile(rule.file, undefined)
      const key = rule.keyPattern === undefined ? undefined : compile(rule.keyPattern, undefined)
      const value =
        rule.valuePattern === undefined ? undefined : compile(rule.valuePattern, undefined)
      return {
        rule,
        match: (observations) => matchConfigs(rule, observations, file, key, value, extract),
      }
    }
  }
}

function compile(source: string, flags: string | undefined): RegExp {
  try {
    // No `g` flag, ever: a stateful regex would make repeated matches depend on
    // earlier calls.
    return new RegExp(source, flags ?? 'i')
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`Invalid fingerprint pattern "${source}" (${reason})`, { cause: error })
  }
}

function matchHeaders(
  rule: Extract<FingerprintRule, { type: 'HTTP_HEADER' }>,
  observations: readonly Observation[],
  pattern: RegExp | undefined,
  extract: RegExp | undefined,
): RuleMatch[] {
  const matches: RuleMatch[] = []

  for (const observation of observations) {
    if (observation.type !== 'HTTP_HEADER' || observation.name !== rule.header) continue

    const executed = pattern?.exec(observation.value) ?? null
    if (pattern !== undefined && executed === null) continue

    matches.push({
      matchedValue: truncateMatchedValue(observation.value),
      source: observation.source,
      version: versionFrom(rule.version, { executed, matched: observation.value, extract }),
    })
  }

  return matches
}

function matchHtml(
  rule: Extract<FingerprintRule, { type: 'HTML_PATTERN' }>,
  observations: readonly Observation[],
  pattern: RegExp,
  extract: RegExp | undefined,
): RuleMatch[] {
  const matches: RuleMatch[] = []

  for (const observation of observations) {
    if (observation.type !== 'HTML_PATTERN') continue

    const executed = pattern.exec(observation.html)
    if (executed === null) continue

    matches.push({
      matchedValue: truncateMatchedValue(executed[0]),
      source: observation.source,
      version: versionFrom(rule.version, { executed, matched: executed[0], extract }),
    })
  }

  return matches
}

function matchGlobals(
  rule: Extract<FingerprintRule, { type: 'JS_GLOBAL' }>,
  observations: readonly Observation[],
): RuleMatch[] {
  const matches: RuleMatch[] = []

  for (const observation of observations) {
    if (observation.type !== 'JS_GLOBAL' || observation.name !== rule.global) continue

    matches.push({
      matchedValue: observation.name,
      source: observation.source,
      // A global's presence proves the library, not its version.
      version: null,
    })
  }

  return matches
}

function matchScripts(
  rule: Extract<FingerprintRule, { type: 'SCRIPT_SOURCE' }>,
  observations: readonly Observation[],
  pattern: RegExp,
  extract: RegExp | undefined,
): RuleMatch[] {
  const matches: RuleMatch[] = []

  for (const observation of observations) {
    if (observation.type !== 'SCRIPT_SOURCE') continue

    const executed = pattern.exec(observation.url)
    if (executed === null) continue

    matches.push({
      matchedValue: truncateMatchedValue(observation.url),
      source: observation.source,
      version: versionFrom(rule.version, { executed, matched: observation.url, extract }),
    })
  }

  return matches
}

function matchStylesheets(
  rule: Extract<FingerprintRule, { type: 'CSS_SOURCE' }>,
  observations: readonly Observation[],
  pattern: RegExp,
  content: RegExp | undefined,
  extract: RegExp | undefined,
): RuleMatch[] {
  const matches: RuleMatch[] = []

  for (const observation of observations) {
    if (observation.type !== 'CSS_SOURCE') continue

    const executed = pattern.exec(observation.url)
    if (executed === null) continue

    // A content-matched rule must actually see the content. Without this, a
    // broad URL pattern would match every stylesheet when the body is absent.
    if (content !== undefined) {
      if (observation.content === undefined || content.exec(observation.content) === null) continue
    }

    matches.push({
      matchedValue: truncateMatchedValue(`${observation.url}`),
      source: observation.source,
      version: versionFrom(rule.version, { executed, matched: observation.url, extract }),
    })
  }

  return matches
}

function matchManifests(
  rule: Extract<FingerprintRule, { type: 'DEPENDENCY_MANIFEST' }>,
  observations: readonly Observation[],
  file: RegExp,
  dependencyPattern: RegExp | undefined,
): RuleMatch[] {
  const matches: RuleMatch[] = []

  for (const observation of observations) {
    if (observation.type !== 'DEPENDENCY_MANIFEST' || !file.test(observation.file)) continue

    if (
      rule.dependency !== undefined &&
      observation.dependency.toLowerCase() !== rule.dependency.toLowerCase()
    ) {
      continue
    }

    if (dependencyPattern !== undefined && !dependencyPattern.test(observation.dependency)) {
      continue
    }

    matches.push({
      matchedValue: observation.dependency,
      source: observation.source,
      version: versionFrom(rule.version, {
        matched: observation.dependency,
        dependencyVersion: observation.version,
      }),
    })
  }

  return matches
}

function matchImports(
  rule: Extract<FingerprintRule, { type: 'SOURCE_IMPORT' }>,
  observations: readonly Observation[],
  specifier: RegExp,
  extract: RegExp | undefined,
): RuleMatch[] {
  const matches: RuleMatch[] = []

  for (const observation of observations) {
    if (observation.type !== 'SOURCE_IMPORT') continue

    const executed = specifier.exec(observation.specifier)
    if (executed === null) continue

    matches.push({
      matchedValue: truncateMatchedValue(observation.specifier),
      source: observation.source,
      version: versionFrom(rule.version, {
        executed,
        matched: observation.specifier,
        extract,
      }),
    })
  }

  return matches
}

function matchConfigs(
  rule: Extract<FingerprintRule, { type: 'FRAMEWORK_CONFIG' }>,
  observations: readonly Observation[],
  file: RegExp,
  key: RegExp | undefined,
  value: RegExp | undefined,
  extract: RegExp | undefined,
): RuleMatch[] {
  const matches: RuleMatch[] = []

  for (const observation of observations) {
    if (observation.type !== 'FRAMEWORK_CONFIG' || !file.test(observation.file)) continue
    if (key !== undefined && !key.test(observation.key)) continue
    if (value !== undefined && !value.test(observation.value)) continue

    const matched =
      observation.key.length > 0 ? `${observation.key}=${observation.value}` : observation.value
    const executed = extract === undefined ? null : (value?.exec(observation.value) ?? null)

    matches.push({
      matchedValue: truncateMatchedValue(matched),
      source: observation.source,
      version: versionFrom(rule.version, {
        executed,
        matched: observation.value.length > 0 ? observation.value : observation.file,
        extract,
      }),
    })
  }

  return matches
}

interface VersionInputs {
  /** Result of the rule's primary pattern, when it has one. */
  executed?: RegExpExecArray | null
  /** The string the rule matched, used by `extract`. */
  matched: string
  extract?: RegExp | undefined
  dependencyVersion?: string | null
}

function versionFrom(spec: VersionSpec | undefined, inputs: VersionInputs): string | null {
  if (spec === undefined) return null

  if (spec.from === 'dependency') {
    return normalizeVersion(inputs.dependencyVersion)
  }

  if (spec.from === 'match') {
    return normalizeVersion(inputs.executed?.[spec.group])
  }

  const extracted = inputs.extract?.exec(inputs.matched)
  return normalizeVersion(extracted?.[spec.group])
}
