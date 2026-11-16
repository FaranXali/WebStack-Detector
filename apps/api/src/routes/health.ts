import {
  SERVICE_NAME,
  SERVICE_VERSION,
  type LivenessResponse,
  type ReadinessResponse,
} from '@stackscan/shared'
import type { FastifyPluginCallback } from 'fastify'
import { probeDependencies } from '../services/probe'

export const healthRoutes: FastifyPluginCallback = (app) => {
  // Liveness: no I/O on purpose. A dependency being down must not cause an
  // orchestrator to restart a process that is serving requests correctly.
  app.get('/health', () => {
    const body: LivenessResponse = {
      status: 'ok',
      service: SERVICE_NAME,
      version: SERVICE_VERSION,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    }
    return body
  })

  // Readiness: real queries against the real dependencies, 503 when degraded.
  app.get('/health/ready', async (_request, reply) => {
    const dependencies = await probeDependencies(app)
    const healthy = dependencies.database.status === 'up' && dependencies.redis.status === 'up'

    const body: ReadinessResponse = {
      status: healthy ? 'ok' : 'degraded',
      checkedAt: new Date().toISOString(),
      dependencies,
    }

    return reply.status(healthy ? 200 : 503).send(body)
  })
}
