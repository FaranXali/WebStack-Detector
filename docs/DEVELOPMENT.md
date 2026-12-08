# Development guide

Everything needed to run StackScan locally, plus the failures you are most likely to hit and what
they actually mean.

## Prerequisites

| Tool           | Version     | Why                                                        |
| -------------- | ----------- | ---------------------------------------------------------- |
| Node.js        | 24 or newer | The API and tooling target modern Node; developed on 26.x  |
| npm            | 11 or newer | Workspaces and the install-script approval flow used below |
| Docker Desktop | current     | PostgreSQL 17 and Redis 7, defined in `compose.yaml`       |

Docker is optional in the sense that the API still boots without it — it will simply report its
dependencies as down. It is required for a working database, queue, and a green `/health/ready`.

## First-time setup

```powershell
# 1. Install dependencies (from the repository root)
npm install

# 2. Create the API environment file
Copy-Item .env.example apps/api/.env

# 3. Start PostgreSQL and Redis and wait for their healthchecks
npm run services:up

# 4. Generate the Prisma client (generated code is gitignored)
npm run db:generate

# 5. Create the schema in the development database
npm run db:migrate

# 6. Load the technology catalogue (idempotent, safe to re-run)
npm run db:seed

# 7. Run the API, background worker and web client together
npm run dev
```

`db:migrate` applies `apps/api/prisma/migrations` to the database in `DATABASE_URL` and regenerates
the client. The migration is the source of truth: never edit an applied migration, add a new one.

`db:seed` loads the global catalogue: technologies, categories, subcategories and fingerprint rules.
It uses upserts only, so running it again updates copy and rule definitions instead of duplicating
rows. It deliberately contains no scans or detections. Seeding never re-enables a rule an operator
disabled.

| URL                                | What it is                               |
| ---------------------------------- | ---------------------------------------- |
| http://localhost:5173              | Web client (Vite dev server)             |
| http://localhost:3000              | API                                      |
| http://localhost:3000/health       | Liveness                                 |
| http://localhost:3000/health/ready | Readiness (queries PostgreSQL and Redis) |

The web client calls `/api/v1/*` on its own origin. Vite proxies `/api` to `127.0.0.1:3000`, so
there is no CORS dance in daily development and no base URL to configure in the client.

## Environment variables

The canonical file is **`apps/api/.env`**. npm runs workspace scripts from the workspace directory,
and both the API (`dotenv/config`) and the Prisma CLI (`prisma.config.ts`) load `.env` from the
current working directory. A `.env` at the repository root will not be picked up.

`.env.example` documents every variable. The important ones:

| Variable                                  | Required | Default                 | Notes                                                                                               |
| ----------------------------------------- | -------- | ----------------------- | --------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                            | yes      | —                       | Must be `postgresql://` or `postgres://`                                                            |
| `REDIS_URL`                               | yes      | —                       | Must be `redis://` or `rediss://`                                                                   |
| `NODE_ENV`                                | no       | `development`           | `development`, `test` or `production`                                                               |
| `API_HOST` / `API_PORT`                   | no       | `0.0.0.0` / `3000`      |                                                                                                     |
| `CORS_ORIGINS`                            | no       | `http://localhost:5173` | Comma-separated exact origins, no wildcards                                                         |
| `LOG_LEVEL`                               | no       | `info`                  | `fatal` … `trace`                                                                                   |
| `RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_MAX` | no       | `60000` / `120`         | Per client IP, all routes                                                                           |
| `WORKER_CONCURRENCY`                      | no       | `1`                     | Scans one worker runs at once (1–10); keep low without a GitHub token                               |
| `GITHUB_TOKEN`                            | no       | —                       | Public read-only token for the GitHub analyzer; raises the API limit from 60 to 5,000 requests/hour |
| `WEB_APP_URL`                             | no       | `http://localhost:5173` | Web origin the OAuth callback redirects to; no trailing slash                                       |
| `GOOGLE_CLIENT_ID`                        | no       | —                       | Google OAuth client; all three Google values must be set together                                   |
| `GOOGLE_CLIENT_SECRET`                    | no       | —                       | Server-only secret; never sent to the browser                                                       |
| `GOOGLE_REDIRECT_URI`                     | no       | —                       | Must be registered in Cloud Console; `https://` in production                                       |
| `SESSION_TTL_DAYS`                        | no       | `30`                    | Session lifetime (1–365); expired rows stop resolving immediately                                   |

Validation happens once at boot. An invalid or missing value makes the process exit with a list of
every problem, rather than failing later inside a driver:

```
Invalid environment configuration:
  - DATABASE_URL: must be a postgresql:// connection string
  - REDIS_URL: must be a redis:// or rediss:// URL
```

Never commit `apps/api/.env`. `.gitignore` excludes `.env` and every `.env.*` except
`.env.example`.

The extension has its own optional build-time file, `apps/extension/.env` (template:
`apps/extension/.env.example`). `VITE_WEB_APP_URL` sets the web origin the popup opens and defaults to
`http://localhost:5173`. Vite inlines it, so rebuild the extension after changing it.

## Production stack

The production images and Compose stack live in `compose.prod.yaml`, `deploy/Dockerfile`,
`deploy/web.Dockerfile` and `deploy/Caddyfile`. They are separate from the development
`compose.yaml`, which only runs PostgreSQL and Redis.

```powershell
Copy-Item deploy/production.env.example deploy/production.env
# edit deploy/production.env: SITE_ADDRESS, PUBLIC_ORIGIN, POSTGRES_PASSWORD
npm run docker:prod:config   # validate substitution and YAML
npm run docker:prod:up       # build images, migrate, seed, start
npm run docker:prod:logs     # follow all services
npm run docker:prod:down     # stop; named volumes keep data
node deploy/smoke-test.mjs https://localhost:8443 --insecure   # end-to-end check
bash deploy/backup.sh        # compressed PostgreSQL dump in backups/
```

Only Caddy publishes ports. `migrate` and `seed` run once and exit; the API and worker start only
after the seed succeeds. For a local rehearsal use `SITE_ADDRESS=localhost`,
`PUBLIC_ORIGIN=https://localhost:8443`, `HTTP_PORT=8080` and `HTTPS_PORT=8443`, then open
<https://localhost:8443> and accept the internal-CA warning. `curl.exe -k` is the command-line
equivalent. The public path, Oracle Cloud Always Free steps, DNS, firewall, backups, upgrades and
health model are in [`DEPLOYMENT.md`](DEPLOYMENT.md).

The container runtime is the same TypeScript source as development: `tsx` is a runtime dependency,
while the Prisma CLI is confined to the `tools` image used by `migrate` and `seed`. Do not add a
`tsc` emit without addressing Prisma's generated TypeScript and the extensionless imports; see the
deployment guide for why.

## Commands

| Command                                        | Purpose                                              |
| ---------------------------------------------- | ---------------------------------------------------- |
| `npm run dev`                                  | API, worker and web dev servers together             |
| `npm run dev:api` / `npm run dev:web`          | One server at a time                                 |
| `npm run dev:worker` / `start:worker`          | Background worker, watching or once                  |
| `npm run dev:extension`                        | Rebuild the extension popup on change                |
| `npm run typecheck`                            | TypeScript, all workspaces                           |
| `npm run lint` / `npm run lint:fix`            | ESLint with type-aware rules                         |
| `npm run format` / `npm run format:check`      | Prettier                                             |
| `npm test` / `npm run test:watch`              | Vitest, API, web and extension projects              |
| `npm run test:coverage`                        | The same suite with V8 coverage and floors           |
| `npm run test:accuracy`                        | Printable detection precision/recall report          |
| `npm run build`                                | Production build of web and extension workspaces     |
| `npm run services:up`                          | `docker compose up -d --wait` (blocks until healthy) |
| `npm run services:status`                      | `docker compose ps`                                  |
| `npm run services:down`                        | Stop containers; named volumes keep data             |
| `npm run docker:prod:config`                   | Validate the production Compose configuration        |
| `npm run docker:prod:up` / `down`              | Build/run or stop the production stack               |
| `npm run docker:prod:logs`                     | Follow production logs                               |
| `npm run smoke:prod -- <url>`                  | Liveness, readiness and one real scan                |
| `npm run db:generate` / `npm run db:validate`  | Prisma client and schema                             |
| `npm run db:migrate`                           | Create/apply migrations in development               |
| `npm run db:migrate:deploy`                    | Apply pending migrations only (deployment)           |
| `npm run db:seed`                              | Load technologies, categories and rules (idempotent) |
| `npm run test:db`                              | Database integration tests (needs PostgreSQL)        |
| `npm run db:studio --workspace @stackscan/api` | Prisma Studio                                        |

## Database notes (Prisma 7)

Prisma 7 differs from older tutorials in ways that produce confusing errors:

- **No `url` in `schema.prisma`.** The datasource block only declares the provider. The CLI reads
  the connection string from `prisma.config.ts`; the runtime passes it through the `PrismaPg`
  driver adapter in `apps/api/src/services/database.ts`. Adding `url = env("DATABASE_URL")` back to
  the schema fails validation with `P1012`.
- **The client is generated into the source tree** (`apps/api/src/generated/prisma`) and is
  gitignored. Run `npm run db:generate` after a fresh clone and after every schema change.
- **CHECK constraints live in the migration, not the schema.** Prisma cannot express them, so
  `Scan_owner_exactly_one` and `Detection_confidence_score_range` are appended to the initial
  migration SQL. `npm run db:validate` will not warn if they are missing — only `npm run test:db`
  proves they are applied.
- **Migrations need a shadow database.** `prisma migrate dev` diffs the schema against a temporary
  database, which requires the PostgreSQL role to be able to create one. The local `stackscan` user
  is a superuser, so this works out of the box; a restricted production role needs
  `shadowDatabaseUrl` in `prisma.config.ts`.

## Database workflow

```powershell
# After editing prisma/schema.prisma
npm run db:migrate              # creates a migration, applies it, regenerates the client
npm run db:validate             # schema syntax only
npm run test:db                 # applies migrations to stackscan_test and runs the rules tests
```

The seed command is registered in `apps/api/prisma.config.ts` under `migrations.seed`, so
`npm run db:seed` works from any environment without a global `tsx` install.

`npm run test:db` uses a **separate database**, `stackscan_test`, so integration tests never truncate
your development data. The default connection is
`postgresql://stackscan:stackscan@localhost:5432/stackscan_test`; override it with
`TEST_DATABASE_URL`. The script creates the database if needed and applies migrations with
`prisma migrate deploy`, then runs Vitest sequentially. See [`DATABASE.md`](DATABASE.md) for the full
schema.

## Fingerprint engine workflow

The engine is pure: no Prisma, no Fastify, no network, no file system. That is not a convention — an
ESLint block fails the build if `apps/api/src/fingerprint/**` imports infrastructure. Scanners hand
it observations (headers, HTML, manifests, config) and receive detections.

```
apps/api/src/fingerprint/
  rule-schema.ts   what a valid rule is (Zod), column/JSONB split, defaults
  normalize.ts     trimming, de-duplication and size caps before matching
  matcher.ts       per-mechanism matching and version capture, compiled once
  confidence.ts    weights, grouping, HIGH/MEDIUM/LOW thresholds
  version.ts       pinned-version normalization and conflict detection
  engine.ts        createDetectionEngine(rules).detect(source, observations)
  catalogue/       92 rules across frontend, CMS/CSS, backend, data, build/runtime
```

To add a rule:

1. Add a definition to the relevant `catalogue/*.ts` file.
2. Add one fixture to `apps/api/test/fingerprint/rule-fixtures.ts`, keyed
   `<technologySlug>/<ruleName>`. The suite fails if it is missing or does not fire.
3. Run `npm test` — schema, matching, scoring and fixture checks need no services.
4. Run `npm run db:seed` to upsert the row, then `npm run test:db` to prove the JSONB round trip.

Rule storage is documented in [`FINGERPRINTS.md`](FINGERPRINTS.md): weights, thresholds, the coverage
matrix and the known weak spots. The rule loader (`services/fingerprint-rules.ts`) returns both valid
rules and invalid rows; a single malformed row is reported and skipped rather than failing a scan.

## Website scanner workflow

```
apps/api/src/scanner/website/
  url-policy.ts   scheme/port/credential checks, DNS resolution, IPv4+IPv6 blocklists
  fetcher.ts      pinned undici transport, manual redirects, deadlines, byte caps
  extractor.ts    headers, raw HTML, script/stylesheet URLs -> observations
  scan.ts         fetch document, inspect <=10 stylesheets, call the engine
```

Try it against a public page while the API is running (nothing is stored):

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/v1/preview/website `
  -ContentType 'application/json' -Body '{"url":"https://example.com"}'
```

To change scanner behaviour:

1. **Limits** live in `DEFAULT_LIMITS` in `fetcher.ts` (timeouts, byte caps, redirect and stylesheet
   counts). They are constants, not environment variables, so a deployment cannot accidentally
   disable a security budget.
2. **Address policy** lives in `url-policy.ts`. Add ranges there, not in the fetcher, and add a test
   in `test/scanner/url-policy.test.ts`.
3. **Extraction** lives in `extractor.ts`. If you add a resource type, keep the observation shape
   from `packages/shared/src/detection.ts` and cap the count.
4. `allowPrivateAddresses` is a test-only option for the local fixture server. Do not connect it to
   configuration; the safety of the endpoint depends on it being unreachable in production.

`npm test` covers the scanner with an injected transport plus one real loopback HTTP server, so no
public network access is required. Live-site behaviour is a manual check, not a test: what a site
serves today is not a stable contract.

## GitHub analyzer workflow

```
apps/api/src/scanner/github/
  repository.ts   repository-root URL validation (github.com only)
  client.ts       fixed api.github.com transport, redirects, caps, Zod payloads, error mapping
  files.ts        recursive-tree selection: manifests, config, source; exclusions and budgets
  extract.ts      manifest/config/compose/import parsers and .env redaction
  scan.ts         metadata, private check, tree, four workers, deadline, warnings
```

Try it against a public repository while the API is running (nothing is stored):

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/v1/preview/github `
  -ContentType 'application/json' -Body '{"url":"https://github.com/vercel/next.js"}'
```

`GITHUB_TOKEN` is optional. Without it the request uses anonymous access, which GitHub limits to 60
requests per hour; a scan can use up to 42 requests. Set a fine-grained public read-only token in
`apps/api/.env` for regular use. The token is sent only as a header and never logged.

To change analyzer behaviour:

1. **Limits** live in `scan.ts` and `files.ts` (request deadline, total deadline, worker count, file
   counts and byte budgets). Keep them constants: a deployment must not be able to disable a budget.
2. **Selection** lives in `files.ts`. Add an exclusion or a category there, and extend
   `test/scanner/github/files.test.ts`.
3. **Extraction** lives in `extract.ts`. Every parser treats input as untrusted text, caps its input
   and returns observations only; never execute or evaluate repository content.
4. **Secret handling** is allowlist-based. Only the documented `.env` keys are read, and credentials,
   query strings and fragments are stripped before a value becomes evidence. Add a test when you add
   a key.

GitHub tests are fully offline: the transport is injected, so no token or network access is needed.
`docs/GITHUB.md` documents the endpoints, selection budget, parsers, error mapping and limitations.

## Background worker workflow

```
apps/api/src/worker/
  index.ts      worker entry point: load env, start, exit non-zero on failure
  run.ts        BullMQ adapter: concurrency, lock, events, retention, graceful shutdown
  processor.ts  claim → scan → persist; permanent/transient failure classification
  retention.ts  30-day cutoff used by the daily job
apps/api/src/services/
  queue.ts      lazy producer, job id = scan id, retry policy, retention scheduler
  scans.ts      create/enqueue and owner-scoped report read
  report-cache.ts 60-second cache key and TTL
```

Run the API and worker in separate terminals when debugging a scan:

```powershell
npm run dev:api
npm run dev:worker
```

Create a scan and poll it:

```powershell
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$scan = Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/v1/scans `
  -ContentType 'application/json' -Body '{"type":"WEBSITE","target":"https://nextjs.org"}' `
  -WebSession $session

Invoke-RestMethod -Uri ("http://localhost:3000" + $scan.statusUrl) -WebSession $session
```

`-WebSession` keeps the `stackscan_guest` cookie. Without it, `GET` returns `404` by design. The
worker log prints `job completed` or `job failed` with the scan id.

To change background behaviour:

1. **Retry policy** lives in `services/queue.ts` (`attempts`, backoff) and `worker/processor.ts`
   (`PERMANENT_CODES`). A new permanent error code belongs in that set with a test.
2. **Concurrency** is `WORKER_CONCURRENCY`, bounded 1–10. Do not raise it without a GitHub token; the
   anonymous quota is 60 requests/hour and one scan can use up to 42.
3. **Retention** is `RETENTION_DAYS` and `retentionCutoff` in `worker/retention.ts`; the cron pattern
   and scheduler id live in `services/queue.ts`.
4. **Cache** is `REPORT_CACHE_TTL_SECONDS` in `services/report-cache.ts`. Keep the owner segment in
   the key (`user:<id>` or `guest:<id>`); removing it would let one owner read another owner's cached
   report.

The processor tests inject fake database and detection services, so they need neither Redis nor
PostgreSQL. `docs/BACKGROUND.md` documents the state machine, retry table, cache and retention.

## Authentication workflow

Sign-in is optional. Leave `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI` unset
and every route keeps working with guest ownership; `/api/v1/auth/google` returns `503`. Setting only
some of them is a startup error, by design.

Files:

```
apps/api/src/
  routes/auth.ts          /auth/google, callback, /auth/me, /auth/logout
  services/auth.ts        session creation, resolution and guest merge
  services/google-oauth.ts authorization URL, token exchange, verified userinfo
  lib/auth.ts             cookie names, token/hash/state helpers, constant-time compare
  lib/owner.ts            ScanOwner, owner filter and cache segment
  services/report-pdf.ts  PDF renderer for completed reports
apps/web/src/features/auth/
  AuthProvider.tsx        /auth/me state for the whole client
  AccountPage.tsx         guest, signed-in, unconfigured and result states
```

To test without Google credentials, use the guest path:

```powershell
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
Invoke-RestMethod http://localhost:3000/api/v1/auth/me -WebSession $session
# user = null, configured = false
```

With credentials configured, open <http://localhost:5173/account> and use **Continue with Google**.
The callback is at `/api/v1/auth/google/callback`; it must match the URI registered in Cloud Console
exactly. After sign-in, `/history` should show the scans created before sign-in. The full setup,
security model and limitations are in [`AUTH.md`](AUTH.md).

PDF export uses the same owner check as the JSON report:

```powershell
Invoke-WebRequest -Uri http://localhost:3000/api/v1/scans/<id>/report.pdf `
  -WebSession $session -OutFile report.pdf
```

A pending or processing scan returns `409 report_not_ready`; another owner's id returns `404`.

## Frontend workflow

```
apps/web/src
  app/App.tsx          BrowserRouter and the route table
  components/layout/   AppShell, Rail, WorkspaceNav, PageHeader, StackMark
  components/ui/       Button, DataRow, Section, StatusDot
  features/home/       landing page and scan form
  features/scans/      history, report, evidence, coverage, status badge, hooks
  features/system/     System screen and its hook
  lib/api-client.ts    fetch wrapper, typed scan and system calls
  lib/format.ts        duration, relative time, target labels
  styles/globals.css   design tokens (the only place colours are declared)
```

Start only the client when the API is already running:

```powershell
npm run dev:web
```

Open http://localhost:5173. Vite proxies `/api` to the API, so requests and the guest cookie are
same-origin. Creating a scan navigates to `/scans/:id`; `/history` reads the same guest's list.

To add or change a screen:

1. Add the route in `apps/web/src/app/App.tsx`. It inherits the shell and the skip link.
2. Add a `WorkspaceNav` item only for a primary destination; do not add a placeholder link.
3. Call `useDocumentTitle` from the page.
4. Put HTTP access in `lib/api-client.ts` and state in a hook under the feature folder.
5. Add a test in `apps/web/test/` that sets `window.history.replaceState({}, '', '/your-route')`,
   stubs `fetch`, and renders `<App />`.

Polling rules live in `features/scans/useScanReport.ts`: two-second chained timeouts while `PENDING`
or `PROCESSING`, stop on `COMPLETED`/`FAILED`, retry a transient read failure after four seconds, and
do not retry a `404`. The API's `Retry-After` is advisory; the client uses the same two seconds.

The guest cookie is HttpOnly, so `document.cookie` will not show it. Inspect it under DevTools →
Application → Cookies if you need to confirm ownership while debugging. Deleting it makes existing
scan ids return `404`, which is the ownership model working, not a routing bug.

Deep links work in development because Vite serves `index.html` for unknown paths. The production
Caddyfile does the same with `try_files {path} /index.html`, so `/scans/:id` works without a separate
rewrite rule. A different static host must configure that fallback itself.

## Extension workflow

```
apps/extension
  public/manifest.json   MV3, `activeTab` only
  public/icons/          toolbar icons, 16/32/48/128
  src/Popup.tsx          loading, error, unsupported and scannable states
  src/target.ts          active-tab URL eligibility
  src/urls.ts            scan and dashboard handoff URLs
  src/config.ts          VITE_WEB_APP_URL
  src/chrome.ts          the only Chrome API access
  src/styles.css         design tokens duplicated from the web client
```

Build once and load the unpacked extension:

```powershell
npm run build --workspace @stackscan/extension
# chrome://extensions -> Developer mode -> Load unpacked -> apps/extension/dist
```

Rebuild on change while iterating:

```powershell
npm run dev:extension
```

Then press the reload icon on the StackScan card in `chrome://extensions`. There is no extension dev
server: Chrome loads the built `dist` directory, and a stale build is the usual reason a change does
not appear.

The popup reads the active tab's URL through `chrome.tabs.query({ active: true, currentWindow: true })`
and opens the web app at `VITE_WEB_APP_URL` with `?target=<encoded>&autostart=1`. The web app prefills
and submits that target exactly once; see [`EXTENSION.md`](EXTENSION.md) for the handoff contract and
why the extension does not call the API itself.

To change the popup:

1. Keep Chrome API calls in `src/chrome.ts`; the popup tests stub that module's `chrome.tabs` methods.
2. Keep URL rules in `src/target.ts` and add a case to `test/target.test.ts`. They do not replace the
   API's validation.
3. Keep the manifest minimal. `test/manifest.test.ts` fails if a host permission, content script or
   background worker appears, or if an icon's real dimensions stop matching its key.
4. Do not edit `apps/web/src/styles/globals.css` and `apps/extension/src/styles.css` in only one place;
   the tokens are duplicated so the extension builds independently.

## Install scripts and npm 11

npm 11 does not run package install scripts until they are explicitly approved. This project
approves exactly three package/version pairs in the root `package.json` under `allowScripts`:

- `prisma@7.10.1`
- `@prisma/engines@7.10.1`
- `esbuild@0.28.2`

If a future dependency needs a script, review it rather than disabling the protection:

```powershell
npm install-scripts ls
npm install-scripts approve <package>
```

The version pin matters: approving `prisma` does not automatically approve `prisma@8.x` later.

## Troubleshooting

### `/health/ready` returns 503

That is the endpoint working correctly. The response body names the failing dependency and the real
error, and the System screen shows the same text. Typical messages:

| Message                                                   | Meaning                                                         |
| --------------------------------------------------------- | --------------------------------------------------------------- |
| `Can't reach database server at localhost:5432/stackscan` | Nothing is listening. Start Docker: `npm run services:up`       |
| `password authentication failed`                          | `DATABASE_URL` does not match the credentials in `compose.yaml` |
| `Not connected to Redis at localhost:6379`                | Redis is not running, or `REDIS_URL` is wrong                   |

Check container health with `npm run services:status`. Both services should read `healthy`; the API
becomes ready within a few seconds of the healthchecks passing.

### A scan stays `PENDING`

Nothing is consuming the queue. Start the worker (`npm run dev:worker`) and check its terminal. If the
worker logs `worker connection error`, Redis is unreachable even though the API may still be ready.
If the worker is running but idle, confirm both processes use the same `REDIS_URL`.

A scan does not expire on its own; retention only removes scans after 30 days. A genuinely lost job can
be re-enqueued by creating a new scan, because the API does not expose a replay endpoint.

### `POST /api/v1/scans` returns `503 queue_unavailable`

Redis is down or not accepting commands. The scan row is deliberately marked `FAILED` rather than left
`PENDING`, so a client polling it gets a terminal answer instead of waiting forever. Start Redis
(`npm run services:up`) and retry.

### The worker exits immediately at boot

It validates the same environment as the API. Read the printed configuration errors; the usual cause
is running from the repository root without `apps/api/.env`, or an invalid `WORKER_CONCURRENCY`
(outside 1–10). The worker does not start a web server, so no port conflict is involved.

### BullMQ logs a connection error on every reconnect

The API's queue producer attaches an `error` listener so ioredis failures do not become unhandled
events; the actual consequence is reported by `POST /api/v1/scans` as `503`. The worker logs the same
errors as `worker connection error`. Both stop once Redis is reachable.

### Docker is not installed or the daemon is not running

`npm run services:up` fails with a message about the Docker CLI or the pipe. Install Docker Desktop,
start it, and wait for the engine to report running. `docker info` should succeed before retrying.
The API does not need Docker to start, so you can keep working on the front end while dependencies
report down.

### Port already in use

| Port | Owner                |
| ---- | -------------------- |
| 3000 | API                  |
| 5173 | Vite dev server      |
| 5432 | PostgreSQL container |
| 6379 | Redis container      |

On Windows PowerShell:

```powershell
Get-NetTCPConnection -LocalPort 3000 -State Listen |
  Select-Object -ExpandProperty OwningProcess -Unique |
  ForEach-Object { Stop-Process -Id $_ }
```

A second Vite instance fails loudly instead of silently moving to another port (`strictPort: true`),
because a moved port would break the CORS allowlist and the proxy expectation.

### `prisma.config.ts` cannot find `DATABASE_URL`

Both the API and the Prisma CLI read `apps/api/.env`. Run Prisma through the root scripts (which use
`--workspace`) or from `apps/api`; running `npx prisma` from the repository root will not see the file.

### `prisma migrate dev` complains about the shadow database

`prisma migrate dev` creates and drops a temporary shadow database to diff the schema. If the role in
`DATABASE_URL` cannot create databases, Prisma reports `P3014`. Either grant `CREATEDB` to that role
or set `shadowDatabaseUrl` in `prisma.config.ts`. `prisma migrate deploy` (used by `test:db`) does not
need a shadow database.

### `npm run test:db` cannot create `stackscan_test`

The prepare script connects to the `postgres` maintenance database and runs `CREATE DATABASE`. If it
fails, PostgreSQL is down (`npm run services:up`) or the credentials in `TEST_DATABASE_URL` differ
from `compose.yaml`. The database name is validated to be a plain identifier before it is
interpolated into SQL.

### The seed reports an unknown category or subcategory

The seed resolves categories by name from its own in-memory data, so this error means a technology
references a category or subcategory that is missing from `CATEGORIES` in
`apps/api/prisma/seed.ts`. It fails before writing the technology, leaving the catalogue unchanged.

### The web app shows "API unreachable"

The API process is not answering. Start it with `npm run dev:api`. A 502 from the Vite proxy is the
dev-server equivalent of "the backend is down", which is why the UI reports it as a gateway failure
rather than an API error. If the API is running but the message persists, check its terminal for a
configuration error at boot.

### History is empty although scans exist

History is owner-scoped: `GET /api/v1/scans` filters by the resolved session user or the
`stackscan_guest` cookie, and a different browser or a cleared cookie jar legitimately sees nothing.
Confirm the scan exists in PostgreSQL:

```powershell
docker compose exec postgres psql -U stackscan -d stackscan -c 'SELECT id, "userId", "guestId", status, target FROM "Scan" ORDER BY "createdAt" DESC LIMIT 5;'
```

If the row has a `guestId` and the browser has no matching cookie, the history is empty by design.
If it has a `userId`, the browser must be signed in as that account. Deleting a cookie does not delete
the scans; it only removes this browser's access to them. Signing in merges guest scans into the
account (see [`AUTH.md`](AUTH.md)).

### A report URL says "Scan unavailable"

The report request failed, most often with `404`. The API deliberately returns `404` both for a scan
that does not exist and for one owned by another guest, so the message cannot confirm existence. Check
the scan id in the URL against the database row and its `guestId`. A malformed id also returns `404`
without querying; scan ids are never longer than 64 characters.

### A deep link 404s outside development

Development works because Vite serves `index.html` for unknown paths. `BrowserRouter` is client-side
routing: a static host that only knows real files returns its own 404 for `/scans/:id` before React
loads. Configure the host to rewrite unknown paths to `index.html` (SPA fallback), or use hash routing,
which this project does not.

### The extension popup opens the wrong web origin

`VITE_WEB_APP_URL` is inlined at build time. Set it in `apps/extension/.env`, rebuild with
`npm run build --workspace @stackscan/extension`, then reload the extension in `chrome://extensions`.
Editing `.env` without rebuilding changes nothing, and a non-HTTP(S) value falls back to
`http://localhost:5173`.

### A change to the popup does not appear in Chrome

Chrome loads `apps/extension/dist`, not `src`. Run the build (or `npm run dev:extension` to watch) and
press the reload icon on the extension card. Also confirm you are editing the workspace that was
loaded; loading the repository root instead of `apps/extension/dist` produces a missing-manifest error.

### The production stack fails at `migrate`

`seed`, `api`, `worker` and `web` do not start until `migrate` exits successfully, by design. Read the
actual error:

```powershell
docker compose --env-file deploy/production.env -f compose.prod.yaml logs migrate
```

`P1001` means PostgreSQL was not reachable: confirm `postgres` is healthy and that `POSTGRES_PASSWORD`
is URL-safe (it is embedded in `DATABASE_URL`). A failed SQL migration is not something to patch in
place: fix it in a new migration locally and redeploy. If a destructive migration already ran, restore
the backup taken before the upgrade.

### Caddy cannot obtain a certificate

Check `docker compose --env-file deploy/production.env -f compose.prod.yaml logs web` for the ACME
error. The usual causes are DNS not pointing at the host yet, inbound 80/443 blocked by the cloud
security list, the OS firewall blocking them, or another process already listening on 80/443. ACME also
has rate limits; repeated failed attempts can delay a retry. For `SITE_ADDRESS=localhost` no ACME is
involved: Caddy uses its internal CA, so the browser warning and `curl -k` are expected.

### The web container stays unhealthy

The healthcheck calls Caddy's loopback admin endpoint, so a failure means Caddy is not running or did
not load its configuration. Read `logs web`; a syntax error in the Caddyfile stops the process. Confirm
the admin endpoint is still `127.0.0.1:2019` and has not been disabled. The check intentionally does
not call the public HTTPS listener, because that needs SNI for `SITE_ADDRESS`.

### `docker compose down` kept the data

That is correct. Named volumes survive `down`, including `postgres-data`. Only
`docker compose --env-file deploy/production.env -f compose.prod.yaml down -v` removes them, which
deletes the database. Use it only for a deliberate clean install or a rehearsal.

## Tests

[`TESTING.md`](TESTING.md) is the full reference for strategy, coverage, accuracy, security and
performance. This section is the short version.

`npm test` runs three default Vitest projects from one root config; the database suite is a fourth,
separate project:

- **`api`** (Node): environment validation, health/readiness contracts, the error envelope, security
  headers, version drift, database error translation, the fingerprint engine, the website scanner
  (URL policy, fetcher, extractor, scan), the GitHub analyzer (URL parsing, transport, client, file
  selection, extraction, end-to-end fixture repository) and background processing (processor
  classification, scan routes, cookies, metadata mapping). Route tests inject fake services through
  `buildServer({ config, services })` and use `fastify.inject()` — no ports, no real database, no
  Redis, no GitHub token.
- **`web`** (jsdom, Testing Library): the shell landmarks and routing, the scan form request and
  error state, report status states, detections and expandable evidence, coverage warnings, GitHub
  coverage and analyzed files, failure rendering, a 404 report, history pagination, the empty history
  state, and the extension handoff (prefill, exactly one POST under StrictMode, no unasked submit).
  `fetch` is stubbed per test and `window.history` selects the route.
- **`extension`** (jsdom): active-tab eligibility (web URLs accepted; Chrome, extension, local,
  credential-bearing, malformed and oversized URLs refused), handoff URL encoding, the MV3 manifest
  and real icon dimensions, and popup states (scannable, unsupported, unreadable tab with retry,
  missing URL). `chrome.tabs` is a small stub; there is no browser.

The web tests render the real `<App />`, including `BrowserRouter`, so they exercise the route table and
the shell rather than isolated components. jsdom cannot evaluate Tailwind breakpoints or pixels;
layout is checked in a browser, and the test suite guards behaviour and content.

The fingerprint tests have three layers: unit tests per module, one mandatory fixture per catalogue
rule, and ten whole-stack scenarios that assert the **exact** set of detected technologies — including
pages that must detect nothing and a deliberately conflicting version. See
[`FINGERPRINTS.md`](FINGERPRINTS.md#testing).

Readiness is tested against stubbed probe results. Whether real PostgreSQL and Redis are reachable is
an environment fact, verified by running the stack, not by a unit test.

### Database tests

`npm run test:db` is a **third** project (`vitest.db.config.ts`), kept out of `npm test` so the
default suite needs no infrastructure. It runs against `stackscan_test` and covers what only
PostgreSQL can prove:

- the owner XOR constraint (neither and both rejected, guest and user accepted);
- one detection per technology per scan (`P2002`);
- the confidence range including both boundaries;
- scan deletion cascading to detections and evidence while preserving the catalogue;
- fingerprint deletion nulling evidence instead of deleting it;
- `RESTRICT` when deleting a technology that has detections;
- running the seed twice producing the same counts;
- all 92 fingerprint rows surviving the JSONB round trip, validating, and loading with their
  technology;
- a disabled rule staying disabled after a reseed, and a malformed row being reported as invalid;
- scan lifecycle transitions: claim once, preserve the first start time, refuse a failed scan;
- owner-filtered reads, idempotent completion that replaces detections, metadata persistence and a
  late failure not overwriting a completed report;
- guest history ordering, cursor pages across timestamp ties, cross-guest cursor isolation, detection
  counts and failure codes;
- 30-day retention deleting only old scans and cascading detections and evidence;
- the end-to-end flow from HTTP creation through the queue id and worker processor to a completed
  report, a valid PDF and history, with a second guest receiving `404` for the same scan.

Test files share one database, so `fileParallelism` is disabled and each test truncates all tables
first. The tests exercise the migration SQL, not a schema pushed from the Prisma schema, which is why
they also catch a missing CHECK constraint.

### Accuracy, security and performance

The same API project also contains three focused suites:

- `test/accuracy/` runs a 34-case labelled corpus of recorded observations and enforces precision and
  recall of at least 0.95 with an exact set match. `npm run test:accuracy` prints the measured numbers.
- `test/security/http.test.ts` asserts Helmet headers, the exact CORS allowlist, global and per-route
  rate limits, the 1 MiB body cap, the uniform error envelope and production cookie flags.
- `test/performance/budgets.test.ts` measures a 1 MiB HTML document, the 5,000-observation cap and a
  100-detection PDF. Budgets are generous on purpose: they catch algorithmic regressions, not CI
  variance, and are not a load test.

The database suite adds `test/db/flow.test.ts`, which is the automated end-to-end proof described
above.

## Current limitations

- The API runs through `tsx` in production as well; there is no compiled bundle. Prisma 7 generated
  TypeScript and extensionless ESM imports make a `tsc` emit fragile, so this is a deliberate
  size/startup trade-off documented in [`DEPLOYMENT.md`](DEPLOYMENT.md).
- The website scanner fetches one page and does not execute JavaScript: `JS_GLOBAL` website rules
  cannot fire, and other pages or client-side routes are not inspected (see
  [`SCANNER.md`](SCANNER.md#known-limitations)).
- The GitHub analyzer reads a bounded selection of files, not a clone: an import or dependency
  declared outside that selection is invisible, and very large repositories may report a truncated
  tree (see [`GITHUB.md`](GITHUB.md#known-limitations)).
- Invalid rules are reported by the loader but not yet surfaced in an API or UI.
- Scan ownership is a guest cookie or an optional Google session. Clearing the guest cookie loses
  access to guest scans; cross-device history requires signing in, and live Google sign-in is not
  verified here because no credentials are configured.
- A queued or running scan cannot be cancelled, and a lost job is recovered by starting a new scan
  rather than replaying the old one.
- The API and worker are separate processes supervised by Docker Compose on one host. There is no
  multi-host orchestration, autoscaling or queue-depth alerting.
- 30-day retention is implemented as a daily BullMQ job; it runs only while a worker is alive, so a
  permanently stopped worker also stops deletion.
- The web client is a guest-or-account SPA: history belongs to one browser cookie or one session. The
  production Caddyfile rewrites unknown paths to `index.html` for deep links; a different static host
  must do the same.
- Realtime updates are not implemented; a report polls every two seconds, and history refreshes on
  demand rather than when a scan finishes.
- The Chrome extension is a launcher only: it reads the active tab URL with `activeTab`, then opens the
  web app. It does not call the API, read page content, run in the background or scan automatically.
- Chrome internal pages, the Web Store, `file://` URLs and other non-HTTP(S) tabs cannot be scanned;
  this is a browser restriction, not a missing feature.
- The extension is built for Chromium Manifest V3 only. It has no Firefox or Safari build and is not
  published to the Chrome Web Store.
- The unpacked extension was verified from its built artifact with a stubbed `chrome` API. Confirming
  that a real Chrome profile grants the active URL through `activeTab` remains a manual check.
- `npm audit` reports four advisories (one low, three high), all in the Prisma CLI/development
  dependency chain, not in shipped source. The offered automatic fix downgrades Prisma across a major
  version, so it is deferred.
- No public deployment was performed from this environment. The production stack was verified locally
  with Caddy's internal CA; real ACME issuance, DNS and cloud firewall rules remain manual steps in
  [`DEPLOYMENT.md`](DEPLOYMENT.md).
- Backups are documented commands, not a scheduled job, and no restore drill has been run against a
  production host.
- Docker logs rotate locally but are not shipped to a collector, and there is no queue-depth or
  failed-job alert.
- The stack was not load or soak tested. The performance suite guards algorithmic regressions, not
  capacity.
