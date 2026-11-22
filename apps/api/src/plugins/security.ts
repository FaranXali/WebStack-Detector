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
        // The plugin throws whatever this returns, so it must be an Error with a
        // status code. The error handler then adds the standard API envelope.
        errorResponseBuilder: (_request, context) => {
          const error = new Error(
            `Rate limit exceeded. Retry in ${Math.ceil(context.ttl / 1000)}s.`,
          )
          Object.assign(error, { statusCode: context.statusCode })
          return error
        },
      })
    },
    { name: 'stackscan-security' },
  )
}
