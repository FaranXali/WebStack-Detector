import 'dotenv/config'
import { execSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from 'pg'

/**
 * Prepares a dedicated database for integration tests.
 *
 * Tests must not truncate the development database, so they run against
 * `stackscan_test` by default. The database is created on demand and migrations
 * are applied with `prisma migrate deploy`, which means the tests exercise the
 * same migration SQL that production will run.
 */
const DEFAULT_TEST_DATABASE_URL = 'postgresql://stackscan:stackscan@localhost:5432/stackscan_test'

const testDatabaseUrl = process.env['TEST_DATABASE_URL'] ?? DEFAULT_TEST_DATABASE_URL

function parseDatabaseName(connectionString: string): string {
  const url = new URL(connectionString)
  const name = decodeURIComponent(url.pathname.replace(/^\//, ''))

  // The name is interpolated into CREATE DATABASE, which cannot be
  // parameterized. Refusing anything but an identifier keeps that safe.
  if (!/^[A-Za-z0-9_]+$/.test(name)) {
    throw new Error(`Unsafe test database name: ${name}`)
  }

  return name
}

async function ensureDatabase(): Promise<void> {
  const databaseName = parseDatabaseName(testDatabaseUrl)

  const adminUrl = new URL(testDatabaseUrl)
  adminUrl.pathname = '/postgres'
  adminUrl.search = ''

  const admin = new Client({ connectionString: adminUrl.toString() })
  await admin.connect()

  try {
    const existing = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [
      databaseName,
    ])

    if (existing.rowCount === 0) {
      await admin.query(`CREATE DATABASE "${databaseName}"`)
      console.log(`Created test database "${databaseName}".`)
    }
  } finally {
    await admin.end()
  }
}

function applyMigrations(): void {
  const apiRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

  // Deploy (not dev): applies migration files in order without prompting or
  // generating a new migration.
  execSync('npx prisma migrate deploy', {
    cwd: apiRoot,
    env: { ...process.env, DATABASE_URL: testDatabaseUrl },
    stdio: 'inherit',
  })
}

async function main(): Promise<void> {
  await ensureDatabase()
  applyMigrations()
  console.log('Test database ready.')
}

void main().catch((error: unknown) => {
  console.error('Failed to prepare the test database:', error)
  process.exit(1)
})
