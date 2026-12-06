import type { AppConfig } from '../config/env'
import type { AuthService } from '../services/auth'
import type { DatabaseService } from '../services/database'
import type { DetectionService } from '../services/detection'
import type { ScanQueueService } from '../services/queue'
import type { RedisService } from '../services/redis'
import type { ScanService } from '../services/scans'

declare module 'fastify' {
  interface FastifyInstance {
    config: AppConfig
    startedAt: string
    database: DatabaseService
    redis: RedisService
    detection: DetectionService
    queue: ScanQueueService
    scans: ScanService
    auth: AuthService
  }
}
