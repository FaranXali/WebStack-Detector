import type { FingerprintDefinition } from '../rule-schema'

/**
 * Client-side frameworks and libraries.
 *
 * Rules prove presence, not inference: a Next.js page is not reported as React
 * unless React itself left evidence. Asset patterns are deliberately specific
 * (`reactor.js` and `vue-router.js` must not match React or Vue).
 */
export const FRONTEND_RULES: FingerprintDefinition[] = [
  {
    technologySlug: 'react',
    rule: {
      name: 'react-script-source',
      type: 'SCRIPT_SOURCE',
      source: 'BOTH',
      pattern: '(?:^|[/@._-])react(?:-dom)?(?:[.@/_-]|$)',
    },
  },
  {
    technologySlug: 'react',
    rule: {
      name: 'react-runtime-global',
      type: 'JS_GLOBAL',
      source: 'WEBSITE',
      global: 'React',
    },
  },
  {
    technologySlug: 'react',
    rule: {
      name: 'react-mount-marker',
      type: 'HTML_PATTERN',
      source: 'WEBSITE',
      pattern: 'data-reactroot',
    },
  },
  {
    technologySlug: 'react',
    rule: {
      name: 'react-manifest',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)package\\.json$',
      dependency: 'react',
      version: { from: 'dependency' },
    },
  },

  {
    technologySlug: 'nextjs',
    rule: {
      name: 'next-static-assets',
      type: 'SCRIPT_SOURCE',
      source: 'BOTH',
      pattern: '/_next/static/',
    },
  },
  {
    technologySlug: 'nextjs',
    rule: {
      name: 'next-embedded-data',
      type: 'HTML_PATTERN',
      source: 'WEBSITE',
      pattern: '__NEXT_DATA__',
    },
  },
  {
    technologySlug: 'nextjs',
    rule: {
      name: 'next-cache-header',
      type: 'HTTP_HEADER',
      source: 'WEBSITE',
      header: 'x-nextjs-cache',
    },
  },
  {
    technologySlug: 'nextjs',
    rule: {
      name: 'next-manifest',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)package\\.json$',
      dependency: 'next',
      version: { from: 'dependency' },
    },
  },

  {
    technologySlug: 'vue',
    rule: {
      name: 'vue-script-source',
      type: 'SCRIPT_SOURCE',
      source: 'BOTH',
      pattern:
        '(?:^|[/@._-])vue(?:@[^/]*)?(?:\\.runtime)?(?:\\.global|\\.esm-browser)?(?:\\.prod)?(?:\\.min)?\\.js\\b',
    },
  },
  {
    technologySlug: 'vue',
    rule: {
      name: 'vue-scope-id',
      type: 'HTML_PATTERN',
      source: 'WEBSITE',
      pattern: 'data-v-[0-9a-f]{6,8}',
    },
  },
  {
    technologySlug: 'vue',
    rule: {
      name: 'vue-manifest',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)package\\.json$',
      dependency: 'vue',
      version: { from: 'dependency' },
    },
  },

  {
    technologySlug: 'angular',
    rule: {
      name: 'angular-version-attribute',
      type: 'HTML_PATTERN',
      source: 'WEBSITE',
      pattern: 'ng-version="(\\d+\\.\\d+\\.\\d+)',
      version: { from: 'match', group: 1 },
      weight: 30,
    },
  },
  {
    technologySlug: 'angular',
    rule: {
      name: 'angular-encapsulation-attribute',
      type: 'HTML_PATTERN',
      source: 'WEBSITE',
      pattern: '_nghost-',
    },
  },
  {
    technologySlug: 'angular',
    rule: {
      name: 'angular-manifest',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)package\\.json$',
      dependency: '@angular/core',
      version: { from: 'dependency' },
    },
  },

  {
    technologySlug: 'svelte',
    rule: {
      name: 'svelte-hydration-marker',
      type: 'HTML_PATTERN',
      source: 'WEBSITE',
      pattern: 'data-svelte-h=',
    },
  },
  {
    technologySlug: 'svelte',
    rule: {
      name: 'sveltekit-runtime-global',
      type: 'HTML_PATTERN',
      source: 'WEBSITE',
      pattern: '__sveltekit_',
    },
  },
  {
    technologySlug: 'svelte',
    rule: {
      name: 'svelte-manifest',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)package\\.json$',
      dependency: 'svelte',
      version: { from: 'dependency' },
    },
  },

  {
    technologySlug: 'jquery',
    rule: {
      name: 'jquery-script-source',
      type: 'SCRIPT_SOURCE',
      source: 'BOTH',
      pattern:
        '(?:^|/)(?:jquery|jquery-ui)(?:-(\\d+\\.\\d+(?:\\.\\d+)?))?(?:\\.slim)?(?:\\.min)?\\.js\\b',
      version: { from: 'match', group: 1 },
    },
  },
  {
    technologySlug: 'jquery',
    rule: {
      name: 'jquery-runtime-global',
      type: 'JS_GLOBAL',
      source: 'WEBSITE',
      global: 'jQuery',
    },
  },
  {
    technologySlug: 'jquery',
    rule: {
      name: 'jquery-manifest',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)package\\.json$',
      dependency: 'jquery',
      version: { from: 'dependency' },
    },
  },
]
