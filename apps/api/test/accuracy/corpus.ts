import type { Observation, ScanSource } from '@stackscan/shared'
import { SCENARIOS } from '../fingerprint/scenarios'
import type { AccuracyCase } from './metrics'

/**
 * Labelled detection corpus.
 *
 * Each case is a realistic, recorded observation set with the technologies a
 * human would say are present. The expectation is the complete set, so an
 * extra detection is a false positive and a missing one is a false negative.
 *
 * The first block reuses the whole-stack scenarios from the fingerprint suite,
 * which keeps one source of truth for both exact-set assertions and aggregate
 * precision/recall. The rest add coverage for technologies and hard negatives
 * that the original scenarios did not exercise.
 *
 * This corpus is deliberately offline: pages and repositories are recorded as
 * normalised observations, so accuracy is measurable without network flakiness,
 * rate limits or a moving target. Live spot checks remain a manual activity.
 */

/** A labelled observation set; `actual` is produced by the engine at test time. */
export interface CorpusCase extends Omit<AccuracyCase, 'actual'> {
  source: ScanSource
  observations: readonly Observation[]
}

const fromScenarios: CorpusCase[] = SCENARIOS.map((scenario) => ({
  name: scenario.name,
  source: scenario.source,
  observations: scenario.observations,
  expected: scenario.expected.map((expectation) => expectation.slug),
}))

const additional: CorpusCase[] = [
  {
    name: 'Angular application with version attribute',
    source: 'WEBSITE',
    observations: [
      {
        type: 'HTML_PATTERN',
        html: '<app-root ng-version="17.3.0"></app-root>',
        source: 'https://example.com/',
      },
    ],
    expected: ['angular'],
  },

  {
    name: 'SvelteKit page with hydration and runtime markers',
    source: 'WEBSITE',
    observations: [
      {
        type: 'HTML_PATTERN',
        html: '<button data-svelte-h="svelte-1abc">Save</button>',
        source: 'https://example.com/',
      },
      {
        type: 'HTML_PATTERN',
        html: '<script>const __sveltekit_1 = {};</script>',
        source: 'https://example.com/',
      },
    ],
    expected: ['svelte'],
  },

  {
    name: 'Vue application with scoped styles',
    source: 'WEBSITE',
    observations: [
      {
        type: 'SCRIPT_SOURCE',
        url: 'https://unpkg.com/vue@3.4.21/dist/vue.global.prod.js',
        source: 'https://example.com/',
      },
      {
        type: 'HTML_PATTERN',
        html: '<div data-v-7ba5bd90 class="app">',
        source: 'https://example.com/',
      },
    ],
    expected: ['vue'],
  },

  {
    name: 'Firebase-hosted site loading the SDK',
    source: 'WEBSITE',
    observations: [
      {
        type: 'SCRIPT_SOURCE',
        url: 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js',
        source: 'https://example.com/',
      },
    ],
    expected: ['firebase'],
  },

  {
    name: 'PHP site with session cookie and powered-by header',
    source: 'WEBSITE',
    observations: [
      {
        type: 'HTTP_HEADER',
        name: 'x-powered-by',
        value: 'PHP/8.3.7',
        source: 'headers.x-powered-by',
      },
      {
        type: 'HTTP_HEADER',
        name: 'set-cookie',
        value: 'PHPSESSID=abc123; path=/; HttpOnly',
        source: 'headers.set-cookie',
      },
      {
        type: 'HTML_PATTERN',
        html: '<a href="/index.php">Home</a>',
        source: 'https://example.com/',
      },
    ],
    expected: ['php'],
  },

  {
    name: 'Spring Boot error page on a Java servlet container',
    source: 'WEBSITE',
    observations: [
      {
        type: 'HTML_PATTERN',
        html: '<h1>Whitelabel Error Page</h1>',
        source: 'https://example.com/missing',
      },
      {
        type: 'HTTP_HEADER',
        name: 'set-cookie',
        value: 'JSESSIONID=abc123; Path=/; HttpOnly',
        source: 'headers.set-cookie',
      },
    ],
    expected: ['java', 'spring-boot'],
  },

  {
    name: 'Django site with CSRF cookie and form token',
    source: 'WEBSITE',
    observations: [
      {
        type: 'HTTP_HEADER',
        name: 'set-cookie',
        value: 'csrftoken=abc123; Path=/; SameSite=Lax',
        source: 'headers.set-cookie',
      },
      {
        type: 'HTML_PATTERN',
        html: '<input type="hidden" name="csrfmiddlewaretoken" value="abc123">',
        source: 'https://example.com/',
      },
    ],
    expected: ['django'],
  },

  {
    name: 'Laravel site with session and Livewire assets',
    source: 'WEBSITE',
    observations: [
      {
        type: 'HTTP_HEADER',
        name: 'set-cookie',
        value: 'laravel_session=eyJhbGciOi; path=/; httponly',
        source: 'headers.set-cookie',
      },
      {
        type: 'HTTP_HEADER',
        name: 'set-cookie',
        value: 'XSRF-TOKEN=eyJhbGciOi; path=/',
        source: 'headers.set-cookie',
      },
      {
        type: 'HTML_PATTERN',
        html: '<script src="/livewire/livewire.js"></script>',
        source: 'https://example.com/',
      },
    ],
    expected: ['laravel'],
  },

  {
    name: 'Express server exposing its default header',
    source: 'WEBSITE',
    observations: [
      {
        type: 'HTTP_HEADER',
        name: 'x-powered-by',
        value: 'Express',
        source: 'headers.x-powered-by',
      },
    ],
    expected: ['express'],
  },

  {
    name: 'Bootstrap and jQuery loaded from CDNs',
    source: 'WEBSITE',
    observations: [
      {
        type: 'CSS_SOURCE',
        url: 'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css',
        source: 'https://example.com/',
      },
      {
        type: 'SCRIPT_SOURCE',
        url: 'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js',
        source: 'https://example.com/',
      },
      {
        type: 'SCRIPT_SOURCE',
        url: 'https://code.jquery.com/jquery-3.7.1.min.js',
        source: 'https://example.com/',
      },
    ],
    expected: ['bootstrap', 'jquery'],
  },

  {
    name: 'Vite dev server serving a Tailwind stylesheet',
    source: 'WEBSITE',
    observations: [
      {
        type: 'SCRIPT_SOURCE',
        url: 'http://localhost:5173/@vite/client',
        source: 'https://example.com/',
      },
      {
        type: 'CSS_SOURCE',
        url: 'https://example.com/assets/index-abc123.css',
        content: '.px-4{padding-left:1rem;--tw-ring-offset-width:0px}',
        source: 'https://example.com/assets/index-abc123.css',
      },
    ],
    expected: ['tailwind-css', 'vite'],
  },

  {
    name: 'Flask application behind Werkzeug and Python',
    source: 'WEBSITE',
    observations: [
      {
        type: 'HTTP_HEADER',
        name: 'server',
        value: 'Werkzeug/3.0.3 Python/3.12.3',
        source: 'headers.server',
      },
    ],
    expected: ['flask', 'python'],
  },

  {
    name: 'NestJS project with manifest, import and CLI config',
    source: 'GITHUB',
    observations: [
      {
        type: 'DEPENDENCY_MANIFEST',
        file: 'package.json',
        dependency: '@nestjs/core',
        version: '10.3.8',
        source: 'package.json',
      },
      {
        type: 'SOURCE_IMPORT',
        specifier: '@nestjs/common',
        file: 'src/app.module.ts',
        source: 'src/app.module.ts',
      },
      {
        type: 'FRAMEWORK_CONFIG',
        file: 'nest-cli.json',
        key: '',
        value: '',
        source: 'nest-cli.json',
      },
    ],
    expected: ['nestjs'],
  },

  {
    name: 'Webpack project with config and build import',
    source: 'GITHUB',
    observations: [
      {
        type: 'DEPENDENCY_MANIFEST',
        file: 'package.json',
        dependency: 'webpack',
        version: '5.91.0',
        source: 'package.json',
      },
      {
        type: 'FRAMEWORK_CONFIG',
        file: 'webpack.config.js',
        key: '',
        value: '',
        source: 'webpack.config.js',
      },
      {
        type: 'SOURCE_IMPORT',
        specifier: 'webpack',
        file: 'src/build.ts',
        source: 'src/build.ts',
      },
    ],
    expected: ['webpack'],
  },

  {
    name: 'Node service with MongoDB, Redis and Express',
    source: 'GITHUB',
    observations: [
      {
        type: 'DEPENDENCY_MANIFEST',
        file: 'package.json',
        dependency: 'express',
        version: '4.19.2',
        source: 'package.json',
      },
      {
        type: 'DEPENDENCY_MANIFEST',
        file: 'package.json',
        dependency: 'mongoose',
        version: '8.4.1',
        source: 'package.json',
      },
      {
        type: 'DEPENDENCY_MANIFEST',
        file: 'package.json',
        dependency: 'ioredis',
        version: '5.4.1',
        source: 'package.json',
      },
      {
        type: 'SOURCE_IMPORT',
        specifier: 'node:http',
        file: 'src/server.ts',
        source: 'src/server.ts',
      },
      {
        type: 'FRAMEWORK_CONFIG',
        file: '.env',
        key: 'MONGODB_URI',
        value: 'mongodb+srv://cluster.example.net/app',
        source: '.env',
      },
      {
        type: 'FRAMEWORK_CONFIG',
        file: '.env',
        key: 'REDIS_URL',
        value: 'redis://localhost:6379',
        source: '.env',
      },
    ],
    expected: ['express', 'mongodb', 'nodejs', 'redis'],
  },

  {
    name: 'Angular project with only its manifest',
    source: 'GITHUB',
    observations: [
      {
        type: 'DEPENDENCY_MANIFEST',
        file: 'package.json',
        dependency: '@angular/core',
        version: '17.3.0',
        source: 'package.json',
      },
    ],
    expected: ['angular'],
  },

  {
    name: 'Svelte project with only its manifest',
    source: 'GITHUB',
    observations: [
      {
        type: 'DEPENDENCY_MANIFEST',
        file: 'package.json',
        dependency: 'svelte',
        version: '4.2.12',
        source: 'package.json',
      },
    ],
    expected: ['svelte'],
  },

  {
    name: 'Java Maven project identified by pom.xml',
    source: 'GITHUB',
    observations: [
      {
        type: 'FRAMEWORK_CONFIG',
        file: 'pom.xml',
        key: '',
        value: '',
        source: 'pom.xml',
      },
    ],
    expected: ['java'],
  },

  {
    name: 'Python project identified by pyproject.toml',
    source: 'GITHUB',
    observations: [
      {
        type: 'FRAMEWORK_CONFIG',
        file: 'pyproject.toml',
        key: '',
        value: '',
        source: 'pyproject.toml',
      },
    ],
    expected: ['python'],
  },

  {
    name: 'Spring Boot project with Maven and Java evidence',
    source: 'GITHUB',
    observations: [
      {
        type: 'DEPENDENCY_MANIFEST',
        file: 'pom.xml',
        dependency: 'spring-boot-starter-web',
        version: '3.3.0',
        source: 'pom.xml',
      },
      {
        type: 'FRAMEWORK_CONFIG',
        file: 'pom.xml',
        key: '',
        value: '',
        source: 'pom.xml',
      },
      {
        type: 'FRAMEWORK_CONFIG',
        file: 'src/main/resources/application.yml',
        key: '',
        value: '',
        source: 'src/main/resources/application.yml',
      },
      {
        type: 'SOURCE_IMPORT',
        specifier: 'org.springframework.boot.SpringApplication',
        file: 'src/main/java/Application.java',
        source: 'src/main/java/Application.java',
      },
    ],
    expected: ['java', 'spring-boot'],
  },

  {
    name: 'hard negative: prose mentions frameworks but nothing ships them',
    source: 'WEBSITE',
    observations: [
      {
        type: 'HTML_PATTERN',
        html:
          '<h1>Our stack</h1><p>We have used React, Vue, Angular, Bootstrap, Tailwind, ' +
          'WordPress, Laravel, Django and PHP over the years.</p>',
        source: 'https://example.com/blog/stack',
      },
      {
        type: 'SCRIPT_SOURCE',
        url: 'https://example.com/assets/app.js',
        source: 'https://example.com/',
      },
      {
        type: 'CSS_SOURCE',
        url: 'https://example.com/assets/styles.css',
        content: '.prose{max-width:70ch;color:#111}',
        source: 'https://example.com/assets/styles.css',
      },
    ],
    expected: [],
  },

  {
    name: 'hard negative: lookalike asset names must not match',
    source: 'WEBSITE',
    observations: [
      {
        type: 'SCRIPT_SOURCE',
        url: 'https://example.com/assets/reactor.js',
        source: 'https://example.com/',
      },
      {
        type: 'SCRIPT_SOURCE',
        url: 'https://example.com/assets/vue-router.js',
        source: 'https://example.com/',
      },
      {
        type: 'SCRIPT_SOURCE',
        url: 'https://example.com/assets/jquery-tutorial.js',
        source: 'https://example.com/',
      },
      {
        type: 'CSS_SOURCE',
        url: 'https://example.com/assets/bootstrap-guide.css',
        content: '.guide{display:block}',
        source: 'https://example.com/assets/bootstrap-guide.css',
      },
      {
        type: 'HTML_PATTERN',
        html: '<div class="container"><button class="btn">Save</button></div>',
        source: 'https://example.com/',
      },
    ],
    expected: [],
  },

  {
    name: 'hard negative: GitHub-only evidence cannot identify a website',
    source: 'WEBSITE',
    observations: [
      {
        type: 'DEPENDENCY_MANIFEST',
        file: 'package.json',
        dependency: 'react',
        version: '18.3.1',
        source: 'package.json',
      },
      {
        type: 'DEPENDENCY_MANIFEST',
        file: 'package.json',
        dependency: 'express',
        version: '4.19.2',
        source: 'package.json',
      },
      {
        type: 'DEPENDENCY_MANIFEST',
        file: 'package.json',
        dependency: 'tailwindcss',
        version: '3.4.3',
        source: 'package.json',
      },
      {
        type: 'FRAMEWORK_CONFIG',
        file: 'vite.config.ts',
        key: '',
        value: '',
        source: 'vite.config.ts',
      },
      {
        type: 'SOURCE_IMPORT',
        specifier: 'express',
        file: 'src/server.ts',
        source: 'src/server.ts',
      },
    ],
    expected: [],
  },

  {
    name: 'hard negative: website-only evidence cannot identify a repository',
    source: 'GITHUB',
    observations: [
      {
        type: 'HTML_PATTERN',
        html: '<meta name="generator" content="WordPress 6.5.2">',
        source: 'index.php',
      },
      { type: 'JS_GLOBAL', name: 'React', source: 'window' },
      {
        type: 'HTTP_HEADER',
        name: 'set-cookie',
        value: 'csrftoken=abc123; Path=/',
        source: 'headers.set-cookie',
      },
      {
        type: 'HTML_PATTERN',
        html: '<script id="__NEXT_DATA__" type="application/json">{}</script>',
        source: 'index.html',
      },
    ],
    expected: [],
  },
]

export const ACCURACY_CORPUS: CorpusCase[] = [...fromScenarios, ...additional]
