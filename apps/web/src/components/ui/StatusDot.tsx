import { cn } from '../../lib/cn'

export type StatusState = 'up' | 'down' | 'pending' | 'unknown'

const DOT_STYLES: Record<StatusState, string> = {
  up: 'bg-up ring-up/20',
  down: 'bg-down ring-down/20',
  pending: 'bg-ink-faint ring-ink-faint/20',
  // Hollow: the state is not known, which is different from "still checking".
  unknown: 'bg-transparent ring-ink-faint/50',
}

/**
 * Colour is never the only signal: every dot is paired with a text label by the
 * caller, so the state survives colour blindness and greyscale printing.
 */
export function StatusDot({ state }: { state: StatusState }) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-block size-[7px] shrink-0 rounded-full ring-2', DOT_STYLES[state])}
    />
  )
}
