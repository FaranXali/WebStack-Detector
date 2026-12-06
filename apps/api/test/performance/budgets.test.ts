import type { Observation, ScanReport } from '@stackscan/shared'
import { describe, expect, it } from 'vitest'
import { createDetectionEngine } from '../../src/fingerprint/engine'
import { renderReportPdf } from '../../src/services/report-pdf'
import { catalogueRules } from '../fingerprint/test-catalogue'

/**
 * Performance budgets for the two unbounded-ish paths: matching against a
 * pathological page and rendering a report with many detections.
 *
 * Budgets are deliberately generous (an order of magnitude above the observed
 * time) so they catch an algorithmic regression, not a slow CI runner. They are
 * not a substitute for load testing the deployed service.
 */

const engine = createDetectionEngine(catalogueRules())

function timed(run: () => void): number {
  const started = performance.now()
  run()
  return performance.now() - started
}

function median(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right)
  return sorted[Math.floor(sorted.length / 2)] ?? 0
}

describe('fingerprint engine budgets', () => {
  it('matches a 1 MiB HTML document without pathological slowdown', () => {
    const observations: Observation[] = [
      {
        type: 'HTML_PATTERN',
        html: `<div data-reactroot=""></div>${'x'.repeat(1_000_000)}`,
        source: 'https://example.com/',
      },
    ]

    // Warm up regex and normalization paths before measuring.
    engine.detect('WEBSITE', observations)

    const durations = Array.from({ length: 5 }, () =>
      timed(() => {
        engine.detect('WEBSITE', observations)
      }),
    )

    const detections = engine.detect('WEBSITE', observations)
    expect(detections.map((detection) => detection.technology.slug)).toContain('react')
    expect(median(durations)).toBeLessThan(500)
  })

  it('handles the maximum observation count in bounded time', () => {
    const observations: Observation[] = Array.from({ length: 5_000 }, (_, index) => ({
      type: 'SCRIPT_SOURCE' as const,
      url:
        index === 4_999
          ? 'https://example.com/_next/static/chunks/main.js'
          : `https://example.com/assets/chunk-${String(index)}.js`,
      source: 'https://example.com/',
    }))

    engine.detect('WEBSITE', observations)

    const durations = Array.from({ length: 3 }, () =>
      timed(() => {
        engine.detect('WEBSITE', observations)
      }),
    )

    const detections = engine.detect('WEBSITE', observations)
    expect(detections.map((detection) => detection.technology.slug)).toContain('nextjs')
    expect(median(durations)).toBeLessThan(1_000)
  })
})

function largeReport(): ScanReport {
  return {
    id: 'scan-perf',
    type: 'WEBSITE',
    status: 'COMPLETED',
    target: 'https://example.com/',
    createdAt: '2026-01-01T00:00:00.000Z',
    startedAt: '2026-01-01T00:00:00.100Z',
    completedAt: '2026-01-01T00:00:01.000Z',
    metadata: {
      kind: 'WEBSITE',
      requestedUrl: 'https://example.com/',
      finalUrl: 'https://example.com/',
      status: 200,
      contentType: 'text/html',
      redirects: [],
      scripts: [],
      stylesheets: [],
      stylesheetsInspected: 0,
      warnings: Array.from({ length: 30 }, (_, index) => `warning ${String(index)}`),
      durationMs: 900,
    },
    error: null,
    detections: Array.from({ length: 100 }, (_, index) => ({
      technology: {
        id: `tech-${String(index)}`,
        slug: `tech-${String(index)}`,
        name: `Technology ${String(index)}`,
        description: 'A detected technology.',
        website: 'https://example.com/',
      },
      version: '1.2.3',
      confidence: { score: 80, level: 'HIGH' as const },
      evidence: Array.from({ length: 10 }, (_, evidenceIndex) => ({
        type: 'HTML_PATTERN' as const,
        matchedValue: `match-${String(index)}-${String(evidenceIndex)}`,
        source: 'https://example.com/',
        description: 'Evidence for the detection.',
      })),
    })),
  }
}

describe('PDF report budgets', () => {
  it('renders 100 detections within a bounded time and size', async () => {
    const report = largeReport()

    // Warm up font embedding and layout.
    await renderReportPdf(report)

    const started = performance.now()
    const pdf = await renderReportPdf(report)
    const elapsed = performance.now() - started

    expect(new TextDecoder('latin1').decode(pdf.subarray(0, 5))).toBe('%PDF-')
    expect(elapsed).toBeLessThan(2_000)
    // Evidence and warnings are capped per detection/section, so 100 detections
    // must not produce an unbounded document.
    expect(pdf.length).toBeLessThan(5_000_000)
  })
})
