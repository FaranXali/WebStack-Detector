import type { ScanMetadata } from '@stackscan/shared'
import type { ReactNode } from 'react'
import { formatDuration } from '../../lib/format'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 py-2.5 sm:grid-cols-[172px_minmax(0,1fr)] sm:gap-4">
      <dt className="text-ink-muted text-[13px]">{label}</dt>
      <dd className="text-ink font-mono text-[12px] break-words">{children}</dd>
    </div>
  )
}

function Disclosure({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="mt-2">
      <summary className="text-2xs text-ink-muted hover:text-ink cursor-pointer font-mono tracking-[0.08em] uppercase transition-colors duration-150">
        {summary}
      </summary>
      <div className="mt-2">{children}</div>
    </details>
  )
}

function FileList({ files }: { files: string[] }) {
  return (
    <ul className="border-line max-h-64 space-y-1 overflow-auto border-l pl-4">
      {files.map((file) => (
        <li key={file} className="text-ink-muted font-mono text-[11px] break-all">
          {file}
        </li>
      ))}
    </ul>
  )
}

function WebsiteCoverage({ metadata }: { metadata: Extract<ScanMetadata, { kind: 'WEBSITE' }> }) {
  return (
    <dl className="divide-line divide-y">
      <Row label="Final URL">{metadata.finalUrl}</Row>
      <Row label="HTTP status">{metadata.status}</Row>
      <Row label="Content type">{metadata.contentType ?? 'not reported'}</Row>
      <Row label="Redirects">
        {metadata.redirects.length === 0 ? 'none' : `${metadata.redirects.length}`}
        {metadata.redirects.length > 0 ? (
          <Disclosure summary={`Show ${metadata.redirects.length} hops`}>
            <ol className="space-y-1">
              {metadata.redirects.map((hop, index) => (
                <li key={`${hop}-${index}`} className="text-ink-muted text-[11px] break-all">
                  {index + 1}. {hop}
                </li>
              ))}
            </ol>
          </Disclosure>
        ) : null}
      </Row>
      <Row label="Scripts referenced">{metadata.scripts.length}</Row>
      <Row label="Stylesheets referenced">
        {metadata.stylesheets.length}
        {metadata.stylesheets.length > 0 ? ` · ${metadata.stylesheetsInspected} inspected` : ''}
      </Row>
      <Row label="Scan duration">{formatDuration(metadata.durationMs)}</Row>
    </dl>
  )
}

function GitHubCoverage({ metadata }: { metadata: Extract<ScanMetadata, { kind: 'GITHUB' }> }) {
  return (
    <dl className="divide-line divide-y">
      <Row label="Repository">{metadata.repositoryUrl}</Row>
      <Row label="Default branch">{metadata.defaultBranch}</Row>
      <Row label="Primary language">{metadata.language ?? 'not reported by GitHub'}</Row>
      <Row label="Files analyzed">
        {metadata.analyzedFiles.length}
        {metadata.analyzedFiles.length > 0 ? (
          <Disclosure summary="Show analyzed files">
            <FileList files={metadata.analyzedFiles} />
          </Disclosure>
        ) : null}
      </Row>
      <Row label="Files skipped">
        {metadata.skippedFiles}
        <span className="text-ink-faint">
          {' '}
          — listed by the tree but outside the selection limits
        </span>
      </Row>
      <Row label="Tree truncated">{metadata.treeTruncated ? 'yes — large repository' : 'no'}</Row>
      <Row label="Scan duration">{formatDuration(metadata.durationMs)}</Row>
    </dl>
  )
}

export function ScanCoverage({ metadata }: { metadata: ScanMetadata }) {
  return metadata.kind === 'WEBSITE' ? (
    <WebsiteCoverage metadata={metadata} />
  ) : (
    <GitHubCoverage metadata={metadata} />
  )
}

export function ScanWarnings({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null

  return (
    <div className="border-warn/30 bg-warn/[0.04] mt-4 border px-4 py-3">
      <p className="text-2xs text-warn font-mono tracking-[0.12em] uppercase">
        {warnings.length === 1 ? '1 warning' : `${warnings.length} warnings`}
      </p>
      <ul className="text-ink-muted mt-2 space-y-1.5 text-[12px] leading-relaxed">
        {warnings.map((warning, index) => (
          <li key={`${warning}-${index}`} className="break-words">
            {warning}
          </li>
        ))}
      </ul>
    </div>
  )
}
