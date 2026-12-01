import type { PersistedDetection } from '@stackscan/shared'
import { cn } from '../../lib/cn'
import { CONFIDENCE_TONE, OBSERVATION_TYPE_LABEL } from './labels'

function Confidence({
  level,
  score,
}: {
  level: PersistedDetection['confidence']['level']
  score: number
}) {
  const tone = CONFIDENCE_TONE[level]
  const clamped = Math.min(100, Math.max(0, score))

  return (
    <div className="shrink-0 text-right">
      <p className={cn('text-2xs font-mono tracking-[0.08em] uppercase', tone.text)}>{level}</p>
      <div
        role="img"
        aria-label={`Confidence ${clamped} out of 100`}
        className="bg-line mt-1.5 ml-auto h-[3px] w-16 overflow-hidden rounded-full"
      >
        <div className={cn('h-full', tone.bar)} style={{ width: `${clamped}%` }} />
      </div>
      <p className="text-2xs text-ink-faint mt-1 font-mono tabular-nums">{clamped}/100</p>
    </div>
  )
}

function EvidenceList({ detection }: { detection: PersistedDetection }) {
  if (detection.evidence.length === 0) {
    return (
      <p className="text-ink-faint text-[12px]">No evidence rows were stored for this detection.</p>
    )
  }

  return (
    <ul className="border-line mt-3 space-y-3 border-l pl-4">
      {detection.evidence.map((evidence, index) => (
        <li key={`${evidence.type}-${evidence.source}-${index}`}>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-2xs text-ink-faint font-mono tracking-[0.08em] uppercase">
              {OBSERVATION_TYPE_LABEL[evidence.type]}
            </span>
            <code className="text-ink-muted font-mono text-[11px] break-all">
              {evidence.source}
            </code>
          </div>
          <p className="text-ink-muted mt-1 text-[12px] leading-relaxed">{evidence.description}</p>
          <pre className="border-line bg-sunken text-ink-muted mt-1.5 max-h-40 overflow-auto border px-2 py-1.5 font-mono text-[11px] break-all whitespace-pre-wrap">
            {evidence.matchedValue}
          </pre>
        </li>
      ))}
    </ul>
  )
}

function DetectionRow({ detection }: { detection: PersistedDetection }) {
  const { technology } = detection

  return (
    <li className="py-4">
      <div className="flex items-start justify-between gap-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <h3 className="text-ink text-[14px]">{technology.name}</h3>
            {detection.version ? (
              <span className="border-line text-ink-muted rounded-xs border px-1.5 py-0.5 font-mono text-[11px]">
                v{detection.version}
              </span>
            ) : (
              <span className="text-2xs text-ink-faint font-mono">version not identified</span>
            )}
          </div>

          {technology.description ? (
            <p className="text-ink-muted mt-1.5 max-w-[68ch] text-[12px] leading-relaxed">
              {technology.description}
            </p>
          ) : null}

          {technology.website ? (
            <a
              href={technology.website}
              target="_blank"
              rel="noreferrer noopener"
              className="text-2xs text-ink-faint hover:text-ink-muted mt-1.5 inline-block font-mono break-all transition-colors duration-150"
            >
              {technology.website}
            </a>
          ) : null}
        </div>

        <Confidence level={detection.confidence.level} score={detection.confidence.score} />
      </div>

      <details className="group mt-3">
        <summary className="text-2xs text-ink-muted hover:text-ink cursor-pointer font-mono tracking-[0.08em] uppercase transition-colors duration-150">
          Evidence · {detection.evidence.length}
        </summary>
        <EvidenceList detection={detection} />
      </details>
    </li>
  )
}

export function DetectionList({ detections }: { detections: PersistedDetection[] }) {
  return (
    <ul className="divide-line divide-y">
      {detections.map((detection) => (
        <DetectionRow key={detection.technology.id} detection={detection} />
      ))}
    </ul>
  )
}
