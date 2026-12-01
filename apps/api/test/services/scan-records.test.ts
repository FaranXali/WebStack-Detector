import type { GitHubScanResult, WebsiteScanResult } from '@stackscan/shared'
import { describe, expect, it } from 'vitest'
import {
  buildDetectionInserts,
  buildScanMetadata,
  parseScanMetadata,
} from '../../src/services/scan-records'

const websiteResult: WebsiteScanResult = {
  target: {
    requestedUrl: 'https://example.com',
    finalUrl: 'https://example.com/',
    status: 200,
    contentType: 'text/html',
    redirects: ['https://example.com'],
  },
  detections: [
    {
      technology: { id: 'tech-react', slug: 'react', name: 'React' },
      version: { value: '18.2.0', conflict: false, candidates: ['18.2.0'] },
      confidence: { score: 80, level: 'HIGH' },
      evidence: [
        {
          fingerprintId: 'fp-react',
          fingerprintName: 'package.json dependency',
          type: 'DEPENDENCY_MANIFEST',
          group: 'manifest',
          weight: 80,
          matchedValue: 'react',
          source: 'package.json',
          version: '18.2.0',
        },
      ],
    },
  ],
  resources: {
    scripts: ['https://example.com/app.js'],
    stylesheets: [],
    stylesheetsInspected: 0,
  },
  warnings: ['A stylesheet timed out.'],
  durationMs: 42,
}

const githubResult: GitHubScanResult = {
  target: {
    requestedUrl: 'https://github.com/vercel/next.js',
    repositoryUrl: 'https://github.com/vercel/next.js',
    owner: 'vercel',
    repo: 'next.js',
    defaultBranch: 'canary',
    language: 'TypeScript',
  },
  detections: [],
  resources: { analyzedFiles: ['package.json'], skippedFiles: 12, treeTruncated: false },
  warnings: [],
  durationMs: 300,
}

describe('buildScanMetadata', () => {
  it('keeps website coverage without the detection payload', () => {
    const metadata = buildScanMetadata('WEBSITE', websiteResult)

    expect(metadata).toEqual({
      kind: 'WEBSITE',
      requestedUrl: 'https://example.com',
      finalUrl: 'https://example.com/',
      status: 200,
      contentType: 'text/html',
      redirects: ['https://example.com'],
      scripts: ['https://example.com/app.js'],
      stylesheets: [],
      stylesheetsInspected: 0,
      warnings: ['A stylesheet timed out.'],
      durationMs: 42,
    })
    expect(metadata).not.toHaveProperty('detections')
  })

  it('keeps GitHub coverage', () => {
    expect(buildScanMetadata('GITHUB', githubResult)).toEqual({
      kind: 'GITHUB',
      requestedUrl: 'https://github.com/vercel/next.js',
      repositoryUrl: 'https://github.com/vercel/next.js',
      owner: 'vercel',
      repo: 'next.js',
      defaultBranch: 'canary',
      language: 'TypeScript',
      analyzedFiles: ['package.json'],
      skippedFiles: 12,
      treeTruncated: false,
      warnings: [],
      durationMs: 300,
    })
  })
})

describe('parseScanMetadata', () => {
  it('round-trips both metadata kinds', () => {
    expect(parseScanMetadata(buildScanMetadata('WEBSITE', websiteResult))).toEqual(
      buildScanMetadata('WEBSITE', websiteResult),
    )
    expect(parseScanMetadata(buildScanMetadata('GITHUB', githubResult))).toEqual(
      buildScanMetadata('GITHUB', githubResult),
    )
  })

  it('returns null for missing or unrecognised JSON instead of asserting a shape', () => {
    expect(parseScanMetadata(null)).toBeNull()
    expect(parseScanMetadata({ kind: 'UNKNOWN' })).toBeNull()
    expect(parseScanMetadata({ kind: 'WEBSITE', status: 'not a number' })).toBeNull()
  })
})

describe('buildDetectionInserts', () => {
  it('drops scoring internals and keeps displayable evidence', () => {
    const inserts = buildDetectionInserts(websiteResult)

    expect(inserts).toHaveLength(1)
    expect(inserts[0]).toMatchObject({
      technologyId: 'tech-react',
      detectedVersion: '18.2.0',
      confidenceScore: 80,
      confidenceLevel: 'HIGH',
      evidence: [
        {
          fingerprintId: 'fp-react',
          evidenceType: 'DEPENDENCY_MANIFEST',
          source: 'package.json',
          description: 'package.json dependency',
          matchedValue: 'react',
        },
      ],
    })
    expect(inserts[0]?.evidence[0]).not.toHaveProperty('weight')
    expect(inserts[0]?.evidence[0]).not.toHaveProperty('group')
  })

  it('stores no version when candidates conflicted', () => {
    const conflicted: WebsiteScanResult = {
      ...websiteResult,
      detections: [
        {
          ...websiteResult.detections[0]!,
          version: { value: null, conflict: true, candidates: ['1.0.0', '2.0.0'] },
        },
      ],
    }

    expect(buildDetectionInserts(conflicted)[0]?.detectedVersion).toBeNull()
  })
})
