import type { Prisma, PrismaClient } from '../src/generated/prisma/client.ts'
import { FINGERPRINT_RULES } from '../src/fingerprint/catalogue/index.ts'
import { parseFingerprintDefinition } from '../src/fingerprint/rule-schema.ts'

/**
 * Seeds the detection rules.
 *
 * Rules are catalogue data, like technologies: global rows that survive scan
 * retention. Upserts key on `(technologyId, name)`, so re-running is safe.
 * `enabled` is deliberately not updated, so a rule an operator disabled stays
 * disabled after a reseed.
 */
export async function seedFingerprints(
  prisma: PrismaClient,
  technologyIds: ReadonlyMap<string, string>,
): Promise<number> {
  const seen = new Set<string>()

  for (const definition of FINGERPRINT_RULES) {
    const technologyId = technologyIds.get(definition.technologySlug)
    if (technologyId === undefined) {
      throw new Error(
        `Fingerprint "${definition.rule.name}" references an unknown technology: ${definition.technologySlug}`,
      )
    }

    const parsed = parseFingerprintDefinition(definition)
    // The configuration came from a validated rule whose values are JSON
    // primitives, arrays and objects; the cast only narrows Zod's `unknown`.
    const configuration = parsed.configuration as Prisma.InputJsonObject

    const key = `${technologyId}/${parsed.name}`
    if (seen.has(key)) {
      throw new Error(
        `Duplicate fingerprint name "${parsed.name}" for ${definition.technologySlug}`,
      )
    }
    seen.add(key)

    await prisma.fingerprint.upsert({
      where: { technologyId_name: { technologyId, name: parsed.name } },
      update: {
        type: parsed.type,
        source: parsed.source,
        configuration,
      },
      create: {
        technologyId,
        name: parsed.name,
        type: parsed.type,
        source: parsed.source,
        configuration,
      },
    })
  }

  return FINGERPRINT_RULES.length
}
