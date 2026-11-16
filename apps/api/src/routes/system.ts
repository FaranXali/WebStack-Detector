import { SERVICE_NAME, SERVICE_VERSION, type SystemOverview } from '@stackscan/shared'
import type { FastifyPluginCallback } from 'fastify'
import { probeDependencies } from '../services/probe'

/**
 * Runtime facts for the System screen. Everything here is measured or configured
 * — nothing is estimated, which is why the screen can show it honestly.
 */
export const systemRoutes: FastifyPluginCallback = (app) => {
  app.get('/system', async () => {
    const dependencies = await probeDependencies(app)

    const body: SystemOverview = {
      service: {
        name: SERVICE_NAME,
        version: SERVICE_VERSION,
        environment: app.config.nodeEnv,
        nodeVersion: process.version,
        startedAt: app.startedAt,
        uptimeSeconds: Math.round(process.uptime()),
      },
      dependencies,
    }

    return body
  })
}
