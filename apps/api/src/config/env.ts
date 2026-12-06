import { z } from 'zod'

const ENVIRONMENTS = ['development', 'test', 'production'] as const
const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace'] as const

const POSTGRES_PROTOCOLS = new Set(['postgres:', 'postgresql:'])
const REDIS_PROTOCOLS = new Set(['redis:', 'rediss:'])

export type Environment = (typeof ENVIRONMENTS)[number]
export type LogLevel = (typeof LOG_LEVELS)[number]

/** Fully resolved, validated runtime configuration. */
export interface AppConfig {
  nodeEnv: Environment
  isProduction: boolean
  host: string
  port: number
  databaseUrl: string
  redisUrl: string
  corsOrigins: string[]
  logLevel: LogLevel
  /** Optional GitHub token for a higher API rate limit; null when unset. */
  githubToken: string | null
  /**
   * How many scans one worker processes at once. Kept low by default because
   * anonymous GitHub access allows only 60 requests per hour.
   */
  workerConcurrency: number
  /** Origin of the web app, used for OAuth redirects and PDF links in emails. */
  webAppUrl: string
  /** Google OAuth credentials; null when sign-in is not configured. */
  googleOAuth: {
    clientId: string
    clientSecret: string
    redirectUri: string
  } | null
  /** Lifetime of a server-side session, in days. */
  sessionTtlDays: number
  rateLimit: {
    windowMs: number
    max: number
  }
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function withoutTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '')
}

function hasProtocol(value: string, allowed: ReadonlySet<string>): boolean {
  try {
    return allowed.has(new URL(value).protocol)
  } catch {
    return false
  }
}

const envSchema = z
  .object({
    NODE_ENV: z.enum(ENVIRONMENTS).default('development'),
    API_HOST: z.string().min(1).default('0.0.0.0'),
    API_PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    DATABASE_URL: z
      .string()
      .min(1)
      .refine(
        (value) => hasProtocol(value, POSTGRES_PROTOCOLS),
        'must be a postgresql:// connection string',
      ),
    REDIS_URL: z
      .string()
      .min(1)
      .refine(
        (value) => hasProtocol(value, REDIS_PROTOCOLS),
        'must be a redis:// or rediss:// URL',
      ),
    CORS_ORIGINS: z.string().default('http://localhost:5173'),
    LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
    // Optional, and never echoed: absence simply means the anonymous 60/hour
    // GitHub limit applies. An empty value is treated as unset.
    GITHUB_TOKEN: z
      .string()
      .optional()
      .transform((value) => {
        const trimmed = value?.trim() ?? ''
        return trimmed.length > 0 ? trimmed : null
      }),
    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),
    // Bounded so a typo cannot start dozens of concurrent GitHub scans and
    // exhaust the anonymous quota in one burst.
    WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(1),
    // Origin of the web app. The OAuth callback redirects here after sign-in.
    WEB_APP_URL: z.string().trim().default('http://localhost:5173'),
    // Optional Google OAuth. Either all three are present, or sign-in is off.
    GOOGLE_CLIENT_ID: z.string().trim().optional(),
    GOOGLE_CLIENT_SECRET: z.string().trim().optional(),
    GOOGLE_REDIRECT_URI: z.string().trim().optional(),
    SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  })
  .superRefine((env, ctx) => {
    if (!isHttpUrl(env.WEB_APP_URL)) {
      ctx.addIssue({
        code: 'custom',
        path: ['WEB_APP_URL'],
        message: 'must be an http:// or https:// URL',
      })
    }

    const oauthValues = [env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, env.GOOGLE_REDIRECT_URI]
    const provided = oauthValues.filter((value) => (value?.length ?? 0) > 0)

    if (provided.length > 0 && provided.length < oauthValues.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['GOOGLE_CLIENT_ID'],
        message:
          'GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI must be set together',
      })
    }

    if (env.GOOGLE_REDIRECT_URI !== undefined && env.GOOGLE_REDIRECT_URI.length > 0) {
      if (!isHttpUrl(env.GOOGLE_REDIRECT_URI)) {
        ctx.addIssue({
          code: 'custom',
          path: ['GOOGLE_REDIRECT_URI'],
          message: 'must be an http:// or https:// URL',
        })
      } else if (env.NODE_ENV === 'production' && !env.GOOGLE_REDIRECT_URI.startsWith('https://')) {
        ctx.addIssue({
          code: 'custom',
          path: ['GOOGLE_REDIRECT_URI'],
          message: 'must use https in production',
        })
      }
    }
  })

export class ConfigError extends Error {
  readonly issues: string[]

  constructor(issues: string[]) {
    super(`Invalid environment configuration:\n${issues.map((issue) => `  - ${issue}`).join('\n')}`)
    this.name = 'ConfigError'
    this.issues = issues
  }
}

/**
 * Validate the environment once, at boot.
 *
 * A misconfigured process should refuse to start with a readable explanation,
 * rather than fail later with `undefined` reaching a driver.
 */
export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(source)

  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => {
      const path = issue.path.join('.') || 'environment'
      return `${path}: ${issue.message}`
    })
    throw new ConfigError(issues)
  }

  const env = parsed.data

  return {
    nodeEnv: env.NODE_ENV,
    isProduction: env.NODE_ENV === 'production',
    host: env.API_HOST,
    port: env.API_PORT,
    databaseUrl: env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
    corsOrigins: env.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
    logLevel: env.LOG_LEVEL,
    githubToken: env.GITHUB_TOKEN,
    workerConcurrency: env.WORKER_CONCURRENCY,
    webAppUrl: withoutTrailingSlash(env.WEB_APP_URL),
    googleOAuth:
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REDIRECT_URI
        ? {
            clientId: env.GOOGLE_CLIENT_ID,
            clientSecret: env.GOOGLE_CLIENT_SECRET,
            redirectUri: env.GOOGLE_REDIRECT_URI,
          }
        : null,
    sessionTtlDays: env.SESSION_TTL_DAYS,
    rateLimit: {
      windowMs: env.RATE_LIMIT_WINDOW_MS,
      max: env.RATE_LIMIT_MAX,
    },
  }
}
