import type {
  FrameworkConfigObservation,
  ManifestObservation,
  Observation,
  SourceImportObservation,
} from '@stackscan/shared'
import { describe, expect, it } from 'vitest'
import type { GitHubFile } from '../../../src/scanner/github/client'
import { extractRepositoryObservations } from '../../../src/scanner/github/extract'

function file(path: string, content: string): GitHubFile {
  return { path, content }
}

function manifests(observations: readonly Observation[]): ManifestObservation[] {
  return observations.filter(
    (observation): observation is ManifestObservation => observation.type === 'DEPENDENCY_MANIFEST',
  )
}

function configs(observations: readonly Observation[]): FrameworkConfigObservation[] {
  return observations.filter(
    (observation): observation is FrameworkConfigObservation =>
      observation.type === 'FRAMEWORK_CONFIG',
  )
}

function imports(observations: readonly Observation[]): SourceImportObservation[] {
  return observations.filter(
    (observation): observation is SourceImportObservation => observation.type === 'SOURCE_IMPORT',
  )
}

function pairs(observations: readonly ManifestObservation[]): Array<[string, string | null]> {
  return observations.map((observation) => [observation.dependency, observation.version])
}

describe('extractRepositoryObservations', () => {
  describe('package.json', () => {
    const content = JSON.stringify({
      dependencies: { next: '14.2.0', react: '^18.3.1' },
      devDependencies: { typescript: '5.5.4', tailwindcss: '3.4.7' },
      peerDependencies: { '@nestjs/core': '10.4.0' },
      optionalDependencies: { pg: '8.12.0' },
      engines: { node: '>=20' },
    })

    it('reads every dependency section and the node engine', () => {
      const { observations, warnings } = extractRepositoryObservations([
        file('package.json', content),
      ])

      expect(pairs(manifests(observations))).toEqual([
        ['next', '14.2.0'],
        ['react', '^18.3.1'],
        ['typescript', '5.5.4'],
        ['tailwindcss', '3.4.7'],
        ['@nestjs/core', '10.4.0'],
        ['pg', '8.12.0'],
      ])
      expect(configs(observations)).toEqual([
        expect.objectContaining({
          type: 'FRAMEWORK_CONFIG',
          file: 'package.json',
          key: 'engines.node',
          value: 'node >=20',
        }),
      ])
      expect(warnings).toEqual([])
    })

    it('deduplicates identical evidence and ignores non-string versions', () => {
      const { observations } = extractRepositoryObservations([
        file(
          'package.json',
          JSON.stringify({ dependencies: { react: '18.0.0', broken: 42 }, engines: { node: 20 } }),
        ),
      ])

      expect(pairs(manifests(observations))).toEqual([['react', '18.0.0']])
      expect(configs(observations)).toEqual([])
    })

    it('reports malformed JSON as a warning instead of failing the scan', () => {
      const { observations, warnings } = extractRepositoryObservations([
        file('package.json', '{ "dependencies": '),
      ])

      expect(observations).toEqual([])
      expect(warnings).toEqual(['Could not parse package.json; it was skipped.'])
    })

    it('caps dependencies from one manifest', () => {
      const dependencies = Object.fromEntries(
        Array.from({ length: 305 }, (_, index) => [`pkg-${index}`, '1.0.0']),
      )
      const { observations } = extractRepositoryObservations([
        file('package.json', JSON.stringify({ dependencies })),
      ])

      expect(manifests(observations)).toHaveLength(300)
    })
  })

  it('reports the observation cap once, not once per skipped observation', () => {
    const lines = Array.from({ length: 300 }, (_, index) => `pkg-${index}==1.0.0`).join('\n')
    const files = Array.from({ length: 14 }, (_, index) =>
      file(`package-${index}/requirements.txt`, lines),
    )

    const { observations, warnings } = extractRepositoryObservations(files)

    expect(observations).toHaveLength(4000)
    expect(warnings.filter((warning) => warning.startsWith('Only the first'))).toHaveLength(1)
  })

  describe('composer.json', () => {
    it('reads runtime and development requirements', () => {
      const { observations } = extractRepositoryObservations([
        file(
          'composer.json',
          JSON.stringify({
            require: { php: '^8.2', 'laravel/framework': '^11.0' },
            'require-dev': { 'phpunit/phpunit': '^11.0' },
          }),
        ),
      ])

      expect(pairs(manifests(observations))).toEqual([
        ['php', '^8.2'],
        ['laravel/framework', '^11.0'],
        ['phpunit/phpunit', '^11.0'],
      ])
    })
  })

  describe('requirements.txt', () => {
    it('extracts names and exact versions while ignoring options and comments', () => {
      const { observations } = extractRepositoryObservations([
        file(
          'requirements.txt',
          [
            '# production',
            'Django==5.0.6',
            'psycopg2-binary>=2.9 ; python_version > "3.10"',
            'Flask~=3.0.3',
            '-r requirements-dev.txt',
            'git+https://github.com/example/pkg.git#egg=pkg',
            'https://example.com/pkg.whl',
          ].join('\n'),
        ),
      ])

      expect(pairs(manifests(observations))).toEqual([
        ['django', '5.0.6'],
        ['psycopg2-binary', null],
        ['flask', null],
      ])
      expect(configs(observations)).toContainEqual(
        expect.objectContaining({ file: 'requirements.txt', key: '', value: 'requirements.txt' }),
      )
    })
  })

  describe('pyproject.toml', () => {
    it('reads PEP 621 arrays and Poetry tables', () => {
      const { observations } = extractRepositoryObservations([
        file(
          'pyproject.toml',
          [
            '[project]',
            'name = "demo"',
            'dependencies = [',
            '  "Django==5.0.6",',
            '  "psycopg2-binary>=2.9",',
            ']',
            '',
            '[tool.poetry.dependencies]',
            'python = "^3.12"',
            'flask = "^3.0.3"',
            'requests = "*"',
            'redis = { version = "==5.0.1", extras = ["hiredis"] }',
            '',
            '[tool.poetry.group.dev.dependencies]',
            'pytest = "==8.2.0"',
          ].join('\n'),
        ),
      ])

      expect(pairs(manifests(observations))).toEqual([
        ['django', '5.0.6'],
        ['psycopg2-binary', null],
        ['flask', null],
        ['requests', null],
        ['redis', '5.0.1'],
        ['pytest', '8.2.0'],
      ])
      expect(configs(observations)).toContainEqual(
        expect.objectContaining({ file: 'pyproject.toml', value: 'pyproject.toml' }),
      )
    })
  })

  describe('Pipfile', () => {
    it('reads packages and dev-packages but not the source block', () => {
      const { observations } = extractRepositoryObservations([
        file(
          'Pipfile',
          [
            '[[source]]',
            'name = "pypi"',
            'url = "https://pypi.org/simple"',
            '',
            '[packages]',
            'django = "==5.0.6"',
            'requests = "*"',
            '',
            '[dev-packages]',
            'pytest = "==8.2.0"',
          ].join('\n'),
        ),
      ])

      expect(pairs(manifests(observations))).toEqual([
        ['django', '5.0.6'],
        ['requests', null],
        ['pytest', '8.2.0'],
      ])
      expect(configs(observations)).toContainEqual(
        expect.objectContaining({ file: 'Pipfile', value: 'Pipfile' }),
      )
    })
  })

  describe('pom.xml and Gradle', () => {
    it('reads Maven coordinates and ignores property placeholders', () => {
      const { observations } = extractRepositoryObservations([
        file(
          'pom.xml',
          [
            '<project>',
            '  <dependencies>',
            '    <dependency>',
            '      <groupId>org.springframework.boot</groupId>',
            '      <artifactId>spring-boot-starter-web</artifactId>',
            '      <version>3.3.2</version>',
            '    </dependency>',
            '    <dependency>',
            '      <groupId>org.projectlombok</groupId>',
            '      <artifactId>lombok</artifactId>',
            '      <version>${lombok.version}</version>',
            '    </dependency>',
            '  </dependencies>',
            '</project>',
          ].join('\n'),
        ),
      ])

      expect(pairs(manifests(observations))).toEqual([
        ['org.springframework.boot:spring-boot-starter-web', '3.3.2'],
        ['org.projectlombok:lombok', null],
      ])
      expect(configs(observations)).toContainEqual(
        expect.objectContaining({ file: 'pom.xml', value: 'pom.xml' }),
      )
    })

    it('reads Gradle coordinates and resolves only literal versions', () => {
      const { observations } = extractRepositoryObservations([
        file(
          'build.gradle.kts',
          [
            'dependencies {',
            '  implementation("org.springframework.boot:spring-boot-starter-web:3.3.2")',
            '  implementation("com.example:internal:${projectVersion}")',
            '  testImplementation("org.junit.jupiter:junit-jupiter:5.10.2")',
            '}',
          ].join('\n'),
        ),
      ])

      expect(pairs(manifests(observations))).toEqual([
        ['org.springframework.boot:spring-boot-starter-web', '3.3.2'],
        ['com.example:internal', null],
        ['org.junit.jupiter:junit-jupiter', '5.10.2'],
      ])
      expect(configs(observations)).toContainEqual(
        expect.objectContaining({ file: 'build.gradle.kts', value: 'build.gradle.kts' }),
      )
    })
  })

  describe('configuration files', () => {
    it('turns known paths into path evidence', () => {
      const { observations } = extractRepositoryObservations([
        file('vite.config.ts', 'export default {}'),
        file('webpack.config.js', 'module.exports = {}'),
        file('tailwind.config.js', 'module.exports = {}'),
        file('nest-cli.json', '{}'),
        file('.nvmrc', '20'),
        file('manage.py', '#!/usr/bin/env python'),
        file('artisan', '#!/usr/bin/env php'),
        file('application-prod.yml', 'server:\n  port: 8080'),
        file('compose.yaml', 'services:\n  db:\n    image: postgres:16'),
      ])

      const files = configs(observations).map((observation) => observation.file)

      expect(files).toEqual(
        expect.arrayContaining([
          'vite.config.ts',
          'webpack.config.js',
          'tailwind.config.js',
          'nest-cli.json',
          '.nvmrc',
          'manage.py',
          'artisan',
          'application-prod.yml',
          'compose.yaml',
        ]),
      )
    })
  })

  describe('.env files', () => {
    it('reads only service-identifying keys and strips credentials', () => {
      const { observations } = extractRepositoryObservations([
        file(
          '.env.production',
          [
            '# never read',
            'SECRET_KEY=super-secret',
            'DATABASE_URL=postgresql://app:hunter2@db.internal:5432/app?sslmode=require#frag',
            'REDIS_URL=redis://:redis-pass@cache.internal:6379/0',
            'MONGO_URI=mongodb+srv://user:pass@cluster.example.net/app',
            'API_KEY=abc123',
            'PLAIN=not-a-url',
          ].join('\n'),
        ),
      ])

      const values = configs(observations)

      expect(values.map((observation) => observation.key)).toEqual([
        'DATABASE_URL',
        'REDIS_URL',
        'MONGO_URI',
      ])
      expect(values[0]).toMatchObject({
        value: 'postgresql://db.internal:5432/app',
      })
      expect(values[1]).toMatchObject({ value: 'redis://cache.internal:6379/0' })
      expect(values[2]).toMatchObject({ value: 'mongodb+srv://cluster.example.net/app' })

      const serialized = JSON.stringify(observations)
      expect(serialized).not.toContain('hunter2')
      expect(serialized).not.toContain('redis-pass')
      expect(serialized).not.toContain('super-secret')
    })

    it('masks a value that is not a recognized connection URL', () => {
      const { observations } = extractRepositoryObservations([
        file('.env', 'DATABASE_URL=just-a-hostname'),
      ])

      expect(configs(observations)).toEqual([
        expect.objectContaining({ key: 'DATABASE_URL', value: '***' }),
      ])
    })
  })

  describe('compose files', () => {
    it('keeps service evidence and drops secret-bearing lines', () => {
      const { observations } = extractRepositoryObservations([
        file(
          'docker-compose.yml',
          [
            'services:',
            '  db:',
            '    image: postgres:16',
            '    environment:',
            '      POSTGRES_PASSWORD: hunter2',
            '      DATABASE_URL: postgres://app:hunter2@db/app',
            '  cache:',
            '    image: redis:7',
          ].join('\n'),
        ),
      ])

      const values = configs(observations).map((observation) => observation.value)

      expect(values).toEqual([
        'services:',
        'db:',
        'image: postgres:16',
        'environment:',
        'cache:',
        'image: redis:7',
      ])
      expect(JSON.stringify(observations)).not.toContain('hunter2')
    })
  })

  describe('source imports', () => {
    it('extracts JavaScript and TypeScript module specifiers', () => {
      const { observations } = extractRepositoryObservations([
        file(
          'src/app/page.tsx',
          [
            "import Link from 'next/link'",
            'import React from "react"',
            "const fs = require('node:fs')",
            "const lazy = import('@nestjs/core')",
            "export { thing } from 'webpack'",
            "import './local'",
            "import '/absolute'",
          ].join('\n'),
        ),
      ])

      expect(imports(observations).map((observation) => observation.specifier)).toEqual([
        'next/link',
        'react',
        'node:fs',
        '@nestjs/core',
        'webpack',
      ])
    })

    it('extracts Python, Java and PHP imports', () => {
      const { observations } = extractRepositoryObservations([
        file('app.py', 'from django.db import models\nimport flask, os\nfrom .local import helper'),
        file(
          'Application.java',
          'package demo;\nimport org.springframework.boot.SpringApplication;',
        ),
        file('routes/web.php', '<?php\nuse Illuminate\\Support\\Facades\\Route;'),
      ])

      expect(imports(observations).map((observation) => observation.specifier)).toEqual([
        'django.db',
        'flask',
        'os',
        'org.springframework.boot.SpringApplication',
        'Illuminate\\Support\\Facades\\Route',
      ])
    })
  })

  it('deduplicates evidence across duplicate files', () => {
    const { observations } = extractRepositoryObservations([
      file('package.json', JSON.stringify({ dependencies: { react: '18.0.0' } })),
      file('package.json', JSON.stringify({ dependencies: { react: '18.0.0' } })),
    ])

    expect(manifests(observations)).toHaveLength(1)
  })
})
