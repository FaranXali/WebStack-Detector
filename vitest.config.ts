import { defineConfig } from 'vitest/config'

/**
 * Three test projects, because the API, the web client and the extension need
 * different environments and include patterns. Keeping them in one root config
 * means `npm test` always runs all of them.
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
      {
        root: './apps/extension',
        test: {
          name: 'extension',
          environment: 'jsdom',
          include: ['test/**/*.test.{ts,tsx}'],
          setupFiles: ['./test/setup.ts'],
        },
      },
    ],
  },
})
