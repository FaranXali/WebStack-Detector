/** The documented retention window for scan history. */
export const RETENTION_DAYS = 30

const DAY_MS = 86_400_000

/** Scans created before this instant are deleted by the daily retention pass. */
export function retentionCutoff(now: Date): Date {
  return new Date(now.getTime() - RETENTION_DAYS * DAY_MS)
}
