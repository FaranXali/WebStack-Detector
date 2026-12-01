import type { ScanSummary } from '@stackscan/shared'
import { useCallback, useEffect, useState } from 'react'
import { listScans } from '../../lib/api-client'

export interface ScanHistoryState {
  scans: ScanSummary[]
  error: string | null
  /** True for the first page only; `isLoadingMore` covers later pages. */
  isLoading: boolean
  isLoadingMore: boolean
  hasMore: boolean
  loadMore: () => void
  reload: () => void
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message
  return 'Unexpected error while loading scan history'
}

/**
 * Guest-scoped history, newest first. The first page loads on mount and on
 * `reload`; `loadMore` appends the next page using the API cursor.
 */
export function useScanHistory(pageSize = 20): ScanHistoryState {
  const [scans, setScans] = useState<ScanSummary[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    const controller = new AbortController()

    void listScans({ limit: pageSize }, controller.signal)
      .then((page) => {
        if (controller.signal.aborted) return
        setScans(page.scans)
        setCursor(page.nextCursor)
        setError(null)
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
  }, [pageSize, reloadToken])

  const loadMore = useCallback((): void => {
    if (cursor === null || isLoadingMore) return

    setIsLoadingMore(true)

    void listScans({ limit: pageSize, cursor })
      .then((page) => {
        setScans((previous) => [...previous, ...page.scans])
        setCursor(page.nextCursor)
        setError(null)
      })
      .catch((cause: unknown) => {
        setError(describeError(cause))
      })
      .finally(() => {
        setIsLoadingMore(false)
      })
  }, [cursor, isLoadingMore, pageSize])

  const reload = useCallback((): void => {
    setIsLoading(true)
    setReloadToken((token) => token + 1)
  }, [])

  return {
    scans,
    error,
    isLoading,
    isLoadingMore,
    hasMore: cursor !== null,
    loadMore,
    reload,
  }
}
