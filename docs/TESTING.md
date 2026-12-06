# Testing and quality assurance

This document describes how StackScan is tested, what each suite proves, how detection accuracy is
measured, and which checks remain manual. It is the reference for Phase 10 (Testing and QA) and for
anyone adding a feature later.

The guiding rule is the same as the blueprint's: a feature is only **implemented** when it has code,
**tested** when an automated check exercises it, and **verified** when that check has actually run in
this environment. The status below distinguishes the three.

## Commands

Run everything from the repository root.

| Command                 | What it runs                                               | Infrastructure |
| ----------------------- | ---------------------------------------------------------- | -------------- |
| `npm test`              | API, web and extension projects (510 tests)                | none           |
| `npm run test:watch`    | The same suite in watch mode                               | none           |
| `npm run test:coverage` | `npm test` with V8 coverage and thresholds                 | none           |
| `npm run test:db`       | Database integration suite (43 tests)                      | PostgreSQL     |
| `npm run test:accuracy` | Printable precision/recall report over the labelled corpus | none           |
| `npm run typecheck`     | TypeScript for every workspace                             | none           |
| `npm run lint`          | ESLint with type-aware rules                               | none           |
| `npm run format:check`  | Prettier verification                                      | none           |
| `npm run build`         | Production build of the web client and extension           | none           |

`npm test` is deliberately infrastructure-free: routes inject fake services, transports are stubbed,
and the default suite never opens a database or Redis connection. `npm run test:db` is the separate
project that needs PostgreSQL; start it with `npm run services:up`.

## The four test projects

The root `vitest.config.ts` defines three standard projects, and `apps/api/vitest.db.config.ts`
defines a fourth.

### `api` (Node)

The API project covers the behaviour that must not depend on a browser or a database:

- environment validation and configuration errors;
- health and readiness contracts with stubbed probes;
- the uniform error envelope, security headers, CORS allowlist, rate limits and body caps;
- the fingerprint engine: rule parsing, matching, normalization, confidence scoring, versions and
  conflict handling;
- the website scanner: URL policy and SSRF address checks, redirect re-validation, timeouts, byte
  caps, extraction and the scan orchestration;
- the GitHub analyzer: URL parsing, fixed-origin transport, file selection, manifest/config/import
  extraction, `.env` redaction and the scan orchestration;
- background processing: failure classification, retries, ownership, cache keys, retention;
- scan routes and cookies, including owner-aware reads;
- Google OAuth client, auth service and auth routes with mocked fetch;
- PDF rendering and the PDF route;
- detection accuracy, security and performance suites.

Route tests call `buildServer({ config, services })` and use `fastify.inject()`. There are no open
ports, no real database and no GitHub token.

### `web` (jsdom)

The web project renders the real `<App />` with `BrowserRouter`, so the route table and shell are
exercised rather than isolated components. It covers:

- the scan form request, validation and error state;
- report status states, detections, expandable evidence and coverage warnings;
- GitHub coverage, analyzed files and failure rendering;
- a missing report (404);
- history pagination and the empty state;
- the extension handoff (prefill, exactly one POST under StrictMode, no unasked submit);
- the account screen states and the PDF download action.

`fetch` is stubbed per test and `window.history` selects the route. jsdom cannot evaluate Tailwind
breakpoints or pixels; layout is verified in a browser, while the suite guards behaviour and content.

### `extension` (jsdom)

The extension project covers the active-tab eligibility rules (web URLs accepted; Chrome, extension,
local, credential-bearing, malformed and oversized URLs refused), handoff URL encoding, the MV3
manifest and real icon dimensions, and popup states. `chrome.tabs` is a small stub; no browser is
launched.

### `api-db` (real PostgreSQL)

`npm run test:db` runs `apps/api/test/db/prepare.ts` and then Vitest against `stackscan_test` with
`fileParallelism: false`, because every file shares one database and truncates it first. It proves
what only PostgreSQL can:

- the owner XOR constraint, the confidence range CHECK and one detection per technology per scan;
- cascades from scans to detections and evidence, and `RESTRICT` on catalogue rows;
- seed idempotency, JSONB round-tripping of every fingerprint rule and disabled-rule preservation;
- scan lifecycle transitions, idempotent completion, metadata persistence and late failures;
- owner-filtered reads, cursor pagination across timestamp ties, cross-owner isolation and counts;
- 30-day retention deleting only old scans;
- the end-to-end flow: HTTP creation → queue id → processor → completed report → PDF → history,
  plus a second guest receiving `404` for the same scan.

Only the network scanners and the queue transport are stubbed in that flow; the route, database
service, processor, cache and PDF renderer are the production code paths.

## Coverage

Coverage is measured with `@vitest/coverage-v8` over `apps/*/src` and `packages/*/src`. Generated
Prisma code, process entrypoints and `.d.ts` files are excluded because they are build output or
startup wiring, not logic. The database layer is largely covered by the separate DB project, which is
not part of the coverage run.

Thresholds are **floors, not targets**: they sit a few points below the measured baseline so a real
regression fails while a small refactor still passes.

| Metric     | Floor | Measured |
| ---------- | ----- | -------- |
| Statements | 81%   | 82.48%   |
| Branches   | 77%   | 79.20%   |
| Functions  | 78%   | 79.58%   |
| Lines      | 84%   | 85.15%   |

Measured on the Phase 10 suite: 42 files, 510 tests. The HTML report is written to `coverage/` and is
gitignored.

Coverage is a guide, not a goal. A line executed by a test that asserts nothing is not proof; the
behavioural suites above are the actual contract.

## Detection accuracy

Accuracy is measured against a labelled corpus in `apps/api/test/accuracy/corpus.ts`. Each case is a
realistic, recorded observation set plus the complete set of technologies a human would say are
present. Because the expectation is the complete set, an extra detection is a false positive and a
missing one is a false negative.

The corpus is intentionally offline: pages and repositories are represented as normalized
observations. That makes the measurement reproducible without network flakiness, rate limits or a
moving target. Live spot checks remain a manual activity.

The corpus contains 34 cases:

- the ten whole-stack scenarios already used for exact-set fingerprint tests;
- website cases for Angular, Svelte, Vue, Firebase, PHP, Spring Boot on Java, Django, Laravel,
  Express, Bootstrap/jQuery, Vite with Tailwind, and Flask on Python;
- GitHub cases for NestJS, Webpack, a Node service with MongoDB/Redis/Express, Angular, Svelte, Java,
  Python and Spring Boot;
- hard negatives: prose that mentions frameworks but ships nothing, lookalike asset names
  (`reactor.js`, `vue-router.js`), GitHub-only evidence presented as a website, and website-only
  evidence presented as a repository.

`apps/api/test/accuracy/metrics.ts` computes the standard confusion matrix:

- **true positive** — expected and detected;
- **false positive** — detected but not expected;
- **false negative** — expected but not detected;
- **precision** — `TP / (TP + FP)`: when it reports something, how often is it right?
- **recall** — `TP / (TP + FN)`: of what is present, how much did it find?
- **F1** — the harmonic mean of precision and recall.

A vacuous denominator counts as 1, so an empty corpus or a case with no expected technologies is not
scored as `NaN`. The test suite requires **precision ≥ 0.95**, **recall ≥ 0.95** and an exact match for
every case. `npm run test:accuracy` prints the same numbers and any mismatches, so a failure can be
read without parsing an assertion.

Measured result:

```text
Detection accuracy: 34 cases · precision 100.0% · recall 100.0% · F1 100.0% · exact 34/34
True positives 47 · false positives 0 · false negatives 0
```

The corpus catches real modelling mistakes, not just regressions: adding the Spring Boot case exposed
that a `pom.xml` produces both dependency evidence and path-only config evidence, and the expectation
was corrected to match how the extractor actually behaves.

## Security testing

Security is verified at the boundary and in the modules that enforce it. The matrix shows where each
control is tested.

| Control                             | Test coverage                                                                                                                                              |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SSRF address policy                 | `test/scanner/url-policy.test.ts`: private/reserved IPv4 and IPv6, loopback, link-local, metadata, DNS failure, allowed ports                              |
| DNS rebinding window                | Addresses are returned from validation and pinned by the fetcher; redirects re-resolve and re-check                                                        |
| Redirect safety                     | `test/scanner/fetcher.test.ts`: relative redirects, redirect to a private address, HTTPS→HTTP downgrade, redirect limit, missing `Location`                |
| Response limits and timeouts        | `test/scanner/fetcher.test.ts`: content-type rejection, byte cap, transport timeout, total budget exhaustion                                               |
| GitHub fixed origin and rate limits | `test/scanner/github/client.test.ts`: only `api.github.com`, token handling, 403/429 rate-limit behaviour                                                  |
| Untrusted repository content        | `test/scanner/github/extract.test.ts`: `.env` values redacted, bounded file selection, malformed manifests skipped                                         |
| OAuth `state` and token handling    | `test/lib/auth.test.ts`, `test/services/google-oauth.test.ts`, `test/routes/auth.test.ts`: constant-time comparison, cookie scope, no token in the browser |
| Session storage                     | `test/services/auth.test.ts`, `test/db/auth.test.ts`: only SHA-256 hashes persisted, expiry, sign-out deletes the row                                      |
| Ownership and authorization         | `test/routes/scans.test.ts`, `test/db/scans.test.ts`, `test/db/flow.test.ts`: another owner's scan is a 404 for JSON, PDF and history                      |
| HTTP headers and CORS               | `test/security/http.test.ts`: Helmet headers, exact-origin allowlist, no reflection of an unlisted origin                                                  |
| Rate limiting and body caps         | `test/security/http.test.ts`, `test/preview.test.ts`: global and per-route limits, 413 envelope, 404 envelope                                              |
| Cookie flags                        | `test/security/http.test.ts`: `HttpOnly`, `SameSite=Lax`, `Secure` and scoped `Path` in production                                                         |

These are automated checks against injected transports and stubbed services. They do not replace a
penetration test or a deployed-environment review; they do make the intended policy executable.

## Performance budgets

`apps/api/test/performance/budgets.test.ts` guards the two paths whose cost grows with input:

| Scenario                           | Budget   | Why                                          |
| ---------------------------------- | -------- | -------------------------------------------- |
| Match a 1 MiB HTML document        | < 500 ms | Normalization and regex matching stay linear |
| Match 5,000 observations (maximum) | < 1 s    | The observation cap bounds per-scan work     |
| Render a PDF with 100 detections   | < 2 s    | Font embedding and layout stay bounded       |
| PDF size for 100 detections        | < 5 MB   | Evidence and warnings are capped per section |

The budgets are deliberately an order of magnitude above observed times so they catch an algorithmic
regression, not a slow CI runner. They are **not** a load test: throughput, concurrency, queue
backpressure and database behaviour under load belong to deployment verification.

## End-to-end flow

`apps/api/test/db/flow.test.ts` is the closest automated proof that the pieces compose:

1. `POST /api/v1/scans` writes a scan row and returns a guest cookie.
2. The queue receives the new scan id.
3. The PDF route returns `409` before the worker has completed the scan.
4. The real scan processor claims the row, runs the (stubbed) scanner, and completes it.
5. `GET /api/v1/scans/:id` returns the completed report with detection, version and confidence.
6. `GET /api/v1/scans/:id/report.pdf` returns a valid `%PDF-` document.
7. `GET /api/v1/scans` lists the scan with its detection count.
8. Another guest cookie receives `404` for both the report and the PDF.

## What is not automated

- **Live Google sign-in.** No Google client id or secret is configured in this environment. The flow
  is covered by mocked client and route tests; a real Cloud Console round trip remains manual.
- **Real Chrome extension load.** The extension is tested from its built artifact with a stubbed
  `chrome` API. Confirming that a real Chrome profile grants the active URL through `activeTab`
  remains a manual check.
- **Live website and repository accuracy.** The labelled corpus is recorded observations, not live
  requests. Live sites change, rate-limit and occasionally block automated clients; the offline
  corpus is what makes regressions measurable and repeatable.
- **Load and soak testing.** The performance suite measures single-process cost on bounded inputs, not
  sustained concurrency or long-running queue behaviour.
- **Deployed infrastructure.** Docker Compose health, PostgreSQL and Redis are used by `test:db`, but
  production orchestration and hosting belong to Phase 11.
- **Dependency advisories.** `npm audit` currently reports four advisories (one low, three high), all
  in the Prisma CLI/development chain; the offered automatic fix downgrades Prisma across a major
  version, so it is deferred. Nothing under `apps/*/src` ships the affected tooling.

## Adding tests

- Put unit and route tests beside the existing suite under `apps/api/test/<area>/`; they run with
  `npm test` and must not need infrastructure.
- Put anything that needs real PostgreSQL under `apps/api/test/db/`. Use `resetDatabase` from
  `test/db/reset.ts` and the real `createDatabaseService`; stub only network and queue boundaries.
- Add a rule fixture for every new fingerprint rule in `test/fingerprint/rule-fixtures.ts`; the
  fixture suite fails if a catalogue rule has no fixture.
- Add a labelled case to `test/accuracy/corpus.ts` when a new technology or a new false-positive risk
  appears. Expectations must be the complete set, not a subset.
- Keep performance tests focused on bounded inputs and generous budgets. Do not turn CI variance into
  a failure.
- Update this document when a suite, budget, threshold or known limitation changes.
