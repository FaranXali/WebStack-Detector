import type { ReactNode } from 'react'

interface PageHeaderProps {
  eyebrow: string
  title: string
  description: string
  actions?: ReactNode
}

export function PageHeader({ eyebrow, title, description, actions }: PageHeaderProps) {
  return (
    <header className="border-line flex flex-wrap items-start justify-between gap-x-8 gap-y-5 border-b pb-6">
      <div className="min-w-0">
        <p className="text-2xs text-ink-faint font-mono tracking-[0.14em] uppercase">{eyebrow}</p>
        <h1 className="text-ink mt-2 text-[22px] font-medium tracking-[-0.02em]">{title}</h1>
        <p className="text-ink-muted mt-2 max-w-[64ch] text-[13px] leading-relaxed">
          {description}
        </p>
      </div>
      {actions ? <div className="flex items-center gap-3">{actions}</div> : null}
    </header>
  )
}
