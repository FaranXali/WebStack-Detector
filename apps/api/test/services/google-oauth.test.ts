import { afterEach, describe, expect, it, vi } from 'vitest'
import { createGoogleOAuthClient } from '../../src/services/google-oauth'

const oauth = {
  clientId: 'client-id',
  clientSecret: 'client-secret',
  redirectUri: 'http://localhost:3000/api/v1/auth/google/callback',
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function requestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href
  return input.url
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Google OAuth client', () => {
  it('builds an authorization URL with state and the registered redirect', () => {
    const client = createGoogleOAuthClient(oauth)
    const url = new URL(client.authorizationUrl('state-123'))

    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(url.searchParams.get('client_id')).toBe('client-id')
    expect(url.searchParams.get('redirect_uri')).toBe(oauth.redirectUri)
    expect(url.searchParams.get('response_type')).toBe('code')
    expect(url.searchParams.get('scope')).toBe('openid email profile')
    expect(url.searchParams.get('state')).toBe('state-123')
    expect(url.searchParams.get('prompt')).toBe('select_account')
    // The secret must never appear in a URL the browser sees.
    expect(url.toString()).not.toContain('client-secret')
  })

  it('exchanges a code and reads the verified profile', async () => {
    const fetchMock = vi.fn<
      (input: Parameters<typeof fetch>[0], init?: RequestInit) => Promise<Response>
    >((input) => {
      const url = requestUrl(input)
      if (url.includes('oauth2.googleapis.com/token')) {
        return Promise.resolve(jsonResponse({ access_token: 'access-token', token_type: 'Bearer' }))
      }
      return Promise.resolve(
        jsonResponse({
          sub: 'google-1',
          email: 'Person@Example.com',
          email_verified: true,
          name: '  Person  ',
        }),
      )
    })
    const client = createGoogleOAuthClient(oauth, fetchMock)

    const identity = await client.exchangeCode('code-1')
    expect(identity).toEqual({
      googleId: 'google-1',
      email: 'person@example.com',
      name: 'Person',
    })

    const [tokenUrl, tokenInit] = fetchMock.mock.calls[0]!
    expect(requestUrl(tokenUrl)).toBe('https://oauth2.googleapis.com/token')
    expect(tokenInit?.method).toBe('POST')
    const body = tokenInit?.body as URLSearchParams
    expect(body.get('code')).toBe('code-1')
    expect(body.get('client_secret')).toBe('client-secret')
    expect(body.get('grant_type')).toBe('authorization_code')
    expect(body.get('redirect_uri')).toBe(oauth.redirectUri)

    const [, userInit] = fetchMock.mock.calls[1]!
    const headers = userInit?.headers as unknown as Record<string, string>
    expect(headers['authorization']).toBe('Bearer access-token')
  })

  it('rejects an unverified Google email', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: 'access-token' }))
      .mockResolvedValueOnce(
        jsonResponse({ sub: 'google-1', email: 'person@example.com', email_verified: false }),
      )
    const client = createGoogleOAuthClient(oauth, fetchMock)

    await expect(client.exchangeCode('code-1')).rejects.toMatchObject({
      code: 'email_not_verified',
      statusCode: 403,
    })
  })

  it.each([
    ['rejected token response', () => Promise.resolve(jsonResponse({}, 400))],
    ['malformed token body', () => Promise.resolve(jsonResponse({ token_type: 'Bearer' }))],
    ['network failure', () => Promise.reject(new Error('offline'))],
  ])('reports a failed exchange for a %s', async (_label, firstResponse) => {
    const client = createGoogleOAuthClient(oauth, vi.fn(firstResponse))

    await expect(client.exchangeCode('code-1')).rejects.toMatchObject({
      name: 'AppError',
      code: 'auth_exchange_failed',
      statusCode: 502,
    })
  })

  it('rejects a malformed userinfo payload', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: 'access-token' }))
      .mockResolvedValueOnce(jsonResponse({ sub: 'google-1', email: 'not-an-email' }))
    const client = createGoogleOAuthClient(oauth, fetchMock)

    await expect(client.exchangeCode('code-1')).rejects.toMatchObject({
      code: 'auth_exchange_failed',
    })
  })
})
