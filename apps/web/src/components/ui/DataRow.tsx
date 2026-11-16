import type { ReactNode } from 'react'

interface DataRowProps {
  label: string
  children: ReactNode
}

/**
 * One label/value pair inside a definition list. On small screens the value
 * sits opposite the label; from `sm` up it aligns under a fixed label column so
 * values form a readable vertical edge.
 */
export function DataRow({ label, children }: DataRowProps) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 py-2.5 sm:grid-cols-[172px_minmax(0,1fr)]">
      <dt className="text-ink-muted text-[13px]">{label}</dt>
      <dd className="text-ink truncate text-right font-mono text-[12px] sm:text-left">
        {children}
      </dd>
    </div>
  )
}
