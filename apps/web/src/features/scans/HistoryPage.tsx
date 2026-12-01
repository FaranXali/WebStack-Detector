import { Link } from 'react-router-dom'
import { PageHeader } from '../../components/layout/PageHeader'
import { Button } from '../../components/ui/Button'
import { Section } from '../../components/ui/Section'
import { useDocumentTitle } from '../../lib/use-document-title'
import { ScanListItem } from './ScanListItem'
import { useScanHistory } from './useScanHistory'

export function HistoryPage() {
  useDocumentTitle('History')
  const { scans, error, isLoading, isLoadingMore, hasMore, loadMore, reload } = useScanHistory(20)

  return (
    <div>
      <PageHeader
        eyebrow="Workspace"
        title="History"
        description="Scans created in this browser, newest first. Ownership is a guest cookie, so clearing cookies or switching browsers hides this list."
        actions={
          <>
            <Button onClick={reload} disabled={isLoading}>
              {isLoading ? 'Loading' : 'Refresh'}
            </Button>
            <Link
              to="/"
              className="border-line text-ink-muted hover:border-line-strong hover:bg-raised hover:text-ink text-2xs rounded-sm border px-2.5 py-1.5 font-mono tracking-[0.08em] uppercase transition-colors duration-150"
            >
              New scan
            </Link>
          </>
        }
      />

      {error ? (
        <div
          role="alert"
          className="border-down/35 bg-down/[0.05] mt-6 flex flex-wrap items-center justify-between gap-3 border px-4 py-3"
        >
          <p className="text-ink-muted text-[12px] leading-relaxed break-words">
            Could not load the history. {error}
          </p>
          <Button onClick={reload} disabled={isLoading}>
            Retry
          </Button>
        </div>
      ) : null}

      <Section
        title="Scans"
        meta={
          isLoading && scans.length === 0
            ? 'loading'
            : scans.length === 0
              ? undefined
              : `${scans.length} loaded`
        }
      >
        {isLoading && scans.length === 0 ? (
          <p className="text-2xs text-ink-faint py-4 font-mono">Loading scans…</p>
        ) : null}

        {!isLoading && !error && scans.length === 0 ? (
          <div className="py-4">
            <p className="text-ink-muted text-[12px] leading-relaxed">
              No scans in this browser yet. Start one from the scan form.
            </p>
            <Link
              to="/"
              className="text-2xs text-accent hover:text-ink mt-2 inline-block font-mono tracking-[0.08em] uppercase transition-colors duration-150"
            >
              Scan a target →
            </Link>
          </div>
        ) : null}

        {scans.length > 0 ? (
          <div className="divide-line divide-y">
            {scans.map((scan) => (
              <ScanListItem key={scan.id} scan={scan} />
            ))}
          </div>
        ) : null}

        {hasMore ? (
          <div className="border-line mt-1 border-t py-3">
            <Button onClick={loadMore} disabled={isLoadingMore}>
              {isLoadingMore ? 'Loading' : 'Load more'}
            </Button>
          </div>
        ) : null}
      </Section>

      <p className="text-ink-faint mt-4 text-[11px] leading-relaxed">
        Reports and their evidence are deleted 30 days after creation.
      </p>
    </div>
  )
}
