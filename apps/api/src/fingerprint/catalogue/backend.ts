import type { FingerprintDefinition } from '../rule-schema'

/**
 * Server-side frameworks.
 *
 * Default headers and cookies are the honest website signals; manifests, imports
 * and config files carry the GitHub side. No rule infers a framework from a
 * language alone (a PHP page is not automatically Laravel).
 */
export const BACKEND_RULES: FingerprintDefinition[] = [
  {
    technologySlug: 'express',
    rule: {
      name: 'express-powered-by-header',
      type: 'HTTP_HEADER',
      source: 'BOTH',
      header: 'x-powered-by',
      pattern: '^Express$',
    },
  },
  {
    technologySlug: 'express',
    rule: {
      name: 'express-manifest',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)package\\.json$',
      dependency: 'express',
      version: { from: 'dependency' },
    },
  },
  {
    technologySlug: 'express',
    rule: {
      name: 'express-source-import',
      type: 'SOURCE_IMPORT',
      source: 'GITHUB',
      specifier: '^express$',
    },
  },

  {
    technologySlug: 'nestjs',
    rule: {
      name: 'nestjs-manifest',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)package\\.json$',
      dependency: '@nestjs/core',
      version: { from: 'dependency' },
    },
  },
  {
    technologySlug: 'nestjs',
    rule: {
      name: 'nestjs-source-import',
      type: 'SOURCE_IMPORT',
      source: 'GITHUB',
      specifier: '^@nestjs/',
    },
  },
  {
    technologySlug: 'nestjs',
    rule: {
      name: 'nestjs-cli-config',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)nest-cli\\.json$',
    },
  },

  {
    technologySlug: 'django',
    rule: {
      name: 'django-csrf-cookie',
      type: 'HTTP_HEADER',
      source: 'WEBSITE',
      header: 'set-cookie',
      pattern: 'csrftoken=',
    },
  },
  {
    technologySlug: 'django',
    rule: {
      name: 'django-csrf-input',
      type: 'HTML_PATTERN',
      source: 'WEBSITE',
      pattern: 'csrfmiddlewaretoken',
    },
  },
  {
    technologySlug: 'django',
    rule: {
      name: 'django-manifest',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)(?:requirements\\.txt|pyproject\\.toml|Pipfile)$',
      dependency: 'django',
      version: { from: 'dependency' },
    },
  },
  {
    technologySlug: 'django',
    rule: {
      name: 'django-manage-script',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)manage\\.py$',
    },
  },

  {
    technologySlug: 'flask',
    rule: {
      name: 'flask-werkzeug-server',
      type: 'HTTP_HEADER',
      source: 'WEBSITE',
      header: 'server',
      pattern: '^Werkzeug/\\d',
      weight: 25,
    },
  },
  {
    technologySlug: 'flask',
    rule: {
      name: 'flask-manifest',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)(?:requirements\\.txt|pyproject\\.toml|Pipfile)$',
      dependency: 'flask',
      version: { from: 'dependency' },
    },
  },
  {
    technologySlug: 'flask',
    rule: {
      name: 'flask-source-import',
      type: 'SOURCE_IMPORT',
      source: 'GITHUB',
      specifier: '^flask$',
    },
  },

  {
    technologySlug: 'laravel',
    rule: {
      name: 'laravel-session-cookie',
      type: 'HTTP_HEADER',
      source: 'WEBSITE',
      header: 'set-cookie',
      pattern: 'laravel_session=',
    },
  },
  {
    technologySlug: 'laravel',
    rule: {
      name: 'laravel-xsrf-cookie',
      type: 'HTTP_HEADER',
      source: 'WEBSITE',
      header: 'set-cookie',
      pattern: 'XSRF-TOKEN=',
      weight: 20,
    },
  },
  {
    technologySlug: 'laravel',
    rule: {
      name: 'laravel-livewire-assets',
      type: 'HTML_PATTERN',
      source: 'WEBSITE',
      pattern: '/livewire/',
    },
  },
  {
    technologySlug: 'laravel',
    rule: {
      name: 'laravel-composer',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)composer\\.json$',
      dependency: 'laravel/framework',
      version: { from: 'dependency' },
    },
  },
  {
    technologySlug: 'laravel',
    rule: {
      name: 'laravel-artisan',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)artisan$',
    },
  },

  {
    technologySlug: 'spring-boot',
    rule: {
      name: 'spring-whitelabel-error',
      type: 'HTML_PATTERN',
      source: 'WEBSITE',
      pattern: 'Whitelabel Error Page',
      weight: 25,
    },
  },
  {
    technologySlug: 'spring-boot',
    rule: {
      name: 'spring-boot-manifest',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)(?:pom\\.xml|build\\.gradle(?:\\.kts)?)$',
      dependencyPattern: '(?:^|:)spring-boot-starter',
      version: { from: 'dependency' },
    },
  },
  {
    technologySlug: 'spring-boot',
    rule: {
      name: 'spring-application-config',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)application(?:-[a-z0-9-]+)?\\.(?:properties|ya?ml)$',
    },
  },
  {
    technologySlug: 'spring-boot',
    rule: {
      name: 'spring-framework-import',
      type: 'SOURCE_IMPORT',
      source: 'GITHUB',
      specifier: '^org\\.springframework',
    },
  },
]
