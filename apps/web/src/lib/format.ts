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

export function formatTime(date: Date): string {
  return timeFormatter.format(date)
}

export function formatDateTime(isoTimestamp: string): string {
  const date = new Date(isoTimestamp)
  if (Number.isNaN(date.getTime())) return isoTimestamp
  return dateTimeFormatter.format(date)
}

export function formatLatency(milliseconds: number): string {
  return `${milliseconds} ms`
}
