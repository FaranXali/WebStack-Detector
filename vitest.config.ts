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
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'html'],
      reportsDirectory: './coverage',
      // Source only: generated Prisma code and process entrypoints are not
      // meaningful coverage targets. Persistence is covered by the separate
      // database suite (npm run test:db).
      include: ['apps/*/src/**/*.{ts,tsx}', 'packages/*/src/**/*.{ts,tsx}'],
      exclude: [
        '**/*.d.ts',
        'apps/api/src/generated/**',
        'apps/api/src/index.ts',
        'apps/api/src/worker/index.ts',
        'apps/*/src/main.tsx',
      ],
      // Floors, not aspirational targets: they are a few points below the
      // measured baseline so a real regression fails while small refactors pass.
      thresholds: {
        statements: 81,
        branches: 77,
        functions: 78,
        lines: 84,
      },
    },
  },
})
