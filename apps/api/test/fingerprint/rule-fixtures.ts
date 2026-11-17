import type { Observation } from '@stackscan/shared'

/**
 * One positive observation per catalogue rule, keyed by `<technologySlug>/<ruleName>`.
 *
 * The per-rule test walks the catalogue and fails if a rule has no fixture here,
 * so "implemented and tested" is enforced by the suite rather than promised in
 * documentation. `version` states what reliable extraction should produce; rules
 * without it must report an unknown version.
 */
export interface RuleFixture {
  observation: Observation
  /** Expected version when the rule declares version extraction. */
  version?: string
}

export const RULE_FIXTURES: Record<string, RuleFixture> = {
  'react/react-script-source': {
    observation: {
      type: 'SCRIPT_SOURCE',
      url: 'https://unpkg.com/react@18.2.0/umd/react.production.min.js',
      source: 'https://example.com/',
    },
  },
  'react/react-runtime-global': {
    observation: { type: 'JS_GLOBAL', name: 'React', source: 'window' },
  },
  'react/react-mount-marker': {
    observation: {
      type: 'HTML_PATTERN',
      html: '<div id="root" data-reactroot=""></div>',
      source: 'https://example.com/',
    },
  },
  'react/react-manifest': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'package.json',
      dependency: 'react',
      version: '18.2.0',
      source: 'package.json',
    },
    version: '18.2.0',
  },

  'nextjs/next-static-assets': {
    observation: {
      type: 'SCRIPT_SOURCE',
      url: 'https://example.com/_next/static/chunks/main-abc123.js',
      source: 'https://example.com/',
    },
  },
  'nextjs/next-embedded-data': {
    observation: {
      type: 'HTML_PATTERN',
      html: '<script id="__NEXT_DATA__" type="application/json">{"page":"/"}</script>',
      source: 'https://example.com/',
    },
  },
  'nextjs/next-cache-header': {
    observation: {
      type: 'HTTP_HEADER',
      name: 'x-nextjs-cache',
      value: 'HIT',
      source: 'headers.x-nextjs-cache',
    },
  },
  'nextjs/next-manifest': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'package.json',
      dependency: 'next',
      version: '14.2.3',
      source: 'package.json',
    },
    version: '14.2.3',
  },

  'vue/vue-script-source': {
    observation: {
      type: 'SCRIPT_SOURCE',
      url: 'https://unpkg.com/vue@3.4.21/dist/vue.global.prod.js',
      source: 'https://example.com/',
    },
  },
  'vue/vue-scope-id': {
    observation: {
      type: 'HTML_PATTERN',
      html: '<div data-v-7ba5bd90 class="app">',
      source: 'https://example.com/',
    },
  },
  'vue/vue-manifest': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'package.json',
      dependency: 'vue',
      version: '3.4.21',
      source: 'package.json',
    },
    version: '3.4.21',
  },

  'angular/angular-version-attribute': {
    observation: {
      type: 'HTML_PATTERN',
      html: '<app-root ng-version="17.3.0"></app-root>',
      source: 'https://example.com/',
    },
    version: '17.3.0',
  },
  'angular/angular-encapsulation-attribute': {
    observation: {
      type: 'HTML_PATTERN',
      html: '<div _nghost-ng-c123 class="card">',
      source: 'https://example.com/',
    },
  },
  'angular/angular-manifest': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'package.json',
      dependency: '@angular/core',
      version: '17.3.0',
      source: 'package.json',
    },
    version: '17.3.0',
  },

  'svelte/svelte-hydration-marker': {
    observation: {
      type: 'HTML_PATTERN',
      html: '<button data-svelte-h="svelte-1abc">Save</button>',
      source: 'https://example.com/',
    },
  },
  'svelte/sveltekit-runtime-global': {
    observation: {
      type: 'HTML_PATTERN',
      html: '<script>const __sveltekit_1 = {};</script>',
      source: 'https://example.com/',
    },
  },
  'svelte/svelte-manifest': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'package.json',
      dependency: 'svelte',
      version: '4.2.12',
      source: 'package.json',
    },
    version: '4.2.12',
  },

  'jquery/jquery-script-source': {
    observation: {
      type: 'SCRIPT_SOURCE',
      url: 'https://code.jquery.com/jquery-3.7.1.min.js',
      source: 'https://example.com/',
    },
    version: '3.7.1',
  },
  'jquery/jquery-runtime-global': {
    observation: { type: 'JS_GLOBAL', name: 'jQuery', source: 'window' },
  },
  'jquery/jquery-manifest': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'package.json',
      dependency: 'jquery',
      version: '3.7.1',
      source: 'package.json',
    },
    version: '3.7.1',
  },

  'wordpress/wordpress-asset-path': {
    observation: {
      type: 'HTML_PATTERN',
      html: '<link rel="stylesheet" href="/wp-content/themes/twentytwentyfour/style.css">',
      source: 'https://example.com/',
    },
  },
  'wordpress/wordpress-generator-meta': {
    observation: {
      type: 'HTML_PATTERN',
      html: '<meta name="generator" content="WordPress 6.5.2">',
      source: 'https://example.com/',
    },
    version: '6.5.2',
  },
  'wordpress/wordpress-rest-api-header': {
    observation: {
      type: 'HTTP_HEADER',
      name: 'link',
      value: '<https://example.com/wp-json/>; rel="https://api.w.org/"',
      source: 'headers.link',
    },
  },

  'bootstrap/bootstrap-stylesheet': {
    observation: {
      type: 'CSS_SOURCE',
      url: 'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css',
      source: 'https://example.com/',
    },
    version: '5.3.3',
  },
  'bootstrap/bootstrap-script': {
    observation: {
      type: 'SCRIPT_SOURCE',
      url: 'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js',
      source: 'https://example.com/',
    },
  },
  'bootstrap/bootstrap-component-attribute': {
    observation: {
      type: 'HTML_PATTERN',
      html: '<button data-bs-toggle="dropdown">Menu</button>',
      source: 'https://example.com/',
    },
  },
  'bootstrap/bootstrap-manifest': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'package.json',
      dependency: 'bootstrap',
      version: '5.3.3',
      source: 'package.json',
    },
    version: '5.3.3',
  },

  'tailwind-css/tailwind-custom-properties': {
    observation: {
      type: 'CSS_SOURCE',
      url: 'https://example.com/assets/index-abc123.css',
      content:
        '.bg-red-500{--tw-bg-opacity:1;background-color:rgb(239 68 68/var(--tw-bg-opacity))}',
      source: 'https://example.com/assets/index-abc123.css',
    },
  },
  'tailwind-css/tailwind-manifest': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'package.json',
      dependency: 'tailwindcss',
      version: '3.4.3',
      source: 'package.json',
    },
    version: '3.4.3',
  },
  'tailwind-css/tailwind-config-file': {
    observation: {
      type: 'FRAMEWORK_CONFIG',
      file: 'tailwind.config.ts',
      key: '',
      value: '',
      source: 'tailwind.config.ts',
    },
  },

  'express/express-powered-by-header': {
    observation: {
      type: 'HTTP_HEADER',
      name: 'x-powered-by',
      value: 'Express',
      source: 'headers.x-powered-by',
    },
  },
  'express/express-manifest': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'package.json',
      dependency: 'express',
      version: '4.19.2',
      source: 'package.json',
    },
    version: '4.19.2',
  },
  'express/express-source-import': {
    observation: {
      type: 'SOURCE_IMPORT',
      specifier: 'express',
      file: 'src/server.ts',
      source: 'src/server.ts',
    },
  },

  'nestjs/nestjs-manifest': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'package.json',
      dependency: '@nestjs/core',
      version: '10.3.8',
      source: 'package.json',
    },
    version: '10.3.8',
  },
  'nestjs/nestjs-source-import': {
    observation: {
      type: 'SOURCE_IMPORT',
      specifier: '@nestjs/common',
      file: 'src/app.module.ts',
      source: 'src/app.module.ts',
    },
  },
  'nestjs/nestjs-cli-config': {
    observation: {
      type: 'FRAMEWORK_CONFIG',
      file: 'nest-cli.json',
      key: '',
      value: '',
      source: 'nest-cli.json',
    },
  },

  'django/django-csrf-cookie': {
    observation: {
      type: 'HTTP_HEADER',
      name: 'set-cookie',
      value: 'csrftoken=abc123; Path=/; SameSite=Lax',
      source: 'headers.set-cookie',
    },
  },
  'django/django-csrf-input': {
    observation: {
      type: 'HTML_PATTERN',
      html: '<input type="hidden" name="csrfmiddlewaretoken" value="abc123">',
      source: 'https://example.com/',
    },
  },
  'django/django-manifest': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'requirements.txt',
      dependency: 'Django',
      version: '5.0.6',
      source: 'requirements.txt',
    },
    version: '5.0.6',
  },
  'django/django-manage-script': {
    observation: {
      type: 'FRAMEWORK_CONFIG',
      file: 'manage.py',
      key: '',
      value: '',
      source: 'manage.py',
    },
  },

  'flask/flask-werkzeug-server': {
    observation: {
      type: 'HTTP_HEADER',
      name: 'server',
      value: 'Werkzeug/3.0.3 Python/3.12.3',
      source: 'headers.server',
    },
  },
  'flask/flask-manifest': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'requirements.txt',
      dependency: 'Flask',
      version: '3.0.3',
      source: 'requirements.txt',
    },
    version: '3.0.3',
  },
  'flask/flask-source-import': {
    observation: {
      type: 'SOURCE_IMPORT',
      specifier: 'flask',
      file: 'app.py',
      source: 'app.py',
    },
  },

  'laravel/laravel-session-cookie': {
    observation: {
      type: 'HTTP_HEADER',
      name: 'set-cookie',
      value: 'laravel_session=eyJhbGciOi; path=/; httponly',
      source: 'headers.set-cookie',
    },
  },
  'laravel/laravel-xsrf-cookie': {
    observation: {
      type: 'HTTP_HEADER',
      name: 'set-cookie',
      value: 'XSRF-TOKEN=eyJhbGciOi; path=/',
      source: 'headers.set-cookie',
    },
  },
  'laravel/laravel-livewire-assets': {
    observation: {
      type: 'HTML_PATTERN',
      html: '<script src="/livewire/livewire.js"></script>',
      source: 'https://example.com/',
    },
  },
  'laravel/laravel-composer': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'composer.json',
      dependency: 'laravel/framework',
      version: '11.10.0',
      source: 'composer.json',
    },
    version: '11.10.0',
  },
  'laravel/laravel-artisan': {
    observation: {
      type: 'FRAMEWORK_CONFIG',
      file: 'artisan',
      key: '',
      value: '',
      source: 'artisan',
    },
  },

  'spring-boot/spring-whitelabel-error': {
    observation: {
      type: 'HTML_PATTERN',
      html: '<h1>Whitelabel Error Page</h1>',
      source: 'https://example.com/missing',
    },
  },
  'spring-boot/spring-boot-manifest': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'pom.xml',
      dependency: 'spring-boot-starter-web',
      version: '3.3.0',
      source: 'pom.xml',
    },
    version: '3.3.0',
  },
  'spring-boot/spring-application-config': {
    observation: {
      type: 'FRAMEWORK_CONFIG',
      file: 'src/main/resources/application.yml',
      key: '',
      value: '',
      source: 'src/main/resources/application.yml',
    },
  },
  'spring-boot/spring-framework-import': {
    observation: {
      type: 'SOURCE_IMPORT',
      specifier: 'org.springframework.boot.SpringApplication',
      file: 'src/main/java/Application.java',
      source: 'src/main/java/Application.java',
    },
  },

  'postgresql/postgresql-node-driver': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'package.json',
      dependency: 'pg',
      version: '8.11.5',
      source: 'package.json',
    },
  },
  'postgresql/postgresql-python-driver': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'requirements.txt',
      dependency: 'psycopg2-binary',
      version: '2.9.9',
      source: 'requirements.txt',
    },
  },
  'postgresql/postgresql-connection-url': {
    observation: {
      type: 'FRAMEWORK_CONFIG',
      file: '.env',
      key: 'DATABASE_URL',
      value: 'postgresql://app:secret@localhost:5432/app',
      source: '.env',
    },
  },
  'postgresql/postgresql-compose-image': {
    observation: {
      type: 'FRAMEWORK_CONFIG',
      file: 'compose.yaml',
      key: 'services.db.image',
      value: 'postgres:17-alpine',
      source: 'compose.yaml',
    },
  },

  'mysql/mysql-node-driver': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'package.json',
      dependency: 'mysql2',
      version: '3.9.7',
      source: 'package.json',
    },
  },
  'mysql/mysql-python-driver': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'requirements.txt',
      dependency: 'mysqlclient',
      version: '2.2.4',
      source: 'requirements.txt',
    },
  },
  'mysql/mysql-connection-url': {
    observation: {
      type: 'FRAMEWORK_CONFIG',
      file: '.env',
      key: 'DATABASE_URL',
      value: 'mysql://app:secret@localhost:3306/app',
      source: '.env',
    },
  },
  'mysql/mysql-compose-image': {
    observation: {
      type: 'FRAMEWORK_CONFIG',
      file: 'compose.yaml',
      key: 'services.db.image',
      value: 'mysql:8.0',
      source: 'compose.yaml',
    },
  },

  'mongodb/mongodb-node-driver': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'package.json',
      dependency: 'mongoose',
      version: '8.4.1',
      source: 'package.json',
    },
  },
  'mongodb/mongodb-python-driver': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'requirements.txt',
      dependency: 'pymongo',
      version: '4.7.2',
      source: 'requirements.txt',
    },
  },
  'mongodb/mongodb-connection-url': {
    observation: {
      type: 'FRAMEWORK_CONFIG',
      file: '.env',
      key: 'MONGODB_URI',
      value: 'mongodb+srv://cluster.example.net/app',
      source: '.env',
    },
  },
  'mongodb/mongodb-compose-image': {
    observation: {
      type: 'FRAMEWORK_CONFIG',
      file: 'compose.yaml',
      key: 'services.db.image',
      value: 'mongo:7',
      source: 'compose.yaml',
    },
  },

  'redis/redis-manifest': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'package.json',
      dependency: 'ioredis',
      version: '5.4.1',
      source: 'package.json',
    },
  },
  'redis/redis-connection-url': {
    observation: {
      type: 'FRAMEWORK_CONFIG',
      file: '.env',
      key: 'REDIS_URL',
      value: 'redis://localhost:6379',
      source: '.env',
    },
  },
  'redis/redis-compose-image': {
    observation: {
      type: 'FRAMEWORK_CONFIG',
      file: 'compose.yaml',
      key: 'services.cache.image',
      value: 'redis:7-alpine',
      source: 'compose.yaml',
    },
  },

  'firebase/firebase-sdk-script': {
    observation: {
      type: 'SCRIPT_SOURCE',
      url: 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js',
      source: 'https://example.com/',
    },
    version: '10.12.2',
  },
  'firebase/firebase-initialize-call': {
    observation: {
      type: 'HTML_PATTERN',
      html: '<script>firebase.initializeApp({apiKey:"x"})</script>',
      source: 'https://example.com/',
    },
  },
  'firebase/firebase-manifest': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'package.json',
      dependency: 'firebase',
      version: '10.12.2',
      source: 'package.json',
    },
    version: '10.12.2',
  },
  'firebase/firebase-source-import': {
    observation: {
      type: 'SOURCE_IMPORT',
      specifier: 'firebase/app',
      file: 'src/lib/firebase.ts',
      source: 'src/lib/firebase.ts',
    },
  },

  'vite/vite-dev-client': {
    observation: {
      type: 'SCRIPT_SOURCE',
      url: 'http://localhost:5173/@vite/client',
      source: 'https://example.com/',
    },
  },
  'vite/vite-manifest': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'package.json',
      dependency: 'vite',
      version: '5.2.11',
      source: 'package.json',
    },
    version: '5.2.11',
  },
  'vite/vite-config-file': {
    observation: {
      type: 'FRAMEWORK_CONFIG',
      file: 'vite.config.ts',
      key: '',
      value: '',
      source: 'vite.config.ts',
    },
  },

  'webpack/webpack-manifest': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'package.json',
      dependency: 'webpack',
      version: '5.91.0',
      source: 'package.json',
    },
    version: '5.91.0',
  },
  'webpack/webpack-config-file': {
    observation: {
      type: 'FRAMEWORK_CONFIG',
      file: 'webpack.config.js',
      key: '',
      value: '',
      source: 'webpack.config.js',
    },
  },
  'webpack/webpack-source-import': {
    observation: {
      type: 'SOURCE_IMPORT',
      specifier: 'webpack',
      file: 'src/build.ts',
      source: 'src/build.ts',
    },
  },

  'nodejs/nodejs-nvmrc': {
    observation: {
      type: 'FRAMEWORK_CONFIG',
      file: '.nvmrc',
      key: '',
      value: '20.14.0',
      source: '.nvmrc',
    },
  },
  'nodejs/nodejs-engines-field': {
    observation: {
      type: 'FRAMEWORK_CONFIG',
      file: 'package.json',
      key: 'engines',
      value: '{"node": ">=20.11.0"}',
      source: 'package.json',
    },
  },
  'nodejs/nodejs-builtin-import': {
    observation: {
      type: 'SOURCE_IMPORT',
      specifier: 'node:fs',
      file: 'src/server.ts',
      source: 'src/server.ts',
    },
  },

  'php/php-powered-by-header': {
    observation: {
      type: 'HTTP_HEADER',
      name: 'x-powered-by',
      value: 'PHP/8.3.7',
      source: 'headers.x-powered-by',
    },
    version: '8.3.7',
  },
  'php/php-session-cookie': {
    observation: {
      type: 'HTTP_HEADER',
      name: 'set-cookie',
      value: 'PHPSESSID=abc123; path=/',
      source: 'headers.set-cookie',
    },
  },
  'php/php-composer': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'composer.json',
      dependency: 'php',
      version: '8.3.7',
      source: 'composer.json',
    },
    version: '8.3.7',
  },
  'php/php-page-link': {
    observation: {
      type: 'HTML_PATTERN',
      html: '<a href="/index.php">Home</a>',
      source: 'https://example.com/',
    },
  },

  'python/python-server-header': {
    observation: {
      type: 'HTTP_HEADER',
      name: 'server',
      value: 'SimpleHTTP/0.6 Python/3.12.3',
      source: 'headers.server',
    },
    version: '3.12.3',
  },
  'python/python-manifest': {
    observation: {
      type: 'DEPENDENCY_MANIFEST',
      file: 'requirements.txt',
      dependency: 'Django',
      version: '5.0.6',
      source: 'requirements.txt',
    },
  },
  'python/python-requirements-file': {
    observation: {
      type: 'FRAMEWORK_CONFIG',
      file: 'requirements.txt',
      key: '',
      value: '',
      source: 'requirements.txt',
    },
  },
  'python/python-project-file': {
    observation: {
      type: 'FRAMEWORK_CONFIG',
      file: 'pyproject.toml',
      key: '',
      value: '',
      source: 'pyproject.toml',
    },
  },

  'java/java-session-cookie': {
    observation: {
      type: 'HTTP_HEADER',
      name: 'set-cookie',
      value: 'JSESSIONID=abc123; Path=/',
      source: 'headers.set-cookie',
    },
  },
  'java/java-maven-project': {
    observation: {
      type: 'FRAMEWORK_CONFIG',
      file: 'pom.xml',
      key: '',
      value: '',
      source: 'pom.xml',
    },
  },
  'java/java-gradle-project': {
    observation: {
      type: 'FRAMEWORK_CONFIG',
      file: 'build.gradle.kts',
      key: '',
      value: '',
      source: 'build.gradle.kts',
    },
  },
  'java/java-source-import': {
    observation: {
      type: 'SOURCE_IMPORT',
      specifier: 'java.util.List',
      file: 'src/main/java/App.java',
      source: 'src/main/java/App.java',
    },
  },
}
