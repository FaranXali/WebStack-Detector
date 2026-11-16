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

| Workspace                               | Responsibility                                         | Must not                                                       |
| --------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------- |
| `apps/api`                              | HTTP transport, validation, persistence, orchestration | Contain UI code or HTML parsing rules                          |
| `apps/web`                              | Presentation, client state, design system              | Talk to PostgreSQL or Redis directly                           |
| `packages/shared`                       | Contracts and types used by more than one workspace    | Contain runtime dependencies on Node-only or browser-only APIs |
| `packages/fingerprint-engine` (Phase 3) | Pure detection logic over normalized evidence          | Import Fastify, Prisma, a scanner, or `fetch`                  |

## Dependency rules

The rules exist to protect one property from the blueprint: **the website scanner and the GitHub
analyzer must share a single detection engine, and that engine must not depend on either scanner.**

1. `shared` has no dependencies on any other workspace.
2. `fingerprint-engine` may depend on `shared` only. It receives normalized evidence and returns
   detections. It performs no I/O — no HTTP, no database, no file system.
3. Scanners (`website`, `github`) depend on `shared` and produce evidence. They do not import the
   detection engine's internals; they call one public `analyze(evidence)` entry point.
4. The API depends on scanners, the engine, and persistence. It never re-implements detection.
5. The web app depends on `shared` for contract types. It never imports server code.

If a proposed change needs to break rule 2, the design is wrong: move the I/O into the scanner and
pass the result across the evidence boundary.

## Request lifecycle (target design)

1. `POST /api/v1/scans` validates the target with Zod and applies rate limits.
2. A `Scan` row is persisted in `pending` state.
3. A BullMQ job is enqueued with the scan id (Phase 6).
4. A worker runs the appropriate scanner, which produces normalized evidence.
5. The fingerprint engine evaluates fingerprints against that evidence.
6. Detections and evidence rows are written; the scan moves to `completed` or `failed`.
7. The client polls scan status and renders the report.

Scans are stateless from the API's point of view: the API creates work, workers perform it.

## Evidence is the boundary

Both scanners emit the same normalized shapes (headers, HTML markers, script and CSS sources,
dependency manifests, source imports, configuration files). The engine never inspects raw HTML or a
GitHub tree, which is what makes one rule set reusable for both inputs.

Confidence is derived from evidence weights, not from the number of matching rules; correlated
evidence from one source must not be counted as independent proof.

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
    seed.ts           idempotent global technology catalogue
  test/db/            PostgreSQL integration tests (own script and database)
  vitest.db.config.ts separate project so unit tests need no infrastructure

apps/api/src
  index.ts            process lifecycle: load env → build → listen → graceful shutdown
  server.ts           buildServer(): plugins + routes, no listening (testable)
  config/env.ts       Zod-validated environment, fails fast and loudly
  plugins/            cross-cutting Fastify plugins: security, error handling
  services/           database (Prisma), redis (ioredis), dependency probes
  routes/             health (liveness/readiness) and the /api/v1 mount point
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

| Decision                                                | Reason                                                                                                                            |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Liveness and readiness are separate endpoints           | Liveness must not fail because a dependency blipped; readiness is where dependency truth belongs                                  |
| `buildServer()` separate from `listen()`                | Tests use `fastify.inject()` — no ports, no flaky sockets                                                                         |
| Prisma 7 `prisma-client` generator with explicit output | Prisma 7 emits TypeScript into the repository and requires a driver adapter; implicit `node_modules` generation no longer applies |
| Design tokens in CSS `@theme` (Tailwind 4)              | One file owns the visual language, so consistency does not depend on discipline                                                   |
| TypeScript pinned to 5.9.x                              | `typescript-eslint` does not yet support the TypeScript 7 compiler; type-aware linting is worth more than a newer compiler        |
| Owner XOR and confidence range added as SQL constraints | Prisma cannot express CHECK constraints, and the rules must hold for seeds, scripts and workers, not only API routes              |
| Database tests are a separate Vitest project            | `npm test` stays infrastructure-free; `npm run test:db` exercises the real migration SQL against `stackscan_test`                 |
| Seed is upsert-only and contains no scans               | Repeatable in every environment, and no fabricated detection data can ever reach a report                                         |
