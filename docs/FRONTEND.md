# Frontend

The web client is a React 19 single-page application built with Vite and Tailwind CSS. It consumes
the persisted scan API from Phase 6; it is not a second detection path and it contains no detection
logic.

- Code: [`apps/web/src`](../apps/web/src)
- Contracts: [`packages/shared/src/scans.ts`](../packages/shared/src/scans.ts)
- Related: [`BACKGROUND.md`](BACKGROUND.md) for the scan lifecycle, [`EXTENSION.md`](EXTENSION.md) for
  the Chrome launcher handoff, [`DEVELOPMENT.md`](DEVELOPMENT.md) for the workflow.

## Routes

| Route         | Screen      | Data                                                              |
| ------------- | ----------- | ----------------------------------------------------------------- |
| `/`           | Landing     | Scan form, five most recent scans, coverage facts                 |
| `/history`    | History     | Paginated scans for the current owner (20 per page)               |
| `/scans/:id`  | Scan report | One report: status, detections, evidence, coverage, timeline, PDF |
| `/account`    | Account     | Session state, Google sign-in, identity, sign-out                 |
| `/system`     | System      | Live dependency and runtime state from `GET /api/v1/system`       |
| anything else | Not found   | Static explanation with links back to the product                 |

`BrowserRouter` owns the URL. In development Vite serves the SPA and proxies `/api` to the API. In a
deployed static host the server must rewrite unknown paths to `index.html`, otherwise a direct visit
to `/scans/:id` returns a host-level 404 before React starts.

## Data flow

```text
ScanForm ──POST /api/v1/scans──▶ 202 { id, statusUrl }
   │
   └─ navigate("/scans/:id")
          │
          ├─ GET /api/v1/scans/:id ── PENDING / PROCESSING ──▶ poll again after 2 s
          │
          └─ COMPLETED / FAILED ── stop polling
```

The API stores the scan; the worker performs it. Closing the report page does not cancel the scan.
History is a separate read: `GET /api/v1/scans?limit=&cursor=` returns summaries with a cursor, so the
client never holds an offset that goes stale when a new scan arrives.

The session cookie (`stackscan_session`, HttpOnly) is checked first, then the guest cookie
(`stackscan_guest`, HttpOnly). The client does no ownership checks: it sends whichever cookie the
browser holds, and the API answers `404` for a scan owned by a different account or browser. Clearing
cookies therefore hides guest history; that is honest behaviour, not a bug. Signing in merges guest
scans into the account.

## Account and session state

`AuthProvider` wraps the router and calls `GET /api/v1/auth/me` once on load. It exposes
`{ user, configured }`, a loading flag, a refresh action and sign-out. A failed lookup is treated as an
anonymous session so the rest of the app keeps working when the API is down.

- The rail footer shows the current owner (`Guest session` or the account email) and links to
  `/account`; the same route appears in the mobile navigation.
- `/account` has explicit states: reading the session, signed in, guest with sign-in available, guest
  with sign-in unconfigured, and the `?auth=ok|denied|error` result of a callback.
- **Continue with Google** is a normal anchor to `/api/v1/auth/google`, not a fetch: the browser must
  follow Google and receive the API's session cookie. Sign-out is a `POST /auth/logout` followed by a
  refresh.
- A completed report exposes **Download PDF**, an anchor to `/api/v1/scans/:id/report.pdf`. The browser
  sends the same cookie; the API performs the owner check.

See [`AUTH.md`](AUTH.md) for the server flow and security properties.

## Extension handoff

The Chrome extension is a launcher that opens the web app instead of calling the API itself, because a
`chrome-extension://` request would not carry the HttpOnly, `SameSite=Lax` guest cookie. The landing
route accepts two query parameters:

| Parameter   | Meaning                                                       |
| ----------- | ------------------------------------------------------------- |
| `target`    | URL from the active tab; prefilled into the website field     |
| `autostart` | `1` submits the prefilled target once, for one-click scanning |

`HomePage` reads them with `useSearchParams` and passes them to `ScanForm`. The auto-start effect uses
a `useRef` guard and a cancellable `setTimeout`, so React StrictMode — which runs effects twice in
development — still creates exactly one scan. Before navigating to `/scans/:id`, the effect removes
`autostart` from the URL; a later browser Back therefore lands on a prefilled form, not a second scan.
If the request fails, the target stays in the field and the API error is shown, so the user can retry
without losing the handoff.

Opening `/?target=...` **without** `autostart` only prefills the form. That is the normal deep-link
behaviour and avoids starting a scan the user did not ask for.

## Client modules

```text
apps/web/src
  app/App.tsx                  router and route table
  components/layout/           shell, rail, mobile bar, page header
  components/ui/               Button, DataRow, Section, StatusDot
  features/home/               landing page and scan form
  features/scans/              history, progress, report, evidence, coverage, status badge
  features/system/             System screen and its hook
  lib/api-client.ts            fetch wrapper, typed calls, ApiRequestError
  lib/format.ts                duration, relative time, target label
  lib/use-document-title.ts    per-route document title
  styles/globals.css           the only design-token file
```

There is no client state library. Each screen owns a small hook (`useScanReport`, `useScanHistory`,
`useSystemOverview`) with an abort controller or a chained timeout. This keeps server data on the
server and makes the polling rules visible in one place.

## Report rules

- **No invented progress.** The API exposes status, not a percentage, so the UI shows the state word,
  the elapsed time since creation, and the two-second refresh interval. A progress bar with a made-up
  number would be a fabricated fact.
- **Polling is chained, not interval-based.** A slow response schedules the next request only after it
  settles, so requests cannot stack.
- **Terminal states stop polling.** `COMPLETED` and `FAILED` are final. A transient read error retries
  after four seconds; a `4xx` such as `404` does not, because waiting cannot change it.
- **Coverage is part of the answer.** Warnings (a stylesheet timeout, a skipped file, an exhausted
  GitHub window) are shown, not hidden. A scan with zero detections still shows what was inspected.
- **Evidence is expandable.** Each detection lists its rule description, concrete source and exact
  matched text in a native `<details>` element. Confidence is shown as both a word and its numeric
  score; the score is a heuristic, never a probability.
- **Failures are explicit.** The stored error code and message replace the report body. The UI never
  renders a failed scan as an empty successful one.

## Design system

All surfaces, hairlines, text tones, status colours and radii come from the `@theme` block in
[`globals.css`](../apps/web/src/styles/globals.css). The palette is the blueprint's: base `#101113`,
raised `#191B1F`, overlay `#202227`, line `#2B2D33`, ink `#E8E9EC`, muted `#92959E`, accent
`#8B9DFF`. Geist carries interface text; JetBrains Mono carries targets, identifiers and measured
values.

Sections are separated by a hairline and a label rather than wrapped in cards. Status is always a dot
plus a word, so colour is never the only signal. Motion is limited to short colour transitions and is
disabled by `prefers-reduced-motion`.

The layout is a 220 px rail beside a content column capped at 1080 px. Below `lg` the rail becomes a
compact top bar with the same three destinations. Lists stack; the report's coverage rows collapse
from two columns to one; form controls become full width.

## Tests

Web tests run in jsdom as the `web` project of the root Vitest configuration. `apps/web/test/setup.ts`
registers Testing Library cleanup, and each test stubs `fetch` and sets `window.history` to the route
under test.

```powershell
npm test                 # API + web + extension projects
npx vitest run --project web
```

Covered behaviour: shell landmarks and routing, the scan form's request body and error state, report
status states, detection rows and expandable evidence, coverage warnings, GitHub coverage and file
lists, failure rendering, a 404 report, history pagination, the empty history state, and the extension
handoff — prefill without auto-start, and exactly one POST with the handed-off target under StrictMode.

What jsdom cannot prove: actual pixel layout, Tailwind breakpoints and browser routing fallback. Those
were checked in a real browser at desktop width; responsive behaviour follows standard breakpoints and
should be rechecked visually after style changes.

## Adding a screen

1. Add the route in `app/App.tsx`; it inherits the shell.
2. Add a navigation item in `components/layout/WorkspaceNav.tsx` only if the screen is a primary
   destination. Placeholder links are not added.
3. Give the page a `PageHeader` and call `useDocumentTitle`.
4. Put server access in `lib/api-client.ts`, not in the component.
5. Add a jsdom test that renders `<App />` at the route and stubs the request.
6. Use existing tokens and `Section`/`DataRow` before inventing new primitives.

## Limitations

- Guest history is browser-local; signing in with Google (when the server is configured) moves it to
  the account and keeps future history there. Live Google sign-in is not verified here because no
  credentials are configured.
- History does not auto-refresh; a running scan updates its count only when the list is refreshed or
  the page is reopened.
- PDF export exists for completed scans. There is no public or shareable report link, and the PDF uses
  standard fonts, so unsupported characters appear as `?`.
- No offline mode or service worker.
- No realtime transport: progress is polling by design.
- The Chrome extension only launches a scan in the web app; it does not call the API, read page
  content or scan automatically. See [`EXTENSION.md`](EXTENSION.md).
