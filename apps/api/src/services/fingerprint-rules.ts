import { ZodError } from 'zod'
import type { PrismaClient } from '../generated/prisma/client.ts'
import { parseFingerprintRule, resolveRule, type FingerprintRule } from '../fingerprint/rule-schema'

/**
 * Loads enabled rules from PostgreSQL and validates them again.
 *
 * Invalid rules are reported, not thrown: one malformed row must not stop a scan
 * from running. Everything else would be worse — a detection engine that fails
 * silently is indistinguishable from a site with no technologies.
 */
export interface FingerprintRuleLoad {
  rules: FingerprintRule[]
  invalid: Array<{ id: string; name: string; error: string }>
}

export async function loadFingerprintRules(client: PrismaClient): Promise<FingerprintRuleLoad> {
  const rows = await client.fingerprint.findMany({
    where: { enabled: true },
    select: {
      id: true,
      name: true,
      type: true,
      source: true,
      configuration: true,
      technology: { select: { id: true, slug: true, name: true } },
    },
    orderBy: { name: 'asc' },
  })

  const rules: FingerprintRule[] = []
  const invalid: FingerprintRuleLoad['invalid'] = []

  for (const row of rows) {
    try {
      const parsed = parseFingerprintRule({
        ...(isRecord(row.configuration) ? row.configuration : {}),
        name: row.name,
        type: row.type,
        source: row.source,
      })

      rules.push(resolveRule(parsed, { id: row.id, technology: row.technology }))
    } catch (error) {
      invalid.push({ id: row.id, name: row.name, error: describeError(error) })
    }
  }

  return { rules, invalid }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function describeError(error: unknown): string {
  if (error instanceof ZodError) {
    return error.issues
      .map((issue) => `${issue.path.join('.') || 'rule'}: ${issue.message}`)
      .join('; ')
  }

  return error instanceof Error ? error.message : String(error)
}
