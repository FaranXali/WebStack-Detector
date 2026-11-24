# Fingerprint engine

The detection layer. It answers one question — **which technologies does this evidence support?** —
and is deliberately unable to answer any other. It does not fetch pages, call GitHub, read files or
touch the database.

- Source of truth for scope: [`PROJECT_BLUEPRINT.md`](PROJECT_BLUEPRINT.md) §6.
- Code: `apps/api/src/fingerprint/`.
- Tests: `apps/api/test/fingerprint/`.

## Why the engine is an isolated module

Both implemented scanners (website in Phase 4, GitHub in Phase 5) share one rule set. The way to
guarantee that is not a convention but a dependency rule:

```
Website scanner ─┐                        ┌─ TechnologyDetection[]
                 ├── Observation[] ──────►│  detect(source, observations)
GitHub analyzer ─┘                        └─ DetectionEvidence[]
                          ▲
                   FingerprintRule[]  ← loaded from Fingerprint rows
```

The engine imports only `@stackscan/shared` (types) and Zod-validated rule objects. It has **no**
Prisma, Fastify, `fetch`, `fs` or scanner import. Consequences:

- every rule is testable with plain objects, no infrastructure;
- a scanner cannot smuggle parsing logic into detection;
- replacing persistence or transport never touches a detection rule.

The database is only involved on the edges: `apps/api/src/services/fingerprint-rules.ts` loads and
validates rows, and the seed writes them. Everything between is pure.

## Observations — the scanner ↔ engine contract

Defined in `packages/shared/src/detection.ts`. One shape per mechanism, plus a `source` that names
the concrete origin (`headers.x-powered-by`, `/_next/static/...`, `package.json`,
`src/app/page.tsx`). Evidence rows display that string, so it must be real.

| Observation type      | Payload                                    | Typical origin            |
| --------------------- | ------------------------------------------ | ------------------------- |
| `HTTP_HEADER`         | `name`, `value`                            | response headers          |
| `HTML_PATTERN`        | `html`                                     | one fetched document      |
| `JS_GLOBAL`           | `name`                                     | runtime `window` probes   |
| `SCRIPT_SOURCE`       | `url`                                      | `<script src>`            |
| `CSS_SOURCE`          | `url`, optional `content`                  | `<link rel=stylesheet>`   |
| `DEPENDENCY_MANIFEST` | `file`, `dependency`, `version` (nullable) | `package.json`, `pom.xml` |
| `SOURCE_IMPORT`       | `specifier`, `file`                        | source files              |
| `FRAMEWORK_CONFIG`    | `file`, `key`, `value`                     | config, env, compose      |

Before matching, observations are normalized (`normalize.ts`): header names lower-cased, fields
trimmed, empty observations dropped, identical observations de-duplicated, and sizes capped —
5,000 observations, 1 MB HTML, 500 KB CSS, 4,000 characters per scalar field. The caps are exported
constants and tested.

## Rules

Rules live in the `Fingerprint` table (`configuration` is JSONB) and are described by a strict Zod
discriminated union in `rule-schema.ts`. A valid rule:

- has a lower-case slug `name`, a `type`, and a `source` (`WEBSITE`, `GITHUB`, `BOTH`);
- carries the fields of exactly one mechanism and **no unknown fields** — a typo fails validation;
- has regex sources that compile with the flags execution will actually use;
- optionally overrides `weight` (1–100) and sets `group` (the correlation key);
- optionally declares version extraction (`match`, `dependency` or `extract`).

Validation runs twice: before the seed writes a row, and when rules are loaded for a scan. A row that
fails at load time is reported by `loadFingerprintRules()` as `invalid` and skipped; one bad row never
crashes a scan. Compiled patterns are created once per engine, not per observation.

## Confidence

Weights rank mechanisms by how hard the signal is to inherit or fake:

| Mechanism             | Default weight | Reasoning                              |
| --------------------- | -------------- | -------------------------------------- |
| `DEPENDENCY_MANIFEST` | 45             | an explicit declaration in a manifest  |
| `SOURCE_IMPORT`       | 35             | code genuinely imports the package     |
| `FRAMEWORK_CONFIG`    | 35             | a config file that belongs to the tool |
| `JS_GLOBAL`           | 35             | the library is executing               |
| `HTTP_HEADER`         | 30             | strong, but often stripped or generic  |
| `SCRIPT_SOURCE`       | 25             | shipped asset name, can be copied      |
| `CSS_SOURCE`          | 25             | shipped stylesheet, can be copied      |
| `HTML_PATTERN`        | 20             | a markup marker, easiest to inherit    |

Scoring (`confidence.ts`):

1. Evidence is grouped by `group`; only the **highest** weight in a group counts.
2. Groups are summed and capped at **100**.
3. Bands: **HIGH ≥ 70**, **MEDIUM ≥ 40**, **LOW ≥ 1**.

So repeated matches of one rule count once, and three rules that all read the same markup cannot
combine into HIGH. A single HTML marker (20) can never reach HIGH. A rule can override its weight in
its JSONB configuration; the engine can also override a mechanism weight at construction, and both
paths are tested. Thresholds are validated at construction — inverted or out-of-range values throw.

The score is a **heuristic weight of evidence, not a probability.** The API and UI must present it
that way.

## Versions

Version reporting (`version.ts`) follows one rule: report a version only when the evidence contains
one.

- Accepted: pinned versions such as `18.2.0`, `v18.2.0`, `5.0.0-rc.1`, `1.0.0+build.5`.
- Rejected as unknown: ranges and labels — `^18.2.0`, `~1.4`, `>=4.1`, `latest`, `workspace:*`.
- Normalized by trimming and dropping a leading `v`.
- Several identical versions reinforce each other (one candidate).
- Two or more **distinct** versions produce `value: null`, `conflict: true`, and a sorted
  `candidates` list. The engine never picks a winner.

Data-store rules deliberately do **not** extract versions. The version of `pg`, `mysql2` or `ioredis`
is the version of a client library, not the version of the server the project talks to. Reporting one
as the other would be a fabrication.

## Rule catalogue

92 rules cover all 26 seeded technologies. A technology is only listed because a rule proves it — the
blueprint forbids advertising technologies without detection support.

Coverage matrix (`W` = website, `G` = GitHub):

| Technology   | Source | Rules | Mechanisms                                                       |
| ------------ | ------ | ----- | ---------------------------------------------------------------- |
| React        | BOTH   | 4     | script source, global, mount marker, manifest                    |
| Next.js      | BOTH   | 4     | `/_next/` assets, `__NEXT_DATA__`, cache header, manifest        |
| Vue          | BOTH   | 3     | script source, `data-v-` scope ids, manifest                     |
| Angular      | MIXED  | 3     | `ng-version` (version), `_nghost-`, manifest                     |
| Svelte       | MIXED  | 3     | hydration marker, SvelteKit global, manifest                     |
| jQuery       | BOTH   | 3     | script source (version), global, manifest                        |
| WordPress    | W      | 3     | `wp-content`/`wp-includes`, generator meta, REST header          |
| Bootstrap    | BOTH   | 4     | stylesheet, script, `data-bs-` attribute, manifest               |
| Tailwind CSS | BOTH   | 3     | `--tw-` in CSS body, manifest, config file                       |
| Express      | BOTH   | 3     | `x-powered-by`, manifest, `express` import                       |
| NestJS       | G      | 3     | manifest, `@nestjs/` import, `nest-cli.json`                     |
| Django       | MIXED  | 4     | CSRF cookie, CSRF field, manifest, `manage.py`                   |
| Flask        | MIXED  | 3     | Werkzeug server, manifest, import                                |
| Laravel      | MIXED  | 5     | session cookie, XSRF cookie, Livewire assets, Composer, artisan  |
| Spring Boot  | MIXED  | 4     | Whitelabel page, starter dependency, config, import              |
| PostgreSQL   | G      | 4     | `pg`, `psycopg`, `DATABASE_URL`, compose image                   |
| MySQL        | G      | 4     | `mysql2`, Python driver, `DATABASE_URL`, compose image           |
| MongoDB      | G      | 4     | `mongoose`/`mongodb`, `pymongo`, `MONGODB_URI`, compose          |
| Redis        | G      | 3     | client library, `REDIS_URL`, compose image                       |
| Firebase     | MIXED  | 4     | SDK script (version), init call, manifest, import                |
| Vite         | MIXED  | 3     | `@vite/client`, manifest, config file                            |
| Webpack      | G      | 3     | manifest, config file, import                                    |
| Node.js      | G      | 3     | `.nvmrc`, `engines`, `node:` import                              |
| PHP          | BOTH   | 4     | `x-powered-by` (version), session cookie, Composer, `.php` links |
| Python       | MIXED  | 4     | `Python/x` server header (version), manifest, project files      |
| Java         | MIXED  | 4     | `JSESSIONID`, Maven, Gradle, `java.` import                      |

Mechanism totals: manifest 26, config 21, HTML 15, headers 11, imports 8, script sources 7,
JS globals 2, CSS sources 2.

Rules that are easy to get wrong on purpose:

- **Bootstrap/Tailwind never match generic classes.** `container`, `btn` and `row` appear on sites
  using neither. Bootstrap requires a shipped asset or `data-bs-`; Tailwind requires generated
  `--tw-` custom properties in a fetched stylesheet (weight 40, since the marker is generated).
- **React matches `react`/`react-dom` assets but not `preact`, `reactor.js` or `vue-router.js`.**
- **Python project files share one correlation group** (`python-project`), so `requirements.txt` plus
  a Django dependency does not double-count as two independent Python proofs.
- **Server-side data stores are GitHub-only.** A website scan will not claim PostgreSQL exists.

## Testing

Three layers, and the suite enforces the catalogue rather than trusting it:

1. **Schema, matcher, versions, confidence, normalization** — unit tests for each mechanism,
   case-insensitivity, wrong-header rejection, content-required CSS rules, version conflicts,
   group scoring, caps and configuration validation.
2. **Per-rule fixtures** (`rule-fixtures.ts` + `rule-fixtures.test.ts`) — the test walks
   `FINGERPRINT_RULES`; every rule must have exactly one fixture, must fire for the sources it
   declares, and must report exactly the fixture's version (or none). **A new rule without a fixture
   fails the suite.**
3. **Whole-stack scenarios** (`scenarios.ts` + `scenarios.test.ts`) — ten realistic observation sets
   with exact expected technology sets, levels and versions, including:
   - a plain page and a generic-class page that must detect **nothing**;
   - conflicting jQuery versions → `null` plus `conflict`;
   - Next.js + Tailwind, WordPress + Bootstrap + jQuery, Laravel + MySQL, Django + PostgreSQL,
     Vite + React + Tailwind, Express + Node + PostgreSQL.

Database tests (`npm run test:db`) prove the round trip through JSONB: the seed writes one row per
rule, a second seed changes no counts, every stored row validates, every rule keeps its technology,
a disabled rule stays disabled after a reseed, and a malformed row is reported as `invalid` instead of
aborting the load.

Commands:

```powershell
npm test          # unit + engine tests, no infrastructure
npm run test:db   # seed and rule-loading tests, needs PostgreSQL
```

## Storing and seeding rules

`apps/api/prisma/fingerprints.ts` upserts on `(technologyId, name)`. `enabled` is intentionally not
part of the update, so an operator who disables a rule does not get it re-enabled by the next deploy.
`npm run db:seed` reports `26 technologies, 9 categories, 92 fingerprints`.

## Adding or changing a rule

1. Add a `FingerprintDefinition` to the matching file in
   `apps/api/src/fingerprint/catalogue/` (`frontend`, `cms-css`, `backend`, `data`,
   `build-runtime`).
2. Add exactly one fixture to `apps/api/test/fingerprint/rule-fixtures.ts`, keyed
   `<technologySlug>/<ruleName>`, including the expected version if the rule extracts one.
3. If the signal is correlated with an existing rule, give both the same `group`.
4. Run `npm test`. The per-rule test fails if the fixture is missing, does not fire, or reports an
   unexpected version.
5. If the technology or the signal belongs in a whole stack, extend `scenarios.ts`.
6. Run `npm run db:seed` to upsert the row, and `npm run test:db` to prove the JSONB round trip.

Never add a rule to make a fixture pass; change the fixture if the earlier expectation was wrong, and
say so.

## Known limitations

- **Coverage is not equal depth.** Manifests and config files are definitive; on-page markers are
  weaker, and the weights say so. Webpack and the data stores have no honest website signal.
- **Minified bundles and server-side rendering hide globals.** `JS_GLOBAL` only fires when a scanner
  can observe the runtime; a static HTML fetch may legitimately miss React.
- **No body text matching.** Technologies advertised only in prose (`Powered by X`) are not detected.
  Prose is not evidence a project uses a technology.
- **Version coverage is partial.** Only where a header, asset path or manifest states a version.
- **The score is not calibrated against a labelled corpus.** It is a transparent heuristic; Phase 10
  measures precision and recall and may adjust weights.
- **Invalid rules are reported but not yet surfaced in an API.** `loadFingerprintRules()` returns
  them; exposing that list on the System screen belongs with the product pages.
