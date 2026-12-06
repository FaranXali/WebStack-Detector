import type { SessionResponse } from '@stackscan/shared'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { fetchSession, signOut as requestSignOut } from '../../lib/api-client'
import { AuthContext, type AuthContextValue } from './context'

/**
 * Session state for the whole client.
 *
 * The server is the source of truth: this provider only mirrors `/auth/me` and
 * reloads it after signing out. A failed lookup is treated as a guest session
 * so the rest of the app keeps working when the API is unavailable.
 */

const ANONYMOUS: SessionResponse = { user: null, configured: false }

function describeError(cause: unknown): string {
  if (cause instanceof Error) return cause.message
  return 'The session could not be read.'
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionResponse>(ANONYMOUS)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    const controller = new AbortController()

    void fetchSession(controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return
        setSession(next)
        setError(null)
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return
        // An unreachable API is worth reporting, but it must never block scanning.
        setSession(ANONYMOUS)
        setError(describeError(cause))
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })

    return () => {
      controller.abort()
    }
  }, [reloadToken])

  const refresh = useCallback((): void => {
    setIsLoading(true)
    setReloadToken((token) => token + 1)
  }, [])

  const signOut = useCallback(async (): Promise<void> => {
    await requestSignOut()
    setSession((current) => ({ ...current, user: null }))
    refresh()
  }, [refresh])

  const value = useMemo<AuthContextValue>(
    () => ({ session, isLoading, error, refresh, signOut }),
    [session, isLoading, error, refresh, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
