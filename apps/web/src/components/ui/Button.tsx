import type { ButtonHTMLAttributes } from 'react'
import { cn } from '../../lib/cn'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement>

/**
 * The only button in Phase 1. Quiet by default, so it never competes with the
 * data on the page; the border and text carry the affordance.
 */
export function Button({ className, type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'border-line inline-flex items-center gap-2 rounded-sm border px-2.5 py-1.5',
        'text-2xs text-ink-muted font-mono tracking-[0.08em] uppercase',
        'hover:border-line-strong hover:bg-raised hover:text-ink transition-colors duration-150',
        'disabled:hover:border-line disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:bg-transparent',
        className,
      )}
      {...props}
    />
  )
}
