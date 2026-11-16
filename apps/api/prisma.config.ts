import 'dotenv/config'
import { defineConfig } from 'prisma/config'

/**
 * Prisma 7 does not read .env on its own, so dotenv is loaded above.
 *
 * `process.env` is used instead of the `env()` helper on purpose: generate and
 * validate do not need a database, and the helper throws during config loading
 * when the variable is absent, which would break CI type-generation jobs.
 */
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env['DATABASE_URL'] ?? '',
  },
})
