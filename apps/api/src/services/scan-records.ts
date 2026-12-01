import type {
  ConfidenceLevel,
  GitHubScanResult,
  ObservationType,
  ScanMetadata,
  ScanType,
  WebsiteScanResult,
} from '@stackscan/shared'
import { OBSERVATION_TYPES } from '@stackscan/shared'
import { z } from 'zod'

/**
 * Translation between scanner results and database rows.
 *
 * Persistence stores a deliberately smaller evidence shape than the live
 * preview: the rule's weight and correlation group are scoring internals and
 * are not needed to explain a historical report.
 */

const stringListSchema = z.array(z.string().max(2_048)).max(500)

const websiteMetadataSchema = z.strictObject({
  kind: z.literal('WEBSITE'),
  requestedUrl: z.string().max(2_048),
  finalUrl: z.string().max(2_048),
  status: z.number().int().min(100).max(599),
  contentType: z.string().max(256).nullable(),
  redirects: stringListSchema,
  scripts: stringListSchema,
  stylesheets: stringListSchema,
  stylesheetsInspected: z.number().int().min(0),
  warnings: stringListSchema,
  durationMs: z.number().int().min(0),
})

const githubMetadataSchema = z.strictObject({
  kind: z.literal('GITHUB'),
  requestedUrl: z.string().max(2_048),
  repositoryUrl: z.string().max(2_048),
  owner: z.string().max(100),
  repo: z.string().max(100),
  defaultBranch: z.string().max(256),
  language: z.string().max(100).nullable(),
  analyzedFiles: stringListSchema,
  skippedFiles: z.number().int().min(0),
  treeTruncated: z.boolean(),
  warnings: stringListSchema,
  durationMs: z.number().int().min(0),
})

const metadataSchema = z.discriminatedUnion('kind', [websiteMetadataSchema, githubMetadataSchema])

/** Coverage that must survive the process that produced it. */
export function buildScanMetadata(
  scanType: ScanType,
  result: WebsiteScanResult | GitHubScanResult,
): ScanMetadata {
  if (scanType === 'GITHUB') {
    const github = result as GitHubScanResult
    return {
      kind: 'GITHUB',
      requestedUrl: github.target.requestedUrl,
      repositoryUrl: github.target.repositoryUrl,
      owner: github.target.owner,
      repo: github.target.repo,
      defaultBranch: github.target.defaultBranch,
      language: github.target.language,
      analyzedFiles: github.resources.analyzedFiles,
      skippedFiles: github.resources.skippedFiles,
      treeTruncated: github.resources.treeTruncated,
      warnings: github.warnings,
      durationMs: github.durationMs,
    }
  }

  const website = result as WebsiteScanResult
  return {
    kind: 'WEBSITE',
    requestedUrl: website.target.requestedUrl,
    finalUrl: website.target.finalUrl,
    status: website.target.status,
    contentType: website.target.contentType,
    redirects: website.target.redirects,
    scripts: website.resources.scripts,
    stylesheets: website.resources.stylesheets,
    stylesheetsInspected: website.resources.stylesheetsInspected,
    warnings: website.warnings,
    durationMs: website.durationMs,
  }
}

/**
 * JSONB is untyped at the database boundary. A row written by an older version
 * (or edited by hand) must not crash a report, so an unrecognised shape becomes
 * `null` instead of being asserted.
 */
export function parseScanMetadata(value: unknown): ScanMetadata | null {
  const parsed = metadataSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

export interface EvidenceInsert {
  fingerprintId: string | null
  evidenceType: ObservationType
  source: string
  description: string
  matchedValue: string
}

export interface DetectionInsert {
  technologyId: string
  detectedVersion: string | null
  confidenceScore: number
  confidenceLevel: ConfidenceLevel
  evidence: EvidenceInsert[]
}

/** Flattens engine output into the nested writes Prisma expects. */
export function buildDetectionInserts(
  result: WebsiteScanResult | GitHubScanResult,
): DetectionInsert[] {
  return result.detections.map((detection) => ({
    technologyId: detection.technology.id,
    // A conflict means the evidence disagreed; reporting either candidate would
    // present a guess as a fact.
    detectedVersion: detection.version.value,
    confidenceScore: detection.confidence.score,
    confidenceLevel: detection.confidence.level,
    evidence: detection.evidence.map((evidence) => ({
      fingerprintId: evidence.fingerprintId,
      evidenceType: evidence.type,
      source: evidence.source,
      description: evidence.fingerprintName,
      matchedValue: evidence.matchedValue,
    })),
  }))
}

/** Keeps the evidence type aligned with the shared observation vocabulary. */
export function isObservationType(value: string): value is ObservationType {
  return (OBSERVATION_TYPES as readonly string[]).includes(value)
}
