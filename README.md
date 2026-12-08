# StackScan

StackScan identifies the technologies, frameworks, libraries, languages and tools behind a website
or a public GitHub repository — with evidence, version information where it can be reliably
determined, and a confidence level that reflects the strength of that evidence.

This repository is built incrementally against [`docs/PROJECT_BLUEPRINT.md`](docs/PROJECT_BLUEPRINT.md).
The blueprint is the source of truth for scope, architecture and design; implementation rules live in
[`AGENTS.md`](AGENTS.md).

## Status

**Phase 11 complete - deployment.** StackScan now ships as a production Docker Compose stack: Caddy
serves the web build, terminates HTTPS, proxies the API and applies edge security headers; one-shot
migrate and seed services run before the API and worker; PostgreSQL, Redis, the API and the worker stay
off the public network; logs are structured JSON with rotation; and PostgreSQL, Redis, the API and
Caddy have healthchecks while the worker is supervised by its restart policy.
A local production rehearsal built both images, applied all migrations, completed a real scan through
the edge, and verified non-root containers and published-port boundaries. A public free-tier
deployment remains a documented manual path because no cloud account or domain was available here.
The application is also covered by unit, route, integration, accuracy, security and performance
suites: 510 tests across the API, web client and extension, 43 database tests against real PostgreSQL,
a 34-case labelled detection corpus measured for precision and recall, HTTP hardening checks, and
bounded-input performance budgets. Google sign-in is optional: a guest can scan, keep history and
download a PDF without an account, and signing in moves the browser's existing scans into the account
and keeps future history there. Current capabilities:

- Monorepo (npm workspaces) with `apps/web`, `apps/api` and `packages/shared`.
- Fastify API with environment validation, security headers, CORS and rate limiting.
- `/health` (liveness) and `/health/ready` (PostgreSQL + Redis readiness) endpoints.
- PostgreSQL schema for the full blueprint data model: users, scans, technologies, categories,
  fingerprints, detections and evidence, with migrations, indexes and database-level constraints.
- Idempotent seed with 26 technologies, 9 categories, 11 subcategories and 92 detection rules.
- A pure, shared fingerprint engine over eight evidence mechanisms: 92 rules, weighted confidence,
  grouped evidence, explicit version conflicts and per-rule accuracy fixtures.
- An SSRF-safe website scanner: URL policy, pinned DNS, manual redirects, timeouts, byte caps,
  header/HTML/resource extraction and stylesheet inspection, exposed as a stateless preview endpoint.
- A GitHub analyzer that never clones: fixed-origin REST access, a bounded recursive-tree file
  selection, manifest/config/import extraction, `.env` redaction and an optional read-only token,
  exposed as a second stateless preview endpoint.
- Asynchronous scan lifecycle: `POST /api/v1/scans` persists and enqueues, a separate worker runs the
  same scanners, and `GET /api/v1/scans/:id` polls a report with detections, evidence and coverage.
- Guest ownership by HttpOnly cookie, three retries with exponential backoff, permanent-failure
  short-circuiting, a 60-second report cache and a daily 30-day retention job.
- Optional Google OAuth with server-side opaque sessions (SHA-256 hashes only), constant-time state
  checks, account-owned scans, guest-to-account merge at sign-in and owner-scoped history and cache.
- Server-rendered PDF reports for completed scans, using standard fonts, WinAnsi sanitisation and
  capped evidence, behind the same owner check as the JSON report.
- A routed React client: landing and scan form, cursor-paginated history, polling progress without
  fabricated percentages, technology reports with expandable evidence, coverage metadata and warnings,
  a session-aware account screen, and a responsive rail-to-bar layout.
- A Manifest V3 Chrome extension with a minimal-permission popup that hands the active tab to the web
  app and starts one scan, without holding a second identity or calling the API itself.
- A four-project test suite: 510 API/web/extension tests with coverage floors, 43 PostgreSQL
  integration tests, a 34-case labelled detection corpus measured for precision and recall, HTTP
  security and cookie checks, and bounded-input performance budgets.
- Local PostgreSQL and Redis via Docker Compose.
- A production Compose stack (`compose.prod.yaml`) with multi-stage API/worker and web images, Caddy
  automatic HTTPS, SPA fallback, migrations and seed before startup, healthchecks, non-root processes,
  JSON logs and Docker log rotation. See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

See [`PLAN.md`](PLAN.md) for phase progress, [`docs/DATABASE.md`](docs/DATABASE.md) for the schema,
[`docs/FINGERPRINTS.md`](docs/FINGERPRINTS.md) for the detection model,
[`docs/SCANNER.md`](docs/SCANNER.md) for the website scanner's security model and limits,
[`docs/GITHUB.md`](docs/GITHUB.md) for the GitHub analyzer's API usage, file selection and
redaction, [`docs/BACKGROUND.md`](docs/BACKGROUND.md) for the scan lifecycle, retries, cache and
retention, [`docs/AUTH.md`](docs/AUTH.md) for Google OAuth, sessions, guest merge and PDF export,
[`docs/FRONTEND.md`](docs/FRONTEND.md) for routes, client data flow and design rules, and
[`docs/EXTENSION.md`](docs/EXTENSION.md) for the Chrome extension's launcher design, permissions and
build steps, [`docs/TESTING.md`](docs/TESTING.md) for the test strategy, coverage, accuracy, security
and performance budgets, and [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) for Docker, HTTPS,
migrations, logging, health checks, the free-tier path and operations.

## Requirements

| Tool           | Version     | Notes                         |
| -------------- | ----------- | ----------------------------- |
| Node.js        | 24 or newer | Developed on 26.x             |
| npm            | 11 or newer | Workspaces support required   |
| Docker Desktop | current     | Provides PostgreSQL and Redis |

## Quick start

```powershell
# 1. Install dependencies
npm install

# 2. Create your local environment file
Copy-Item .env.example apps/api/.env

# 3. Start PostgreSQL and Redis, and wait until both are healthy
npm run services:up

# 4. Create the schema and load the catalogue and detection rules
npm run db:migrate
npm run db:seed

# 5. Run API + worker + web together
npm run dev
```

- Web app: http://localhost:5173
- API: http://localhost:3000
- Health: http://localhost:3000/health · Readiness: http://localhost:3000/health/ready

Open the web app, enter a website or public repository URL, and the report opens at `/scans/:id`.
`/history` lists the scans created in that browser, `/account` signs in with Google when configured,
and `/system` shows live dependency state. To enable sign-in, set the three `GOOGLE_*` variables in
`apps/api/.env`; see [`docs/AUTH.md`](docs/AUTH.md). Without them, guest scanning still works and the
client hides sign-in.

To use the Chrome extension, build it and load `apps/extension/dist` as an unpacked extension at
`chrome://extensions`. It opens the web app at `VITE_WEB_APP_URL` (default `http://localhost:5173`):

```powershell
npm run build --workspace @stackscan/extension
```

See [`docs/EXTENSION.md`](docs/EXTENSION.md) for permissions, the handoff contract and rebuild steps.

Scan a public page or a public repository as a persisted job. Keep the cookie: it owns the scan.

```powershell
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$scan = Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/v1/scans `
  -ContentType 'application/json' -Body '{"type":"WEBSITE","target":"https://example.com"}' `
  -WebSession $session

Invoke-RestMethod -Uri ("http://localhost:3000" + $scan.statusUrl) -WebSession $session
```

The scan starts as `PENDING`, moves to `PROCESSING` and ends `COMPLETED` or `FAILED`. Poll the status
URL; `Retry-After` says how long to wait. See [`docs/BACKGROUND.md`](docs/BACKGROUND.md) for the full
lifecycle.

Synchronous previews (nothing is persisted) remain available for both analyzers:

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/v1/preview/website `
  -ContentType 'application/json' -Body '{"url":"https://example.com"}'

Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/v1/preview/github `
  -ContentType 'application/json' -Body '{"url":"https://github.com/vercel/next.js"}'
```

Anonymous GitHub access allows 60 requests per hour. Set the optional `GITHUB_TOKEN` (public
read-only) in `apps/api/.env` for regular use; see [`docs/GITHUB.md`](docs/GITHUB.md).

## Production stack

The production stack runs the same application behind Caddy with automatic HTTPS. Copy the production
environment template, set `SITE_ADDRESS` and `PUBLIC_ORIGIN`, then build and start:

```powershell
Copy-Item deploy/production.env.example deploy/production.env
# edit deploy/production.env: domain, public origin, database password
npm run docker:prod:up
npm run docker:prod:logs
```

Only Caddy publishes ports. `migrate` and `seed` run once before the API and worker start, and the
database, Redis, API and worker stay on the private Compose network. After the stack is healthy, run
the end-to-end smoke test (add `--insecure` only for the local internal CA):

```powershell
node deploy/smoke-test.mjs https://stackscan.example.com
bash deploy/backup.sh
```

The smoke test checks liveness, readiness and one real scan through Caddy, the API, Redis, the worker
and PostgreSQL. The backup script writes a compressed `pg_dump` archive under `backups/`. For a local
rehearsal on `localhost:8443`, see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md); it also covers DNS,
firewall rules, the Oracle Cloud Always Free path, container hardening, backups, upgrades, logging and
health checks.

## Scripts

| Command                                 | Purpose                               |
| --------------------------------------- | ------------------------------------- |
| `npm run dev`                           | API, worker and web together          |
| `npm run dev:api` / `npm run dev:web`   | One server at a time                  |
| `npm run dev:worker` / `start:worker`   | Background worker, watching or not    |
| `npm run dev:extension`                 | Rebuild the extension popup on change |
| `npm run typecheck`                     | TypeScript, all workspaces            |
| `npm run lint` / `npm run lint:fix`     | ESLint (type-aware)                   |
| `npm run format`                        | Prettier write                        |
| `npm test`                              | Vitest (API + web + extension)        |
| `npm run test:coverage`                 | Tests with coverage and floors        |
| `npm run test:accuracy`                 | Detection precision/recall report     |
| `npm run test:db`                       | Database tests (needs PostgreSQL)     |
| `npm run services:up` / `services:down` | Docker Compose lifecycle              |
| `npm run docker:prod:config`            | Validate the production Compose file  |
| `npm run docker:prod:up` / `down`       | Build and run the production stack    |
| `npm run docker:prod:logs`              | Follow production service logs        |
| `npm run smoke:prod -- <url>`           | End-to-end production smoke test      |
| `npm run db:generate` / `db:validate`   | Prisma client and schema checks       |
| `npm run db:migrate`                    | Create and apply migrations           |
| `npm run db:migrate:deploy`             | Apply pending migrations only         |
| `npm run db:seed`                       | Load catalogue and fingerprint rules  |

## Repository layout

```
apps/api          Fastify HTTP API, Prisma, background integration points
apps/web          React + Vite front end (design system lives here)
apps/extension    Chrome Manifest V3 popup launcher
packages/shared   Types and contracts shared across workspaces
docs              Blueprint, architecture, development notes
```

## Documentation

- [`docs/PROJECT_BLUEPRINT.md`](docs/PROJECT_BLUEPRINT.md) — product and system specification
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — module boundaries and dependency rules
- [`docs/DATABASE.md`](docs/DATABASE.md) — schema, constraints, migrations, seed and database tests
- [`docs/FINGERPRINTS.md`](docs/FINGERPRINTS.md) - evidence model, scoring, versions, rule coverage
- [`docs/SCANNER.md`](docs/SCANNER.md) - website scanner endpoint, SSRF model, limits, evidence mapping
- [`docs/GITHUB.md`](docs/GITHUB.md) - GitHub analyzer endpoint, API usage, file selection, redaction
- [`docs/BACKGROUND.md`](docs/BACKGROUND.md) - scan lifecycle, queue, retries, ownership, cache, retention
- [`docs/FRONTEND.md`](docs/FRONTEND.md) - routes, client data flow, polling rules, design system, tests
- [`docs/EXTENSION.md`](docs/EXTENSION.md) - Chrome launcher design, permissions, handoff, build and tests
- [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) - environment variables, commands, troubleshooting
- [`docs/TESTING.md`](docs/TESTING.md) - test strategy, coverage, accuracy, security and performance
- [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) - Docker, HTTPS, migrations, logging, health, free tier

## Scope

The MVP intentionally excludes private repositories, ZIP uploads, full-site crawling, machine
learning, public shareable reports and automatic browser surveillance. Features are added only when
they belong to the current phase.
