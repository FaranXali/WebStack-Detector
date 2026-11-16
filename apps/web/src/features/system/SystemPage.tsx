import { PageHeader } from '../../components/layout/PageHeader'
import { Button } from '../../components/ui/Button'
import { DataRow } from '../../components/ui/DataRow'
import { Section } from '../../components/ui/Section'
import { StatusDot, type StatusState } from '../../components/ui/StatusDot'
import { cn } from '../../lib/cn'
import { formatDateTime, formatTime, formatUptime } from '../../lib/format'
import { useSystemOverview } from './useSystemOverview'

const ENDPOINTS = [
  {
    method: 'GET',
    path: '/health',
    description: 'Liveness. Proves the process is serving HTTP; no dependency checks.',
  },
  {
    method: 'GET',
    path: '/health/ready',
    description: 'Readiness. Queries PostgreSQL and Redis; returns 503 when either is down.',
  },
  {
    method: 'GET',
    path: '/api/v1/system',
    description: 'Runtime facts and dependency state used by this page.',
  },
] as const

const STATUS_LABEL: Record<StatusState, string> = {
  up: 'up',
  down: 'down',
  pending: 'wait',
  unknown: 'unknown',
}

interface ServiceRowProps {
  name: string
  state: StatusState
  detail: string
  /** Server-measured round trip, or null when no meaningful measurement exists. */
  latencyMs: number | null
}

function ServiceRow({ name, state, detail, latencyMs }: ServiceRowProps) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4 py-3.5">
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-[6px]">
          <StatusDot state={state} />
        </span>
        <div className="min-w-0">
          <p className="text-ink text-[13px] leading-5">{name}</p>
          {/* Wraps rather than truncates: when a probe fails, its message is the
              most useful thing on the row and must not be hidden on narrow
              screens. */}
          <p className="text-2xs text-ink-faint font-mono leading-4 break-words">{detail}</p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-4 sm:gap-6">
        <span className="text-ink-muted hidden font-mono text-[11px] tabular-nums sm:inline">
          {/* A failed probe has a duration (time until the failure) but no round
              trip, and printing it beside "down" invites a wrong reading. */}
          {state === 'up' && latencyMs !== null ? `${latencyMs} ms` : '—'}
        </span>
        <span
          className={cn(
            'text-2xs w-12 text-right font-mono tracking-[0.08em] uppercase',
            state === 'up' && 'text-up',
            state === 'down' && 'text-down',
            (state === 'pending' || state === 'unknown') && 'text-ink-faint',
          )}
        >
          {STATUS_LABEL[state]}
        </span>
      </div>
    </div>
  )
}

function ErrorNotice({ message, hasStaleData }: { message: string; hasStaleData: boolean }) {
  return (
    <div role="alert" className="border-down/35 bg-down/[0.05] mt-6 border px-4 py-3">
      <div className="flex items-center gap-2">
        <StatusDot state="down" />
        <p className="text-2xs text-down font-mono tracking-[0.12em] uppercase">
          {hasStaleData ? 'API unreachable — showing last known values' : 'API unreachable'}
        </p>
      </div>
      <p className="text-ink-muted mt-2 font-mono text-[12px] leading-relaxed break-words">
        {message}
      </p>
      {hasStaleData ? null : (
        <p className="text-ink-faint mt-2 text-[12px]">
          Start it with <code className="text-ink font-mono">npm run dev:api</code>, then refresh.
        </p>
      )}
    </div>
  )
}

function EndpointRow({ endpoint }: { endpoint: (typeof ENDPOINTS)[number] }) {
  return (
    <div className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-baseline sm:gap-4">
      <span className="border-line text-ink-muted w-fit rounded-xs border px-1.5 py-0.5 font-mono text-[10px] tracking-[0.08em]">
        {endpoint.method}
      </span>
      <code className="text-ink font-mono text-[12px]">{endpoint.path}</code>
      <span className="text-ink-faint text-[12px] leading-relaxed sm:ml-auto sm:text-right">
        {endpoint.description}
      </span>
    </div>
  )
}

export function SystemPage() {
  const { data, error, checkedAt, isLoading, refresh } = useSystemOverview()

  const database = data?.dependencies.database
  const redis = data?.dependencies.redis
  const dependenciesUp = data
    ? [database, redis].filter((probe) => probe?.status === 'up').length
    : 0

  const statusMessage = (() => {
    if (error && data) return `API unreachable. Showing last known values. ${error}`
    if (error) return `API unreachable. ${error}`
    if (!data) return 'Checking services'
    return dependenciesUp === 2 ? 'All services up' : `${2 - dependenciesUp} of 2 services down`
  })()

  return (
    <div>
      <p role="status" aria-live="polite" className="sr-only">
        {statusMessage}
      </p>

      <PageHeader
        eyebrow="Environment"
        title="System"
        description="Live state of the StackScan development environment. Every value below is read from the API or measured by its dependency probes — nothing here is static."
        actions={
          <>
            {checkedAt ? (
              <span className="text-2xs text-ink-faint font-mono tabular-nums">
                checked {formatTime(checkedAt)}
              </span>
            ) : null}
            <Button onClick={refresh} disabled={isLoading}>
              {isLoading ? 'Checking' : 'Refresh'}
            </Button>
          </>
        }
      />

      {error ? <ErrorNotice message={error} hasStaleData={data !== null} /> : null}

      <Section title="Services" meta={data ? `${dependenciesUp} / 2 dependencies up` : undefined}>
        <div className="divide-line divide-y">
          <ServiceRow
            name="API"
            state={data ? 'up' : error ? 'down' : 'pending'}
            detail={data ? 'served this response' : error ? 'no response' : 'awaiting response'}
            latencyMs={null}
          />
          <ServiceRow
            name="PostgreSQL"
            state={database ? database.status : error ? 'unknown' : 'pending'}
            detail={
              database
                ? `${database.detail}${database.error ? ` · ${database.error}` : ''}`
                : error
                  ? 'not probed — the API did not answer'
                  : 'awaiting probe'
            }
            latencyMs={database?.latencyMs ?? null}
          />
          <ServiceRow
            name="Redis"
            state={redis ? redis.status : error ? 'unknown' : 'pending'}
            detail={
              redis
                ? `${redis.detail}${redis.error ? ` · ${redis.error}` : ''}`
                : error
                  ? 'not probed — the API did not answer'
                  : 'awaiting probe'
            }
            latencyMs={redis?.latencyMs ?? null}
          />
        </div>
      </Section>

      <p className="text-ink-faint mt-2.5 text-[11px] leading-relaxed">
        Dependency probes run on every request: PostgreSQL executes{' '}
        <code className="text-ink-muted font-mono">SELECT 1</code>, Redis answers{' '}
        <code className="text-ink-muted font-mono">PING</code>, and both timings are measured
        server-side.
      </p>

      <Section title="Runtime" meta={data ? 'reported by the API' : undefined}>
        <dl className="divide-line divide-y">
          <DataRow label="Environment">{data?.service.environment ?? '—'}</DataRow>
          <DataRow label="API version">{data ? `v${data.service.version}` : '—'}</DataRow>
          <DataRow label="Node">{data?.service.nodeVersion ?? '—'}</DataRow>
          <DataRow label="Uptime">{data ? formatUptime(data.service.uptimeSeconds) : '—'}</DataRow>
          <DataRow label="Started">{data ? formatDateTime(data.service.startedAt) : '—'}</DataRow>
        </dl>
      </Section>

      <Section title="Endpoints" meta={`${ENDPOINTS.length} routes`}>
        <div className="divide-line divide-y">
          {ENDPOINTS.map((endpoint) => (
            <EndpointRow key={endpoint.path} endpoint={endpoint} />
          ))}
        </div>
      </Section>
    </div>
  )
}
