# Website scanner

Phase 4 adds one capability: fetch a single public web page, extract normalized observations from
what it returned, and run those observations through the shared fingerprint engine. It does not
crawl, queue, store or authenticate.

- Endpoint: `POST /api/v1/preview/website`
- Code: [`apps/api/src/scanner/website/`](../apps/api/src/scanner/website/)
- Result contract: [`packages/shared/src/scans.ts`](../packages/shared/src/scans.ts)

## Endpoint

```http
POST /api/v1/preview/website
Content-Type: application/json

{ "url": "https://example.com" }
```

```json
{
  "target": {
    "requestedUrl": "https://example.com",
    "finalUrl": "https://example.com/",
    "status": 200,
    "contentType": "text/html",
    "redirects": []
  },
  "detections": [
    {
      "technology": { "id": "...", "slug": "nextjs", "name": "Next.js" },
      "version": { "value": null, "conflict": false, "candidates": [] },
      "confidence": { "score": 25, "level": "LOW" },
      "evidence": [
        {
          "fingerprintName": "next-static-assets",
          "type": "SCRIPT_SOURCE",
          "weight": 25,
          "matchedValue": "https://example.com/_next/static/chunks/main.js",
          "source": "https://example.com/_next/static/chunks/main.js"
        }
      ]
    }
  ],
  "resources": {
    "scripts": ["https://example.com/_next/static/chunks/main.js"],
    "stylesheets": ["https://example.com/app.css"],
    "stylesheetsInspected": 1
  },
  "warnings": [],
  "durationMs": 184
}
```

The search is synchronous and persists nothing. `warnings` describes reduced coverage (a stylesheet
that timed out, a body over the byte cap) instead of silently pretending the page had less evidence.
The request is rate limited to 10 per minute per client. There is no authentication yet; that arrives
in Phase 9.

## Pipeline

1. **Validate the URL** (`url-policy.ts`): scheme, credentials, port, hostname and every DNS answer.
2. **Fetch the document** (`fetcher.ts`): pinned address, manual redirects, per-request and total
   deadlines, streamed byte cap, content-type allowlist.
3. **Extract observations** (`extractor.ts`): response headers, the raw HTML, resolved `<script src>`
   and stylesheet URLs.
4. **Inspect stylesheets** (`scan.ts`): fetch up to 10 stylesheets so content rules such as
   Tailwind's `--tw-` variables can match. An unfetchable stylesheet is still reported as a
   `CSS_SOURCE` observation, because the reference itself is evidence.
5. **Detect** (`services/detection.ts`): load enabled rules from PostgreSQL, build the Phase 3
   engine, and return scored detections with evidence.

Rules are cached for five minutes and compiled once per load. If the database has no enabled rules,
the endpoint returns `503 rules_unavailable`; a missing catalogue is a deployment problem, not a
website with no technologies.

## SSRF model

The scanner treats the submitted URL as hostile.

| Threat                          | Control                                                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Non-HTTP schemes, `file:`       | Only `http:` and `https:` are accepted                                                                        |
| Credentials in the URL          | Rejected before any request                                                                                   |
| Arbitrary ports / services      | Only ports 80 and 443                                                                                         |
| Loopback, RFC1918, link-local   | IPv4 and IPv6 blocklist, including carrier-grade NAT, reserved and multicast ranges                           |
| IPv4-mapped IPv6                | Unwrapped and checked as IPv4 (`::ffff:127.0.0.1` is rejected)                                                |
| Cloud metadata                  | `169.254.0.0/16` and `100.64.0.0/10` are blocked                                                              |
| Hostname resolving to a mix     | Every answer must be public; one private answer rejects the host                                              |
| DNS rebinding                   | The validated addresses are pinned into the connection lookup, so no second DNS answer can reach the socket   |
| Redirect to an internal address | Every hop is re-validated with the same policy                                                                |
| HTTPS downgrade                 | Redirects from `https:` to `http:` are refused                                                                |
| Slow or endless responses       | 8 s per request, 20 s for the whole scan                                                                      |
| Oversized responses             | 1 MB document, 500 KB per stylesheet, enforced while streaming and when `content-length` is already too large |
| Compressed bodies               | undici decompresses first; the cap applies to decompressed bytes                                              |
| Resource floods                 | At most 10 stylesheets fetched, 200 resource URLs listed, 5 redirects                                         |
| Secret reflection               | `set-cookie` never becomes an observation                                                                     |

`allowPrivateAddresses` exists **only** for tests, which connect to a local fixture server on an
ephemeral port. It is not wired to environment configuration anywhere; production uses the defaults.

## Evidence mapping

| Source                    | Observation     | Notes                                                                     |
| ------------------------- | --------------- | ------------------------------------------------------------------------- |
| Response headers          | `HTTP_HEADER`   | Lower-case names; `set-cookie` omitted                                    |
| Raw response body         | `HTML_PATTERN`  | One observation; engine caps at 1 MB and normalizes before matching       |
| `<script src>`            | `SCRIPT_SOURCE` | Absolute URLs, fragments removed, `data:`/`mailto:` ignored, deduplicated |
| `<link rel="stylesheet">` | `CSS_SOURCE`    | Includes `preload stylesheet`; body attached when fetched                 |
| `<base href>`             | URL resolution  | Absolute http(s) bases only; otherwise the final document URL is used     |

## Errors

| Code                       | Status  | Meaning                                                    |
| -------------------------- | ------- | ---------------------------------------------------------- |
| `invalid_request`          | 400     | Body is not `{ "url": string }`                            |
| `invalid_url`              | 400     | Incomplete URL, unsupported scheme or embedded credentials |
| `blocked_target`           | 400     | Private/reserved address, disallowed port or downgrade     |
| `host_not_found`           | 400     | DNS returned no answer                                     |
| `too_many_redirects`       | 400     | More than five redirects                                   |
| `response_too_large`       | 413     | Document or stylesheet exceeded its byte cap               |
| `unsupported_content_type` | 415     | Not HTML (or not CSS for a stylesheet)                     |
| `http_error`               | 4xx/502 | The site answered 4xx (permanent) or 5xx (retried)         |
| `fetch_failed`             | 502     | Connection/DNS/TLS failure                                 |
| `timeout`                  | 504     | Request or total deadline exceeded                         |
| `rules_unavailable`        | 503     | No rules, or the database could not be read                |
| `rate_limited`             | 429     | Per-client request limit                                   |

Error messages come from `AppError`, so they are specific without exposing internals. Unexpected 5xx
messages are still hidden in production.

## Known limitations

- **No JavaScript execution.** `JS_GLOBAL` rules cannot fire for websites; only what the server
  returns is inspected. React is therefore detected from a script URL or `data-reactroot`, not from
  a runtime `React` global.
- **One page, no crawl.** A home page is not the site. Client-side routes and other pages are not
  inspected.
- **Inline `<style>` blocks are not represented.** A `CSS_SOURCE` observation needs a real URL, and
  inventing one would falsify evidence.
- **Stylesheet cap.** Very large stylesheets (over 500 KB) are skipped with a warning; this is why
  some sites that clearly use Tailwind may not report it from CSS alone.
- **No authentication.** Only the global and per-route rate limits protect the endpoint until
  Phase 9.
- **Synchronous preview.** `POST /api/v1/preview/website` holds the request open for the scan (bounded
  by 20 s). The same scanner also runs in the background worker for persisted scans created with
  `POST /api/v1/scans`; see [`BACKGROUND.md`](BACKGROUND.md).

## Tests

```powershell
npm test
npm run test:db
```

Scanner coverage lives in `apps/api/test/scanner/`:

- `url-policy.test.ts` - schemes, credentials, ports, IPv4/IPv6 ranges, mapped addresses, mixed DNS
  answers, hostname normalization.
- `fetcher.test.ts` - redirects and re-validation, downgrade refusal, redirect and byte caps, content
  types, timeouts, transport error mapping, and a real local HTTP server for the pinned undici path.
- `extractor.test.ts` - header/cookie handling, URL resolution, `<base>`, deduplication, caps.
- `scan.test.ts` - a Next.js + Tailwind fixture detects both, a plain page detects nothing, an asset
  whose body fails is still reported, caps and blocked stylesheets produce warnings.

All of these use an injected transport or a loopback fixture server. Nothing in the default suite
needs PostgreSQL, Redis or the public internet.

Real-site verification is manual and deliberately not a test: detection depends on what a site serves
today, and a live dependency would make the suite flaky and slow. The Phase 4 verification run used
`example.com`, `nextjs.org` and `tailwindcss.com`, plus blocked-target checks for loopback, link-local
metadata and a disallowed port.
