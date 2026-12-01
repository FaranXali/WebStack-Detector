import { useEffect } from 'react'

const BASE_TITLE = 'StackScan'

/**
 * Keeps the browser tab honest about the current screen. Every page sets its
 * own title; the base title is restored when the page unmounts.
 */
export function useDocumentTitle(title?: string): void {
  useEffect(() => {
    document.title = title === undefined ? BASE_TITLE : `${title} · ${BASE_TITLE}`

    return () => {
      document.title = BASE_TITLE
    }
  }, [title])
}
