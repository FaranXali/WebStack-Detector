import type { ObservationType } from '@stackscan/shared'
import { z } from 'zod'
import { DEFAULT_WEIGHTS } from './confidence'

/**
 * Fingerprint rules are stored as JSONB because the eight mechanisms do not
 * share a structure. This schema is the single definition of what a valid rule
 * is: it runs before a rule is written by the seed and again when a rule is
 * loaded for a scan. A rule that fails is never applied.
 *
 * Rules are authored by us, not by users, but they are still validated: a typo
 * in a JSONB seed would otherwise fail silently at detection time, which is the
 * worst possible place to discover it.
 */

/** Regex sources are bounded and must compile, so a rule cannot fail at match time. */
const regexSourceSchema = z
  .string()
  .min(1)
  .max(300)
  .refine(isValidRegExp, { message: 'must be a valid regular expression' })

const flagsSchema = z
  .string()
  .max(4)
  .regex(/^[imsu]*$/, 'flags may only contain i, m, s and u')
  .refine((flags) => new Set(flags).size === flags.length, 'flags must not repeat')

function isValidRegExp(source: string): boolean {
  try {
    // The same default flags the matcher uses, so validation matches execution.
    new RegExp(source, 'i')
    return true
  } catch {
    return false
  }
}

const versionSchema = z.discriminatedUnion('from', [
  /** Capture group of the rule's own pattern. */
  z.strictObject({
    from: z.literal('match'),
    group: z.number().int().min(0).max(9).default(1),
  }),
  /** Declared version of a dependency in a manifest. Never guessed. */
  z.strictObject({ from: z.literal('dependency') }),
  /** Capture group of an independent pattern over the matched string. */
  z.strictObject({
    from: z.literal('extract'),
    pattern: regexSourceSchema,
    group: z.number().int().min(0).max(9).default(1),
  }),
])

const baseFields = {
  /** Stable slug. Unique per technology, and the key the seed upserts on. */
  name: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9][a-z0-9-]*$/, 'must be a lower-case slug'),
  source: z.enum(['WEBSITE', 'GITHUB', 'BOTH']),
  /** Overrides the mechanism default; 1-100 keeps a typo from dominating. */
  weight: z.number().int().min(1).max(100).optional(),
  /** Correlation key. Rules sharing a group count once toward the score. */
  group: z.string().min(1).max(80).optional(),
  version: versionSchema.optional(),
}

const headerRuleSchema = z.strictObject({
  ...baseFields,
  type: z.literal('HTTP_HEADER'),
  /** Lower-case header name, e.g. `x-powered-by`. */
  header: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9-]+$/, 'header names are stored lower-case'),
  /** Optional value pattern. Omitting it matches on header presence. */
  pattern: regexSourceSchema.optional(),
  flags: flagsSchema.optional(),
})

const htmlRuleSchema = z.strictObject({
  ...baseFields,
  type: z.literal('HTML_PATTERN'),
  pattern: regexSourceSchema,
  flags: flagsSchema.optional(),
})

const jsGlobalRuleSchema = z.strictObject({
  ...baseFields,
  type: z.literal('JS_GLOBAL'),
  /** Exact, case-sensitive global name. */
  global: z.string().min(1).max(120),
})

const scriptRuleSchema = z.strictObject({
  ...baseFields,
  type: z.literal('SCRIPT_SOURCE'),
  pattern: regexSourceSchema,
  flags: flagsSchema.optional(),
})

const cssRuleSchema = z.strictObject({
  ...baseFields,
  type: z.literal('CSS_SOURCE'),
  /** Matched against the stylesheet URL. */
  pattern: regexSourceSchema,
  flags: flagsSchema.optional(),
  /** Matched against fetched CSS when the scanner provides it. */
  contentPattern: regexSourceSchema.optional(),
})

const manifestRuleSchema = z.strictObject({
  ...baseFields,
  type: z.literal('DEPENDENCY_MANIFEST'),
  /** Matched against the manifest path. */
  file: regexSourceSchema,
  /** Exact dependency name, compared case-insensitively. */
  dependency: z.string().min(1).max(200).optional(),
  /** Or a pattern, for families such as `spring-boot-starter-*`. */
  dependencyPattern: regexSourceSchema.optional(),
})

const importRuleSchema = z.strictObject({
  ...baseFields,
  type: z.literal('SOURCE_IMPORT'),
  /** Matched against the module specifier. */
  specifier: regexSourceSchema,
  flags: flagsSchema.optional(),
})

const configRuleSchema = z.strictObject({
  ...baseFields,
  type: z.literal('FRAMEWORK_CONFIG'),
  /** Matched against the config file path. */
  file: regexSourceSchema,
  /** Optional pattern for the configuration key or section. */
  keyPattern: regexSourceSchema.optional(),
  /** Optional pattern for the value or raw fragment. */
  valuePattern: regexSourceSchema.optional(),
})

/**
 * Validates the pattern/flags combination that execution will actually use.
 * `new RegExp(source, 'i')` can succeed while `new RegExp(source, 'u')` fails.
 */
const mechanismSchema = z
  .discriminatedUnion('type', [
    headerRuleSchema,
    htmlRuleSchema,
    jsGlobalRuleSchema,
    scriptRuleSchema,
    cssRuleSchema,
    manifestRuleSchema,
    importRuleSchema,
    configRuleSchema,
  ])
  .superRefine((rule, ctx) => {
    for (const [field, source] of patternEntries(rule)) {
      const flags = 'flags' in rule ? (rule.flags ?? 'i') : 'i'
      try {
        new RegExp(source, flags)
      } catch {
        ctx.addIssue({
          code: 'custom',
          path: [field],
          message: `is not a valid regular expression with flags "${flags}"`,
        })
      }
    }

    // A manifest rule without a target would match every dependency in a file.
    if (
      rule.type === 'DEPENDENCY_MANIFEST' &&
      rule.dependency === undefined &&
      rule.dependencyPattern === undefined
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['dependency'],
        message: 'a manifest rule needs dependency or dependencyPattern',
      })
    }

    // `match` means "capture from the rule's own pattern", so that pattern must
    // exist and the mechanism must have one to capture from.
    if (rule.version?.from === 'match') {
      const hasPattern =
        rule.type === 'HTTP_HEADER' ||
        rule.type === 'HTML_PATTERN' ||
        rule.type === 'SCRIPT_SOURCE' ||
        rule.type === 'CSS_SOURCE' ||
        rule.type === 'SOURCE_IMPORT' ||
        rule.type === 'FRAMEWORK_CONFIG'

      if (!hasPattern || (rule.type === 'HTTP_HEADER' && rule.pattern === undefined)) {
        ctx.addIssue({
          code: 'custom',
          path: ['version'],
          message: 'a match version needs a pattern to capture from',
        })
      }
    }
  })

export type RuleConfig = z.output<typeof mechanismSchema>
export type RuleConfigInput = z.input<typeof mechanismSchema>

/** A parsed rule with its identity and the technology it proves. */
export type FingerprintRule = RuleConfig & {
  /** Fingerprint row id; synthetic in unit tests. */
  id: string
  technology: {
    id: string
    slug: string
    name: string
  }
  /** Resolved from the mechanism default when the rule does not override it. */
  weight: number
  /** Resolved to the rule name when the rule does not declare one. */
  group: string
}

/** Catalogue entry: which technology a rule belongs to, and the rule itself. */
export interface FingerprintDefinition {
  technologySlug: string
  rule: RuleConfigInput
}

export interface RuleIdentity {
  id: string
  technology: {
    id: string
    slug: string
    name: string
  }
}

/**
 * Resolves the optional fields into the shape the engine consumes. Defaults stay
 * in code, so a rule stored without a weight picks up future weight changes.
 */
export function resolveRule(rule: RuleConfig, identity: RuleIdentity): FingerprintRule {
  return {
    ...rule,
    ...identity,
    weight: rule.weight ?? DEFAULT_WEIGHTS[rule.type],
    group: rule.group ?? rule.name,
  }
}

/** Fields stored in columns rather than in the JSON configuration. */
export interface FingerprintColumns {
  name: string
  type: ObservationType
  source: 'WEBSITE' | 'GITHUB' | 'BOTH'
  configuration: Record<string, unknown>
}

export function parseFingerprintRule(input: unknown): RuleConfig {
  return mechanismSchema.parse(input)
}

/**
 * Splits a definition into its columns and its JSON configuration. The
 * configuration keeps optional fields absent rather than materialising defaults,
 * so changing a default weight in code also applies to an existing database.
 */
export function parseFingerprintDefinition(definition: FingerprintDefinition): FingerprintColumns {
  const parsed = parseFingerprintRule(definition.rule)
  const configuration: Record<string, unknown> = {}

  // Mirror every field except the three stored as columns, so the JSONB stays a
  // faithful copy of the rule without duplicating its identity.
  for (const [key, value] of Object.entries(definition.rule)) {
    if (key === 'name' || key === 'type' || key === 'source') continue
    configuration[key] = value
  }

  return {
    name: parsed.name,
    type: parsed.type,
    source: parsed.source,
    configuration,
  }
}

/**
 * Every pattern a rule owns, so the combined pattern/flags check covers all of
 * them. Keep in sync with the mechanism schemas above.
 */
function patternEntries(rule: RuleConfig): Array<[string, string]> {
  switch (rule.type) {
    case 'HTTP_HEADER':
      return rule.pattern === undefined ? [] : [['pattern', rule.pattern]]
    case 'HTML_PATTERN':
      return [['pattern', rule.pattern]]
    case 'JS_GLOBAL':
      return []
    case 'SCRIPT_SOURCE':
      return [['pattern', rule.pattern]]
    case 'CSS_SOURCE':
      return rule.contentPattern === undefined
        ? [['pattern', rule.pattern]]
        : [
            ['pattern', rule.pattern],
            ['contentPattern', rule.contentPattern],
          ]
    case 'DEPENDENCY_MANIFEST':
      return rule.dependencyPattern === undefined
        ? []
        : [['dependencyPattern', rule.dependencyPattern]]
    case 'SOURCE_IMPORT':
      return [['specifier', rule.specifier]]
    case 'FRAMEWORK_CONFIG':
      return [
        ['file', rule.file],
        ...(rule.keyPattern === undefined
          ? []
          : [['keyPattern', rule.keyPattern] as [string, string]]),
        ...(rule.valuePattern === undefined
          ? []
          : [['valuePattern', rule.valuePattern] as [string, string]]),
      ]
  }
}
