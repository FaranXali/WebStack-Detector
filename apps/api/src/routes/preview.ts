import type { GitHubScanResult, WebsiteScanResult } from '@stackscan/shared'
import type { FastifyPluginCallback } from 'fastify'
import { z } from 'zod'
import { AppError } from '../lib/errors'

/**
 * Synchronous previews for both analyzers.
 *
 * Nothing is persisted and no job is created: Phase 6 moves the same scanners
 * behind the queue. Until authentication exists the only abuse controls are the
 * global rate limit and the stricter per-route limit below.
 */
const previewBodySchema = z
  .object({
    url: z.string().trim().min(1, 'A URL is required.').max(2_048),
  })
  .strict()

/** A scan may fetch up to 10 stylesheets, so requests are more expensive. */
const PREVIEW_RATE_LIMIT = { max: 10, timeWindow: 60_000 }

export const previewRoutes: FastifyPluginCallback = (app) => {
  app.post(
    '/preview/website',
    { config: { rateLimit: PREVIEW_RATE_LIMIT } },
    async (request): Promise<WebsiteScanResult> => {
      const parsed = previewBodySchema.safeParse(request.body)

      if (!parsed.success) {
        const detail = parsed.error.issues.map((issue) => issue.message).join(' ')

        throw new AppError(
          'invalid_request',
          detail.length > 0 ? detail : 'Provide a JSON body with a single "url" string.',
          400,
        )
      }

      return app.detection.scanWebsite(parsed.data.url)
    },
  )

  app.post(
    '/preview/github',
    { config: { rateLimit: PREVIEW_RATE_LIMIT } },
    async (request): Promise<GitHubScanResult> => {
      const parsed = previewBodySchema.safeParse(request.body)

      if (!parsed.success) {
        const detail = parsed.error.issues.map((issue) => issue.message).join(' ')

        throw new AppError(
          'invalid_request',
          detail.length > 0 ? detail : 'Provide a JSON body with a single "url" string.',
          400,
        )
      }

      return app.detection.scanGitHub(parsed.data.url)
    },
  )
}
