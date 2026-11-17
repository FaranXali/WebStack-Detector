import type { FingerprintDefinition } from '../rule-schema'

/**
 * Data stores and managed backends.
 *
 * None of these are reliably visible from a website, so they are GitHub-only and
 * documented as such. A detected Postgres driver proves the project uses
 * PostgreSQL; it does not prove a production database exists.
 */
export const DATA_RULES: FingerprintDefinition[] = [
  {
    technologySlug: 'postgresql',
    rule: {
      name: 'postgresql-node-driver',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)package\\.json$',
      dependency: 'pg',
    },
  },
  {
    technologySlug: 'postgresql',
    rule: {
      name: 'postgresql-python-driver',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)(?:requirements\\.txt|pyproject\\.toml|Pipfile)$',
      dependencyPattern: '^psycopg(?:2)?(?:-binary)?$',
    },
  },
  {
    technologySlug: 'postgresql',
    rule: {
      name: 'postgresql-connection-url',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)\\.env(?:\\.[A-Za-z0-9._-]+)?$',
      keyPattern: '^DATABASE_URL$',
      valuePattern: '^postgres(?:ql)?://',
      weight: 45,
    },
  },
  {
    technologySlug: 'postgresql',
    rule: {
      name: 'postgresql-compose-image',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)(?:docker-)?compose\\.ya?ml$',
      valuePattern: '\\bpostgres(?:ql)?\\b',
      weight: 45,
    },
  },

  {
    technologySlug: 'mysql',
    rule: {
      name: 'mysql-node-driver',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)package\\.json$',
      dependency: 'mysql2',
    },
  },
  {
    technologySlug: 'mysql',
    rule: {
      name: 'mysql-python-driver',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)(?:requirements\\.txt|pyproject\\.toml|Pipfile)$',
      dependencyPattern: '^(?:mysqlclient|pymysql)$',
    },
  },
  {
    technologySlug: 'mysql',
    rule: {
      name: 'mysql-connection-url',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)\\.env(?:\\.[A-Za-z0-9._-]+)?$',
      keyPattern: '^DATABASE_URL$',
      valuePattern: '^mysql://',
      weight: 45,
    },
  },
  {
    technologySlug: 'mysql',
    rule: {
      name: 'mysql-compose-image',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)(?:docker-)?compose\\.ya?ml$',
      valuePattern: '\\bmysql\\b',
      weight: 45,
    },
  },

  {
    technologySlug: 'mongodb',
    rule: {
      name: 'mongodb-node-driver',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)package\\.json$',
      dependencyPattern: '^(?:mongoose|mongodb)$',
    },
  },
  {
    technologySlug: 'mongodb',
    rule: {
      name: 'mongodb-python-driver',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)(?:requirements\\.txt|pyproject\\.toml|Pipfile)$',
      dependency: 'pymongo',
    },
  },
  {
    technologySlug: 'mongodb',
    rule: {
      name: 'mongodb-connection-url',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)\\.env(?:\\.[A-Za-z0-9._-]+)?$',
      keyPattern: '(?:MONGO|MONGODB)_?(?:URI|URL)$',
      valuePattern: '^mongodb(?:\\+srv)?://',
      weight: 45,
    },
  },
  {
    technologySlug: 'mongodb',
    rule: {
      name: 'mongodb-compose-image',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)(?:docker-)?compose\\.ya?ml$',
      valuePattern: '\\bmongo(?:db)?\\b',
      weight: 45,
    },
  },

  {
    technologySlug: 'redis',
    rule: {
      name: 'redis-manifest',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)(?:package\\.json|requirements\\.txt|pyproject\\.toml|Pipfile)$',
      dependencyPattern: '^(?:redis|ioredis|aioredis)$',
    },
  },
  {
    technologySlug: 'redis',
    rule: {
      name: 'redis-connection-url',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)\\.env(?:\\.[A-Za-z0-9._-]+)?$',
      keyPattern: '^REDIS_(?:URL|URI)$',
      valuePattern: '^rediss?://',
      weight: 45,
    },
  },
  {
    technologySlug: 'redis',
    rule: {
      name: 'redis-compose-image',
      type: 'FRAMEWORK_CONFIG',
      source: 'GITHUB',
      file: '(^|/)(?:docker-)?compose\\.ya?ml$',
      valuePattern: '\\bredis\\b',
      weight: 45,
    },
  },

  {
    technologySlug: 'firebase',
    rule: {
      name: 'firebase-sdk-script',
      type: 'SCRIPT_SOURCE',
      source: 'WEBSITE',
      pattern: 'gstatic\\.com/firebasejs/(\\d+\\.\\d+\\.\\d+)/',
      version: { from: 'match', group: 1 },
      weight: 30,
    },
  },
  {
    technologySlug: 'firebase',
    rule: {
      name: 'firebase-initialize-call',
      type: 'HTML_PATTERN',
      source: 'WEBSITE',
      pattern: 'firebase\\.initializeApp\\(',
    },
  },
  {
    technologySlug: 'firebase',
    rule: {
      name: 'firebase-manifest',
      type: 'DEPENDENCY_MANIFEST',
      source: 'GITHUB',
      file: '(^|/)package\\.json$',
      dependency: 'firebase',
      version: { from: 'dependency' },
    },
  },
  {
    technologySlug: 'firebase',
    rule: {
      name: 'firebase-source-import',
      type: 'SOURCE_IMPORT',
      source: 'GITHUB',
      specifier: '^firebase/(?:app|firestore|auth|analytics|database|storage|performance)$',
    },
  },
]
