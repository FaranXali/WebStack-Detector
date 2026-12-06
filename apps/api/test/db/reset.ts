import type { PrismaClient } from '../../src/generated/prisma/client.ts'

/**
 * Integration tests share one database, so every test starts from an empty
 * schema. `RESTART IDENTITY CASCADE` keeps ids and relations predictable.
 */
export const TEST_CONNECTION_STRING =
  process.env['TEST_DATABASE_URL'] ??
  'postgresql://stackscan:stackscan@localhost:5432/stackscan_test'

const TABLES = [
  'Evidence',
  'Detection',
  'Fingerprint',
  'TechnologyCategory',
  'Subcategory',
  'Category',
  'Technology',
  'Scan',
  'Session',
  'User',
] as const

export async function resetDatabase(prisma: PrismaClient): Promise<void> {
  const list = TABLES.map((table) => `"${table}"`).join(', ')
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`)
}
