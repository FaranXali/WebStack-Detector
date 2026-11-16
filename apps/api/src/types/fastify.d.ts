import type { AppConfig } from '../config/env'
import type { DatabaseService } from '../services/database'
import type { RedisService } from '../services/redis'

declare module 'fastify' {
  interface FastifyInstance {
    config: AppConfig
    startedAt: string
    database: DatabaseService
    redis: RedisService
  }
}
