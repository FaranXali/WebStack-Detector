import { describe, expect, it } from 'vitest'
import { ConfigError, loadConfig } from '../src/config/env'

const validEnv = {
  NODE_ENV: 'test',
  API_HOST: '127.0.0.1',
  API_PORT: '4000',
  DATABASE_URL: 'postgresql://stackscan:stackscan@localhost:5432/stackscan',
  REDIS_URL: 'redis://localhost:6379',
  CORS_ORIGINS: 'http://localhost:5173, http://localhost:4173',
  LOG_LEVEL: 'debug',
  RATE_LIMIT_WINDOW_MS: '30000',
  RATE_LIMIT_MAX: '50',
} satisfies NodeJS.ProcessEnv

describe('loadConfig', () => {
  it('parses and coerces a complete environment', () => {
    const config = loadConfig(validEnv)

    expect(config.nodeEnv).toBe('test')
    expect(config.isProduction).toBe(false)
    expect(config.port).toBe(4000)
    expect(config.rateLimit).toEqual({ windowMs: 30_000, max: 50 })
    expect(config.corsOrigins).toEqual(['http://localhost:5173', 'http://localhost:4173'])
  })

  it('applies documented defaults for optional values', () => {
    const config = loadConfig({
      DATABASE_URL: validEnv.DATABASE_URL,
      REDIS_URL: validEnv.REDIS_URL,
    })

    expect(config.nodeEnv).toBe('development')
    expect(config.host).toBe('0.0.0.0')
    expect(config.port).toBe(3000)
    expect(config.logLevel).toBe('info')
    expect(config.corsOrigins).toEqual(['http://localhost:5173'])
    expect(config.githubToken).toBeNull()
  })

  it('reads an optional GitHub token and treats an empty value as unset', () => {
    expect(loadConfig({ ...validEnv, GITHUB_TOKEN: '  ghp_example  ' }).githubToken).toBe(
      'ghp_example',
    )
    expect(loadConfig({ ...validEnv, GITHUB_TOKEN: '   ' }).githubToken).toBeNull()
    expect(loadConfig(validEnv).githubToken).toBeNull()
  })

  it('reports every missing required variable at once', () => {
    expect.assertions(3)

    try {
      loadConfig({ NODE_ENV: 'test' })
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError)
      const configError = error as ConfigError
      expect(configError.issues.some((issue) => issue.startsWith('DATABASE_URL:'))).toBe(true)
      expect(configError.issues.some((issue) => issue.startsWith('REDIS_URL:'))).toBe(true)
    }
  })

  it('rejects a database URL that is not PostgreSQL', () => {
    expect(() =>
      loadConfig({ ...validEnv, DATABASE_URL: 'mysql://localhost:3306/stackscan' }),
    ).toThrow(/DATABASE_URL: must be a postgresql:\/\/ connection string/)
  })

  it('rejects a port outside the valid range', () => {
    expect(() => loadConfig({ ...validEnv, API_PORT: '70000' })).toThrow(/API_PORT:/)
  })

  it('rejects an unknown log level rather than silently defaulting', () => {
    expect(() => loadConfig({ ...validEnv, LOG_LEVEL: 'verbose' })).toThrow(/LOG_LEVEL:/)
  })

  it('defaults worker concurrency to one and bounds it', () => {
    expect(loadConfig(validEnv).workerConcurrency).toBe(1)
    expect(loadConfig({ ...validEnv, WORKER_CONCURRENCY: '4' }).workerConcurrency).toBe(4)
    expect(() => loadConfig({ ...validEnv, WORKER_CONCURRENCY: '0' })).toThrow(
      /WORKER_CONCURRENCY:/,
    )
    expect(() => loadConfig({ ...validEnv, WORKER_CONCURRENCY: '11' })).toThrow(
      /WORKER_CONCURRENCY:/,
    )
  })
})
