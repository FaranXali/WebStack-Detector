import type { ScanReport } from '@stackscan/shared'
import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { renderReportPdf, toPdfText } from '../../src/services/report-pdf'

function report(overrides: Partial<ScanReport> = {}): ScanReport {
  return {
    id: 'scan-1',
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
      warnings: ['A stylesheet timed out.'],
      durationMs: 900,
    },
    error: null,
    detections: [],
    ...overrides,
  }
}

function text(bytes: Uint8Array): string {
  return new TextDecoder('latin1').decode(bytes)
}

/**
 * pdf-lib compresses content streams, so the visible text is not in the raw
 * bytes. Inflating each stream makes assertions about content possible without
 * adding a PDF parser dependency.
 */
function decodedText(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes).toString('latin1')
  const parts: string[] = []
  const streamPattern = /stream\r?\n([\s\S]*?)\r?\nendstream/g

  let match: RegExpExecArray | null = streamPattern.exec(raw)
  while (match !== null) {
    const chunk = Buffer.from(match[1] ?? '', 'latin1')
    try {
      parts.push(inflateSync(chunk).toString('latin1'))
    } catch {
      parts.push(chunk.toString('latin1'))
    }
    match = streamPattern.exec(raw)
  }

  // pdf-lib writes text as hex strings: <4E6578742E6A73> is "Next.js".
  return parts
    .join('\n')
    .replace(/<([0-9A-Fa-f]+)>/g, (_whole, hex: string) =>
      Buffer.from(hex, 'hex').toString('latin1'),
    )
}

describe('PDF report renderer', () => {
  it('renders a valid PDF document', async () => {
    const pdf = await renderReportPdf(report())

    expect(pdf.length).toBeGreaterThan(1_000)
    expect(text(pdf.subarray(0, 5))).toBe('%PDF-')
    expect(text(pdf)).toContain('%%EOF')
  })

  it('includes detected technologies and their evidence', async () => {
    const pdf = await renderReportPdf(
      report({
        detections: [
          {
            technology: {
              id: 'tech-1',
              slug: 'nextjs',
              name: 'Next.js',
              description: 'React framework',
              website: 'https://nextjs.org',
            },
            version: '15.0.0',
            confidence: { score: 90, level: 'HIGH' },
            evidence: [
              {
                type: 'DEPENDENCY_MANIFEST',
                matchedValue: 'next@15.0.0',
                source: 'package.json',
                description: 'package.json depends on Next.js.',
              },
            ],
          },
        ],
      }),
    )

    const content = decodedText(pdf)
    // Content streams are compressed, so the assertions read the inflated text.
    expect(content).toContain('Next.js')
    expect(content).toContain('15.0.0')
  })

  it('caps unbounded evidence so the file cannot grow without limit', async () => {
    const evidence = Array.from({ length: 40 }, (_, index) => ({
      type: 'HTML_PATTERN' as const,
      matchedValue: `match-${index}`,
      source: 'https://example.com/',
      description: `Evidence ${index}`,
    }))

    const pdf = await renderReportPdf(
      report({
        detections: [
          {
            technology: { id: 't', slug: 'react', name: 'React', description: null, website: null },
            version: null,
            confidence: { score: 60, level: 'MEDIUM' },
            evidence,
          },
        ],
      }),
    )

    const content = decodedText(pdf)
    expect(content).toContain('more evidence record')
    expect(content).toContain('match-9')
    expect(content).not.toContain('match-10')
  })

  it('replaces characters the standard fonts cannot encode', () => {
    // An emoji is two UTF-16 code units, and each unsupported unit becomes '?'.
    expect(toPdfText('plain text · ünïcode — dash 😀')).toBe('plain text · ünïcode ? dash ??')
  })
})
