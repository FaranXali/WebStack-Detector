import { defineConfig } from 'vitest/config'

/**
 * Database integration tests are a separate project on purpose: they need a
 * real PostgreSQL instance (`npm run test:db`), while `npm test` must stay
 * runnable with no infrastructure.
 */
export default defineConfig({
  test: {
    name: 'api-db',
    environment: 'node',
    include: ['test/db/**/*.test.ts'],
    // All files share one database, so they must not run concurrently.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
})
