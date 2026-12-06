import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '../src/app/App'

type Handler = (path: string, init: RequestInit | undefined) => Response | Promise<Response>

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as unknown as Response
}

function requestPath(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.toString()
  return input.url
}

function stubFetch(handler: Handler) {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
      Promise.resolve(handler(requestPath(input), init)),
    ),
  )
}

const user = { id: 'user-1', email: 'person@example.com', name: 'Person' }

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState({}, '', '/')
})

describe('Account screen', () => {
  it('offers Google sign-in to a guest when OAuth is configured', async () => {
    window.history.replaceState({}, '', '/account')
    stubFetch((path) => {
      if (path === '/api/v1/auth/me') {
        return jsonResponse({ user: null, configured: true })
      }
      return jsonResponse({ error: { code: 'not_found', message: 'missing' } }, 404)
    })

    render(<App />)

    expect(await screen.findByRole('heading', { level: 1, name: 'Guest session' })).toBeVisible()

    const signIn = screen.getByRole('link', { name: /continue with google/i })
    expect(signIn).toHaveAttribute('href', '/api/v1/auth/google')
    expect(screen.getByText(/opaque guest cookie/i)).toBeInTheDocument()
  })

  it('explains that guest history still works when OAuth is absent', async () => {
    window.history.replaceState({}, '', '/account')
    stubFetch((path) => {
      if (path === '/api/v1/auth/me') {
        return jsonResponse({ user: null, configured: false })
      }
      return jsonResponse({ error: { code: 'not_found', message: 'missing' } }, 404)
    })

    render(<App />)

    expect(
      await screen.findByText(/google sign-in is not configured on this server/i),
    ).toBeVisible()
    expect(screen.queryByRole('link', { name: /continue with google/i })).toBeNull()
  })

  it('shows the signed-in identity and signs out through the API', async () => {
    window.history.replaceState({}, '', '/account')
    let signedIn = true

    stubFetch((path, init) => {
      if (path === '/api/v1/auth/me') {
        return jsonResponse(
          signedIn ? { user, configured: true } : { user: null, configured: true },
        )
      }
      if (path === '/api/v1/auth/logout' && init?.method === 'POST') {
        signedIn = false
        return jsonResponse(null, 204)
      }
      return jsonResponse({ error: { code: 'not_found', message: 'missing' } }, 404)
    })

    render(<App />)

    expect(await screen.findByRole('heading', { level: 1, name: 'Person' })).toBeVisible()
    expect(screen.getAllByText('person@example.com').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('Google OAuth')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /sign out/i }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Guest session' })).toBeVisible()
    })
  })

  it('reports a cancelled Google attempt without claiming a failure', async () => {
    window.history.replaceState({}, '', '/account?auth=denied')
    stubFetch((path) => {
      if (path === '/api/v1/auth/me') {
        return jsonResponse({ user: null, configured: true })
      }
      return jsonResponse({ error: { code: 'not_found', message: 'missing' } }, 404)
    })

    render(<App />)

    expect(await screen.findByRole('alert')).toHaveTextContent(/sign-in was cancelled/i)
  })

  it('confirms a completed sign-in', async () => {
    window.history.replaceState({}, '', '/account?auth=ok')
    stubFetch((path) => {
      if (path === '/api/v1/auth/me') {
        return jsonResponse({ user, configured: true })
      }
      return jsonResponse({ error: { code: 'not_found', message: 'missing' } }, 404)
    })

    render(<App />)

    expect(await screen.findByRole('status')).toHaveTextContent(/moved into the account/i)
  })
})
