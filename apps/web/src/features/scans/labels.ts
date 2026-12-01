import type { ConfidenceLevel, ObservationType, ScanStatus, ScanType } from '@stackscan/shared'
import type { StatusState } from '../../components/ui/StatusDot'

export const SCAN_TYPE_LABEL: Record<ScanType, string> = {
  WEBSITE: 'Website',
  GITHUB: 'Repository',
}

export const OBSERVATION_TYPE_LABEL: Record<ObservationType, string> = {
  HTTP_HEADER: 'HTTP header',
  HTML_PATTERN: 'HTML pattern',
  JS_GLOBAL: 'JS global',
  SCRIPT_SOURCE: 'Script source',
  CSS_SOURCE: 'CSS source',
  DEPENDENCY_MANIFEST: 'Dependency manifest',
  SOURCE_IMPORT: 'Source import',
  FRAMEWORK_CONFIG: 'Framework config',
}

/** Confidence always travels as a word, never as colour alone. */
export const CONFIDENCE_TONE: Record<ConfidenceLevel, { text: string; bar: string }> = {
  HIGH: { text: 'text-up', bar: 'bg-up' },
  MEDIUM: { text: 'text-warn', bar: 'bg-warn' },
  LOW: { text: 'text-ink-muted', bar: 'bg-ink-faint' },
}

export const SCAN_STATUS_META: Record<
  ScanStatus,
  { label: string; state: StatusState; tone: string }
> = {
  PENDING: { label: 'Queued', state: 'pending', tone: 'text-ink-muted' },
  PROCESSING: { label: 'Scanning', state: 'pending', tone: 'text-accent' },
  COMPLETED: { label: 'Completed', state: 'up', tone: 'text-up' },
  FAILED: { label: 'Failed', state: 'down', tone: 'text-down' },
}
