# GitHub analyzer

Phase 5 adds a second input to the same fingerprint engine: a **public GitHub repository**. The
analyzer never clones, never executes repository code and never writes repository content to disk. It
reads metadata, a file tree and a bounded selection of files through the GitHub REST API, converts
them into the normalized observations from [`FINGERPRINTS.md`](FINGERPRINTS.md), and calls
`engine.detect('GITHUB', observations)`.

- Code: `apps/api/src/scanner/github/`.
- Tests: `apps/api/test/scanner/github/`.
- Endpoint: `POST /api/v1/preview/github`.
- Scope: public repositories only. Private repositories are rejected in the MVP.

## Endpoint

```http
POST /api/v1/preview/github
Content-Type: application/json

{ "url": "https://github.com/vercel/next.js" }
```

The route is synchronous and stateless: no scan row, no queue job, no stored report. It applies the
same strict body validation as the website preview (one `url` string, unknown fields rejected) and a
per-route limit of **10 requests per minute per client IP**.

A successful response has the `GitHubScanResult` shape from `packages/shared/src/scans.ts`:

```jsonc
{
  "target": {
    "requestedUrl": "https://github.com/vercel/next.js",
    "repositoryUrl": "https://github.com/vercel/next.js",
    "owner": "vercel",
    "repo": "next.js",
    "defaultBranch": "canary",
    "language": "TypeScript",
  },
  "detections": [
    {
      "technology": { "id": "…", "slug": "nextjs", "name": "Next.js" },
      "version": { "value": "14.2.0", "conflict": false, "candidates": ["14.2.0"] },
      "confidence": { "score": 90, "level": "HIGH" },
      "evidence": [
        {
          "fingerprintId": "…",
          "fingerprintName": "next-manifest",
          "type": "DEPENDENCY_MANIFEST",
          "group": "next-manifest",
          "weight": 45,
          "matchedValue": "next",
          "source": "package.json",
          "version": "14.2.0",
        },
      ],
    },
  ],
  "resources": {
    "analyzedFiles": ["package.json", "tailwind.config.ts", "app/page.tsx"],
    "skippedFiles": 0,
    "treeTruncated": false,
  },
  "warnings": [],
  "durationMs": 812,
}
```

`resources` is part of the answer, not diagnostics: a partial analysis must be visible. `warnings`
explains anything that reduced coverage, such as a truncated tree, an anonymous rate limit, or a file
that could not be downloaded. At most ten warnings are returned, followed by a count of the rest.

### URL rules

Accepted:

- `https://github.com/<owner>/<repo>`
- the same URL with `www.`, a trailing `.git`, a query string or a fragment;
- an explicit `:443` port.

Rejected with `invalid_url` (HTTP 400):

- plain HTTP, credentials in the URL, another host or a lookalike host;
- branch, file, issue or other non-root links;
- invalid owner/repository names.

The analyzer only analyzes a repository root. A link to a file or branch is a different intent, and
silently scanning the whole repository instead would be surprising.

## GitHub API usage

Three endpoints on the fixed origin `https://api.github.com`:

| Request                                                    | Purpose                                     |
| ---------------------------------------------------------- | ------------------------------------------- |
| `GET /repos/{owner}/{repo}`                                | default branch, language, private, archived |
| `GET /repos/{owner}/{repo}/git/trees/{branch}?recursive=1` | complete file list, no downloads            |
| `GET /repos/{owner}/{repo}/contents/{path}?ref={branch}`   | one selected file, base64 decoded           |

Headers:

- `Accept: application/vnd.github+json`
- `X-GitHub-Api-Version: 2022-11-28`
- `User-Agent: StackScan/0.1 (+https://github.com/FaranXali/WebStack-Detector)`
- `Authorization: Bearer <token>` only when `GITHUB_TOKEN` is configured.

The token is never placed in a URL, a log line or an error message. Without it, GitHub allows
**60 requests per hour per IP**; a scan can use up to 42 requests (metadata + tree + 40 files), so
anonymous mode is suitable for a few scans, not sustained use. A fine-grained token with public
read-only access raises the limit to 5,000/hour. If the limit is reached, the endpoint returns
`503 github_rate_limited` with the reset time instead of a partial report.

### Request policy

- One manual redirect is followed, and only within `api.github.com`; the redirect target is
  re-parsed and validated before the second request.
- Every request has a **10 s** deadline and a **4 MB** response cap, enforced while streaming.
- The whole scan has a **30 s** deadline.
- File contents are capped at **256 KB** each; files above that are skipped with a warning.
- Downloads use four workers and results keep selection order, so evidence is deterministic.
- A missing or oversized individual file is a warning. A rate limit or authentication failure aborts
  the scan, because a partial report would look complete.

### Error mapping

| Code                  | HTTP | Meaning                                                         |
| --------------------- | ---- | --------------------------------------------------------------- |
| `invalid_url`         | 400  | Not a repository-root URL on `github.com`                       |
| `repo_not_found`      | 404  | GitHub could not find the repository                            |
| `repo_private`        | 400  | Repository exists but is private; unsupported in the MVP        |
| `github_rate_limited` | 503  | Anonymous or token quota exhausted; message includes reset time |
| `github_auth_failed`  | 503  | Configured token was rejected                                   |
| `github_unavailable`  | 502  | GitHub returned an unexpected status, payload or redirect       |

Errors never include the token or a raw GitHub payload.

## File selection

The recursive tree is a list of paths and sizes; no file is downloaded until it is selected. Selection
is a budget, because every file costs one API request.

Priority order:

1. **Manifests** (max 10): `package.json`, `composer.json`, `requirements.txt`, `pyproject.toml`,
   `Pipfile`, `pom.xml`, `build.gradle`, `build.gradle.kts`.
2. **Configuration** (max 15): `vite.config.*`, `webpack.config.*`, `tailwind.config.*`,
   `nest-cli.json`, `.nvmrc`, `manage.py`, `artisan`, `application*.yml|properties`, `.env*`,
   `docker-compose.yml` / `compose.yml`.
3. **Source** (max 20): `.js`, `.mjs`, `.cjs`, `.jsx`, `.ts`, `.mts`, `.cts`, `.tsx`, `.py`, `.java`,
   `.kt`, `.php`. Entry points (`main`, `index`, `server`, `app`, `application`) and `src/`/`app/`
   files rank first.

Root files rank above nested files within each category. A monorepo therefore contributes its root
manifest and configuration before package-level files.

Excluded:

- `node_modules`, `vendor`, `dist`, `build`, `out`, `.next`, `.nuxt`, `.output`, `.git`, virtualenvs,
  caches and compiled output;
- `test`, `tests`, `__tests__`, `spec`, `e2e`, `fixtures`, `docs`, `examples`, `samples`;
- lockfiles (`package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, `composer.lock`, `Pipfile.lock`,
  `poetry.lock`, `Gemfile.lock`, `Cargo.lock`);
- binary assets, source maps, minified bundles and `.d.ts` files.

Hard caps: **40 files**, **2 MB combined tree-reported size**, **256 KB per file**. When the recursive
tree is truncated by GitHub, the scan continues with what it has and sets `resources.treeTruncated`
plus a warning.

## Extraction

All repository content is untrusted data. Parsers use bounded regular expressions and size-limited
input; nothing is executed, evaluated or resolved.

### Manifests

| File                                | Evidence                                                                                      |
| ----------------------------------- | --------------------------------------------------------------------------------------------- |
| `package.json`                      | `dependencies`, `devDependencies`, `peerDependencies`, `optionalDependencies`; `engines.node` |
| `composer.json`                     | `require`, `require-dev`                                                                      |
| `requirements.txt`                  | `name==version`; comments, options, direct URLs and range specifiers ignored                  |
| `pyproject.toml`                    | PEP 621 `dependencies` arrays and `[tool.poetry*.dependencies]` tables                        |
| `Pipfile`                           | `[packages]`, `[dev-packages]`                                                                |
| `pom.xml`                           | `<dependency>` coordinates; property placeholders resolve to no version                       |
| `build.gradle` / `build.gradle.kts` | `implementation`, `api`, `compileOnly`, `runtimeOnly`, test and classpath coordinates         |

A version is recorded only when the manifest states an exact one. npm and Composer constraints
(`^18.3.1`, `>=20`) are carried to the engine, which resolves them to `null`; Python range specifiers
(`>=2.9`, `~=3.0`) are discarded during extraction because the operator, not just the number, is the
evidence. This follows the Phase 3 rule that a range is not an observed version. Lockfiles are
deliberately ignored: they are large, noisy and do not change what the declared manifest already
proves.

### Configuration

Known paths become `FRAMEWORK_CONFIG` observations directly (for example `.nvmrc`, `nest-cli.json`,
`manage.py`, `artisan`, `vite.config.*`, `webpack.config.*`, `tailwind.config.*`,
`application*.yml|properties`). This is path evidence; no file content is needed for those rules.

Compose files contribute one observation per non-secret line. Lines containing a password, secret,
token or API key are dropped. Lines containing a connection URL are also dropped: even without a
password they can carry tokens in the query string, and the `image:`/service line already proves the
datastore.

### Source imports

`SOURCE_IMPORT` observations are extracted from:

- JavaScript/TypeScript: named imports, side-effect imports, `require()`, dynamic `import()` and
  re-exports;
- Python: `from x import y` and `import x, y`;
- Java/Kotlin: `import` and `import static`;
- PHP: `use`.

Relative and absolute local paths are ignored. Import extraction is capped at 60 specifiers per file.
Imports outside the selected files are not seen.

## Secret handling

`.env` files are parsed line by line, but only service-identifying keys are read:

`DATABASE_URL`, `REDIS_URL`, `REDIS_URI`, `MONGO_URI`, `MONGODB_URI`, `MONGO_URL`, `MONGODB_URL`.

Every value is treated as a URL. Credentials, query parameters and fragments are removed before the
value becomes evidence:

```
DATABASE_URL=postgresql://app:hunter2@db.internal:5432/app?sslmode=require#frag
  -> DATABASE_URL=postgresql://db.internal:5432/app
```

A value that is not a recognised connection URL becomes `***`. Other keys are ignored entirely, so an
`API_KEY` or `SECRET_KEY` never reaches an observation. Tests assert that a credential in a fixture
repository does not appear anywhere in the serialized result.

## Security model

| Concern               | Control                                                                  |
| --------------------- | ------------------------------------------------------------------------ |
| Request destination   | Fixed `https://api.github.com`; the repository cannot choose a host      |
| Redirects             | One hop, same host and port, re-validated before following               |
| Response size         | 4 MB API cap, streamed and enforced before parsing                       |
| File size             | 256 KB per file; larger files are skipped with a warning                 |
| Scan duration         | 10 s per request, 30 s total, four concurrent workers                    |
| Repository content    | Parsed as data only; never executed, evaluated or written to disk        |
| Credentials           | Token in a header only, never logged; `.env` values redacted             |
| Rate limiting / abuse | Global and per-route limits; private repositories rejected               |
| Untrusted paths       | Tree paths are used as opaque strings; contents requests URL-encode them |

## Testing

All GitHub tests are offline. The production transport is replaced with an injected `GitHubTransport`
or a raw request function, so the suite never needs network access or a token.

Coverage:

- URL parsing and rejection cases.
- Transport: fixed origin, GitHub headers, bearer token presence/absence, same-host redirect,
  off-host redirect refusal, malformed JSON, empty body.
- Client: metadata, tree truncation, base64 decoding, path encoding, file-size cap, 404/401/403/429/500
  mapping and the rate-limit reset message.
- Selection: category priority, root-first ordering, exclusions, per-category and overall caps,
  oversized files, byte budget, truncated trees.
- Extraction: every manifest format, configuration paths, `.env` redaction, compose secret dropping,
  JS/TS/Python/Java/PHP imports and deduplication.
- End-to-end fixture repository: a Next.js + React + Tailwind + Node + PostgreSQL project detects all
  five; a plain README-only repository detects nothing; private repositories, rate limits, deadline,
  missing files and bounded warnings are covered.
- Route: validation, unknown fields, analyzer error mapping and the 10/minute limit.

## Known limitations

- **Not a clone.** Only selected files are read, so an import or dependency declared outside the
  selection is invisible. This is the deliberate cost of not cloning.
- **Tree truncation.** GitHub truncates the recursive tree for very large repositories. The scan
  reports `treeTruncated` and a warning; coverage is reduced.
- **Monorepos.** Per-category caps can skip package-level manifests once root files and other packages
  fill the budget. The skipped count is reported.
- **Anonymous rate limit.** 60 requests/hour is enough for a few scans. Configure `GITHUB_TOKEN` for
  regular use; the endpoint stays available but may return `503 github_rate_limited`.
- **No private repositories** in the MVP.
- **Declared versions only.** Lockfiles are ignored, and ranges are not reported as versions.
- **GitHub's `language` field is metadata**, not a detection. It is shown on the target but never
  turned into a technology detection by itself.
- **No persistence in the preview.** A preview is not a saved scan. Use `POST /api/v1/scans` with
  `"type": "GITHUB"` for a persisted, polled report; the worker runs this same analyzer. See
  [`BACKGROUND.md`](BACKGROUND.md).
