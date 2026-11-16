import type { ApiErrorBody } from '@stackscan/shared'
import fp from 'fastify-plugin'
import type { FastifyError, FastifyPluginCallback } from 'fastify'

const ERROR_CODES: Record<number, string> = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  413: 'payload_too_large',
  429: 'rate_limited',
  500: 'internal_error',
  503: 'service_unavailable',
}

const plugin: FastifyPluginCallback = (app, _options, done) => {
  app.setNotFoundHandler((request, reply) => {
    const body: ApiErrorBody = {
      error: {
        code: 'not_found',
        message: `Route ${request.method} ${request.url} not found`,
        requestId: request.id,
      },
    }
    return reply.status(404).send(body)
  })

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const statusCode = error.statusCode && error.statusCode >= 400 ? error.statusCode : 500

    if (statusCode >= 500) {
      request.log.error({ err: error }, 'request failed')
    } else {
      request.log.warn({ err: error, statusCode }, 'request rejected')
    }

    const message =
      statusCode >= 500 && app.config.isProduction ? 'Internal server error' : error.message

    const body: ApiErrorBody = {
      error: {
        code: ERROR_CODES[statusCode] ?? 'error',
        message,
        requestId: request.id,
      },
    }

    return reply.status(statusCode).send(body)
  })

  done()
}

/**
 * One error shape for the whole API, so the client never has to branch on
 * framework-specific payloads. Internal messages are withheld in production but
 * logged in full.
 */
export const errorHandlerPlugin = fp(plugin, { name: 'stackscan-error-handler' })
