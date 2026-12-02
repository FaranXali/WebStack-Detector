import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      'coverage/**',
      'package-lock.json',
      // Prisma 7 generates TypeScript into the source tree. It is build output:
      // checked by the compiler where it is used, but never linted or edited.
      'apps/api/src/generated/**',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,

  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
      globals: {
        ...globals.node,
      },
    },
    rules: {
      // Type-only imports keep the emitted module graph honest and avoid
      // accidental runtime dependencies on types.
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      // Unawaited promises are the most common source of silent failures.
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/require-await': 'error',
    },
  },

  {
    files: ['apps/web/**/*.{ts,tsx}', 'apps/extension/**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },

  {
    // The fingerprint engine is the shared boundary between both scanners
    // (blueprint §6). Keep it pure: no transport, persistence or network
    // imports, so it stays testable without infrastructure and cannot grow a
    // scanner-shaped dependency. Enforced here rather than trusted to review.
    files: ['apps/api/src/fingerprint/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['fastify', 'fastify/*', '@prisma/*', 'ioredis', 'bullmq', 'undici'],
              message: 'The fingerprint engine must not depend on transport or persistence.',
            },
            {
              group: ['../generated/*', '../services/*', '../routes/*', '../plugins/*'],
              message: 'The fingerprint engine must not import API infrastructure.',
            },
            {
              group: [
                'node:fs',
                'node:http',
                'node:https',
                'node:net',
                'node:dns',
                'fs',
                'http',
                'https',
                'net',
                'dns',
              ],
              message: 'The fingerprint engine performs no I/O; scanners do that.',
            },
          ],
        },
      ],
    },
  },

  {
    // Plain JS config files (this one, Vite/Vitest configs if they ever become
    // JS) are not part of a TypeScript project, so type-aware rules are off.
    files: ['**/*.{js,mjs,cjs}'],
    ...tseslint.configs.disableTypeChecked,
  },
)
