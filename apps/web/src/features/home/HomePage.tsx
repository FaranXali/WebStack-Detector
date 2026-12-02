import { Link, useSearchParams } from 'react-router-dom'
import { PageHeader } from '../../components/layout/PageHeader'
import { Button } from '../../components/ui/Button'
import { Section } from '../../components/ui/Section'
import { useDocumentTitle } from '../../lib/use-document-title'
import { ScanForm } from './ScanForm'
import { ScanListItem } from '../scans/ScanListItem'
import { useScanHistory } from '../scans/useScanHistory'

const SCOPE = [
  {
    label: 'Website',
    detail:
      'The page document, its response headers, referenced scripts and up to 10 stylesheets. One page per scan; nothing is crawled.',
  },
  {
    label: 'Repository',
    detail:
      'A public GitHub repository read through the REST API: up to 40 manifest, config and source files, 256 KB each. Nothing is cloned.',
  },
  {
    label: 'Evidence',
    detail:
      'Every detection lists the rule, the origin and the exact matched text. Confidence is a heuristic score, not a probability.',
  },
  {
    label: 'Retention',
    detail: 'Reports are deleted 30 days after creation. History belongs to this browser only.',
  },
] as const

export function HomePage() {
  useDocumentTitle('Scan')
  const { scans, error, isLoading, reload } = useScanHistory(5)
  const [searchParams] = useSearchParams()
  const initialTarget = searchParams.get('target') ?? ''
  const autoStart = searchParams.get('autostart') === '1'

  return (
    <div>
      <PageHeader
        eyebrow="StackScan"
        title="Identify the stack."
        description="Scan a web page or a public GitHub repository. Detection is fingerprint-based, and every result carries the evidence it was derived from."
        actions={
          <Link
            to="/history"
            className="text-2xs text-ink-muted hover:text-ink font-mono tracking-[0.08em] uppercase transition-colors duration-150"
          >
            History →
          </Link>
        }
      />

      <div className="mt-7">
        <ScanForm initialTarget={initialTarget} autoStart={autoStart} />
      </div>

      <Section
        title="Recent scans"
        meta={isLoading ? 'loading' : scans.length === 0 ? undefined : `${scans.length} shown`}
      >
        {error ? (
          <div className="py-4">
            <div
              role="alert"
              className="border-down/35 bg-down/[0.05] flex flex-wrap items-center justify-between gap-3 border px-3 py-2.5"
            >
              <p className="text-ink-muted text-[12px]">Could not load recent scans. {error}</p>
              <Button onClick={reload}>Retry</Button>
            </div>
          </div>
        ) : null}

        {!error && isLoading ? (
          <p className="text-2xs text-ink-faint py-4 font-mono">Loading recent scans…</p>
        ) : null}

        {!error && !isLoading && scans.length === 0 ? (
          <div className="py-4">
            <p className="text-ink-muted text-[12px]">
              No scans yet. A scan started above appears here, in this browser.
            </p>
          </div>
        ) : null}

        {scans.length > 0 ? (
          <div className="divide-line divide-y">
            {scans.map((scan) => (
              <ScanListItem key={scan.id} scan={scan} />
            ))}
          </div>
        ) : null}

        {scans.length > 0 ? (
          <div className="border-line mt-1 border-t py-2.5">
            <Link
              to="/history"
              className="text-2xs text-ink-muted hover:text-ink font-mono tracking-[0.08em] uppercase transition-colors duration-150"
            >
              View all scans →
            </Link>
          </div>
        ) : null}
      </Section>

      <Section title="Coverage">
        <dl className="divide-line divide-y">
          {SCOPE.map((item) => (
            <div
              key={item.label}
              className="grid gap-1 py-3 sm:grid-cols-[172px_minmax(0,1fr)] sm:gap-4"
            >
              <dt className="text-ink text-[13px]">{item.label}</dt>
              <dd className="text-ink-muted text-[12px] leading-relaxed">{item.detail}</dd>
            </div>
          ))}
        </dl>
      </Section>
    </div>
  )
}
