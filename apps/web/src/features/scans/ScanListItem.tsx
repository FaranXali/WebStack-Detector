import type { ScanSummary } from '@stackscan/shared'
import { Link } from 'react-router-dom'
import { formatRelativeTime, formatTargetLabel } from '../../lib/format'
import { SCAN_TYPE_LABEL } from './labels'
import { ScanStatusBadge } from './ScanStatusBadge'

function resultSummary(scan: ScanSummary): string {
  if (scan.status === 'FAILED') return scan.errorCode ?? 'failed'
  if (scan.status === 'COMPLETED') {
    return scan.detectionCount === 1 ? '1 technology' : `${scan.detectionCount} technologies`
  }
  return 'in progress'
}

/**
 * One history row. The whole row is the link, so the hit target is large on
 * touch screens; the trailing label makes the affordance explicit.
 */
export function ScanListItem({ scan }: { scan: ScanSummary }) {
  const label = formatTargetLabel(scan.target, scan.type)

  return (
    <Link
      to={`/scans/${scan.id}`}
      className="hover:bg-raised/60 group -mx-3 flex items-center gap-4 rounded-sm px-3 py-3.5 transition-colors duration-150"
    >
      <ScanStatusBadge status={scan.status} className="w-[92px]" />

      <div className="min-w-0 flex-1">
        <p className="text-ink truncate font-mono text-[12px]">{label}</p>
        <p className="text-2xs text-ink-faint mt-1 truncate font-mono">
          {SCAN_TYPE_LABEL[scan.type]} · {resultSummary(scan)} ·{' '}
          {formatRelativeTime(scan.createdAt)}
        </p>
      </div>

      <span className="text-2xs text-ink-faint group-hover:text-ink-muted hidden shrink-0 font-mono tracking-[0.08em] uppercase transition-colors duration-150 sm:inline">
        Open
      </span>
    </Link>
  )
}
