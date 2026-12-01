import type { FastifyServerOptions } from 'fastify'
import pino, { type Logger, type LoggerOptions } from 'pino'
import type { AppConfig } from '../config/env'

/**
 * One logging configuration for every process.
 *
 * Fastify accepts pino options directly, while the worker needs a pino
 * instance. Sharing the options keeps API requests and background jobs in the
 * same format, which matters when correlating a job with the request that
 * created it.
 */
function options(config: AppConfig): LoggerOptions {
  if (config.isProduction) {
    // Structured JSON for log collectors; no pretty-printing in production.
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

export function loggerOptions(config: AppConfig): FastifyServerOptions['logger'] {
  // Tests get no logger: output noise and a pino-pretty worker are both
  // unwanted, and failures are asserted rather than read from logs.
  if (config.nodeEnv === 'test') return false
  return options(config)
}

export function createLogger(config: AppConfig): Logger {
  return pino(options(config))
}
