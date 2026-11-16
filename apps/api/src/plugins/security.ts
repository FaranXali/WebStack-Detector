import cors from '@fastify/cors'
import helmet from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import fp from 'fastify-plugin'
import type { FastifyPluginAsync } from 'fastify'
import type { AppConfig } from '../config/env'

/**
 * Baseline HTTP hardening, applied to every route.
 *
 * The CORS allowlist is explicit: the web client in development, and later the
 * Chrome extension origin. Nothing is reflected from the request.
 */
export function createSecurityPlugin(config: AppConfig): FastifyPluginAsync {
  return fp(
    async (app) => {
      await app.register(helmet)

      await app.register(cors, {
        origin: config.corsOrigins,
        credentials: true,
        methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
        maxAge: 86_400,
      })

      await app.register(rateLimit, {
        max: config.rateLimit.max,
        timeWindow: config.rateLimit.windowMs,
        // Keep the same error envelope as the rest of the API.
        errorResponseBuilder: (request, context) => ({
          error: {
            code: 'rate_limited',
            message: `Rate limit exceeded. Retry in ${Math.ceil(context.ttl / 1000)}s.`,
            requestId: request.id,
          },
        }),
      })
    },
    { name: 'stackscan-security' },
  )
}
