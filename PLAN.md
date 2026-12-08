# StackScan — Development Plan

Phase tracker derived from [`docs/PROJECT_BLUEPRINT.md`](docs/PROJECT_BLUEPRINT.md) §7.
Statuses are only updated when acceptance criteria for the phase are actually met.

| Phase | Name                                        | Status                   |
| ----- | ------------------------------------------- | ------------------------ |
| 0     | Planning                                    | Complete (specification) |
| 1     | Project setup and environment configuration | Complete                 |
| 2     | Database                                    | Complete                 |
| 3     | Fingerprint engine                          | Complete                 |
| 4     | Website scanner                             | Complete                 |
| 5     | GitHub analyzer                             | Complete                 |
| 6     | Background processing                       | Complete                 |
| 7     | Frontend                                    | **Complete**             |
| 8     | Chrome extension                            | **Complete**             |
| 9     | Authentication and reports                  | **Complete**             |
| 10    | Testing and QA                              | **Complete**             |
| 11    | Deployment                                  | **Complete**             |

---

## Phase 1 — Project setup and environment configuration

**Objective:** a running, reproducible development environment — nothing about detection yet.

### Work items

- [x] Monorepo with npm workspaces (`apps/web`, `apps/api`, `packages/shared`)
- [x] Shared TypeScript configuration and quality gates (ESLint, Prettier, Vitest)
- [x] PostgreSQL and Redis via Docker Compose with healthchecks
- [x] Fastify application factory, typed environment contract, structured logging
- [x] Baseline HTTP hardening: security headers, CORS allowlist, rate limiting
- [x] `GET /health` liveness and `GET /health/ready` dependency readiness
- [x] Prisma 7 configured for PostgreSQL (schema models deferred to Phase 2)
- [x] Design-token layer, application shell and the System status screen
- [x] Tests covering health contracts and environment validation
- [x] Documentation: README, architecture, development guide

### Acceptance criteria

- [x] Clean `npm install` with no unmet peer dependencies.
- [x] `npm run typecheck` and `npm run lint` pass with zero errors.
- [x] `npm test` passes.
- [x] `docker compose ps` reports PostgreSQL and Redis as healthy.
- [x] `/health` returns 200; `/health/ready` returns 200 with both dependencies up.
- [x] Stopping Redis makes `/health/ready` return 503 while `/health` still returns 200.
- [x] `prisma validate` passes and the client generates; readiness performs a real query.
- [x] The web app renders live status from the API, is keyboard accessible and responsive.
- [x] No secrets committed; `.env.example` documents every required variable.

### Explicitly out of scope in Phase 1

Database models and migrations (Phase 2), fingerprint logic (Phase 3), scanners (Phases 4–5),
queues and workers (Phase 6), product pages and routing (Phase 7), authentication and PDF export
(Phase 9).

---

## Phase 2 — Database

**Objective:** a working PostgreSQL database that models every blueprint entity, enforces its rules,
and can be migrated, seeded and tested reproducibly — still no detection logic.

### Work items

- [x] Prisma schema for all nine blueprint models (`User`, `Scan`, `Technology`, `Category`,
      `Subcategory`, `TechnologyCategory`, `Fingerprint`, `Detection`, `Evidence`)
- [x] Enums for scan type/status, confidence, fingerprint type/source and evidence type
- [x] Relationships with explicit delete behaviour (cascade per-scan data, restrict catalogue rows,
      null evidence links when a rule is deleted)
- [x] Initial migration committed; CHECK constraints for owner XOR and confidence range appended as
      SQL because Prisma cannot express them
- [x] Indexes for dashboards, polling, evidence lookup and the 30-day retention sweep
- [x] Idempotent seed: 26 technologies, 9 categories, 11 subcategories, one classification each
- [x] Database integration tests in a separate `stackscan_test` database and `npm run test:db`
- [x] Documentation: `docs/DATABASE.md`, architecture data-model section, development workflow

### Acceptance criteria

- [x] `npm run db:validate` passes and the client generates without warnings.
- [x] `npm run db:migrate` applies the initial migration to a clean database.
- [x] Both CHECK constraints exist in PostgreSQL and reject invalid writes.
- [x] `npm run db:seed` is safe to run twice and produces identical counts.
- [x] `npm run test:db` passes against `stackscan_test`, including cascade and restrict behaviour.
- [x] `npm test` still passes without PostgreSQL running.
- [x] `npm run typecheck`, `npm run lint` and `npm run format:check` pass.
- [x] No detection rules, scans or fabricated records are seeded.

### Explicitly out of scope in Phase 2

Fingerprint rules and matching (Phase 3), scanners (Phases 4–5), the scheduled 30-day deletion job
(Phase 6), product pages (Phase 7), authentication and report export (Phase 9), and any migration of
the `TechnologyCategory` subcategory/category consistency rule into a composite foreign key.

---

## Phase 3 — Fingerprint engine

**Objective:** one pure, shared, rule-based engine that turns normalized observations into
confidence-scored detections with evidence and honest versions — still without fetching anything.

### Work items

- [x] Shared observation/result contract in `packages/shared/src/detection.ts` (8 mechanisms)
- [x] Strict Zod discriminated union for rule configuration, validated on seed and on load
- [x] Pure engine modules: normalization and caps, per-mechanism matchers, weighted scoring,
      grouping, version extraction and conflict detection
- [x] Confidence model: HIGH ≥ 70, MEDIUM ≥ 40, LOW ≥ 1; best weight per group; capped at 100
- [x] Versions only from pinned values; distinct candidates produce `null` + `conflict`, never a guess
- [x] Rule catalogue: 92 rules covering all 26 seeded technologies, source-tagged `WEBSITE`,
      `GITHUB` or `BOTH`
- [x] Idempotent fingerprint seeding wired into `npm run db:seed`; `enabled` preserved on reseed
- [x] DB rule loader that reports invalid rows instead of failing a scan
- [x] ESLint boundary: the engine cannot import Fastify, Prisma, Redis, BullMQ or Node I/O
- [x] Tests: schema, matcher, normalization, versions, confidence, engine, one fixture per rule,
      ten whole-stack scenarios, and 4 database tests for seeding and loading
- [x] Documentation: `docs/FINGERPRINTS.md`, architecture boundary, development workflow

### Acceptance criteria

- [x] All 26 technologies have at least one validated rule and one passing fixture.
- [x] Every catalogue rule has exactly one fixture; the suite fails if one is missing.
- [x] Empty, plain and generic-class observations produce zero detections.
- [x] Versions appear only when captured; conflicts are explicit and unresolved.
- [x] The engine performs no I/O and imports no infrastructure (enforced by lint).
- [x] `npm run db:seed` twice produces 92 fingerprints and 26 technologies with no duplicates.
- [x] `npm test` passes with no infrastructure (221 tests); `npm run test:db` passes (14 tests).
- [x] `npm run typecheck`, `npm run lint` and `npm run format:check` pass.

### Explicitly out of scope in Phase 3

Website fetching and SSRF protection (Phase 4), GitHub API access and rate-limit handling (Phase 5),
queue workers (Phase 6), product pages and scan reports (Phase 7), authentication and PDF export
(Phase 9), and precision/recall measurement against a labelled corpus (Phase 10).

---

## Phase 4 - Website scanner

**Objective:** a single-page, SSRF-safe scanner that extracts normalized evidence and runs it through
the Phase 3 engine, without crawling, queueing or persisting anything.

### Work items

- [x] URL policy: http(s) only, no credentials, ports 80/443, IPv4/IPv6 blocklists, all DNS answers
      checked, hostname normalization, IPv4-mapped IPv6 handling
- [x] Safe fetcher: validation-pinned undici lookup, manual redirects with re-validation, HTTPS
      downgrade refusal, per-request (8 s) and total (20 s) deadlines, streamed byte caps
      (1 MB document, 500 KB CSS), content-type allowlist, descriptive User-Agent
- [x] Observation extraction: headers, raw HTML, resolved `<script src>`, `<link rel=stylesheet>`,
      `<base href>`, deduplication, `set-cookie` excluded
- [x] Stylesheet inspection: at most 10 bodies fetched so content rules can match; failures become
      warnings while the asset reference remains evidence
- [x] Engine integration: rule loading from PostgreSQL, cached compiled engine, explicit
      `503 rules_unavailable` when the catalogue is empty or unreadable
- [x] `POST /api/v1/preview/website`: Zod-validated body, per-route rate limit, synchronous,
      stateless response
- [x] Tests: URL policy, fetcher (including a real loopback server for the pinned transport),
      extractor, end-to-end fixture scan, detection service caching, route validation and limits
- [x] Documentation: `docs/SCANNER.md`, architecture boundary, README and development workflow
- [x] Fixed the rate-limit error builder to throw an `Error` with `statusCode`, so throttled requests
      return the standard envelope instead of a 500

### Acceptance criteria

- [x] `POST /api/v1/preview/website` returns detections and evidence for a real public page.
- [x] A fixture page with Next.js and Tailwind evidence detects both; a plain page detects nothing.
- [x] Loopback, link-local metadata, private ranges, mixed DNS answers, disallowed ports and
      HTTPS-to-HTTP redirects are rejected.
- [x] Redirects are re-validated hop by hop; the validated address is pinned for the connection.
- [x] Oversized documents and stylesheets are refused; stylesheet failures do not fail the scan.
- [x] Nothing is written to the database; repeated scans leave row counts unchanged.
- [x] `npm test` passes with no infrastructure (278 tests); `npm run test:db` passes (14 tests).
- [x] `npm run typecheck`, `npm run lint` and `npm run format:check` pass.
- [x] Manual verification: `example.com` returned an empty detection list, `nextjs.org` reported
      Next.js and Tailwind CSS, and blocked targets returned `blocked_target`.

### Explicitly out of scope in Phase 4

JS execution / headless browsers, full-site crawling, persistence of scans or detections, queue
workers and polling (Phase 6), authentication (Phase 9), GitHub analysis (Phase 5), and labelled
corpus accuracy measurement (Phase 10). Inline `<style>` blocks cannot be represented as a
`CSS_SOURCE` observation without inventing a URL, so they are not inspected.

---

## Phase 5 - GitHub analyzer

**Objective:** analyze a public GitHub repository without cloning it, turn its manifests, configuration
and source files into the same normalized observations, and run them through the Phase 3 engine.

### Work items

- [x] Repository URL parser: HTTPS `github.com` roots only, optional `www`/`.git`/query/fragment,
      reserved-name and owner/repo validation, branch and file links rejected with a hint
- [x] GitHub REST client: fixed `api.github.com` origin, API version and User-Agent headers, optional
      bearer token, one same-host redirect, per-request timeout and streamed response cap, Zod
      validation of every payload, explicit error mapping
- [x] File selection: manifests first, then configuration, then entry-point source; exclusions for
      vendored/build/test/lock/binary files; caps of 40 files, 10 manifests, 15 configs, 20 source
      files, 256 KB per file and 2 MB combined
- [x] Extraction: `package.json`, `composer.json`, `requirements.txt`, `pyproject.toml`, `Pipfile`,
      `pom.xml`, Gradle; path-only configuration; compose line evidence; JS/TS/Python/Java/Kotlin/PHP
      imports; deduplication and observation caps
- [x] Secret handling: only allowlisted `.env` keys are read; credentials, query strings and fragments
      are stripped from connection URLs; compose lines containing secrets or URLs are dropped
- [x] Orchestration: metadata, private-repository rejection, recursive tree, four concurrent file
      downloads, 30 s total deadline, ordered results, partial-coverage warnings and a 10-warning bound
- [x] Engine integration: `scanGitHub` on the cached detection service; `GITHUB_TOKEN` wired from
      validated configuration; token never logged or placed in a URL
- [x] `POST /api/v1/preview/github`: strict body validation, per-route rate limit, synchronous and
      stateless response
- [x] Tests: URL parsing, transport, client, selection, every parser, `.env` redaction, end-to-end
      fixture repository, private/rate-limit/deadline paths, route validation and limits
- [x] Documentation: `docs/GITHUB.md`, architecture boundary, README and development workflow

### Acceptance criteria

- [x] A fixture repository with Next.js, React, Tailwind CSS, Node and PostgreSQL evidence detects
      exactly those five technologies; a README-only repository detects nothing.
- [x] `.env` credentials never appear in the serialized scan result; compose secret lines are dropped.
- [x] Private repositories, invalid URLs, missing repositories, rate limits and authentication
      failures return their documented error codes.
- [x] Same-host redirects are followed; off-host redirects, oversized files and truncated trees are
      handled without inventing detections.
- [x] Nothing is cloned, executed or written to disk; nothing is persisted.
- [x] `npm test` passes with no infrastructure (367 tests); `npm run test:db` passes (14 tests).
- [x] `npm run typecheck`, `npm run lint` and `npm run format:check` pass.
- [x] Manual verification: `POST /api/v1/preview/github` analyzed
      `https://github.com/vercel/nextjs-subscription-payments` with anonymous GitHub access in 3.0 s:
      24 files analyzed, Tailwind CSS (HIGH), Next.js 14.2.3 and React detected, and 3 warnings
      (no token, archived repository, 35 files skipped by the source-file budget).

### Explicitly out of scope in Phase 5

Private repositories, cloning, ZIP uploads, code execution, lockfile parsing, full source indexing,
persisting scans or detections (Phase 6), report pages (Phase 7), authentication (Phase 9), and
precision/recall measurement against a labelled corpus (Phase 10).

---

## Phase 6 - Background processing

**Objective:** turn the synchronous scanners into a persisted, asynchronous scan lifecycle: the API
accepts a scan, a worker performs it, and the owner polls a report that survives restarts.

### Work items

- [x] BullMQ queue with a lazy producer connection, a five-second enqueue deadline and job id = scan
      id; the job payload carries only `{ scanId }`, so a queue entry cannot name an arbitrary target
- [x] Separate worker process (`src/worker/`) with configurable `WORKER_CONCURRENCY` (1–10, default 1),
      a 120-second lock, stall detection and SIGINT/SIGTERM shutdown that waits for the active scan
- [x] Migration `20261129160133_scan_lifecycle`: `Scan.errorCode`, `Scan.error`, `Scan.metadata` JSONB
- [x] Database lifecycle: `createScan`, owner-filtered `getScanForGuest`, `claimScan`,
      transactional/idempotent `completeScan`, `failScan`, `deleteScansOlderThan`
- [x] Typed persistence mapping: evidence without scoring weights/groups, discriminated coverage
      metadata, Zod validation on read so an unknown JSON shape becomes `null`
- [x] Processor that claims a scan, routes to the website or GitHub scanner, persists the result and
      classifies failures as permanent or transient; three attempts with 5 s exponential backoff and
      `UnrecoverableError` for permanent failures
- [x] Guest ownership: 32-byte HttpOnly `stackscan_guest` cookie (SameSite=Lax, Secure in production,
      one year); another guest's scan is `404 not_found`
- [x] `POST /api/v1/scans` (202, `Location`, syntax-only validation, 10/min) and
      `GET /api/v1/scans/:id` (ownership filter, `no-store`, `Retry-After: 2` while pending, 120/min)
- [x] Redis report cache for terminal reports (60 s, owner-scoped key, invalidated by the worker,
      fail-open with a one-second timeout)
- [x] `queue_unavailable`: a failed enqueue marks the scan `FAILED` and returns `503` instead of
      leaving a row that polls forever
- [x] Daily retention scheduler at 03:00 that deletes scans older than 30 days; catalogue untouched
- [x] Tests: processor classification and cache invalidation, scan routes and cookies, metadata
      mapping, worker configuration, database lifecycle, ownership, idempotency and retention
- [x] Documentation: `docs/BACKGROUND.md`, README, architecture, development, database, scanner and
      GitHub cross-references

### Acceptance criteria

- [x] `POST /api/v1/scans` returns `202` with a status URL and a guest cookie, and persists a
      `PENDING` row before enqueueing.
- [x] `GET /api/v1/scans/:id` reports `PENDING`/`PROCESSING` with `Retry-After`, then `COMPLETED` or
      `FAILED`; the report includes target, timestamps, metadata, detections and evidence.
- [x] Another guest receives `404 not_found` for the same scan id, with no indication it exists.
- [x] A completed scan is not reprocessed; a repeated completion replaces detections instead of
      duplicating them; a late failure cannot overwrite a completed report.
- [x] Permanent failures are stored and not retried; transient failures are retried up to three
      attempts and stored on the final one.
- [x] A Redis outage during enqueue returns `503 queue_unavailable` and leaves a visible `FAILED` scan.
- [x] Terminal reports are cached for 60 s under an owner-scoped key and invalidated when the worker
      finishes.
- [x] The daily retention job deletes scans older than 30 days and cascades detections and evidence.
- [x] `npm test` passes with no infrastructure (398 tests); `npm run test:db` passes (24 tests).
- [x] `npm run typecheck`, `npm run lint` and `npm run format:check` pass.
- [x] Manual verification with PostgreSQL, Redis, API and worker running: - `https://nextjs.org` completed in 664 ms with Tailwind CSS (MEDIUM) and Next.js (LOW); - `https://github.com/vercel/nextjs-subscription-payments` completed in 2.9 s with Tailwind CSS
      (HIGH), Next.js 14.2.3 and React, 24 files analyzed and 35 skipped; - `https://does-not-exist-stackscan.invalid` failed with `host_not_found`; the worker logged
      `UnrecoverableError` and did not retry; - PostgreSQL held the expected detections, evidence and metadata; Redis held the report cache
      keys and the `daily-retention` scheduler.

### Explicitly out of scope in Phase 6

Authentication and account-owned scans (Phase 9), scan cancellation, priority or per-user queues,
realtime push (polling only), UI for scans and reports (Phase 7), production deployment and metrics
(Phase 11), and public shareable reports.

---

## Phase 7 - Frontend

**Objective:** turn the persisted scan API into a real product surface: a landing page that starts a
scan, a report that shows detections and their evidence, guest history, and navigation that behaves
like a browser application rather than a single page.

### Work items

- [x] `GET /api/v1/scans?limit=&cursor=`: guest-scoped history with strict query validation, a stable
      `(createdAt desc, id desc)` order, an id cursor and `nextCursor`, summaries with detection counts
      and failure codes, `Cache-Control: no-store`, and an empty page when no cookie exists
- [x] Composite index `Scan(guestId, createdAt)` replacing the single-column guest index, in migration
      `20261201141950_scan_history_index`
- [x] `ScanService.list` and `listScansForGuest`; history deliberately bypasses the Redis report cache
- [x] `react-router-dom` 7 with `BrowserRouter`, a route table and an `AppShell` that renders an
      `Outlet`
- [x] Navigation: desktop rail and mobile bar sharing three destinations (Scan, History, System) with
      active state and a skip link
- [x] Typed API client (`createScan`, `getScan`, `listScans`, `fetchSystemOverview`), `ApiRequestError`
      and gateway-aware error messages
- [x] Landing page with the scan form (website or public repository), target validation feedback,
      five recent guest scans and a factual coverage summary
- [x] Report page: status band, live elapsed time, polling without invented percentages, detections
      with version, confidence word/score, expandable evidence, coverage metadata, warnings, timeline
      and an explicit failure state
- [x] History page: 20-row pages with a cursor-backed “Load more”, refresh, empty state and a link to
      the scan form
- [x] Not-found route, per-page document titles and route-level retry behaviour
- [x] Web tests in jsdom: routing, form request/error, report states, evidence expansion, coverage
      warnings, GitHub coverage, failure rendering, 404, history pagination and the empty state
- [x] Documentation: `docs/FRONTEND.md`; README, architecture, development, database and background
      updates

### Acceptance criteria

- [x] Submitting the form creates a scan, navigates to `/scans/:id`, and the report leaves `PENDING`
      for a terminal state without a page reload.
- [x] A completed report lists each technology with its version (or an explicit “not identified”),
      confidence word and score, and the exact evidence that produced it.
- [x] A failed scan renders its stored code and message; it is never shown as an empty success.
- [x] A scan owned by another browser, or a deleted scan, returns `404` and the page explains it
      without pretending to be pending.
- [x] History lists only this guest's scans, newest first, and pages with a cursor rather than an
      offset.
- [x] The layout is responsive, keyboard navigable, and colour is never the only status signal.
- [x] `npm test` passes with no infrastructure (415 tests); `npm run test:db` passes (29 tests).
- [x] `npm run typecheck`, `npm run lint` and `npm run format:check` pass.
- [x] Manual verification in a browser: `https://nextjs.org` completed in 739 ms with Tailwind CSS
      (MEDIUM 40/100) and Next.js (LOW 25/100), 24 scripts and 4/4 stylesheets inspected; opening the
      evidence disclosure showed the matched CSS source; `/history` listed the scan with
      “2 technologies · just now”; `/system` reported 2/2 dependencies up; a GitHub scan rendered the
      stored `GITHUB_RATE_LIMITED` failure and its reset time correctly.

### Explicitly out of scope in Phase 7

Authentication, accounts and account-owned history (Phase 9), PDF export and public shareable reports
(Phase 9), realtime push or websockets, history that updates itself while a scan runs, dark/light theme
switching, and Chrome extension entry points (Phase 8). GitHub success-path UI verification was blocked
during this phase by the anonymous GitHub quota; that path is covered by jsdom tests and was verified
against the API in Phase 6.

---

## Phase 8 - Chrome extension

**Objective:** one-click scanning from the browser without a second API client: a Manifest V3 popup
that reads the active tab and hands the URL to the web app, which owns the scan and the guest identity.

### Work items

- [x] Manifest V3 with a popup action and exactly one permission, `activeTab`; no `host_permissions`,
      content scripts or background service worker
- [x] React + Tailwind popup built by Vite into `apps/extension/dist` with relative asset paths and
      duplicated design tokens in sync with `apps/web/src/styles/globals.css`
- [x] Active-tab eligibility in `src/target.ts`: http(s) only, no credentials, 2048-character cap,
      malformed and non-web URLs refused with a reason rather than a broken scan
- [x] Launcher handoff: **Scan this page** opens `<web app>/?target=<encoded>&autostart=1`; **Open
      dashboard** opens the web app root
- [x] Web app prefill and one-shot auto-start in `HomePage`/`ScanForm`, guarded with `useRef` and a
      cancellable `setTimeout` so StrictMode submits exactly once; `autostart` is removed from the URL
      before navigation so Back cannot replay the scan
- [x] `VITE_WEB_APP_URL` configuration with a localhost default, validation and a visible destination
      host in the popup footer
- [x] Icons generated from the StackMark motif at 16, 32, 48 and 128 px
- [x] Third Vitest project (`extension`, jsdom): target eligibility, handoff URLs, manifest and real
      icon dimensions, popup states and retry; plus two web tests for the handoff
- [x] Documentation: `docs/EXTENSION.md`; README, plan, architecture, development and frontend updates

### Acceptance criteria

- [x] `npm run build --workspace @stackscan/extension` produces a `dist` directory containing the
      manifest, popup page, hashed assets and four icons.
- [x] The popup reads the active tab through `chrome.tabs.query` and offers a scan only for an
      `http(s)` URL; it refuses Chrome, extension, local, credential-bearing and oversized URLs.
- [x] **Scan this page** opens the configured web app with the encoded target and `autostart=1`, and
      the web app creates exactly one `WEBSITE` scan with that target — asserted under StrictMode.
- [x] A target without `autostart` prefills the form and does not submit it.
- [x] An unreadable or missing tab URL shows an explanation and a retry or dashboard action, never a
      scan button.
- [x] The manifest requests only `activeTab` and declares no host permissions, content scripts or
      background worker.
- [x] `npm test` passes with no infrastructure (440 tests across api, web and extension);
      `npm run test:db` passes (29 tests).
- [x] `npm run typecheck`, `npm run lint` and `npm run format:check` pass.
- [x] Manual verification: the built popup was opened in a browser with a stubbed `chrome.tabs` API,
      rendered the scannable, unsupported and error states correctly, and logged no console errors.
      Loading the unpacked build in a real Chrome profile and confirming that `activeTab` exposes the
      URL remains a manual step and is recorded as a limitation.

### Explicitly out of scope in Phase 8

Direct API calls from the extension (a cross-origin request would not carry the `SameSite=Lax` guest
cookie without weakening the security model), reading or injecting page content, automatic or
background scanning, browser surveillance, context menus and keyboard shortcuts, a toolbar badge,
Firefox and Safari builds, and Chrome Web Store publishing (Phase 11).

---

## Phase 9 - Authentication and reports

**Objective:** optional Google sign-in that turns browser-local guest history into account-owned
history without weakening scanning, plus a server-rendered PDF of a completed report.

### Work items

- [x] Google authorization-code flow with a confidential client; the secret stays on the server and
      the browser never receives a Google token
- [x] `state` stored in a 10-minute `stackscan_oauth_state` cookie scoped to `/api/v1/auth`, compared
      with `timingSafeEqual` before any code exchange
- [x] Opaque 256-bit session tokens in an HttpOnly `stackscan_session` cookie; only the SHA-256 hash
      is stored in the new `Session` table, with a configurable TTL (30 days by default)
- [x] `User` upsert by Google `sub`, email-link conflict refusal, verified-email requirement and
      immediate server-side sign-out
- [x] Guest merge: every scan owned by the browser's guest cookie is moved to the account in one
      `UPDATE` that keeps the database owner-XOR constraint valid
- [x] Owner-aware scan access (`ScanOwner`), history and report cache keys namespaced per user or
      guest; a session wins over a guest cookie and an expired session falls back cleanly
- [x] `GET /api/v1/auth/google`, callback, `GET /api/v1/auth/me`, `POST /api/v1/auth/logout`
- [x] `GET /api/v1/scans/:id/report.pdf`: owner-checked, 409 until completed, standard fonts,
      WinAnsi sanitisation, capped evidence and warnings, page footer with numbers
- [x] Account screen with signed-out, signed-in, unconfigured, cancelled and failed states; account
      row in the rail; session-aware navigation; Download PDF action on completed reports
- [x] Optional OAuth configuration: all three `GOOGLE_*` values or none; partial configuration is a
      startup error and an unconfigured server hides sign-in
- [x] Tests: token/state helpers, Google client with a mocked fetch, auth service, auth routes,
      owner-scoped scans, PDF builder and route, config validation, account UI and PDF link
- [x] Database tests: user upsert/link/conflict, session lifecycle and expiry, cascade delete,
      guest merge, owner-scoped reads and cross-owner cursors
- [x] Documentation: `docs/AUTH.md`; README, plan, architecture, development, frontend, database and
      background updates

### Acceptance criteria

- [x] A guest can scan, read history and download a PDF without an account.
- [x] When OAuth is unconfigured, `/auth/google` returns 503 and the client offers no sign-in action.
- [x] When configured, the browser leaves for Google and returns to the API callback; a state
      mismatch is rejected with 400 and no token exchange.
- [x] A successful sign-in sets an HttpOnly session cookie, and `/auth/me` returns the same user.
- [x] Guest scans created before sign-in are readable through the account and no longer through the
      old guest cookie.
- [x] Signing out deletes the session row; the same cookie no longer resolves a user.
- [x] Another owner's scan id, report and PDF are indistinguishable from missing (404).
- [x] A PDF download is refused with 409 while the scan is pending or processing.
- [x] `npm test` passes (483 tests across api, web and extension); `npm run test:db` passes (41 tests).
- [x] `npm run typecheck`, `npm run lint` and `npm run format:check` pass; `npm run build` succeeds.
- [ ] Live Google sign-in with real Cloud Console credentials is not verified in this environment
      because no client id or secret is configured. The flow is covered by mocked client and route
      tests; this remains the Phase 9 manual verification gap.

### Explicitly out of scope in Phase 9

Public or shareable reports, email/password accounts, additional identity providers, account
deletion or data export UI, roles and permissions, organisation accounts, PDF templates or branding
options, and PDF generation for incomplete or failed scans.

## Phase 10 - Testing and quality assurance

**Objective:** prove the application behaves as designed, make regressions fail loudly, and measure
detection quality rather than asserting it.

### Work items

- [x] Coverage tooling with `@vitest/coverage-v8`, scoped to `apps/*/src` and `packages/*/src`, with
      generated Prisma code, entrypoints and declarations excluded
- [x] Coverage floors below the measured baseline: statements 81, branches 77, functions 78, lines 84
- [x] Labelled detection corpus of 34 cases: the ten whole-stack scenarios plus technology coverage,
      hard negatives, lookalike assets and cross-source negatives
- [x] Precision, recall, F1, false-positive and false-negative metrics; budgets of 0.95 for precision
      and recall and an exact set match for every case
- [x] Printable `npm run test:accuracy` report showing the measured numbers and any mismatches
- [x] Security suite for Helmet headers, the exact CORS allowlist, global rate limiting, the body cap,
      the error envelope and production cookie flags
- [x] Performance budgets for a 1 MiB HTML document, the 5,000-observation cap and a 100-detection PDF
- [x] Database integration flow: HTTP creation → queue id → processor → report → PDF → history, plus
      cross-guest `404`
- [x] Documentation: `docs/TESTING.md`; README, plan, architecture and development updates

### Acceptance criteria

- [x] `npm test` passes: 42 files, 510 tests across API, web and extension.
- [x] `npm run test:coverage` passes with coverage floors enforced; measured 82.48% statements,
      79.20% branches, 79.58% functions and 85.15% lines.
- [x] `npm run test:db` passes: 5 files, 43 tests against real PostgreSQL, including the end-to-end
      flow.
- [x] `npm run test:accuracy` reports 34 cases, 47 true positives, 0 false positives, 0 false
      negatives, and 100% precision, recall and F1 with an exact match for every case.
- [x] Security tests cover the observable boundary and the module-level SSRF, redirect, ownership and
      cookie policy.
- [x] Performance budgets pass on bounded worst-case inputs.
- [x] `npm run typecheck`, `npm run lint`, `npm run format:check` and `npm run build` pass.
- [ ] Live Google sign-in remains unverified because no Cloud Console credentials are configured.
- [ ] A real Chrome profile loading the unpacked extension remains a manual check.
- [ ] The corpus is recorded observations, not live network traffic; live-site and repository spot
      checks remain manual.
- [ ] Load and soak testing remain out of scope; the Phase 11 rehearsal verifies the deployed stack
      locally.

### Explicitly out of scope in Phase 10

Live end-to-end OAuth with real credentials, browser automation in Chrome, live-crawl accuracy
datasets, load and soak testing, chaos testing, penetration testing, visual regression testing and
production monitoring. These require external services, credentials or infrastructure that belong to
deployment verification, not the local suite.

## Phase 11 — Deployment

**Objective:** make StackScan deployable as one reproducible stack with HTTPS, ordered migrations,
structured logs, health checks and a documented free-tier path.

### Work items

- [x] Multi-stage API/worker image on `node:24-bookworm-slim`: `tools` target with the Prisma CLI for
      migrations and seed, `runtime` target with development dependencies pruned and `tsx` kept as a
      runtime dependency
- [x] Prisma client generated during the image build, because generated code is gitignored
- [x] Web image: Vite production build served by `caddy:2-alpine`
- [x] `compose.prod.yaml` with `postgres`, `redis`, `migrate`, `seed`, `api`, `worker` and `web`;
      healthchecks, `restart: unless-stopped`, `init`, stop grace periods and named volumes
- [x] Only Caddy publishes host ports; PostgreSQL, Redis, API and worker stay on the private network
- [x] One-shot `migrate` and `seed` services ordered before the application processes
- [x] `db:migrate:deploy` script using `prisma migrate deploy`; the seed remains idempotent
- [x] Caddy automatic HTTPS, HTTP→HTTPS redirect, SPA fallback, `/api` and `/health*` proxying,
      compression, JSON access logs and edge security headers
- [x] Local rehearsal with `SITE_ADDRESS=localhost` and Caddy's internal CA on ports 8080/8443
- [x] `deploy/production.env.example` with every variable; the real file is gitignored
- [x] Docker `json-file` log rotation (`10m` × 3) and structured JSON logs from the API, worker and
      Caddy
- [x] API liveness healthcheck; PostgreSQL, Redis and Caddy process checks; documented worker
      liveness model
- [x] `docs/DEPLOYMENT.md`: topology, environment, local rehearsal, Oracle Cloud Always Free steps,
      DNS/firewall, migrations, logs, health, backups, upgrades, managed-platform caveats and limits
- [x] README, plan, architecture, development guide and `.env.example` updates

### Acceptance criteria

- [x] `docker compose --env-file deploy/production.env -f compose.prod.yaml config` validates.
- [x] Both production images build.
- [x] The full stack starts; `migrate` applies all four migrations and `seed` loads 26 technologies,
      9 categories and 92 fingerprints.
- [x] Rerunning migrate and seed leaves the catalogue unchanged at 26/9/92.
- [x] HTTPS `/health` and `/api/v1/system` return 200 through Caddy.
- [x] The web app, static assets and a deep link return the SPA; HTTP returns `308` to HTTPS.
- [x] Edge security headers are present on static and API responses.
- [x] A real scan is created over HTTPS, processed by the worker and read back as `COMPLETED`.
- [x] API and worker run as `uid=1000(node)`.
- [x] API 3000, PostgreSQL 5432 and Redis 6379 are not published; only Caddy publishes 8080/8443.
- [x] API, worker and Caddy logs are JSON, and Docker rotation is `10m` × 3.
- [x] PostgreSQL, Redis, the API and Caddy report healthy; the worker is running.
- [x] Quality gates pass: 42 files / 510 tests; coverage 82.48% statements, 79.20% branches, 79.58%
      functions and 85.15% lines; 34 accuracy cases at 100% precision and recall; 5 files / 43 database
      tests; `format:check`, `lint`, `typecheck` and `build` clean.
- [ ] Public ACME certificate issuance remains unverified: no domain or cloud account was available.
- [ ] The Oracle Cloud Always Free steps remain a documented manual path, not an exercised one.
- [ ] Load/soak testing and queue-depth alerting were not performed.

### Explicitly out of scope in Phase 11

High availability, multi-host orchestration, a container registry with signed digests, a CDN, managed
log shipping, scheduled backup automation, queue-depth alerting, chaos testing and load testing.
These are operational maturity items beyond a single-host free-tier deployment.

---

## Post-blueprint hardening

**Objective:** reduce the blast radius of a compromised container and make deployment verification and
backup repeatable, without adding product features or new dependencies.

### Completed

- [x] `no-new-privileges:true` on every service in `compose.prod.yaml`.
- [x] Read-only root filesystem and `cap_drop: [ALL]` on `api`, `worker`, `migrate`, `seed` and `web`;
      `/tmp` is a tmpfs and `HOME=/tmp` for the processes that need a writable temp directory.
- [x] Caddy keeps only `NET_BIND_SERVICE`; its certificate/config volumes remain the only writable
      state.
- [x] `deploy/smoke-test.mjs`: dependency-free liveness, readiness and one real scan, with `--target`,
      `--timeout` and local-only `--insecure` options.
- [x] `deploy/backup.sh`: compressed `pg_dump`, empty-file guard, `umask 077`, retention pruning and a
      gitignored `backups/` directory.
- [x] `npm run smoke:prod` script.
- [x] Documentation updates in `docs/DEPLOYMENT.md`, `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT.md` and
      `README.md`.

### Verified locally

- [x] Hardened stack builds, migrates, seeds and reports healthy.
- [x] `docker inspect` shows read-only roots and dropped capabilities for the application and web
      containers, with only `NET_BIND_SERVICE` added to Caddy.
- [x] Smoke test passed against `https://localhost:8443 --insecure`.
- [x] Backup produced a 36 KB dump and restored into a scratch database (26 technologies, 2 scans);
      the scratch database was dropped afterwards.

### Still open

- [ ] Public ACME issuance, DNS and cloud firewall verification need a real domain and cloud account.
- [ ] A scheduled backup job (cron/systemd) is documented but not installed here.
- [ ] Caddy still runs as root inside its container; it is capability-limited but not unprivileged.
- [ ] Load/soak testing and queue-depth alerting remain unperformed.
- [ ] Live Google OAuth and loading the unpacked extension in a real Chrome profile remain manual.
