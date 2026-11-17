import type { ConfidenceLevel, Observation, ScanSource } from '@stackscan/shared'

/**
 * Whole-stack fixtures: realistic observation sets, not single rules. They test
 * that the engine reports what the evidence supports and nothing else — the
 * false positives are the part that matters.
 */
export interface ScenarioExpectation {
  slug: string
  level: ConfidenceLevel
  version?: string | null
  versionConflict?: boolean
}

export interface Scenario {
  name: string
  source: ScanSource
  observations: Observation[]
  expected: ScenarioExpectation[]
}

export const SCENARIOS: Scenario[] = [
  {
    name: 'Next.js landing page with Tailwind',
    source: 'WEBSITE',
    observations: [
      {
        type: 'HTTP_HEADER',
        name: 'x-nextjs-cache',
        value: 'HIT',
        source: 'headers.x-nextjs-cache',
      },
      {
        type: 'HTML_PATTERN',
        html:
          '<html><body><div id="__next"></div>' +
          '<script id="__NEXT_DATA__" type="application/json">{"buildId":"abc"}</script></body></html>',
        source: 'https://example.com/',
      },
      {
        type: 'SCRIPT_SOURCE',
        url: 'https://example.com/_next/static/chunks/main-abc123.js',
        source: 'https://example.com/',
      },
      {
        type: 'CSS_SOURCE',
        url: 'https://example.com/_next/static/css/app.css',
        content: '.px-4{padding-left:1rem;--tw-ring-offset-width:0px}',
        source: 'https://example.com/_next/static/css/app.css',
      },
    ],
    expected: [
      { slug: 'nextjs', level: 'HIGH', version: null },
      { slug: 'tailwind-css', level: 'MEDIUM', version: null },
    ],
  },

  {
    name: 'WordPress site with Bootstrap and jQuery',
    source: 'WEBSITE',
    observations: [
      {
        type: 'HTML_PATTERN',
        html:
          '<meta name="generator" content="WordPress 6.5.2">' +
          '<link rel="stylesheet" href="/wp-content/themes/twentytwentyfour/style.css">',
        source: 'https://example.com/',
      },
      {
        type: 'HTTP_HEADER',
        name: 'link',
        value: '<https://example.com/wp-json/>; rel="https://api.w.org/"',
        source: 'headers.link',
      },
      {
        type: 'CSS_SOURCE',
        url: 'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css',
        source: 'https://example.com/',
      },
      {
        type: 'SCRIPT_SOURCE',
        url: 'https://code.jquery.com/jquery-3.7.1.min.js',
        source: 'https://example.com/',
      },
    ],
    expected: [
      { slug: 'wordpress', level: 'HIGH', version: '6.5.2' },
      { slug: 'bootstrap', level: 'LOW', version: '5.3.3' },
      { slug: 'jquery', level: 'LOW', version: '3.7.1' },
    ],
  },

  {
    name: 'Laravel project with MySQL',
    source: 'GITHUB',
    observations: [
      {
        type: 'DEPENDENCY_MANIFEST',
        file: 'composer.json',
        dependency: 'laravel/framework',
        version: '11.10.0',
        source: 'composer.json',
      },
      {
        type: 'DEPENDENCY_MANIFEST',
        file: 'composer.json',
        dependency: 'php',
        version: '8.3.7',
        source: 'composer.json',
      },
      { type: 'FRAMEWORK_CONFIG', file: 'artisan', key: '', value: '', source: 'artisan' },
      {
        type: 'FRAMEWORK_CONFIG',
        file: '.env.example',
        key: 'DATABASE_URL',
        value: 'mysql://app:secret@localhost:3306/app',
        source: '.env.example',
      },
    ],
    expected: [
      { slug: 'laravel', level: 'HIGH', version: '11.10.0' },
      { slug: 'php', level: 'MEDIUM', version: '8.3.7' },
      { slug: 'mysql', level: 'MEDIUM', version: null },
    ],
  },

  {
    name: 'Django project with PostgreSQL',
    source: 'GITHUB',
    observations: [
      {
        type: 'DEPENDENCY_MANIFEST',
        file: 'requirements.txt',
        dependency: 'Django',
        version: '5.0.6',
        source: 'requirements.txt',
      },
      {
        type: 'DEPENDENCY_MANIFEST',
        file: 'requirements.txt',
        dependency: 'psycopg2-binary',
        version: '2.9.9',
        source: 'requirements.txt',
      },
      { type: 'FRAMEWORK_CONFIG', file: 'manage.py', key: '', value: '', source: 'manage.py' },
      {
        type: 'FRAMEWORK_CONFIG',
        file: '.env',
        key: 'DATABASE_URL',
        value: 'postgresql://app:secret@localhost:5432/app',
        source: '.env',
      },
    ],
    expected: [
      // Two independent manifest/config signals each, so both are HIGH.
      { slug: 'django', level: 'HIGH', version: '5.0.6' },
      { slug: 'postgresql', level: 'HIGH', version: null },
      // requirements.txt itself is Python evidence.
      { slug: 'python', level: 'LOW', version: null },
    ],
  },

  {
    name: 'Vite React app with Tailwind',
    source: 'GITHUB',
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
        dependency: 'vite',
        version: '5.2.11',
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
        type: 'FRAMEWORK_CONFIG',
        file: 'tailwind.config.ts',
        key: '',
        value: '',
        source: 'tailwind.config.ts',
      },
    ],
    expected: [
      { slug: 'vite', level: 'HIGH', version: '5.2.11' },
      { slug: 'tailwind-css', level: 'HIGH', version: '3.4.3' },
      { slug: 'react', level: 'MEDIUM', version: '18.3.1' },
    ],
  },

  {
    name: 'Express service with Node and PostgreSQL',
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
        dependency: 'pg',
        version: '8.11.5',
        source: 'package.json',
      },
      {
        type: 'SOURCE_IMPORT',
        specifier: 'express',
        file: 'src/server.ts',
        source: 'src/server.ts',
      },
      {
        type: 'SOURCE_IMPORT',
        specifier: 'node:http',
        file: 'src/server.ts',
        source: 'src/server.ts',
      },
      { type: 'FRAMEWORK_CONFIG', file: '.nvmrc', key: '', value: '20.14.0', source: '.nvmrc' },
    ],
    expected: [
      { slug: 'express', level: 'HIGH', version: '4.19.2' },
      { slug: 'nodejs', level: 'HIGH', version: null },
      { slug: 'postgresql', level: 'MEDIUM', version: null },
    ],
  },

  {
    name: 'plain HTML page detects nothing',
    source: 'WEBSITE',
    observations: [
      {
        type: 'HTML_PATTERN',
        html: '<!doctype html><html><body><h1>Hello</h1></body></html>',
        source: 'https://example.com/',
      },
      {
        type: 'HTTP_HEADER',
        name: 'content-type',
        value: 'text/html; charset=utf-8',
        source: 'headers.content-type',
      },
    ],
    expected: [],
  },

  {
    name: 'generic classes are not Bootstrap or Tailwind',
    source: 'WEBSITE',
    observations: [
      {
        type: 'HTML_PATTERN',
        html: '<div class="container"><button class="btn">Save</button></div>',
        source: 'https://example.com/',
      },
      {
        type: 'SCRIPT_SOURCE',
        url: 'https://example.com/assets/main.js',
        source: 'https://example.com/',
      },
      {
        type: 'CSS_SOURCE',
        url: 'https://example.com/assets/styles.css',
        content: '.container{max-width:960px}.btn{color:#fff}',
        source: 'https://example.com/assets/styles.css',
      },
    ],
    expected: [],
  },

  {
    name: 'conflicting jQuery versions are reported, not guessed',
    source: 'WEBSITE',
    observations: [
      {
        type: 'SCRIPT_SOURCE',
        url: 'https://example.com/assets/jquery-3.7.1.min.js',
        source: 'https://example.com/',
      },
      {
        type: 'SCRIPT_SOURCE',
        url: 'https://example.com/legacy/jquery-3.6.0.min.js',
        source: 'https://example.com/',
      },
    ],
    expected: [{ slug: 'jquery', level: 'LOW', version: null, versionConflict: true }],
  },

  {
    name: 'React legacy markers combine into high confidence',
    source: 'WEBSITE',
    observations: [
      {
        type: 'HTML_PATTERN',
        html: '<div id="root" data-reactroot=""></div>',
        source: 'https://example.com/',
      },
      { type: 'JS_GLOBAL', name: 'React', source: 'window' },
      {
        type: 'SCRIPT_SOURCE',
        url: 'https://unpkg.com/react-dom@18.2.0/umd/react-dom.production.min.js',
        source: 'https://example.com/',
      },
    ],
    expected: [{ slug: 'react', level: 'HIGH', version: null }],
  },
]
