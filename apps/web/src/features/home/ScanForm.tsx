import type { ScanType } from '@stackscan/shared'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { cn } from '../../lib/cn'
import { createScan } from '../../lib/api-client'

const TYPE_OPTIONS: ReadonlyArray<{ value: ScanType; label: string }> = [
  { value: 'WEBSITE', label: 'Website' },
  { value: 'GITHUB', label: 'GitHub repository' },
]

const HELP: Record<ScanType, string> = {
  WEBSITE: 'One page: its HTML, headers, scripts and stylesheets.',
  GITHUB: 'A public repository analyzed from its tree and selected files. No clone.',
}

const PLACEHOLDER: Record<ScanType, string> = {
  WEBSITE: 'https://example.com',
  GITHUB: 'https://github.com/owner/repo',
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message
  return 'The scan could not be created'
}

interface ScanFormProps {
  /** A target handed off by the Chrome extension. */
  initialTarget?: string
  /** Submit the handed-off target once, for one-click scanning. */
  autoStart?: boolean
}

export function ScanForm({ initialTarget = '', autoStart = false }: ScanFormProps) {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [type, setType] = useState<ScanType>('WEBSITE')
  const [target, setTarget] = useState(initialTarget)
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const autoStarted = useRef(false)

  const submit = useCallback(
    (rawTarget: string): void => {
      const trimmed = rawTarget.trim()
      if (trimmed.length === 0) {
        setError(type === 'WEBSITE' ? 'Enter a website URL.' : 'Enter a repository URL.')
        return
      }

      setError(null)
      setIsSubmitting(true)

      void createScan({ type, target: trimmed })
        .then((scan) => {
          void navigate(`/scans/${scan.id}`)
        })
        .catch((cause: unknown) => {
          setError(describeError(cause))
          setIsSubmitting(false)
        })
    },
    [navigate, type],
  )

  useEffect(() => {
    if (!autoStart || autoStarted.current) return

    const trimmed = initialTarget.trim()
    if (trimmed.length === 0) return

    // Start after the commit. A timeout (not a microtask) is cancellable, so
    // StrictMode's setup → cleanup → setup cycle schedules exactly one scan.
    const timer = window.setTimeout(() => {
      if (autoStarted.current) return
      autoStarted.current = true

      // Remove the one-shot marker before navigating. A later browser Back then
      // lands on a normal prefilled form instead of starting a second scan.
      if (searchParams.has('autostart')) {
        const next = new URLSearchParams(searchParams)
        next.delete('autostart')
        setSearchParams(next, { replace: true })
      }

      submit(trimmed)
    }, 0)

    return () => {
      window.clearTimeout(timer)
    }
  }, [autoStart, initialTarget, searchParams, setSearchParams, submit])

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    submit(target)
  }

  return (
    <form onSubmit={handleSubmit} className="border-line bg-raised/40 border px-4 py-5 sm:px-5">
      <fieldset disabled={isSubmitting}>
        <legend className="text-2xs text-ink-muted font-medium tracking-[0.14em] uppercase">
          Target type
        </legend>

        <div className="mt-2.5 flex flex-wrap gap-1">
          {TYPE_OPTIONS.map((option) => {
            const selected = type === option.value

            return (
              <label
                key={option.value}
                className={cn(
                  'cursor-pointer rounded-xs border px-2.5 py-1.5 font-mono text-[11px] tracking-[0.04em] transition-colors duration-150',
                  'has-[:focus-visible]:outline-accent has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2',
                  selected
                    ? 'border-line-strong bg-overlay text-ink'
                    : 'border-line text-ink-muted hover:border-line-strong hover:text-ink',
                )}
              >
                <input
                  type="radio"
                  name="scan-type"
                  value={option.value}
                  checked={selected}
                  onChange={() => {
                    setType(option.value)
                    setError(null)
                  }}
                  className="sr-only"
                />
                {option.label}
              </label>
            )
          })}
        </div>

        <div className="mt-5">
          <label htmlFor="scan-target" className="text-ink text-[13px]">
            {type === 'WEBSITE' ? 'Website URL' : 'Repository URL'}
          </label>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input
              id="scan-target"
              name="target"
              type="text"
              inputMode="url"
              autoComplete="url"
              spellCheck={false}
              value={target}
              onChange={(event) => setTarget(event.target.value)}
              placeholder={PLACEHOLDER[type]}
              aria-describedby="scan-target-help"
              className="border-line bg-sunken text-ink placeholder:text-ink-faint focus:border-line-strong min-w-0 flex-1 rounded-xs border px-3 py-2 font-mono text-[12px] outline-none"
            />
            <Button type="submit" tone="accent" disabled={isSubmitting} className="justify-center">
              {isSubmitting ? 'Creating' : 'Scan target'}
            </Button>
          </div>
          <p id="scan-target-help" className="text-2xs text-ink-faint mt-2 leading-relaxed">
            {HELP[type]}
          </p>
        </div>
      </fieldset>

      {error ? (
        <div
          role="alert"
          className="border-down/35 bg-down/[0.05] text-ink-muted mt-4 border px-3 py-2.5 text-[12px] leading-relaxed"
        >
          {error}
        </div>
      ) : null}
    </form>
  )
}
