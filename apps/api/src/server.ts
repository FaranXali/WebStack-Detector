import { API_PREFIX } from '@stackscan/shared'
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify'
import type { AppConfig } from './config/env'
import { errorHandlerPlugin } from './plugins/error-handler'
import { createSecurityPlugin } from './plugins/security'
import { healthRoutes } from './routes/health'
import { previewRoutes } from './routes/preview'
import { systemRoutes } from './routes/system'
import { createDatabaseService, type DatabaseService } from './services/database'
import { createDetectionService, type DetectionService } from './services/detection'
import { createRedisService, type RedisService } from './services/redis'

export interface BuildServerOptions {
  config: AppConfig
  /**
   * Injected in tests so readiness behaviour can be verified without real
   * PostgreSQL and Redis running.
   */
  services?: {
    database?: DatabaseService
    redis?: RedisService
    detection?: DetectionService
  }
  startedAt?: Date
}

function loggerOptions(config: AppConfig): FastifyServerOptions['logger'] {
  // Tests get no logger: output noise and a pino-pretty worker are both
  // unwanted, and failures are asserted rather than read from logs.
  if (config.nodeEnv === 'test') return false

  if (config.isProduction) {
    return { level: config.logLevel }
  }

  return {
    level: config.logLevel,
    transport: {
      target: 'pino-pretty',
      options: { colorize: true, translateTime: 'HH:MM:ss.l', ignore: 'pid,hostname' },
    },
  }
}

/**
 * Composition root. Returns a server that has not started listening, which is
 * what makes route tests possible without binding a port.
 */
export async function buildServer({
  config,
  services,
  startedAt = new Date(),
}: BuildServerOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: loggerOptions(config),
    // Only trust proxy headers when deployed behind a proxy, otherwise clients
    // could spoof their address and defeat rate limiting.
    trustProxy: config.isProduction,
  })

  app.decorate('config', config)
  app.decorate('startedAt', startedAt.toISOString())
  app.decorate('database', services?.database ?? createDatabaseService(config.databaseUrl))
  app.decorate('redis', services?.redis ?? createRedisService(config.redisUrl))
  app.decorate(
    'detection',
    services?.detection ??
      // Lazy loader: the engine is built on the first scan, so a cold database
      // delays one request instead of preventing the API from starting.
      createDetectionService(() => app.database.loadFingerprintRules(), {
        githubScanner: { token: config.githubToken },
      }),
  )

  app.addHook('onClose', async () => {
    // Close both even if one fails, then let Fastify surface the outcome.
    await Promise.allSettled([app.database.close(), app.redis.close()])
  })

  await app.register(createSecurityPlugin(config))
  await app.register(errorHandlerPlugin)
  await app.register(healthRoutes)
  await app.register(systemRoutes, { prefix: API_PREFIX })
  await app.register(previewRoutes, { prefix: API_PREFIX })

  return app
}
