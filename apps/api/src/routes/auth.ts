import { API_PREFIX, type SessionResponse } from '@stackscan/shared'
import type { FastifyPluginCallback } from 'fastify'
import { z } from 'zod'
import {
  OAUTH_STATE_COOKIE_NAME,
  OAUTH_STATE_MAX_AGE_SECONDS,
  SESSION_COOKIE_NAME,
  createOpaqueToken,
  safeEqual,
} from '../lib/auth'
import { AppError } from '../lib/errors'
import { GUEST_COOKIE_NAME, isValidGuestId } from '../lib/guest'
import type { AppConfig } from '../config/env'

/**
 * Google sign-in.
 *
 * The browser leaves the app for Google and comes back to the API callback, so
 * every outcome ends in a redirect to the web app rather than raw JSON. The
 * exception is a bad state value, which is rejected before any token exchange.
 */

const callbackQuerySchema = z.object({
  code: z.string().min(1).max(4_096).optional(),
  state: z.string().min(1).max(512).optional(),
  error: z.string().max(128).optional(),
})

const AUTH_RATE_LIMIT = { max: 10, timeWindow: 60_000 }
const CALLBACK_RATE_LIMIT = { max: 20, timeWindow: 60_000 }
const SESSION_READ_RATE_LIMIT = { max: 120, timeWindow: 60_000 }
const LOGOUT_RATE_LIMIT = { max: 30, timeWindow: 60_000 }

const STATE_COOKIE_PATH = `${API_PREFIX}/auth`

function sessionCookieOptions(config: AppConfig) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: config.isProduction,
    path: '/',
    maxAge: config.sessionTtlDays * 24 * 60 * 60,
  }
}

export const authRoutes: FastifyPluginCallback = (app) => {
  app.get('/auth/google', { config: { rateLimit: AUTH_RATE_LIMIT } }, async (_request, reply) => {
    if (!app.auth.configured) {
      throw new AppError('auth_unavailable', 'Google sign-in is not configured.', 503)
    }

    const state = createOpaqueToken()
    const url = app.auth.authorizationUrl(state)

    if (url === null) {
      throw new AppError('auth_unavailable', 'Google sign-in is not configured.', 503)
    }

    reply.setCookie(OAUTH_STATE_COOKIE_NAME, state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: app.config.isProduction,
      path: STATE_COOKIE_PATH,
      maxAge: OAUTH_STATE_MAX_AGE_SECONDS,
    })

    return reply.redirect(url)
  })

  app.get<{ Querystring: Record<string, unknown> }>(
    '/auth/google/callback',
    { config: { rateLimit: CALLBACK_RATE_LIMIT } },
    async (request, reply) => {
      const storedState = request.cookies[OAUTH_STATE_COOKIE_NAME]
      reply.clearCookie(OAUTH_STATE_COOKIE_NAME, { path: STATE_COOKIE_PATH })

      const query = callbackQuerySchema.safeParse(request.query)
      const stateMatches =
        query.success && storedState !== undefined && query.data.state !== undefined
          ? safeEqual(storedState, query.data.state)
          : false

      // Without this check a third party could feed the API a code for an
      // attacker's account. It is a 400, not a redirect: it is a bad request.
      if (!stateMatches) {
        throw new AppError(
          'invalid_oauth_state',
          'The sign-in attempt could not be verified. Start again from the account page.',
          400,
        )
      }

      const accountUrl = `${app.config.webAppUrl}/account`

      if (query.success && query.data.error !== undefined) {
        return reply.redirect(`${accountUrl}?auth=denied`)
      }

      if (!query.success || query.data.code === undefined) {
        return reply.redirect(`${accountUrl}?auth=error`)
      }

      const guestCookie = request.cookies[GUEST_COOKIE_NAME]
      const guestId = isValidGuestId(guestCookie) ? guestCookie : null

      try {
        const session = await app.auth.signIn(query.data.code, guestId)

        reply.setCookie(SESSION_COOKIE_NAME, session.token, sessionCookieOptions(app.config))

        return reply.redirect(`${accountUrl}?auth=ok`)
      } catch (error) {
        // The reason is useful in the server log, not in a URL the user can
        // share. The client shows a neutral retry message.
        request.log.warn({ err: error }, 'Google sign-in failed')
        return reply.redirect(`${accountUrl}?auth=error`)
      }
    },
  )

  app.get(
    '/auth/me',
    { config: { rateLimit: SESSION_READ_RATE_LIMIT } },
    async (request, reply): Promise<SessionResponse> => {
      reply.header('Cache-Control', 'no-store')

      const token = request.cookies[SESSION_COOKIE_NAME]
      const user = token === undefined ? null : await app.auth.resolveUser(token)

      if (token !== undefined && user === null) {
        reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' })
      }

      return { user, configured: app.auth.configured }
    },
  )

  app.post('/auth/logout', { config: { rateLimit: LOGOUT_RATE_LIMIT } }, async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE_NAME]

    if (token !== undefined) {
      await app.auth.signOut(token)
    }

    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' })
    return reply.status(204).send()
  })
}
