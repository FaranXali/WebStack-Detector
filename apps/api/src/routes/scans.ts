import { API_PREFIX, type CreateScanResponse, type ScanReport } from '@stackscan/shared'
import type { FastifyPluginCallback } from 'fastify'
import { z } from 'zod'
import { AppError } from '../lib/errors'
import {
  GUEST_COOKIE_MAX_AGE_SECONDS,
  GUEST_COOKIE_NAME,
  createGuestId,
  isValidGuestId,
} from '../lib/guest'
import { parseRepositoryUrl } from '../scanner/github/repository'
import { parseTargetUrl } from '../scanner/website/url-policy'

/**
 * Asynchronous scan endpoints.
 *
 * `POST` validates and enqueues; it never performs the scan. `GET` is the
 * polling endpoint. Ownership comes from the guest cookie, and a scan owned by
 * someone else is reported as missing.
 */

const createScanBodySchema = z.strictObject({
  type: z.enum(['WEBSITE', 'GITHUB']),
  target: z.string().trim().min(1, 'A target is required.').max(2_048),
})

const scanIdSchema = z.string().min(1).max(64)

/** Scanning is expensive and uses a shared GitHub quota. */
const CREATE_SCAN_RATE_LIMIT = { max: 10, timeWindow: 60_000 }

/** Polling is cheap, but a stuck client must not hammer the API. */
const READ_SCAN_RATE_LIMIT = { max: 120, timeWindow: 60_000 }

export const scanRoutes: FastifyPluginCallback = (app) => {
  app.post(
    '/scans',
    { config: { rateLimit: CREATE_SCAN_RATE_LIMIT } },
    async (request, reply): Promise<CreateScanResponse> => {
      const parsed = createScanBodySchema.safeParse(request.body)

      if (!parsed.success) {
        const detail = parsed.error.issues.map((issue) => issue.message).join(' ')

        throw new AppError(
          'invalid_request',
          detail.length > 0
            ? detail
            : 'Provide a JSON body with a "type" of WEBSITE or GITHUB and a "target" URL.',
          400,
        )
      }

      // Syntax only. The worker performs the authoritative SSRF check at
      // connection time, when the DNS answer is current.
      const canonicalTarget =
        parsed.data.type === 'GITHUB'
          ? parseRepositoryUrl(parsed.data.target).repositoryUrl
          : parseTargetUrl(parsed.data.target).url.toString()

      const existingGuestId = request.cookies[GUEST_COOKIE_NAME]
      const guestId = isValidGuestId(existingGuestId) ? existingGuestId : createGuestId()

      if (guestId !== existingGuestId) {
        reply.setCookie(GUEST_COOKIE_NAME, guestId, {
          httpOnly: true,
          sameSite: 'lax',
          secure: app.config.isProduction,
          path: '/',
          maxAge: GUEST_COOKIE_MAX_AGE_SECONDS,
        })
      }

      const scan = await app.scans.create({
        type: parsed.data.type,
        target: canonicalTarget,
        guestId,
      })

      const body: CreateScanResponse = {
        ...scan,
        statusUrl: `${API_PREFIX}/scans/${scan.id}`,
      }

      return reply
        .status(202)
        .header('Location', body.statusUrl)
        .header('Cache-Control', 'no-store')
        .send(body)
    },
  )

  app.get(
    '/scans/:id',
    { config: { rateLimit: READ_SCAN_RATE_LIMIT } },
    async (request, reply): Promise<ScanReport> => {
      const id = scanIdSchema.safeParse((request.params as { id?: unknown }).id)
      const guestId = request.cookies[GUEST_COOKIE_NAME]

      // A malformed id, a missing cookie and another guest's scan all look the
      // same from outside: there is nothing to enumerate.
      if (!id.success || !isValidGuestId(guestId)) {
        throw new AppError('not_found', 'Scan not found.', 404)
      }

      const report = await app.scans.get(id.data, guestId)
      if (report === null) {
        throw new AppError('not_found', 'Scan not found.', 404)
      }

      reply.header('Cache-Control', 'no-store')

      if (report.status === 'PENDING' || report.status === 'PROCESSING') {
        reply.header('Retry-After', '2')
      }

      return report
    },
  )
}
