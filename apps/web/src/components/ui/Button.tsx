import type { ButtonHTMLAttributes } from 'react'
import { cn } from '../../lib/cn'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** `accent` is reserved for the one primary action on a screen. */
  tone?: 'quiet' | 'accent'
}

/**
 * Quiet by default, so it never competes with the data on the page; the border
 * and text carry the affordance. A single accent tone exists for the action
 * that starts work.
 */
export function Button({ className, type = 'button', tone = 'quiet', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'border-line inline-flex items-center gap-2 rounded-sm border px-2.5 py-1.5',
        'text-2xs font-mono tracking-[0.08em] uppercase',
        'transition-colors duration-150',
        'disabled:hover:border-line disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:bg-transparent',
        tone === 'quiet' &&
          'text-ink-muted hover:border-line-strong hover:bg-raised hover:text-ink',
        tone === 'accent' && 'border-accent/40 bg-accent/10 text-ink hover:bg-accent/15',
        className,
      )}
      {...props}
    />
  )
}
