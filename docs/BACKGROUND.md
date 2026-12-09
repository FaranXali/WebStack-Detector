# Background processing

Phase 6 turns the synchronous scanners into a persisted, asynchronous scan lifecycle:

```text
POST /api/v1/scans ──▶ PostgreSQL PENDING ──▶ BullMQ job ──▶ worker
                                                                 │
                          GET /api/v1/scans/:id ◀── COMPLETED / FAILED
```

The scanners themselves did not change. The worker calls the same `scanWebsite` and `scanGitHub`
functions the preview endpoints call, through the same cached detection service, so a queued scan and
a preview produce identical detections from identical input.

- Endpoints: `POST /api/v1/scans`, `GET /api/v1/scans`, `GET /api/v1/scans/:id`
- Code: [`apps/api/src/routes/scans.ts`](../apps/api/src/routes/scans.ts),
  [`apps/api/src/services/scans.ts`](../apps/api/src/services/scans.ts),
  [`apps/api/src/worker/`](../apps/api/src/worker/)
- Contracts: [`packages/shared/src/scans.ts`](../packages/shared/src/scans.ts)

## Why a queue

A scan can take tens of seconds: a page fetch plus up to ten stylesheets, or up to 42 GitHub API
requests. Holding an HTTP request open for that is fragile — a proxy timeout leaves the client with
nothing, a deploy kills the request mid-scan, and there is no record of what happened. With a queue:

- the API answers in milliseconds with a scan id;
- the work survives an API restart, because the job is in Redis;
- retries are explicit rather than accidental;
- failures are stored on the scan, so a report can explain itself.

## Endpoints

### `POST /api/v1/scans`

```http
POST /api/v1/scans
Content-Type: application/json

{ "type": "WEBSITE", "target": "https://example.com" }
```

`type` is `WEBSITE` or `GITHUB`; `target` is a URL or a GitHub repository URL. Unknown fields are
rejected. Response:

```http
HTTP/1.1 202 Accepted
Location: /api/v1/scans/cmx21ft0900000wuvtptqvi28
Cache-Control: no-store
Set-Cookie: stackscan_guest=…; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000

{
  "id": "cmx21ft0900000wuvtptqvi28",
  "type": "WEBSITE",
  "status": "PENDING",
  "target": "https://example.com/",
  "createdAt": "2026-11-29T16:12:56.543Z",
  "statusUrl": "/api/v1/scans/cmx21ft0900000wuvtptqvi28"
}
```

Validation is split deliberately:

- The route performs **syntax-only** validation (`parseTargetUrl` for websites,
  `parseRepositoryUrl` for repositories) so a malformed target never creates a row.
- The worker performs the **authoritative** validation: DNS resolution, private-address checks and
  redirect re-validation at connection time, when the DNS answer is current. Doing this in the route
  would check an address that may already have changed by the time the worker connects.

Rate limit: 10 requests per minute per client IP. Scanning is expensive and shares one GitHub quota.

If Redis cannot accept the job, the scan is immediately marked `FAILED` with code
`queue_unavailable` and the endpoint returns `503`. A `PENDING` row with no job would otherwise poll
forever.

### `GET /api/v1/scans/:id`

Returns the persisted report: target, timestamps, coverage metadata, failure (if any) and
detections with evidence. The response is always `Cache-Control: no-store`.

While the scan is `PENDING` or `PROCESSING` the response also carries `Retry-After: 2`, so a client
polls at a sane interval instead of in a tight loop. Rate limit: 120 requests per minute.

### `GET /api/v1/scans`

Guest-scoped history, newest first.

```http
GET /api/v1/scans?limit=20&cursor=cmx21ft0900000wuvtptqvi28
```

| Parameter | Rules                                                     |
| --------- | --------------------------------------------------------- |
| `limit`   | integer 1–50, default 20                                  |
| `cursor`  | a scan id from the previous page's `nextCursor`; optional |

```json
{
  "scans": [
    {
      "id": "cmx21ft0900000wuvtptqvi28",
      "type": "WEBSITE",
      "status": "COMPLETED",
      "target": "https://example.com/",
      "createdAt": "2026-11-29T16:12:56.543Z",
      "completedAt": "2026-11-29T16:12:57.207Z",
      "detectionCount": 2,
      "errorCode": null
    }
  ],
  "nextCursor": null
}
```

A summary deliberately omits detections: a history row needs a count, not the whole report. The
query orders by `(createdAt desc, id desc)` and the cursor is the last id of the page, so a scan
created between two page requests cannot shift the next page. A cursor that belongs to another guest
yields an empty page rather than another owner's rows.

No cookie returns `{ "scans": [], "nextCursor": null }` with `200`: there is no history yet, and the
list endpoint does not create a cookie just to render an empty state. Unknown query parameters and an
invalid limit are `400 invalid_request`. Responses are `Cache-Control: no-store` because a new scan or
a status change must be visible immediately; only full terminal reports use the Redis cache.

## Ownership: session, then guest cookie

A scan has exactly one owner: an account (`userId`) or a browser (`guestId`). Routes resolve in this
order:

1. A valid `stackscan_session` session → `{ kind: 'user', userId }`.
2. A valid `stackscan_guest` cookie → `{ kind: 'guest', guestId }`.
3. `POST /scans` only: issue a new guest id and cookie.

The guest cookie remains the fallback when no session exists, including after sign-out:

| Property | Value                                        |
| -------- | -------------------------------------------- |
| Name     | `stackscan_guest`                            |
| Value    | 32 random bytes, hex-encoded (64 characters) |
| Flags    | `HttpOnly`, `SameSite=Lax`, `Path=/`         |
| `Secure` | enabled in production only                   |
| Lifetime | one year                                     |

There is no payload to sign: the token itself is the lookup key, and guessing 256 bits is not
feasible. Sessions use the same idea with a stronger property: only a SHA-256 hash of the cookie token
is stored, so a database read cannot be replayed as a login.

`GET` filters by `(id, owner)` in the query, so another owner's scan is indistinguishable from a
missing one — both return `404 not_found`. A malformed id or a missing cookie takes the same path, so
there is nothing to enumerate.

The cached report key includes the owner namespace (`stackscan:scan:user:<userId>:<scanId>` or
`stackscan:scan:guest:<guestId>:<scanId>`). Without that, two owners polling the same scan id would
share a cache entry; the key makes a cross-owner leak impossible even if an id leaks.

At sign-in the browser's guest scans move to the account in one `UPDATE`; the old guest cookie no
longer owns them. See [`AUTH.md`](AUTH.md).

## Scan lifecycle

```text
                 POST
                  │
                  ▼
              ┌─────────┐   worker claims   ┌────────────┐
              │ PENDING │──────────────────▶│ PROCESSING │
              └────┬────┘                   └──────┬─────┘
                   │                               │
      enqueue fails│                     success   │   permanent error
                   ▼                     or last   │   or final attempt
              ┌─────────┐                  retry   ▼
              │ FAILED  │◀─────────────────────────┤
              └─────────┘                          │
                   ▲                               ▼
                   └────────────────────────── ┌───────────┐
                                               │ COMPLETED │
                                               └───────────┘
```

| Transition               | Written by    | Effect                                                                    |
| ------------------------ | ------------- | ------------------------------------------------------------------------- |
| `→ PENDING`              | API           | Row created with target and guest owner                                   |
| `PENDING → PROCESSING`   | worker        | `startedAt` set once and preserved across retries; previous error cleared |
| `PROCESSING → COMPLETED` | worker        | Detections and metadata written in one transaction; `completedAt` set     |
| `→ FAILED`               | worker or API | `errorCode` and bounded `error` message; `completedAt` set                |

`claimScan` refuses a scan that is already `COMPLETED` or `FAILED`, so a redelivered job after a
worker crash is a no-op rather than duplicate work. `failScan` uses `status != COMPLETED`, so a late
failure cannot overwrite a finished report.

## Retries

Jobs run three times with exponential backoff starting at 5 seconds (5 s, then 10 s). The processor
classifies every failure before deciding:

| Failure                                                       | Retried? | Why                                                        |
| ------------------------------------------------------------- | -------- | ---------------------------------------------------------- |
| `AppError` with a 4xx status                                  | no       | The input or target is wrong; repeating it changes nothing |
| `github_rate_limited`, `github_auth_failed`, `repo_not_found` | no       | A reset window measured in minutes/hours outlasts seconds  |
| `AppError` with a 5xx status (e.g. scanner timeout)           | yes      | Transient network condition                                |
| Unexpected error                                              | yes      | May be a dropped connection or a database restart          |

The website fetcher preserves a target's 4xx as the `AppError` status, so a page that answers `403` or
`404` is recorded as failed on the first attempt; a target 5xx stays a retryable `502`.

A permanent failure is marked `FAILED` immediately and rethrown as a `PermanentScanError`; the worker
maps that to BullMQ's `UnrecoverableError`, so BullMQ does not schedule the remaining attempts. A
transient failure is rethrown unchanged until the final attempt, where the scan is marked `FAILED`.

The worker claims the scan, so the same scan cannot be processed by two workers concurrently. A
stalled worker releases its lock after 120 seconds and BullMQ re-queues the job once
(`maxStalledCount: 1`).

## What is persisted

Two shapes exist on purpose:

- **Preview** (`POST /api/v1/preview/*`) returns the full engine output, including each evidence
  item's scoring `weight` and correlation `group`. Nothing is stored.
- **Report** (`GET /api/v1/scans/:id`) returns what a historical report needs to explain itself:
  detection, version, confidence score and level, and evidence type, source, rule description and
  matched value. The scoring internals are dropped; they are not needed to display a report and
  would fossilise an implementation detail.

Coverage is stored as typed JSONB in `Scan.metadata`, discriminated by `kind`:

- `WEBSITE`: requested/final URL, status, content type, redirects, scripts, stylesheets inspected,
  warnings, duration.
- `GITHUB`: repository URL, owner/repo, default branch, language, analyzed files, skipped count, tree
  truncation, warnings, duration.

The schema is validated when writing and when reading. An unrecognised JSON shape becomes `null`
instead of crashing a report.

## Report cache

A terminal report is cached in Redis for 60 seconds. Only `COMPLETED` and `FAILED` reports are
cached: an in-progress report changes too quickly for a cache to be useful or safe.

- Key: `stackscan:scan:<owner>:<scanId>`, where owner is `user:<userId>` or `guest:<guestId>`
- The worker deletes the key after completing or failing a scan, so a poller cannot see the previous
  state for the remaining TTL.
- Every cache operation fails open. Redis being down costs a PostgreSQL read, never a failed request.
  A cache read or write has a one-second timeout.

## Retention

A BullMQ job scheduler registered by the worker runs daily at 03:00 (`0 3 * * *`, server local time)
and deletes scans created more than 30 days ago. `Scan → Detection → Evidence` cascades, so one
`DELETE` removes all per-scan data while the technology and fingerprint catalogue is untouched.

The scheduler id is `daily-retention`, so re-registering it on every worker start is idempotent.
Retention is housekeeping: if registering the schedule fails, the worker logs a warning and still
processes scans.

## Running the worker

```powershell
npm run dev            # API + worker + web together
npm run dev:worker     # worker alone (tsx watch)
npm run start:worker   # worker without watch, for a deployed process
```

The worker is a **separate process** from the API. It shares the same validated configuration, the
same Prisma database and the same Redis instance, and it loads fingerprint rules from PostgreSQL like
the API does. `WORKER_CONCURRENCY` (1–10, default 1) controls how many scans one worker runs at once.
The default is deliberately low: without `GITHUB_TOKEN`, GitHub allows only 60 requests per hour and
one scan can use up to 42.

SIGINT/SIGTERM close the worker gracefully: BullMQ waits for the active job before the worker closes
its database connection, so a deploy does not truncate a report halfway through persistence.

## Errors and observability

Failure codes stored on the scan are the same codes the scanners already use, plus
`queue_unavailable` and `scan_failed` for unexpected errors:

| Code                  | Meaning                                                     |
| --------------------- | ----------------------------------------------------------- |
| `invalid_url`         | Target syntax is wrong                                      |
| `blocked_target`      | Private/reserved address or disallowed port                 |
| `host_not_found`      | DNS resolution failed                                       |
| `repo_not_found`      | GitHub repository does not exist                            |
| `repo_private`        | Private repositories are out of scope                       |
| `github_rate_limited` | GitHub quota exhausted for a window longer than the retries |
| `github_auth_failed`  | Configured token was rejected                               |
| `queue_unavailable`   | Redis could not accept the job                              |
| `scan_failed`         | Unexpected failure on the final attempt                     |

Messages are bounded (300 characters), whitespace-collapsed and never contain a stack trace. The
worker logs `job completed`, `job failed` (including the BullMQ error type) and `retention pass
finished` with the job id, which matches the scan id.

## Tests

```powershell
npm test        # unit tests: processor classification, routes, metadata mapping
npm run test:db # lifecycle, ownership, idempotent completion, retention
```

Offline tests cover claim/complete/fail orchestration, permanent versus transient classification,
owner-scoped cache invalidation, route validation, cookie issuance, 404 for another guest, polling
headers and the queue-unavailable path. Database tests prove the state transitions, that a repeated
completion replaces rather than duplicates detections, that a late failure cannot overwrite a
completed scan, and that retention deletes only old scans and cascades their results.

Live end-to-end verification (PostgreSQL, Redis, API and worker running) produced:

| Target                                                   | Result                                                                                 |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `https://nextjs.org`                                     | `COMPLETED` in 664 ms; Tailwind CSS (MEDIUM), Next.js (LOW), 0 warnings                |
| `https://github.com/vercel/nextjs-subscription-payments` | `COMPLETED` in 2.9 s; 24 files, 35 skipped; Tailwind CSS (HIGH), Next.js 14.2.3, React |
| `https://does-not-exist-stackscan.invalid`               | `FAILED` with `host_not_found`; worker logged `UnrecoverableError`, no retry           |
| Same scan id from a different guest cookie               | `404 {"error":{"code":"not_found"}}`                                                   |
| Same scan id from another account                        | `404 {"error":{"code":"not_found"}}`                                                   |
| PDF requested before the scan completes                  | `409 {"error":{"code":"report_not_ready"}}`                                            |

## Known limitations

- **Guest ownership is not authentication.** Clearing the cookie loses access to guest scans; sharing
  the cookie shares them. Signing in with Google, when configured, moves those scans to the account
  and future scans are account-owned. Sessions are opaque and server-side, but there is no device
  management or session list UI.
- **PDF export is functional, not branded.** Standard Helvetica/Courier fonts and WinAnsi mean a
  non-Latin character becomes `?`; the web report remains the lossless view.
- **No cancellation.** A queued or running scan cannot be stopped from the API.
- **At-least-once delivery.** BullMQ may redeliver a job after a crash. Processing is idempotent, so
  the result is stable, but the scanner may run twice.
- **Single queue.** Scans and retention share `stackscan-scans`; at current volume that is simpler
  than separate queues with separate failure modes.
- **Cache is not authoritative.** Redis is a read-through cache only; PostgreSQL is the source of
  truth and every report can be rebuilt after a Redis flush.
- **GitHub quota is global.** All users share the token's or the server IP's anonymous quota. The
  worker concurrency default reduces, but does not remove, burst pressure.
- **Previews still exist.** They are synchronous and stateless by design; the web client uses the
  persisted endpoints, and the previews remain available for one-off API use.
- **History has no realtime channel.** The list reflects the database when requested; a running scan's
  count changes only on the next load or refresh, while the report page polls its single scan.
