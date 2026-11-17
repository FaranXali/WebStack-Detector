import type { FingerprintDefinition } from '../rule-schema'

/**
 * Build tools, runtimes and languages.
 *
 * Webpack has no honest on-page marker, so it is GitHub-only. PHP, Python and
 * Java report versions only from headers that state them; otherwise the version
 * stays unknown.
 */
export const BUILD_AND_RUNTIME_RULES: FingerprintDefinition[] = [
  {
    technologySlug: 'vite',
    rule: {
      name: 'vite-dev-client',
      type: 'SCRIPT_SOURCE',
      source: 'WEBSITE',
      pattern: '/@vite/client',
      weight: 30,
    },
  },
  {
    technologySlug: 'vite',
    rule: {
      name: 'vite-manifest',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)package\\.json$',
      dependency: 'vite',
      version: { from: 'dependency' },
    },
  },
  {
    technologySlug: 'vite',
    rule: {
      name: 'vite-config-file',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)vite\\.config\\.(?:js|ts|mjs|cjs|mts|cts)$',
    },
  },

  {
    technologySlug: 'webpack',
    rule: {
      name: 'webpack-manifest',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)package\\.json$',
      dependency: 'webpack',
      version: { from: 'dependency' },
    },
  },
  {
    technologySlug: 'webpack',
    rule: {
      name: 'webpack-config-file',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)webpack\\.config\\.(?:js|ts|mjs|cjs)$',
    },
  },
  {
    technologySlug: 'webpack',
    rule: {
      name: 'webpack-source-import',
      type: 'SOURCE_IMPORT',
      source: 'GITHUB',
      specifier: '^webpack(?:/|$)',
    },
  },

  {
    technologySlug: 'nodejs',
    rule: {
      name: 'nodejs-nvmrc',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)\\.nvmrc$',
      weight: 40,
    },
  },
  {
    technologySlug: 'nodejs',
    rule: {
      name: 'nodejs-engines-field',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)package\\.json$',
      keyPattern: '^engines(?:\\.node)?$',
      valuePattern: '\\bnode\\b',
    },
  },
  {
    technologySlug: 'nodejs',
    rule: {
      name: 'nodejs-builtin-import',
      type: 'SOURCE_IMPORT',
      source: 'GITHUB',
      specifier: '^node:',
    },
  },

  {
    technologySlug: 'php',
    rule: {
      name: 'php-powered-by-header',
      type: 'HTTP_HEADER',
      source: 'BOTH',
      header: 'x-powered-by',
      pattern: '^PHP/(\\d+\\.\\d+(?:\\.\\d+)?)',
      version: { from: 'match', group: 1 },
    },
  },
  {
    technologySlug: 'php',
    rule: {
      name: 'php-session-cookie',
      type: 'HTTP_HEADER',
      source: 'WEBSITE',
      header: 'set-cookie',
      pattern: 'PHPSESSID=',
    },
  },
  {
    technologySlug: 'php',
    rule: {
      name: 'php-composer',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)composer\\.json$',
      dependency: 'php',
      version: { from: 'dependency' },
    },
  },
  {
    technologySlug: 'php',
    rule: {
      name: 'php-page-link',
      type: 'HTML_PATTERN',
      source: 'WEBSITE',
      pattern: 'href="[^"]+\\.php(?:[?"]|$)',
    },
  },

  {
    technologySlug: 'python',
    rule: {
      name: 'python-server-header',
      type: 'HTTP_HEADER',
      source: 'WEBSITE',
      header: 'server',
      pattern: 'Python/(\\d+\\.\\d+(?:\\.\\d+)?)',
      version: { from: 'match', group: 1 },
      weight: 25,
    },
  },
  {
    technologySlug: 'python',
    rule: {
      name: 'python-manifest',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)(?:requirements\\.txt|pyproject\\.toml|Pipfile)$',
      // Any dependency in a Python manifest is Python evidence; the specific
      // framework rules prove Django, Flask and friends separately.
      dependencyPattern: '^.+$',
      weight: 30,
      group: 'python-project',
    },
  },
  {
    technologySlug: 'python',
    rule: {
      name: 'python-requirements-file',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)requirements\\.txt$',
      weight: 30,
      group: 'python-project',
    },
  },
  {
    technologySlug: 'python',
    rule: {
      name: 'python-project-file',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)(?:pyproject\\.toml|setup\\.py|Pipfile)$',
      weight: 30,
      group: 'python-project',
    },
  },

  {
    technologySlug: 'java',
    rule: {
      name: 'java-session-cookie',
      type: 'HTTP_HEADER',
      source: 'WEBSITE',
      header: 'set-cookie',
      pattern: 'JSESSIONID=',
      weight: 25,
    },
  },
  {
    technologySlug: 'java',
    rule: {
      name: 'java-maven-project',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)pom\\.xml$',
    },
  },
  {
    technologySlug: 'java',
    rule: {
      name: 'java-gradle-project',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)build\\.gradle(?:\\.kts)?$',
    },
  },
  {
    technologySlug: 'java',
    rule: {
      name: 'java-source-import',
      type: 'SOURCE_IMPORT',
      source: 'GITHUB',
      specifier: '^java\\.',
    },
  },
]
