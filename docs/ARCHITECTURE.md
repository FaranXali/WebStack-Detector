# StackScan Architecture

This document describes how the system is put together and, more importantly, which module is
allowed to depend on which. It is updated as phases land; it never describes functionality that does
not exist yet.

## Shape

A modular monolith. Two deployable Node processes — the HTTP API and the background worker — plus a
web client, all sharing one TypeScript workspace and one PostgreSQL database. The blueprint explicitly
rejects microservices: the boundaries below are enforced by module layout and review, not by network
hops. The worker is a separate _process_ for operational isolation (a long scan must not compete with
request handling), not a separate service with its own contract.

```
                   ┌──────────────┐        ┌──────────────────┐
   browser ───────▶│  apps/web    │───────▶│    apps/api      │
                   │  (React/Vite)│  HTTP  │   (Fastify)      │
                   └──────────────┘        └───┬──────────┬───┘
                                               │          │ enqueue
                                  ┌────────────▼──┐   ┌───▼──────────┐
                                  │  PostgreSQL   │   │    Redis     │
                                  │               │   │   (BullMQ)   │
                                  └───────▲───────┘   └───┬──────────┘
                                          │               │ dequeue
                                  ┌───────┴───────────────▼───┐
                                  │  apps/api worker process  │
                                  │  scanner + fingerprint    │
                                  └───────────────────────────┘
```

Both processes run the same scanner and engine code. The API never performs a scan; the worker never
serves HTTP.

## Workspaces

| Workspace         | Responsibility                                                 | Must not                                                       |
| ----------------- | -------------------------------------------------------------- | -------------------------------------------------------------- |
| `apps/api`        | HTTP transport, queue producer, worker, persistence, detection | Contain UI code                                                |
| `apps/web`        | Presentation, client state, design system                      | Talk to PostgreSQL or Redis directly                           |
| `apps/extension`  | Chrome popup, active-tab URL, web-app handoff                  | Call the API, hold identity, read page content                 |
| `packages/shared` | Contracts and types used by more than one workspace            | Contain runtime dependencies on Node-only or browser-only APIs |

The fingerprint engine is a module inside `apps/api` (`src/fingerprint/`), not a separate workspace.
The API and the worker are two entry points into the same workspace, so a package boundary would add
build complexity without adding isolation. The purity property is enforced instead by an ESLint
`no-restricted-imports` block that rejects Fastify, Prisma, Redis, BullMQ and `node:fs`/`node:http`
inside that directory.

## Dependency rules

The rules exist to protect one property from the blueprint: **the website scanner and the GitHub
analyzer must share a single detection engine, and that engine must not depend on either scanner.**

1. `shared` has no dependencies on any other workspace.
2. The engine (`apps/api/src/fingerprint`) may import `shared` and its own modules only. It receives
   normalized observations and returns detections. It performs no I/O — no HTTP, no database, no file
   system. Lint enforces the import list; tests prove it runs with plain objects.
3. Scanners (`website`, `github`) depend on `shared`, produce observations, and call the engine's
   public `detect(source, observations)` entry point. They never import rule internals.
4. The API depends on scanners, the engine, and persistence. It never re-implements detection.
   Only `services/fingerprint-rules.ts` translates `Fingerprint` rows into validated rules.
5. The web app depends on `shared` for contract types. It never imports server code.
6. The extension depends on neither `apps/api` nor server code. It reads one tab URL and opens the web
   app; the web app owns the scan request. The extension holds no identity and requests no host
   permission.

If a proposed change needs to break rule 2, the design is wrong: move the I/O into the scanner and
pass the result across the observation boundary.

## Request lifecycle

1. `POST /api/v1/scans` validates the target syntax with Zod, resolves the owner (a session user wins
   over the guest cookie) and applies the stricter 10/minute rate limit.
2. A `Scan` row is persisted as `PENDING`, owned by that user or guest.
3. A BullMQ job is enqueued with only the scan id as its payload and as its job id.
4. The worker claims the scan (`PENDING → PROCESSING`) and runs the appropriate scanner, which
   produces normalized evidence. The claim is the idempotency guard: a completed or failed scan is
   never reprocessed.
5. The fingerprint engine evaluates fingerprints against that evidence.
6. Detections, evidence and coverage metadata are written in one transaction; the scan moves to
   `COMPLETED` or, after a classified failure, `FAILED`.
7. The client polls `GET /api/v1/scans/:id` and renders the report.

Scans are stateless from the API's point of view: the API creates work, the worker performs it, and
PostgreSQL is the only source of truth. Redis holds the queue and a 60-second read-through cache; a
Redis flush loses no reports.

The synchronous preview routes (`POST /api/v1/preview/website`, `POST /api/v1/preview/github`) remain
as a shorter path for a single, unpersisted scan: validate, scan, detect, respond. They share the same
`services/detection.ts` instance and cached compiled engine as the worker, so preview and queued
results cannot drift apart.

## Evidence is the boundary

Both scanners emit the same normalized observations (headers, HTML markers, script and CSS sources,
dependency manifests, source imports, configuration files). The engine never inspects raw HTML or a
GitHub tree, which is what makes one rule set reusable for both inputs. The contract lives in
`packages/shared/src/detection.ts`.

The engine pipeline:

1. **Normalize** — lower-case header names, trim fields, drop empty entries, de-duplicate, cap sizes
   (5,000 observations, 1 MB HTML, 500 KB CSS).
2. **Match** — each compiled rule sees only observations of its own mechanism and source
   (`WEBSITE`, `GITHUB` or `BOTH`).
3. **Score** — the best weight per `group`, summed and capped at 100; HIGH ≥ 70, MEDIUM ≥ 40, LOW ≥ 1.
4. **Resolve versions** — pinned values only; distinct candidates produce `null` plus
   `conflict: true`, never a guess.

Confidence is derived from evidence weights, not from the number of matching rules; correlated
evidence from one source must not be counted as independent proof. Rules are stored as JSONB and
validated on seed and on load; a malformed row is reported and skipped rather than failing a scan.
Details, weights and the full coverage matrix are in [`FINGERPRINTS.md`](FINGERPRINTS.md).

## Website scanner (Phase 4)

The scanner is split so each security property has one owner:

1. `scanner/website/url-policy.ts` decides whether an address may be contacted. It resolves DNS
   itself and returns every validated address.
2. `scanner/website/fetcher.ts` pins those addresses into the connection lookup, follows redirects
   manually (re-validating each hop), enforces deadlines and byte caps, and normalizes transport
   failures into `AppError`.
3. `scanner/website/extractor.ts` is the only module that understands HTML. It converts headers,
   markup and resolved resource URLs into observations.
4. `scanner/website/scan.ts` orchestrates document fetch, stylesheet inspection and engine input.

`services/detection.ts` owns the rule cache and the compiled engine. It loads lazily so a database
outage cannot prevent the API from starting, and reports `503 rules_unavailable` rather than
returning an empty detection list. The route itself is stateless and deliberately thin: validation,
rate limiting and a call into the service.

[`SCANNER.md`](SCANNER.md) documents the SSRF threat table, byte and time budgets, evidence mapping
and the limitations (no JS execution, no crawl, no inline styles).

## GitHub analyzer (Phase 5)

The analyzer reads a public repository through the GitHub REST API. It never clones, never executes
repository code and never writes repository content to disk. The split mirrors the website scanner:

1. `scanner/github/repository.ts` parses and validates a repository-root URL. Only HTTPS
   `github.com/<owner>/<repo>` is accepted; branch, file and issue links are rejected.
2. `scanner/github/client.ts` owns the transport. The origin is fixed to `https://api.github.com`,
   redirects are followed at most once and only on the same host, payloads are Zod-validated, and
   every request has a deadline and a streamed byte cap.
3. `scanner/github/files.ts` turns the recursive tree into a bounded selection: manifests, then
   configuration, then entry-point source, with vendored/build/test/lock/binary paths excluded.
4. `scanner/github/extract.ts` converts manifests, known configuration paths, compose lines and
   source imports into observations, and redacts `.env` values.
5. `scanner/github/scan.ts` orchestrates metadata, private-repository rejection, the tree, four
   concurrent file downloads, the total deadline and ordered results.

The token is optional and read once from validated configuration (`GITHUB_TOKEN`). It is sent only as
an `Authorization` header and is never logged or placed in a URL. Without it, GitHub allows 60
requests per hour, which is enough for occasional previews; a scan can use up to 42 requests.

`services/detection.ts` exposes `scanGitHub` beside `scanWebsite` and passes the same compiled engine
to both. The route is as thin as the website preview: strict body validation, a per-route rate limit
and one service call. Errors are explicit (`invalid_url`, `repo_not_found`, `repo_private`,
`github_rate_limited`, `github_auth_failed`, `github_unavailable`) so a partial scan can never be
presented as a complete one.

[`GITHUB.md`](GITHUB.md) documents the API endpoints, file-selection budget, every parser, the secret
handling rules and the limitations (no clone, tree truncation, anonymous quota).

## Background processing (Phase 6)

The phase adds a lifecycle, not a second detection path. Responsibilities are split so each one has a
single owner:

1. `routes/scans.ts` is transport only: strict body validation, syntax-only target canonicalisation,
   guest cookie issuance, rate limits and status codes. It never touches BullMQ or Prisma directly.
2. `services/scans.ts` orchestrates create and read. On create it persists, enqueues, and — if the
   enqueue fails — records `queue_unavailable` and throws a `503`. On read it serves a cached terminal
   report or falls back to PostgreSQL.
3. `services/queue.ts` owns the producer. The connection is lazy, has a five-second enqueue deadline
   and `enableOfflineQueue: false`, so a Redis outage fails fast instead of hanging a request. The
   job id is the scan id, which makes duplicate enqueues idempotent at the queue level.
4. `worker/processor.ts` owns one job: claim, run the scanner, persist, classify failure. It depends
   on service interfaces, not on BullMQ, so it is testable without Redis.
5. `worker/run.ts` is the adapter: BullMQ worker, concurrency, lock and stall settings, event logging,
   retention registration and graceful shutdown. It maps `PermanentScanError` to
   `UnrecoverableError`, which is the only place that knows BullMQ exists.
6. `worker/retention.ts` owns the 30-day cutoff; `services/database.ts` owns every state transition.

```text
routes/scans.ts ──▶ services/scans.ts ──▶ services/database.ts (PENDING)
                            │
                            └──▶ services/queue.ts ──▶ Redis
                                                          │
worker/run.ts ──▶ worker/processor.ts ──▶ services/database.ts (claim / complete / fail)
                            │
                            └──▶ services/detection.ts ──▶ scanner ──▶ engine
```

Three properties are worth calling out because they are easy to get wrong:

- **The job carries only `{ scanId }`.** The target is read from PostgreSQL by the worker. A tampered
  queue entry cannot make the worker fetch an arbitrary URL, and a changed target is re-validated by
  the scanner anyway.
- **Completion is transactional and idempotent.** Detections for the scan are deleted and rewritten
  in one transaction with the status change, so a redelivered job replaces a result instead of
  duplicating rows.
- **Failure classification happens before retrying.** Input errors, missing repositories and GitHub
  quota exhaustion are permanent; network and server errors are transient. Retrying a permanent error
  three times would only delay an inevitable failure and waste the shared GitHub quota.

[`BACKGROUND.md`](BACKGROUND.md) documents the endpoints, cookie, state machine, retry table, cache
key, retention schedule and limitations.

## Frontend (Phase 7)

The web client is a router plus small screen-level hooks over the same HTTP contracts:

```text
BrowserRouter
  └─ AppShell ── Rail (desktop) / WorkspaceNav (mobile)
       ├─ /            HomePage     ── ScanForm, useScanHistory(5)
       ├─ /history     HistoryPage  ── useScanHistory(20), cursor paging
       ├─ /scans/:id   ScanReportPage ── useScanReport(id), chained polling
       ├─ /system      SystemPage   ── useSystemOverview
       └─ *            NotFoundPage
```

Four properties keep it from becoming a second source of truth:

- **The server owns state.** There is no client store and no optimistic scan result. Creating a scan
  returns an id; the report is whatever `GET /api/v1/scans/:id` says next.
- **Polling is a chained timeout.** A new request is scheduled only after the previous one settles,
  `PENDING`/`PROCESSING` poll every two seconds, and terminal states stop. Progress is the status and
  elapsed time, never an invented percentage.
- **History is cursor-paginated.** `GET /api/v1/scans` returns summaries and a `nextCursor`; the client
  appends pages, so a new scan cannot shift an offset.
- **The design system is one token file.** `styles/globals.css` defines every surface, hairline, text
  tone and status colour. Components compose those utilities; they do not invent colours.

`docs/FRONTEND.md` documents routes, report rules, accessibility, tests and limitations.

## Chrome extension (Phase 8)

The extension is a launcher, not a client of the API:

```text
toolbar popup ──chrome.tabs.query(active)──▶ active URL
      │
      └─ chrome.tabs.create(<web app>/?target=<encoded>&autostart=1)
                       │
                       ▼
              apps/web  ──same-origin POST /api/v1/scans──▶  apps/api
              (guest cookie)
```

Three properties follow from that shape:

- **The web app owns identity.** The guest cookie is HttpOnly and `SameSite=Lax`. A request from a
  `chrome-extension://` origin would not carry it; creating it from the extension would need broader
  host permissions or a weaker cookie policy. Opening the web app keeps the existing guest and its
  history intact.
- **The extension is minimal.** The manifest requests only `activeTab`, which grants the active tab's
  URL at the moment the user invokes the popup. There are no host permissions, content scripts, or
  background worker, and page content is never read or injected.
- **The handoff is one-shot.** `ScanForm` prefills `target` and, when `autostart=1` is present,
  submits once. A `useRef` guard plus a cancellable `setTimeout` make that true under StrictMode, and
  the marker is removed from the URL before navigation so Back does not replay the scan.

The popup is a normal Vite page built into `apps/extension/dist` beside the manifest and icons. It
duplicates the web design tokens rather than importing across workspaces so it builds independently;
`apps/web/src/styles/globals.css` remains canonical. `docs/EXTENSION.md` documents permissions, build
and loading steps, tests and limitations.

## Authentication and reports (Phase 9)

Authentication is optional and layered over the guest model rather than replacing it:

```text
stackscan_session ──▶ Session(tokenHash) ──▶ User ──▶ owner: { kind: 'user', userId }
       │ absent or expired
       ▼
stackscan_guest ──▶ owner: { kind: 'guest', guestId }
```

- **The browser never sees a Google token.** The API builds the authorization URL, receives the code
  and exchanges it with the client secret. Only the verified Google `sub`, email and name are kept.
- **Proof of login is hashed.** The session cookie carries 256 random bits; the `Session` table stores
  only their SHA-256 hash. Deleting the row signs that browser out immediately.
- **`state` is checked before code exchange.** A random state is stored in a short-lived cookie scoped
  to `/api/v1/auth` and compared with `timingSafeEqual`. A mismatch is a `400`, not a redirect.
- **Sign-in merges guest history.** One `UPDATE` moves `guestId → userId` on every scan the browser
  owned, so the owner-XOR CHECK constraint stays valid. A conflicting Google identity is refused.
- **Ownership is part of every query and cache key.** `getScanForOwner`, `listScansForOwner` and
  `reportCacheKey` receive a `ScanOwner`; another owner's id behaves exactly like a missing one.
- **PDF rendering is a separate, server-side renderer.** `pdf-lib` with standard fonts means no font
  asset to ship and no CSS dependency. WinAnsi-unsupported characters become `?`, and evidence and
  warnings are capped so a report cannot grow without bound.

`docs/AUTH.md` documents Cloud Console setup, cookies, endpoints, merge semantics and the manual
verification gap for live Google credentials.

## Testing architecture (Phase 10)

Tests are split by what they need to run, not by feature:

- **Pure unit and route tests** run in the default suite with no infrastructure. Network transports
  are injected, `buildServer({ config, services })` accepts fake services, and `fastify.inject()`
  avoids open ports. This is what keeps `npm test` fast and reliable on any machine.
- **Database tests** (`vitest.db.config.ts`) are a separate project against `stackscan_test`. They
  exercise the migration SQL and PostgreSQL constraints, which a mocked repository cannot prove.
- **The accuracy corpus** is a labelled set of normalized observations, independent of the network.
  It sits on top of the same detection engine used by both scanners, so precision and recall measure
  the production matcher rather than a test-only reimplementation.
- **Security tests** assert observable boundary behaviour (headers, CORS, limits, cookies) and module
  policy (SSRF, redirects, ownership). They complement, rather than replace, a deployed-environment
  review.
- **Performance tests** use bounded worst-case inputs with generous budgets. They are regression
  guards, not capacity tests.

The dependency rule is unchanged: tests may import any module, but no production module imports a
test helper. The real catalogue is used through `test/fingerprint/test-catalogue.ts`, which assigns
synthetic ids so unit tests need no database.

`docs/TESTING.md` is the detailed reference.

## Deployment (Phase 11)

The deployed shape keeps the same process boundaries and adds one edge:

```text
browser ──HTTPS──▶ Caddy ──┬── /          static web build (SPA fallback)
                           ├── /api/*     api:3000
                           └── /health*   api:3000

api ──▶ postgres + redis          worker ──▶ postgres + redis
```

Only Caddy publishes host ports. PostgreSQL, Redis, the API and the worker have no host port, so the
public surface is exactly the edge. Caddy also makes the browser same-origin with the API, which is
why the guest and session cookies keep the same `SameSite` policy in production as in development.

Four properties are deliberate:

- **One image, two targets.** `deploy/Dockerfile` builds a shared base, a `tools` target that keeps the
  Prisma CLI for migrations and seeding, and a `runtime` target with development dependencies pruned
  for the API and worker. The Prisma client is generated at build time because it is gitignored.
- **TypeScript runs through `tsx`.** Prisma 7 emits TypeScript into the source tree and the codebase
  uses extensionless ESM imports; a `tsc` emit would need broad import rewrites for little runtime
  benefit. `tsx` is a runtime dependency, and the trade-off (startup time, image size) is documented.
- **Startup is ordered, not hopeful.** `migrate` waits for a healthy PostgreSQL and exits; `seed`
  waits for a successful migration and exits; `api` and `worker` wait for a successful seed; `web`
  waits for a healthy API. A failed migration stops the deployment before any process serves traffic.
- **The edge and the process each own their checks.** The API container probes `/health` (liveness, no
  dependency I/O). Caddy's container probes its loopback admin endpoint, because checking the public
  HTTPS listener from inside would need SNI for the site address. External monitoring uses
  `/health/ready`, which queries PostgreSQL and Redis.

Logs are structured JSON from Pino (API and worker) and Caddy's access logger, collected by Docker's
`json-file` driver with `10m` × 3 rotation. The worker has no HTTP endpoint; its liveness is the
process, backed by `restart: unless-stopped`, graceful shutdown and job logs.

The local rehearsal runs the same images with `SITE_ADDRESS=localhost` and Caddy's internal CA on
non-default ports. A public deployment uses a real domain and automatic ACME certificates. Details and
the free-tier path are in [`DEPLOYMENT.md`](DEPLOYMENT.md).

## Data model

The relational model is documented in [`DATABASE.md`](DATABASE.md). Three properties matter at the
architecture level:

- A scan has exactly one owner, enforced by a CHECK constraint rather than trust in one code path.
- There is one detection per technology per scan; additional proof is evidence, not another
  detection, which is what lets confidence be computed from evidence weights.
- Catalogue rows (technologies, categories, fingerprints) are global and preserved; per-scan rows
  cascade away, so 30-day retention is a single delete.

Only `services/` touches Prisma. Routes, the fingerprint engine and scanners receive data through
service functions and shared types, so replacing persistence never means rewriting detection logic.

## Repository structure

```
compose.prod.yaml     production services, ordering, healthchecks, log rotation, volumes
deploy/
  Dockerfile          API/worker image: base → tools (Prisma CLI) / runtime
  web.Dockerfile      Vite build → Caddy static server
  Caddyfile           HTTPS, SPA fallback, /api proxy, edge headers, access log
  smoke-test.mjs      dependency-free end-to-end deployment check
  backup.sh           compressed pg_dump with retention
  production.env.example  every production variable, no secrets
docs/DEPLOYMENT.md    topology, environment, free tier, backups, upgrades, limits

apps/api
  prisma/
    schema.prisma     models, enums and indexes
    migrations/       SQL history, including CHECK constraints Prisma cannot express
    seed.ts           idempotent catalogue: technologies, categories and fingerprint rules
    fingerprints.ts   idempotent rule upserts, `enabled` preserved on reseed
  test/db/            PostgreSQL integration tests (own script and database)
  test/fingerprint/   engine unit tests, per-rule fixtures, whole-stack scenarios
  vitest.db.config.ts separate project so unit tests need no infrastructure

apps/api/src
  index.ts            API lifecycle: load env → build → listen → graceful shutdown
  server.ts           buildServer(): plugins + routes, no listening (testable)
  config/env.ts       Zod-validated environment, fails fast and loudly
  plugins/            cross-cutting Fastify plugins: security, error handling
  fingerprint/        pure engine: schema, normalize, matcher, confidence, version, catalogue
  scanner/website/    URL policy, pinned fetcher, HTML extraction and scan orchestration
  scanner/github/     repository URL policy, REST client, file selection, extraction and scan
  worker/             job processor, BullMQ adapter, retention; own entry point and process
  services/           database, queue producer, scans, report cache, redis, detection, probes
                      auth, google-oauth, report-pdf
  routes/             health, /api/v1 system, auth, previews, scan create/list/poll/PDF
  lib/                timeouts, errors, guest cookie, auth cookies, owner, logging, URL redaction
  types/              Fastify decorator declarations
  generated/prisma    Prisma 7 output, generated, never edited, gitignored

apps/web/src
  app/                router: landing, history, report, account, system, not found
  components/layout   shell, rail, mobile navigation, account row, page header
  components/ui       design-system primitives
  features/auth       session provider and account screen
  features/home       landing page and scan form
  features/scans      history, report, evidence, coverage, status badge, polling hooks
  features/system     the System status screen
  styles/globals.css  Tailwind entry and the design tokens (@theme)
  lib/                API client, formatting helpers, document title

apps/extension
  public/manifest.json manifest V3, `activeTab` only
  public/icons/        16/32/48/128 toolbar icons
  src/Popup.tsx        popup states and actions
  src/target.ts        active-tab eligibility
  src/urls.ts          web-app handoff URLs
  src/config.ts        VITE_WEB_APP_URL resolution
  src/chrome.ts        the only Chrome API access
  src/styles.css       duplicated design tokens
```

## Notable decisions

| Decision                                                       | Reason                                                                                                                                                    |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Liveness and readiness are separate endpoints                  | Liveness must not fail because a dependency blipped; readiness is where dependency truth belongs                                                          |
| `buildServer()` separate from `listen()`                       | Tests use `fastify.inject()` — no ports, no flaky sockets                                                                                                 |
| Prisma 7 `prisma-client` generator with explicit output        | Prisma 7 emits TypeScript into the repository and requires a driver adapter; implicit `node_modules` generation no longer applies                         |
| Design tokens in CSS `@theme` (Tailwind 4)                     | One file owns the visual language, so consistency does not depend on discipline                                                                           |
| TypeScript pinned to 5.9.x                                     | `typescript-eslint` does not yet support the TypeScript 7 compiler; type-aware linting is worth more than a newer compiler                                |
| Owner XOR and confidence range added as SQL constraints        | Prisma cannot express CHECK constraints, and the rules must hold for seeds, scripts and workers, not only API routes                                      |
| Database tests are a separate Vitest project                   | `npm test` stays infrastructure-free; `npm run test:db` exercises the real migration SQL against `stackscan_test`                                         |
| Seed is upsert-only and contains no scans                      | Repeatable in every environment, and no fabricated detection data can ever reach a report                                                                 |
| Engine lives in `apps/api/src/fingerprint`, not a package      | The API previews and the worker consume it in one workspace; ESLint enforces the purity boundary that a package boundary would only imply                 |
| Rules are JSONB, validated twice                               | Validation at seed time catches authoring errors; validation at load time means one malformed row cannot break a scan                                     |
| Per-rule fixtures are mandatory                                | The test walks the catalogue and fails on a rule without a fixture, so "supported technology" cannot outrun tested detection                              |
| Data stores report no version                                  | A client library's version is not the server's; reporting one as the other would fabricate a fact                                                         |
| Scanner resolves DNS and pins the address                      | Validating a hostname and then letting the connector resolve it again is the DNS-rebinding window; pinning closes it                                      |
| Preview is stateless                                           | A preview is a one-off answer; persisting it would create history the user did not ask for. Persisted scans have their own endpoints                      |
| Scanner result includes `warnings` and `resources`             | Coverage is part of the answer: a stylesheet that was skipped must be visible, not silently reduce the evidence                                           |
| GitHub analysis never clones                                   | A clone is unbounded disk and network work on untrusted content; a bounded tree plus selected files keeps cost and risk predictable                       |
| GitHub transport fixes the origin                              | The repository cannot influence the destination host; redirects are re-validated and limited to one same-host hop                                         |
| `.env` values are redacted before becoming evidence            | Repository content is untrusted, and a preview must not echo a credential into a response or a log                                                        |
| A GitHub rate limit aborts the scan                            | Returning partial detections would look complete; the caller gets an explicit `503` with the reset time instead                                           |
| Worker is a separate process from the API                      | A scan can take tens of seconds; keeping it out of request handling means one slow target cannot starve the API, and the queue survives API restarts      |
| A job carries only the scan id                                 | Queue payloads are not a trusted target; the worker re-reads the row and the scanner re-validates the address at connection time                          |
| Permanent failures become `UnrecoverableError`                 | Retrying invalid input or an exhausted GitHub window burns quota and delays a known outcome                                                               |
| Completion rewrites detections in a transaction                | BullMQ is at-least-once; replacing the result makes a redelivery idempotent instead of duplicating evidence                                               |
| Report cache key includes the owner                            | A cached report must never cross owners, even if a scan id leaks; user and guest ids use separate namespaces                                              |
| Retention is a BullMQ job scheduler                            | No extra cron process; re-registering the same scheduler id on every worker start is idempotent                                                           |
| Router dependency instead of a hand-rolled history API         | Back/forward, deep links and active navigation are browser behaviour; reproducing them badly is more code than one small dependency                       |
| No client-side data store                                      | Reports are server truth; a cache would need invalidation rules for a lifecycle the worker already owns                                                   |
| Polling instead of websockets                                  | A scan emits one terminal state after seconds; a socket adds a second transport and reconnect logic for no information the poll lacks                     |
| History is a separate summary endpoint                         | A history row needs a count, not detections; returning full reports would make the list page read evidence it never displays                              |
| No optimistic "scan created" row                               | The list is fetched from the database, so it cannot show a scan the API rejected or a count that later disagrees with the report                          |
| Extension opens the web app instead of calling the API         | A cross-origin extension request cannot carry the `SameSite=Lax` guest cookie without loosening cookie or host-permission policy                          |
| Extension requests only `activeTab`                            | Reading the active tab's URL is the whole job; host permissions, content scripts and a background worker would add capability with no product need        |
| Auto-start is a one-shot guarded effect                        | StrictMode invokes effects twice; a ref plus a cancellable timeout submits exactly once, and removing `autostart` keeps Back from replaying the scan      |
| OAuth is optional and all-or-nothing                           | Guest scanning must keep working; a half-configured client is a startup error instead of a broken button                                                  |
| Sessions store only a SHA-256 hash                             | A database read must not be replayable as a login; the token already has full entropy, so no salt lookup is needed                                        |
| Guest scans are merged at sign-in                              | The user already created that history; discarding it would make signing in feel like data loss                                                            |
| The PDF renderer does not share web components                 | A PDF must not depend on CSS or client state, and standard fonts keep the download self-contained                                                         |
| Caddy is the only published service                            | One edge owns TLS, compression, security headers and the SPA fallback; the database, queue and application processes stay off the host network            |
| API and worker share one image with two targets                | The processes run the same code; a `tools` target keeps the Prisma CLI out of the serving image, and `runtime` prunes development dependencies            |
| `tsx` is a runtime dependency                                  | Prisma 7 generated TypeScript and extensionless ESM imports make a `tsc` emit fragile; running TypeScript directly is a documented size/startup trade-off |
| Migrations and seed are one-shot Compose services              | `service_completed_successfully` gates startup, so a failed schema change cannot leave an API serving against an old database                             |
| Web healthcheck uses the Caddy admin endpoint                  | Checking the public listener from inside the container needs SNI for the site address; the loopback admin API proves the process is alive and configured  |
| Production configuration is one gitignored env file            | Compose substitution and container `env_file` read the same values, and secrets never enter the Compose file or Git                                       |
| Logs rotate in Docker instead of growing on disk               | `json-file` at `10m` × 3 bounds each service without adding a log shipper; JSON keeps the API, worker and Caddy formats machine-readable                  |
| Application containers are read-only and drop all capabilities | A compromised API or worker cannot modify its image or use `SETUID`, `NET_RAW` or other capabilities; only `/tmp` is writable and `HOME` points there     |
| Caddy keeps only `NET_BIND_SERVICE`                            | It must bind 80/443, but it does not need any other capability; the root filesystem is read-only and the certificate volumes are the only writable state  |
| The smoke test performs a real scan                            | Health endpoints can pass while the worker, queue or database path is broken; creating and polling a scan proves the whole deployment                     |
| Backups are scripted and restore-tested                        | A dump that has never been restored is not evidence; the script bounds retention and the rehearsal restored into a scratch database                       |
