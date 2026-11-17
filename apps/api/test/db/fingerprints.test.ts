import { PrismaPg } from '@prisma/adapter-pg'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { seed } from '../../prisma/seed.ts'
import { FINGERPRINT_RULES } from '../../src/fingerprint/catalogue/index.ts'
import { parseFingerprintRule } from '../../src/fingerprint/rule-schema.ts'
import { PrismaClient } from '../../src/generated/prisma/client.ts'
import { loadFingerprintRules } from '../../src/services/fingerprint-rules.ts'
import { resetDatabase, TEST_CONNECTION_STRING } from './reset.ts'

/**
 * The catalogue is validated in unit tests; these tests prove the round trip
 * through JSONB does not lose it, and that the seed is safe to repeat.
 */
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: TEST_CONNECTION_STRING }),
})

beforeEach(async () => {
  await resetDatabase(prisma)
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('fingerprint seeding', () => {
  it('writes one rule per catalogue entry and is idempotent', async () => {
    await seed(prisma)
    await seed(prisma)

    await expect(prisma.fingerprint.count()).resolves.toBe(FINGERPRINT_RULES.length)

    const rows = await prisma.fingerprint.findMany({
      include: { technology: { select: { slug: true } } },
    })

    for (const definition of FINGERPRINT_RULES) {
      const row = rows.find(
        (candidate) =>
          candidate.technology.slug === definition.technologySlug &&
          candidate.name === definition.rule.name,
      )

      expect(
        row,
        `missing row for ${definition.technologySlug}/${definition.rule.name}`,
      ).toBeDefined()

      expect(() =>
        parseFingerprintRule({
          ...(row?.configuration as Record<string, unknown>),
          name: row?.name,
          type: row?.type,
          source: row?.source,
        }),
      ).not.toThrow()
    }
  })

  it('loads every seeded rule with its technology', async () => {
    await seed(prisma)

    const { rules, invalid } = await loadFingerprintRules(prisma)

    expect(invalid).toEqual([])
    expect(rules).toHaveLength(FINGERPRINT_RULES.length)
    expect(rules.every((rule) => rule.technology.slug.length > 0)).toBe(true)
    expect(rules.every((rule) => rule.weight >= 1 && rule.weight <= 100)).toBe(true)
  })

  it('leaves a disabled rule disabled after a reseed', async () => {
    await seed(prisma)

    const target = await prisma.fingerprint.findFirstOrThrow({ where: { name: 'next-manifest' } })
    await prisma.fingerprint.update({ where: { id: target.id }, data: { enabled: false } })

    const afterDisable = await loadFingerprintRules(prisma)
    expect(afterDisable.rules).toHaveLength(FINGERPRINT_RULES.length - 1)
    expect(afterDisable.rules.some((rule) => rule.name === 'next-manifest')).toBe(false)

    await seed(prisma)

    const stored = await prisma.fingerprint.findUniqueOrThrow({ where: { id: target.id } })
    expect(stored.enabled).toBe(false)
  })

  it('reports a malformed rule instead of failing the whole load', async () => {
    await seed(prisma)

    const technology = await prisma.technology.findUniqueOrThrow({ where: { slug: 'react' } })

    await prisma.fingerprint.create({
      data: {
        technologyId: technology.id,
        name: 'broken-rule',
        type: 'HTML_PATTERN',
        source: 'WEBSITE',
        configuration: { pattern: '([a-z' },
      },
    })

    const { rules, invalid } = await loadFingerprintRules(prisma)

    expect(rules).toHaveLength(FINGERPRINT_RULES.length)
    expect(invalid).toHaveLength(1)
    expect(invalid[0]?.name).toBe('broken-rule')
    expect(invalid[0]?.error).toMatch(/valid regular expression|Invalid/)
  })
})
