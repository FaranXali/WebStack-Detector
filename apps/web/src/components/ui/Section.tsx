import { useId, type ReactNode } from 'react'

interface SectionProps {
  title: string
  /** Optional factual annotation, e.g. "2 / 2 up". */
  meta?: string
  children: ReactNode
}

/**
 * A labelled band separated by a hairline. Sections replace cards: the data is
 * the interface, so it does not need to sit inside a rounded rectangle.
 */
export function Section({ title, meta, children }: SectionProps) {
  const headingId = useId()

  return (
    <section aria-labelledby={headingId} className="mt-9">
      <div className="flex items-baseline justify-between gap-4">
        <h2
          id={headingId}
          className="text-2xs text-ink-muted font-medium tracking-[0.14em] uppercase"
        >
          {title}
        </h2>
        {meta ? <p className="text-2xs text-ink-faint font-mono tabular-nums">{meta}</p> : null}
      </div>
      <div className="border-line mt-3 border-t">{children}</div>
    </section>
  )
}
