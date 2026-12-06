import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { PageHeader } from '../../components/layout/PageHeader'
import { Button } from '../../components/ui/Button'
import { DataRow } from '../../components/ui/DataRow'
import { Section } from '../../components/ui/Section'
import { reportPdfUrl } from '../../lib/api-client'
import { elapsedSeconds, formatDateTime, formatDuration, formatTargetLabel } from '../../lib/format'
import { useDocumentTitle } from '../../lib/use-document-title'
import { DetectionList } from './DetectionList'
import { ScanCoverage, ScanWarnings } from './ScanCoverage'
import { SCAN_STATUS_META, SCAN_TYPE_LABEL } from './labels'
import { ScanStatusBadge } from './ScanStatusBadge'
import { useScanReport } from './useScanReport'

function useNow(active: boolean): Date {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    if (!active) return

    const timer = setInterval(() => {
      setNow(new Date())
    }, 1000)

    return () => {
      clearInterval(timer)
    }
  }, [active])

  return now
}

function InProgressNotice({
  status,
  createdAt,
  now,
}: {
  status: 'PENDING' | 'PROCESSING'
  createdAt: string
  now: Date
}) {
  const elapsed = elapsedSeconds(createdAt, now)

  return (
    <div className="border-line bg-raised/40 border px-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <ScanStatusBadge status={status} />
          <p className="text-ink-muted text-[12px]">
            {status === 'PENDING'
              ? 'Waiting for a worker to claim this scan.'
              : 'The worker is inspecting the target.'}
          </p>
        </div>
        <p className="text-2xs text-ink-faint font-mono tabular-nums">elapsed {elapsed}s</p>
      </div>
      <p className="text-2xs text-ink-faint mt-2.5 font-mono leading-relaxed">
        Refreshing every 2 seconds. Closing this page does not stop the scan.
      </p>
    </div>
  )
}

function FailureNotice({ code, message }: { code: string; message: string }) {
  return (
    <div className="border-down/35 bg-down/[0.05] border px-4 py-3.5">
      <p className="text-2xs text-down font-mono tracking-[0.12em] uppercase">
        Scan failed · {code}
      </p>
      <p className="text-ink-muted mt-2 text-[12px] leading-relaxed break-words">
        {message.length > 0 ? message : 'The worker reported a failure without a message.'}
      </p>
      <p className="text-ink-faint mt-2 text-[11px] leading-relaxed">
        The failure is stored with the scan. Starting another scan is the way to retry.
      </p>
    </div>
  )
}

function CompletedNotice({
  detections,
  durationMs,
}: {
  detections: number
  durationMs: number | null
}) {
  return (
    <div className="border-line bg-raised/40 flex flex-wrap items-center justify-between gap-3 border px-4 py-3.5">
      <div className="flex items-center gap-3">
        <ScanStatusBadge status="COMPLETED" />
        <p className="text-ink-muted text-[12px]">
          {detections === 0
            ? 'No implemented rule matched the inspected evidence.'
            : detections === 1
              ? '1 technology identified.'
              : `${detections} technologies identified.`}
        </p>
      </div>
      {durationMs === null ? null : (
        <p className="text-2xs text-ink-faint font-mono tabular-nums">
          {formatDuration(durationMs)} in the scanner
        </p>
      )}
    </div>
  )
}

export function ScanReportPage() {
  const { id = '' } = useParams()
  const { report, error, isLoading, refresh } = useScanReport(id)
  const isActive = report?.status === 'PENDING' || report?.status === 'PROCESSING'
  const now = useNow(isActive)

  useDocumentTitle(report ? formatTargetLabel(report.target, report.type) : 'Scan')

  if (report === null) {
    return (
      <div>
        <PageHeader
          eyebrow="Scan"
          title={error ? 'Scan unavailable' : 'Loading scan'}
          description={
            error
              ? 'The scan could not be read. It may not exist, or it may belong to another browser.'
              : 'Reading the stored report.'
          }
        />

        {error ? (
          <div role="alert" className="border-down/35 bg-down/[0.05] mt-6 border px-4 py-3.5">
            <p className="text-2xs text-down font-mono tracking-[0.12em] uppercase">
              Not available
            </p>
            <p className="text-ink-muted mt-2 text-[12px] leading-relaxed break-words">{error}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button onClick={refresh} disabled={isLoading}>
                Retry
              </Button>
              <Link
                to="/history"
                className="border-line text-ink-muted hover:border-line-strong hover:bg-raised hover:text-ink text-2xs rounded-sm border px-2.5 py-1.5 font-mono tracking-[0.08em] uppercase transition-colors duration-150"
              >
                Scan history
              </Link>
            </div>
          </div>
        ) : (
          <p className="text-2xs text-ink-faint mt-6 font-mono" aria-busy="true">
            Loading scan…
          </p>
        )}
      </div>
    )
  }

  const label = formatTargetLabel(report.target, report.type)
  const meta = SCAN_STATUS_META[report.status]
  const scanDurationMs = report.metadata?.durationMs ?? null
  const detections = report.detections.length

  return (
    <div>
      <p role="status" aria-live="polite" className="sr-only">
        Scan {meta.label.toLowerCase()}
      </p>

      <PageHeader
        eyebrow={SCAN_TYPE_LABEL[report.type]}
        title={label}
        description={report.target}
        actions={
          <div className="flex items-center gap-2">
            {report.status === 'COMPLETED' ? (
              <a
                href={reportPdfUrl(report.id)}
                className="border-line text-ink-muted hover:border-line-strong hover:bg-raised hover:text-ink text-2xs rounded-sm border px-2.5 py-1.5 font-mono tracking-[0.08em] uppercase transition-colors duration-150"
              >
                Download PDF
              </a>
            ) : null}
            <Link
              to="/"
              className="border-line text-ink-muted hover:border-line-strong hover:bg-raised hover:text-ink text-2xs rounded-sm border px-2.5 py-1.5 font-mono tracking-[0.08em] uppercase transition-colors duration-150"
            >
              New scan
            </Link>
          </div>
        }
      />

      <div className="mt-6">
        {report.status === 'PENDING' || report.status === 'PROCESSING' ? (
          <InProgressNotice status={report.status} createdAt={report.createdAt} now={now} />
        ) : null}

        {report.status === 'FAILED' && report.error ? (
          <FailureNotice code={report.error.code} message={report.error.message} />
        ) : null}

        {report.status === 'COMPLETED' ? (
          <CompletedNotice detections={detections} durationMs={scanDurationMs} />
        ) : null}
      </div>

      {error && report.status !== 'COMPLETED' && report.status !== 'FAILED' ? (
        <div
          role="alert"
          className="border-down/35 bg-down/[0.05] mt-4 flex flex-wrap items-center justify-between gap-3 border px-4 py-3"
        >
          <p className="text-ink-muted text-[12px]">
            Live updates paused: {error}. The scan itself keeps running.
          </p>
          <Button onClick={refresh} disabled={isLoading}>
            Retry now
          </Button>
        </div>
      ) : null}

      {report.status === 'COMPLETED' ? (
        <Section
          title="Technologies"
          meta={detections === 1 ? '1 detected' : `${detections} detected`}
        >
          {detections > 0 ? (
            <DetectionList detections={report.detections} />
          ) : (
            <div className="py-4">
              <p className="text-ink-muted text-[12px] leading-relaxed">
                Nothing in the inspected evidence matched an implemented rule. That is a result, not
                an error: the coverage below shows what the scanner actually read.
              </p>
            </div>
          )}
        </Section>
      ) : null}

      {report.metadata ? (
        <Section title="Coverage" meta={report.metadata.kind === 'WEBSITE' ? 'page' : 'repository'}>
          <ScanCoverage metadata={report.metadata} />
          <ScanWarnings warnings={report.metadata.warnings} />
        </Section>
      ) : null}

      <Section title="Timeline">
        <dl className="divide-line divide-y">
          <DataRow label="Requested">{formatDateTime(report.createdAt)}</DataRow>
          <DataRow label="Started">
            {report.startedAt ? formatDateTime(report.startedAt) : 'not started'}
          </DataRow>
          <DataRow label="Finished">
            {report.completedAt ? formatDateTime(report.completedAt) : 'in progress'}
          </DataRow>
        </dl>
      </Section>

      <p className="text-ink-faint mt-4 font-mono text-[11px]">scan id {report.id}</p>
    </div>
  )
}
