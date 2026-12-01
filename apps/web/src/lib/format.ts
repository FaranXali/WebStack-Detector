import type { ScanType } from '@stackscan/shared'

/** Seconds in a human-readable form for an uptime readout. */
export function formatUptime(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds))

  if (seconds < 60) return `${seconds}s`

  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`

  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ${String(minutes % 60).padStart(2, '0')}m`

  const days = Math.floor(hours / 24)
  return `${days}d ${String(hours % 24).padStart(2, '0')}h`
}

const timeFormatter = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' })
const dateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'medium',
})

const relativeFormatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })

export function formatTime(date: Date): string {
  return timeFormatter.format(date)
}

export function formatDateTime(isoTimestamp: string): string {
  const date = new Date(isoTimestamp)
  if (Number.isNaN(date.getTime())) return isoTimestamp
  return dateTimeFormatter.format(date)
}

/** Coarse "3 minutes ago" for lists, where an exact timestamp is noise. */
export function formatRelativeTime(isoTimestamp: string, now: Date = new Date()): string {
  const date = new Date(isoTimestamp)
  if (Number.isNaN(date.getTime())) return isoTimestamp

  const seconds = Math.round((date.getTime() - now.getTime()) / 1000)
  const magnitude = Math.abs(seconds)

  if (magnitude < 45) return 'just now'
  if (magnitude < 3600) return relativeFormatter.format(Math.round(seconds / 60), 'minute')
  if (magnitude < 86_400) return relativeFormatter.format(Math.round(seconds / 3600), 'hour')
  if (magnitude < 2_592_000) return relativeFormatter.format(Math.round(seconds / 86_400), 'day')

  return dateTimeFormatter.format(date)
}

/** A measured duration: milliseconds below one second, one decimal above. */
export function formatDuration(milliseconds: number): string {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return '—'
  if (milliseconds < 1000) return `${Math.round(milliseconds)} ms`
  return `${(milliseconds / 1000).toFixed(1)} s`
}

/** Seconds between two timestamps, for a live elapsed readout. */
export function elapsedSeconds(fromIso: string, now: Date): number {
  const from = new Date(fromIso).getTime()
  if (Number.isNaN(from)) return 0
  return Math.max(0, Math.floor((now.getTime() - from) / 1000))
}

/**
 * A short, human label for a target: the host for a website, owner/repo for a
 * repository. The full target is always shown separately, so this can be terse.
 */
export function formatTargetLabel(target: string, type: ScanType): string {
  try {
    const url = new URL(target)

    if (type === 'WEBSITE') {
      const path = url.pathname === '/' ? '' : url.pathname
      return `${url.host}${path}`
    }

    return url.pathname.replace(/^\/|\/$/g, '') || url.host
  } catch {
    return target
  }
}
