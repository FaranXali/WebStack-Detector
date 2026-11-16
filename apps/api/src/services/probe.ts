import type { DependencySnapshot } from '@stackscan/shared'
import type { FastifyInstance } from 'fastify'

/**
 * Probe both dependencies concurrently. Neither probe throws: each resolves to
 * an explicit up/down result with the real error, so a failure is reported
 * rather than turning into a 500.
 */
export async function probeDependencies(app: FastifyInstance): Promise<DependencySnapshot> {
  const [database, redis] = await Promise.all([app.database.probe(), app.redis.probe()])
  return { database, redis }
}
