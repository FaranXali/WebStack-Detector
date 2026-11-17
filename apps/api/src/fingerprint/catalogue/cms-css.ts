import type { FingerprintDefinition } from '../rule-schema'

/**
 * Content management systems and styling.
 *
 * Bootstrap and Tailwind are intentionally not detected from generic class
 * names: `container` or `btn` appear on sites that use neither. Both require a
 * shipped asset or a generated signal (`--tw-` custom properties).
 */
export const CMS_AND_CSS_RULES: FingerprintDefinition[] = [
  {
    technologySlug: 'wordpress',
    rule: {
      name: 'wordpress-asset-path',
      type: 'HTML_PATTERN',
      source: 'WEBSITE',
      pattern: '(?:/wp-content/|/wp-includes/)',
    },
  },
  {
    technologySlug: 'wordpress',
    rule: {
      name: 'wordpress-generator-meta',
      type: 'HTML_PATTERN',
      source: 'WEBSITE',
      pattern: 'content="WordPress (\\d+\\.\\d+(?:\\.\\d+)?)"',
      version: { from: 'match', group: 1 },
      weight: 30,
    },
  },
  {
    technologySlug: 'wordpress',
    rule: {
      name: 'wordpress-rest-api-header',
      type: 'HTTP_HEADER',
      source: 'WEBSITE',
      header: 'link',
      pattern: 'wp-json',
    },
  },

  {
    technologySlug: 'bootstrap',
    rule: {
      name: 'bootstrap-stylesheet',
      type: 'CSS_SOURCE',
      source: 'BOTH',
      pattern: 'bootstrap(?:\\.min)?\\.css',
      version: {
        from: 'extract',
        pattern: 'bootstrap[/@.-]v?(\\d+\\.\\d+(?:\\.\\d+)?)',
        group: 1,
      },
    },
  },
  {
    technologySlug: 'bootstrap',
    rule: {
      name: 'bootstrap-script',
      type: 'SCRIPT_SOURCE',
      source: 'BOTH',
      pattern: 'bootstrap(?:\\.bundle)?(?:\\.min)?\\.js\\b',
    },
  },
  {
    technologySlug: 'bootstrap',
    rule: {
      name: 'bootstrap-component-attribute',
      type: 'HTML_PATTERN',
      source: 'WEBSITE',
      pattern: 'data-bs-',
    },
  },
  {
    technologySlug: 'bootstrap',
    rule: {
      name: 'bootstrap-manifest',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)package\\.json$',
      dependency: 'bootstrap',
      version: { from: 'dependency' },
    },
  },

  {
    technologySlug: 'tailwind-css',
    rule: {
      name: 'tailwind-custom-properties',
      type: 'CSS_SOURCE',
      source: 'BOTH',
      // Any stylesheet can match the URL pattern; the generated `--tw-`
      // variables are what actually identify Tailwind.
      pattern: '\\.css(?:\\?|$)',
      contentPattern: '--tw-',
      weight: 40,
    },
  },
  {
    technologySlug: 'tailwind-css',
    rule: {
      name: 'tailwind-manifest',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)package\\.json$',
      dependency: 'tailwindcss',
      version: { from: 'dependency' },
    },
  },
  {
    technologySlug: 'tailwind-css',
    rule: {
      name: 'tailwind-config-file',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)tailwind\\.config\\.(?:js|ts|mjs|cjs)$',
    },
  },
]
