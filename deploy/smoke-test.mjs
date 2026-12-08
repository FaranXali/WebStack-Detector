#!/usr/bin/env node
/**
 * Post-deploy smoke test for a running StackScan stack.
 *
 * It checks liveness, readiness, creates one persisted website scan over the
 * public origin, and polls until the worker finishes. Nothing is mocked: this
 * exercises Caddy, the API, Redis, the worker and PostgreSQL together.
 *
 *   node deploy/smoke-test.mjs https://stackscan.example.com
 *   node deploy/smoke-test.mjs https://localhost:8443 --insecure
 *
 * Options:
 *   --insecure       skip TLS verification (local Caddy internal CA only)
 *   --target=<url>   scan target (default https://example.com)
 *   --timeout=<sec>  terminal-state timeout (default 90)
 *
 * Exit code 0 means every check passed; 1 means a check failed; 2 means the
 * invocation was invalid.
 */
import { setTimeout as delay } from 'node:timers/promises'

const args = process.argv.slice(2)

function usage() {
  console.error(
    'Usage: node deploy/smoke-test.mjs <base-url> [--insecure] [--target=<url>] [--timeout=<seconds>]',
  )
}

function option(name, fallback) {
  const prefix = `--${name}=`
  const match = args.find((arg) => arg.startsWith(prefix))
  return match === undefined ? fallback : match.slice(prefix.length)
}

if (args.includes('--help') || args.includes('-h')) {
  usage()
  process.exit(0)
}

const positional = args.filter((arg) => !arg.startsWith('--'))
const rawBaseUrl = positional[0] ?? process.env['STACKSCAN_URL']

if (!rawBaseUrl) {
  usage()
  process.exit(2)
}

let origin
try {
  const parsed = new URL(rawBaseUrl)
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('base URL must use http:// or https://')
  }
  origin = parsed.origin
} catch (error) {
  console.error(`Invalid base URL: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(2)
}

const insecure = args.includes('--insecure')
const target = option('target', 'https://example.com')
const timeoutSeconds = Number.parseInt(option('timeout', '90'), 10)

if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0) {
  console.error('--timeout must be a positive number of seconds')
  process.exit(2)
}

if (insecure) {
  // Only for the local rehearsal, where Caddy uses its internal CA. The warning
  // Node prints is intentional: this must never be used against a real domain.
  process.env['NODE_TLS_REJECT_UNAUTHORIZED'] = '0'
}

const cookies = new Map()

function captureCookies(response) {
  const values =
    typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : []

  for (const value of values) {
    const pair = value.split(';', 1)[0]
    if (!pair) continue
    const separator = pair.indexOf('=')
    if (separator <= 0) continue
    cookies.set(pair.slice(0, separator), pair)
  }
}

async function request(path, init = {}) {
  const headers = { ...(init.headers ?? {}) }
  if (cookies.size > 0) {
    headers['Cookie'] = [...cookies.values()].join('; ')
  }

  const response = await fetch(new URL(path, origin), {
    ...init,
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(20_000),
  })
  captureCookies(response)

  const text = await response.text()
  let body
  try {
    body = JSON.parse(text)
  } catch {
    body = undefined
  }

  return { response, body, text }
}

function fail(message) {
  throw new Error(message)
}

async function main() {
  console.log(`StackScan smoke test -> ${origin}`)
  console.log(`Scan target: ${target}`)

  const health = await request('/health')
  if (health.response.status !== 200 || health.body?.status !== 'ok') {
    fail(`liveness failed: HTTP ${health.response.status}`)
  }
  console.log('ok  liveness')

  const ready = await request('/health/ready')
  if (ready.response.status !== 200 || ready.body?.status !== 'ok') {
    fail(`readiness failed: HTTP ${ready.response.status} ${ready.text.slice(0, 200)}`)
  }
  console.log('ok  readiness (PostgreSQL and Redis)')

  const created = await request('/api/v1/scans', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'WEBSITE', target }),
  })

  if (created.response.status !== 202) {
    fail(`scan creation failed: HTTP ${created.response.status} ${created.text.slice(0, 200)}`)
  }

  const id = created.body?.id
  if (typeof id !== 'string' || id.length === 0) {
    fail('scan creation returned no id')
  }
  console.log(`ok  scan created (${id})`)

  const deadline = Date.now() + timeoutSeconds * 1_000
  let report

  while (Date.now() < deadline) {
    await delay(2_000)
    report = await request(`/api/v1/scans/${encodeURIComponent(id)}`)

    if (report.response.status !== 200) {
      fail(`report read failed: HTTP ${report.response.status}`)
    }

    const status = report.body?.status
    if (status === 'COMPLETED' || status === 'FAILED') break
    console.log(`    ${status}`)
  }

  if (report?.body?.status !== 'COMPLETED') {
    const status = report?.body?.status ?? 'TIMEOUT'
    const detail = report?.body?.error?.message ?? report?.text?.slice(0, 200) ?? ''
    fail(`scan did not complete: ${status} ${detail}`)
  }

  const detections = Array.isArray(report.body.detections) ? report.body.detections.length : 0
  console.log(`ok  scan completed with ${detections} detection(s)`)
  console.log('Smoke test passed.')
}

main().catch((error) => {
  console.error(`FAIL ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
