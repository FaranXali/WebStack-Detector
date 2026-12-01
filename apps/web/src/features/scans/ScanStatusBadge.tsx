import type { ScanStatus } from '@stackscan/shared'
import { StatusDot } from '../../components/ui/StatusDot'
import { cn } from '../../lib/cn'
import { SCAN_STATUS_META } from './labels'

/**
 * Colour is never the only signal: the dot is always paired with the status
 * word, so the state survives greyscale and colour-blindness.
 */
export function ScanStatusBadge({ status, className }: { status: ScanStatus; className?: string }) {
  const meta = SCAN_STATUS_META[status]

  return (
    <span
      className={cn(
        'text-2xs inline-flex shrink-0 items-center gap-1.5 font-mono tracking-[0.08em] uppercase',
        meta.tone,
        className,
      )}
    >
      <StatusDot state={meta.state} />
      {meta.label}
    </span>
  )
}
