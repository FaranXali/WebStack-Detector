import { useEffect, useState, type ButtonHTMLAttributes } from 'react'
import { openTab, readActiveTabUrl } from './chrome'
import { WEB_APP_HOST } from './config'
import { StackMark } from './StackMark'
import { describePage, type PageTarget } from './target'
import { buildDashboardUrl, buildScanUrl } from './urls'

type PopupState =
  { kind: 'loading' } | { kind: 'ready'; target: PageTarget } | { kind: 'error'; message: string }

function describeError(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) return error.message
  return 'Unexpected error while reading the active tab.'
}

const BUTTON_BASE =
  'w-full rounded-sm border px-3 py-2 font-mono text-2xs tracking-[0.08em] uppercase transition-colors duration-150'

function ActionButton({
  tone,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone: 'accent' | 'quiet' }) {
  return (
    <button
      type="button"
      className={
        tone === 'accent'
          ? `${BUTTON_BASE} border-accent/40 bg-accent/10 text-ink hover:bg-accent/15`
          : `${BUTTON_BASE} border-line text-ink-muted hover:border-line-strong hover:bg-raised hover:text-ink`
      }
      {...props}
    />
  )
}

function ActionError({ message }: { message: string | null }) {
  if (message === null) return null

  return (
    <p
      role="alert"
      className="border-down/35 bg-down/[0.05] text-ink-muted mt-3 border px-2.5 py-2 text-[11px] leading-relaxed"
    >
      {message}
    </p>
  )
}

/**
 * The popup has one job: turn the active tab into a StackScan scan. It reads the
 * URL with `activeTab`, then opens the web app with that target. The web app owns
 * the POST because that is where the guest cookie lives; the extension never
 * holds an identity of its own.
 */
export function Popup() {
  const [state, setState] = useState<PopupState>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    void readActiveTabUrl()
      .then((url) => {
        if (!cancelled) setState({ kind: 'ready', target: describePage(url) })
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ kind: 'error', message: describeError(error) })
      })

    return () => {
      cancelled = true
    }
  }, [attempt])

  function retry(): void {
    setActionError(null)
    setState({ kind: 'loading' })
    setAttempt((value) => value + 1)
  }

  function open(url: string): void {
    setActionError(null)

    void openTab(url).catch((error: unknown) => {
      setActionError(describeError(error))
    })
  }

  const scannable =
    state.kind === 'ready' && state.target.kind === 'scannable' ? state.target : null
  const unsupported =
    state.kind === 'ready' && state.target.kind === 'unsupported' ? state.target : null

  return (
    <main className="bg-base text-ink min-h-[180px]">
      <header className="border-line flex items-center gap-2 border-b px-4 py-3">
        <StackMark className="text-accent size-4" />
        <span className="text-[13px] font-medium tracking-[-0.01em]">StackScan</span>
      </header>

      <div className="px-4 py-4">
        {state.kind === 'loading' ? (
          <div role="status" aria-busy="true">
            <p className="text-2xs text-ink-faint font-mono tracking-[0.14em] uppercase">
              Current page
            </p>
            <p className="text-ink-muted mt-2 text-[12px]">Reading the active tab…</p>
          </div>
        ) : null}

        {state.kind === 'error' ? (
          <div>
            <p className="text-2xs text-ink-faint font-mono tracking-[0.14em] uppercase">
              Current page
            </p>
            <h1 className="mt-2 text-[15px] font-medium tracking-[-0.01em]">
              The active tab could not be read.
            </h1>
            <p role="alert" className="text-ink-muted mt-2 text-[12px] leading-relaxed">
              {state.message}
            </p>
            <div className="mt-4 space-y-2">
              <ActionButton tone="quiet" onClick={retry}>
                Retry
              </ActionButton>
              <ActionButton tone="quiet" onClick={() => open(buildDashboardUrl())}>
                Open dashboard
              </ActionButton>
            </div>
            <ActionError message={actionError} />
          </div>
        ) : null}

        {unsupported ? (
          <div>
            <p className="text-2xs text-ink-faint font-mono tracking-[0.14em] uppercase">
              Current page
            </p>
            <h1 className="mt-2 text-[15px] font-medium tracking-[-0.01em]">
              This page can’t be scanned.
            </h1>
            <p className="text-ink-muted mt-2 text-[12px] leading-relaxed">{unsupported.reason}</p>
            <div className="mt-4">
              <ActionButton tone="quiet" onClick={() => open(buildDashboardUrl())}>
                Open dashboard
              </ActionButton>
            </div>
            <ActionError message={actionError} />
          </div>
        ) : null}

        {scannable ? (
          <div>
            <p className="text-2xs text-ink-faint font-mono tracking-[0.14em] uppercase">
              Current page · website
            </p>
            <h1 className="text-ink mt-2 font-mono text-[13px] break-all">{scannable.label}</h1>
            <p className="text-2xs text-ink-faint mt-1 font-mono break-all">{scannable.url}</p>

            <div className="mt-4 space-y-2">
              <ActionButton tone="accent" onClick={() => open(buildScanUrl(scannable.url))}>
                Scan this page
              </ActionButton>
              <ActionButton tone="quiet" onClick={() => open(buildDashboardUrl())}>
                Open dashboard
              </ActionButton>
            </div>

            <ActionError message={actionError} />

            <p className="text-2xs text-ink-faint mt-3 leading-relaxed">
              One page: its headers, HTML, scripts and stylesheets.
            </p>
          </div>
        ) : null}
      </div>

      <footer className="border-line text-2xs text-ink-faint border-t px-4 py-2.5 font-mono">
        Opens {WEB_APP_HOST}
      </footer>
    </main>
  )
}
