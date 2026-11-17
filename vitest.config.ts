import { defineConfig } from 'vitest/config'

/**
 * Two test projects, because the API and the web client need different
 * environments and different include patterns. Keeping them in one root
 * config means `npm test` always runs both.
 */
export default defineConfig({
  test: {
    projects: [
      {
        root: './apps/api',
        test: {
          name: 'api',
          environment: 'node',
          // Database integration tests live in test/db and run via `npm run
          // test:db`, so the default suite needs no infrastructure.
          include: ['test/**/*.test.ts'],
          exclude: ['test/db/**'],
        },
      },
      {
        root: './apps/web',
        test: {
          name: 'web',
          environment: 'jsdom',
          include: ['test/**/*.test.{ts,tsx}'],
          setupFiles: ['./test/setup.ts'],
        },
      },
    ],
  },
})
