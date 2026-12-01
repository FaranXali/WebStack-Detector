import type { ScanReport, ScanStatus } from '@stackscan/shared'
import { useCallback, useEffect, useState } from 'react'
import { ApiRequestError, getScan } from '../../lib/api-client'

/** The report changes only when the worker finishes, so two seconds is prompt. */
const POLL_INTERVAL_MS = 2000

/** A transient read failure should not end observation of a running scan. */
const RETRY_INTERVAL_MS = 4000

export interface ScanReportState {
  report: ScanReport | null
  error: string | null
  /** True only while the first load for this id is pending. */
  isLoading: boolean
  refresh: () => void
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message
  return 'Unexpected error while loading the scan'
}

function isTerminal(status: ScanStatus): boolean {
  return status === 'COMPLETED' || status === 'FAILED'
}

/** A 404 will not become a 200 by waiting; a 5xx or a network drop might. */
function isRetryable(error: unknown): boolean {
  if (!(error instanceof ApiRequestError)) return true
  return error.status >= 500 || error.status === 429
}

/**
 * Loads a scan and keeps polling while it is queued or running. Polling uses a
 * chained timeout, not an interval, so a slow response can never stack requests.
 * There is no fake percentage: the status and elapsed time are the truth the
 * server can provide.
 */
export function useScanReport(id: string): ScanReportState {
  const [report, setReport] = useState<ScanReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const controller = new AbortController()

    async function load(): Promise<void> {
      try {
        const next = await getScan(id, controller.signal)
        if (cancelled) return

        setReport(next)
        setError(null)
        setIsLoading(false)

        if (!isTerminal(next.status)) {
          timer = setTimeout(() => void load(), POLL_INTERVAL_MS)
        }
      } catch (cause) {
        if (cancelled || controller.signal.aborted) return

        setError(describeError(cause))
        setIsLoading(false)

        if (isRetryable(cause)) {
          timer = setTimeout(() => void load(), RETRY_INTERVAL_MS)
        }
      }
    }

    void load()

    return () => {
      cancelled = true
      controller.abort()
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [id, reloadToken])

  const refresh = useCallback((): void => {
    setIsLoading(true)
    setReloadToken((token) => token + 1)
  }, [])

  return { report, error, isLoading, refresh }
}
