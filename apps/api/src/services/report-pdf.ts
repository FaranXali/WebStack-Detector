import type { PersistedDetection, ScanReport } from '@stackscan/shared'
import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib'

/**
 * Printable report.
 *
 * This is deliberately a separate renderer from the web report: a PDF must not
 * depend on CSS, a browser or the client state. It uses the standard Type 1
 * fonts that every PDF reader has, so no font file has to be shipped, and text
 * is sanitised to the WinAnsi range those fonts support.
 */

const PAGE_WIDTH = 595.28
const PAGE_HEIGHT = 841.89
const MARGIN = 46
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2
const FOOTER_HEIGHT = 34

/** Evidence is the part of a report that can grow without bound. */
const MAX_EVIDENCE_PER_DETECTION = 10
const MAX_WARNINGS = 10

const INK = rgb(0.09, 0.1, 0.11)
const MUTED = rgb(0.36, 0.38, 0.42)
const FAINT = rgb(0.52, 0.54, 0.58)
const ACCENT = rgb(0.25, 0.31, 0.72)
const RULE = rgb(0.84, 0.85, 0.87)

interface Fonts {
  sans: PDFFont
  sansBold: PDFFont
  mono: PDFFont
}

/**
 * Standard fonts use WinAnsi. Replacing unsupported characters is honest: the
 * PDF stays readable and never fails because a page contained a symbol.
 */
export function toPdfText(value: string): string {
  return (
    value
      // eslint-disable-next-line no-control-regex -- stripping control characters is the point
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
      // eslint-disable-next-line no-control-regex -- keeping tab/newline/CR while replacing the rest
      .replace(/[^\u0009\u000A\u000D\u0020-\u007E\u00A0-\u00FF]/g, '?')
      .replace(/\s+/g, ' ')
      .trim()
  )
}

function formatDate(value: string | null): string {
  if (value === null) return '—'

  return new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(value))
}

function formatDuration(ms: number | null): string {
  if (ms === null) return '—'
  if (ms < 1_000) return `${ms} ms`
  return `${(ms / 1_000).toFixed(ms < 10_000 ? 2 : 1)} s`
}

function confidenceLabel(score: number): string {
  return `${score}/100`
}

interface TextRun {
  text: string
  font: PDFFont
  size: number
  color: typeof INK
  lineHeight: number
}

/** Greedy wrap, including hard breaks for a single long token such as a URL. */
function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const clean = toPdfText(text)
  if (clean.length === 0) return ['']

  const lines: string[] = []
  const tokens = clean.split(' ')
  let line = ''

  const pushToken = (token: string, separator: string): void => {
    const candidate = line.length === 0 ? token : `${line}${separator}${token}`

    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      line = candidate
      return
    }

    if (line.length > 0) {
      lines.push(line)
      line = ''
    }

    if (font.widthOfTextAtSize(token, size) <= maxWidth) {
      line = token
      return
    }

    // A token longer than the line: split by character budget.
    let rest = token
    while (rest.length > 0) {
      let take = rest.length
      while (take > 1 && font.widthOfTextAtSize(rest.slice(0, take), size) > maxWidth) take -= 1
      lines.push(rest.slice(0, take))
      rest = rest.slice(take)
    }
  }

  for (const token of tokens) {
    pushToken(token, ' ')
  }

  if (line.length > 0) lines.push(line)

  return lines.length > 0 ? lines : ['']
}

function createWriter(doc: PDFDocument, fonts: Fonts) {
  let page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT])
  let y = PAGE_HEIGHT - MARGIN

  const writer = {
    get pageCount(): number {
      return doc.getPageCount()
    },

    ensure(height: number): void {
      if (y - height >= MARGIN + FOOTER_HEIGHT) return
      page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT])
      y = PAGE_HEIGHT - MARGIN
    },

    move(height: number): void {
      y -= height
    },

    line(color = RULE, width = 0.6): void {
      writer.ensure(8)
      page.drawLine({
        start: { x: MARGIN, y },
        end: { x: PAGE_WIDTH - MARGIN, y },
        thickness: width,
        color,
      })
      y -= 8
    },

    text(run: TextRun, options: { maxWidth?: number; indent?: number } = {}): void {
      const indent = options.indent ?? 0
      const width = (options.maxWidth ?? CONTENT_WIDTH) - indent
      const lines = wrapText(run.text, run.font, run.size, width)

      for (const text of lines) {
        writer.ensure(run.lineHeight)
        page.drawText(text, {
          x: MARGIN + indent,
          y: y - run.size,
          size: run.size,
          font: run.font,
          color: run.color,
        })
        y -= run.lineHeight
      }
    },

    label(text: string, indent = 0): void {
      writer.text(
        {
          text: text.toUpperCase(),
          font: fonts.mono,
          size: 7,
          color: FAINT,
          lineHeight: 12,
        },
        { indent },
      )
    },

    twoColumn(label: string, value: string): void {
      writer.ensure(16)
      page.drawText(toPdfText(label), {
        x: MARGIN,
        y: y - 9,
        size: 8.5,
        font: fonts.mono,
        color: FAINT,
      })
      page.drawText(toPdfText(value), {
        x: MARGIN + 118,
        y: y - 9,
        size: 9,
        font: fonts.sans,
        color: MUTED,
      })
      y -= 15
    },

    finish(): void {
      const pages = doc.getPages()
      const target = toPdfText(writer.subject)
      const total = pages.length

      pages.forEach((current, index) => {
        current.drawLine({
          start: { x: MARGIN, y: MARGIN + 18 },
          end: { x: PAGE_WIDTH - MARGIN, y: MARGIN + 18 },
          thickness: 0.5,
          color: RULE,
        })
        current.drawText(`StackScan · ${target}`.slice(0, 80), {
          x: MARGIN,
          y: MARGIN + 4,
          size: 7,
          font: fonts.mono,
          color: FAINT,
        })
        current.drawText(`page ${index + 1} of ${total}`, {
          x: PAGE_WIDTH - MARGIN - 58,
          y: MARGIN + 4,
          size: 7,
          font: fonts.mono,
          color: FAINT,
        })
      })
    },

    subject: '',
  }

  return writer
}

function drawDetection(
  writer: ReturnType<typeof createWriter>,
  detection: PersistedDetection,
  fonts: Fonts,
): void {
  const { technology, version, confidence, evidence } = detection

  writer.ensure(52)
  writer.move(4)
  writer.text({
    text: technology.name,
    font: fonts.sansBold,
    size: 11.5,
    color: INK,
    lineHeight: 15,
  })
  writer.text({
    text: `${version === null ? 'version not identified' : `version ${version}`}   ·   ${confidence.level} · ${confidenceLabel(confidence.score)}`,
    font: fonts.mono,
    size: 7.5,
    color: confidence.level === 'HIGH' ? ACCENT : MUTED,
    lineHeight: 12,
  })

  if (technology.description !== null && technology.description.length > 0) {
    writer.text(
      {
        text: technology.description,
        font: fonts.sans,
        size: 8.5,
        color: MUTED,
        lineHeight: 12,
      },
      { indent: 12 },
    )
  }

  const shown = evidence.slice(0, MAX_EVIDENCE_PER_DETECTION)

  for (const item of shown) {
    writer.text(
      {
        text: `${item.type} · ${item.source}`,
        font: fonts.mono,
        size: 7,
        color: FAINT,
        lineHeight: 10,
      },
      { indent: 12 },
    )
    writer.text(
      {
        text: item.description,
        font: fonts.sans,
        size: 8,
        color: MUTED,
        lineHeight: 11,
      },
      { indent: 12 },
    )
    writer.text(
      {
        text: item.matchedValue,
        font: fonts.mono,
        size: 7.5,
        color: INK,
        lineHeight: 10,
      },
      { indent: 18 },
    )
  }

  if (evidence.length > shown.length) {
    writer.text(
      {
        text: `… ${evidence.length - shown.length} more evidence record(s) available in the web report.`,
        font: fonts.sans,
        size: 7.5,
        color: FAINT,
        lineHeight: 10,
      },
      { indent: 12 },
    )
  }

  writer.move(6)
  writer.line()
}

/**
 * Renders a completed report. Callers are responsible for ownership and for
 * refusing a scan that has not completed.
 */
export async function renderReportPdf(report: ScanReport): Promise<Uint8Array> {
  const doc = await PDFDocument.create()

  doc.setTitle(`StackScan report · ${toPdfText(report.target)}`)
  doc.setAuthor('StackScan')
  doc.setSubject('Technology detection report')
  doc.setCreator('StackScan')
  doc.setProducer('StackScan')
  doc.setCreationDate(new Date())

  const fonts: Fonts = {
    sans: await doc.embedFont(StandardFonts.Helvetica),
    sansBold: await doc.embedFont(StandardFonts.HelveticaBold),
    mono: await doc.embedFont(StandardFonts.Courier),
  }

  const writer = createWriter(doc, fonts)
  writer.subject = report.target

  // Header
  writer.text({ text: 'StackScan', font: fonts.sansBold, size: 17, color: INK, lineHeight: 22 })
  writer.text({
    text: 'Technology detection report',
    font: fonts.mono,
    size: 8,
    color: MUTED,
    lineHeight: 12,
  })
  writer.move(2)
  writer.line()
  writer.move(4)

  writer.label('Target')
  writer.text({ text: report.target, font: fonts.mono, size: 10.5, color: INK, lineHeight: 16 })
  writer.move(4)

  writer.twoColumn('SCAN TYPE', report.type === 'WEBSITE' ? 'Website page' : 'GitHub repository')
  writer.twoColumn('STATUS', report.status)
  writer.twoColumn('REQUESTED', formatDate(report.createdAt))
  writer.twoColumn('STARTED', formatDate(report.startedAt))
  writer.twoColumn('FINISHED', formatDate(report.completedAt))
  writer.twoColumn('SCANNER TIME', formatDuration(report.metadata?.durationMs ?? null))
  writer.move(4)

  if (report.status !== 'COMPLETED') {
    writer.line()
    writer.text({
      text: 'This scan did not complete, so no technology result is available.',
      font: fonts.sans,
      size: 9.5,
      color: INK,
      lineHeight: 14,
    })
    if (report.error !== null) {
      writer.text({
        text: `${report.error.code} · ${report.error.message}`,
        font: fonts.mono,
        size: 8,
        color: MUTED,
        lineHeight: 12,
      })
    }
    writer.finish()
    return doc.save()
  }

  const counts = report.detections.reduce(
    (total, detection) => {
      total[detection.confidence.level] += 1
      return total
    },
    { HIGH: 0, MEDIUM: 0, LOW: 0 } as Record<'HIGH' | 'MEDIUM' | 'LOW', number>,
  )

  writer.line()
  writer.label('Result')
  writer.text({
    text:
      report.detections.length === 0
        ? 'No implemented rule matched the inspected evidence.'
        : `${report.detections.length} ${report.detections.length === 1 ? 'technology' : 'technologies'} detected`,
    font: fonts.sansBold,
    size: 12,
    color: INK,
    lineHeight: 16,
  })
  writer.text({
    text: `${counts.HIGH} high · ${counts.MEDIUM} medium · ${counts.LOW} low confidence`,
    font: fonts.mono,
    size: 7.5,
    color: MUTED,
    lineHeight: 12,
  })
  writer.move(4)
  writer.line()

  writer.label('Detections')
  if (report.detections.length === 0) {
    writer.text({
      text: 'The coverage below shows what was actually inspected. An empty result is a result, not an error.',
      font: fonts.sans,
      size: 9,
      color: MUTED,
      lineHeight: 13,
    })
  } else {
    for (const detection of report.detections) {
      drawDetection(writer, detection, fonts)
    }
  }

  const warnings = report.metadata?.warnings ?? []
  if (warnings.length > 0) {
    writer.move(2)
    writer.label('Coverage warnings')
    for (const warning of warnings.slice(0, MAX_WARNINGS)) {
      writer.text(
        { text: `- ${warning}`, font: fonts.sans, size: 8, color: MUTED, lineHeight: 11 },
        { indent: 8 },
      )
    }
    if (warnings.length > MAX_WARNINGS) {
      writer.text(
        {
          text: `… ${warnings.length - MAX_WARNINGS} more warning(s) in the web report.`,
          font: fonts.sans,
          size: 7.5,
          color: FAINT,
          lineHeight: 10,
        },
        { indent: 8 },
      )
    }
  }

  writer.move(6)
  writer.line()
  writer.text({
    text: `Confidence is a heuristic score derived from the listed evidence, not a probability. Versions are shown only when the evidence pinned one. Generated ${formatDate(new Date().toISOString())}.`,
    font: fonts.sans,
    size: 7.5,
    color: FAINT,
    lineHeight: 10,
  })

  writer.finish()

  return doc.save()
}
