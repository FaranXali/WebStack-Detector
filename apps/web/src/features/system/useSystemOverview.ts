import type { SystemOverview } from '@stackscan/shared'
import { useCallback, useEffect, useState } from 'react'
import { fetchSystemOverview } from '../../lib/api-client'

export interface SystemOverviewState {
  data: SystemOverview | null
  error: string | null
  checkedAt: Date | null
  isLoading: boolean
  refresh: () => void
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message
  return 'Unexpected error while contacting the API'
}

/**
 * Fetches the system snapshot on mount and whenever `refresh` is called.
 *
 * The request is keyed by a reload token, so the effect owns its own abort
 * controller: refreshing tears down the previous request and a slow response can
 * never overwrite a newer one.
 */
export function useSystemOverview(): SystemOverviewState {
  const [data, setData] = useState<SystemOverview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [checkedAt, setCheckedAt] = useState<Date | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    const controller = new AbortController()

    void fetchSystemOverview(controller.signal)
      .then((overview) => {
        if (controller.signal.aborted) return
        setData(overview)
        setError(null)
        setCheckedAt(new Date())
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return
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

  return { data, error, checkedAt, isLoading, refresh }
}
