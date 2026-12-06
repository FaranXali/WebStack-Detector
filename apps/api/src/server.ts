import { API_PREFIX } from '@stackscan/shared'
import cookie from '@fastify/cookie'
import Fastify, { type FastifyInstance } from 'fastify'
import type { AppConfig } from './config/env'
import { loggerOptions } from './lib/logger'
import { errorHandlerPlugin } from './plugins/error-handler'
import { createSecurityPlugin } from './plugins/security'
import { authRoutes } from './routes/auth'
import { healthRoutes } from './routes/health'
import { previewRoutes } from './routes/preview'
import { scanRoutes } from './routes/scans'
import { systemRoutes } from './routes/system'
import { createAuthService, type AuthService } from './services/auth'
import { createDatabaseService, type DatabaseService } from './services/database'
import { createDetectionService, type DetectionService } from './services/detection'
import { createGoogleOAuthClient } from './services/google-oauth'
import { createScanQueue, type ScanQueueService } from './services/queue'
import { createRedisService, type RedisService } from './services/redis'
import { createScanService, type ScanService } from './services/scans'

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
    queue?: ScanQueueService
    scans?: ScanService
    auth?: AuthService
  }
  startedAt?: Date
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
  // Lazy: no Redis connection is opened until the first enqueue.
  app.decorate('queue', services?.queue ?? createScanQueue(config.redisUrl))
  app.decorate(
    'scans',
    services?.scans ??
      createScanService({
        database: app.database,
        queue: app.queue,
        cache: app.redis,
      }),
  )
  app.decorate(
    'auth',
    services?.auth ??
      createAuthService({
        config,
        google: config.googleOAuth === null ? null : createGoogleOAuthClient(config.googleOAuth),
        database: app.database,
      }),
  )

  app.addHook('onClose', async () => {
    // Close everything even if one fails, then let Fastify surface the outcome.
    await Promise.allSettled([app.database.close(), app.redis.close(), app.queue.close()])
  })

  await app.register(cookie)
  await app.register(createSecurityPlugin(config))
  await app.register(errorHandlerPlugin)
  await app.register(healthRoutes)
  await app.register(systemRoutes, { prefix: API_PREFIX })
  await app.register(authRoutes, { prefix: API_PREFIX })
  await app.register(previewRoutes, { prefix: API_PREFIX })
  await app.register(scanRoutes, { prefix: API_PREFIX })

  return app
}
