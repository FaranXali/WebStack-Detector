# StackScan Architecture

This document describes how the system is put together and, more importantly, which module is
allowed to depend on which. It is updated as phases land; it never describes functionality that does
not exist yet.

## Shape

A modular monolith. One deployable API process plus one web client, with a shared TypeScript
workspace. The blueprint explicitly rejects microservices: the boundaries below are enforced by
module layout and review, not by network hops.

```
                   ┌──────────────┐        ┌──────────────────┐
   browser ───────▶│  apps/web    │───────▶│    apps/api      │
                   │  (React/Vite)│  HTTP  │   (Fastify)      │
                   └──────────────┘        └───────┬──────────┘
                                                   │
                         ┌─────────────────────────┼─────────────────────┐
                         ▼                         ▼                     ▼
                  ┌────────────┐           ┌──────────────┐      ┌──────────────┐
                  │ PostgreSQL │◀──Prisma──│  API layer   │      │    Redis     │
                  │            │           │  + services  │      │  (BullMQ)    │
                  └────────────┘           └──────┬───────┘      └──────────────┘
                                                  │
                                           ┌──────▼────────┐
                                           │ fingerprint   │
                                           │   engine      │
                                           └───────────────┘
```

## Workspaces

| Workspace         | Responsibility                                         | Must not                                                       |
| ----------------- | ------------------------------------------------------ | -------------------------------------------------------------- |
| `apps/api`        | HTTP transport, validation, persistence, orchestration | Contain UI code                                                |
| `apps/web`        | Presentation, client state, design system              | Talk to PostgreSQL or Redis directly                           |
| `packages/shared` | Contracts and types used by more than one workspace    | Contain runtime dependencies on Node-only or browser-only APIs |

The fingerprint engine is a module inside `apps/api` (`src/fingerprint/`), not a separate workspace.
Both scanners will live in the same process, so a package boundary would add build complexity without
adding isolation. The purity property is enforced instead by an ESLint `no-restricted-imports` block
that rejects Fastify, Prisma, Redis, BullMQ and `node:fs`/`node:http` inside that directory.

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

If a proposed change needs to break rule 2, the design is wrong: move the I/O into the scanner and
pass the result across the observation boundary.

## Request lifecycle (target design)

1. `POST /api/v1/scans` validates the target with Zod and applies rate limits.
2. A `Scan` row is persisted in `pending` state.
3. A BullMQ job is enqueued with the scan id (Phase 6).
4. A worker runs the appropriate scanner, which produces normalized evidence.
5. The fingerprint engine evaluates fingerprints against that evidence.
6. Detections and evidence rows are written; the scan moves to `completed` or `failed`.
7. The client polls scan status and renders the report.

Scans are stateless from the API's point of view: the API creates work, workers perform it.

Until Phase 6 exists, `POST /api/v1/preview/website` and `POST /api/v1/preview/github` take a
shorter path: validate, scan, detect, respond. Nothing is persisted, so a preview cannot leave a
half-written scan behind, and the same scanner function is what the worker will call later. Both
routes share one `services/detection.ts` instance, so they also share the cached compiled engine.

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
  index.ts            process lifecycle: load env → build → listen → graceful shutdown
  server.ts           buildServer(): plugins + routes, no listening (testable)
  config/env.ts       Zod-validated environment, fails fast and loudly
  plugins/            cross-cutting Fastify plugins: security, error handling
  fingerprint/        pure engine: schema, normalize, matcher, confidence, version, catalogue
  scanner/website/    URL policy, pinned fetcher, HTML extraction and scan orchestration
  scanner/github/     repository URL policy, REST client, file selection, extraction and scan
  services/           database (Prisma), redis, rule loading, detection service, probes
  routes/             health, /api/v1 system, website preview and GitHub preview
  lib/                timeouts, error normalization, URL redaction
  types/              Fastify decorator declarations
  generated/prisma    Prisma 7 output, generated, never edited, gitignored

apps/web/src
  app/                composition root
  components/layout   application shell and page chrome
  components/ui       design-system primitives
  features/system     the System status screen
  styles/globals.css  Tailwind entry and the design tokens (@theme)
  lib/                API client, formatting helpers
```

## Notable decisions

| Decision                                                  | Reason                                                                                                                              |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Liveness and readiness are separate endpoints             | Liveness must not fail because a dependency blipped; readiness is where dependency truth belongs                                    |
| `buildServer()` separate from `listen()`                  | Tests use `fastify.inject()` — no ports, no flaky sockets                                                                           |
| Prisma 7 `prisma-client` generator with explicit output   | Prisma 7 emits TypeScript into the repository and requires a driver adapter; implicit `node_modules` generation no longer applies   |
| Design tokens in CSS `@theme` (Tailwind 4)                | One file owns the visual language, so consistency does not depend on discipline                                                     |
| TypeScript pinned to 5.9.x                                | `typescript-eslint` does not yet support the TypeScript 7 compiler; type-aware linting is worth more than a newer compiler          |
| Owner XOR and confidence range added as SQL constraints   | Prisma cannot express CHECK constraints, and the rules must hold for seeds, scripts and workers, not only API routes                |
| Database tests are a separate Vitest project              | `npm test` stays infrastructure-free; `npm run test:db` exercises the real migration SQL against `stackscan_test`                   |
| Seed is upsert-only and contains no scans                 | Repeatable in every environment, and no fabricated detection data can ever reach a report                                           |
| Engine lives in `apps/api/src/fingerprint`, not a package | Both scanners run in the same process; ESLint enforces the purity boundary that a package boundary would only imply                 |
| Rules are JSONB, validated twice                          | Validation at seed time catches authoring errors; validation at load time means one malformed row cannot break a scan               |
| Per-rule fixtures are mandatory                           | The test walks the catalogue and fails on a rule without a fixture, so "supported technology" cannot outrun tested detection        |
| Data stores report no version                             | A client library's version is not the server's; reporting one as the other would fabricate a fact                                   |
| Scanner resolves DNS and pins the address                 | Validating a hostname and then letting the connector resolve it again is the DNS-rebinding window; pinning closes it                |
| Preview is stateless                                      | No scan lifecycle exists yet; persisting a preview would create orphan rows and imply history the product cannot show               |
| Scanner result includes `warnings` and `resources`        | Coverage is part of the answer: a stylesheet that was skipped must be visible, not silently reduce the evidence                     |
| GitHub analysis never clones                              | A clone is unbounded disk and network work on untrusted content; a bounded tree plus selected files keeps cost and risk predictable |
| GitHub transport fixes the origin                         | The repository cannot influence the destination host; redirects are re-validated and limited to one same-host hop                   |
| `.env` values are redacted before becoming evidence       | Repository content is untrusted, and a preview must not echo a credential into a response or a log                                  |
| A GitHub rate limit aborts the scan                       | Returning partial detections would look complete; the caller gets an explicit `503` with the reset time instead                     |
