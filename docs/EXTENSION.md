# Chrome extension

The extension is a **launcher**, not a second API client. It reads the active tab's URL with the
`activeTab` permission, then opens the StackScan web app with that URL as a one-click handoff. The web
app creates the scan.

- Code: [`apps/extension`](../apps/extension)
- Handoff: [`apps/web/src/features/home/ScanForm.tsx`](../apps/web/src/features/home/ScanForm.tsx)
- Related: [`FRONTEND.md`](FRONTEND.md) for the web surface, [`BACKGROUND.md`](BACKGROUND.md) for the
  scan lifecycle and guest cookie.

## Why a launcher instead of a direct POST

A direct `POST /api/v1/scans` from the popup would run from a `chrome-extension://` origin. The guest
identity is an HttpOnly, `SameSite=Lax` cookie set by the API. A cross-site request from the extension
origin does not carry that cookie, so the request would either:

- arrive without the guest cookie and create a **new** guest identity, leaving the report owned by a
  browser identity the user cannot reach from the web app; or
- require relaxing the cookie's `SameSite` policy or adding broad `host_permissions` so the extension
  can attach credentials — weakening the security model to move one request.

The web app already talks to the API same-origin (Vite proxies `/api` in development), so its POST
carries the existing guest cookie and the report lands in the history the user is looking at. The
extension therefore only needs to open a URL.

This also keeps the extension small: no API base URL, no request signing, no credentials, no handling
of scan responses.

## Permissions

```json
"permissions": ["activeTab"]
```

`activeTab` grants temporary access to the current tab when the user invokes the extension, which is
exactly enough to read `tab.url`. The manifest deliberately has:

- no `host_permissions`,
- no `content_scripts`,
- no background service worker,
- no `tabs` permission (the popup queries the active tab, it does not enumerate tabs),
- no storage, cookies or scripting permissions.

No page content is read, injected into, or transmitted. Only the URL is passed to the web app, and only
after the user presses **Scan this page**.

## Manifest V3

```json
{
  "manifest_version": 3,
  "name": "StackScan",
  "version": "0.1.0",
  "action": { "default_popup": "index.html", "default_icon": { ... } },
  "icons": { "16": "...", "32": "...", "48": "...", "128": "..." },
  "permissions": ["activeTab"]
}
```

The popup is a normal Vite page built with `base: './'`, because a `chrome-extension://` page has no
server root and needs relative asset URLs. `index.html`, the bundled JS/CSS, the manifest and the icons
are copied into `apps/extension/dist`.

## Active-tab eligibility

`src/target.ts` decides only what the popup can reasonably offer. It does not replace the API's
validation:

| Active URL                              | Popup behaviour                                  |
| --------------------------------------- | ------------------------------------------------ |
| `http://` or `https://`                 | Show host/path, offer **Scan this page**         |
| Missing URL                             | Explain the tab did not expose a URL             |
| `chrome://`, `chrome-extension://`      | Explain Chrome/extension pages cannot be fetched |
| `file://`, `about:`, `data:`, `mailto:` | Same explanation                                 |
| Contains a username or password         | Refuse; the scanner does not accept credentials  |
| Longer than 2048 characters             | Refuse; matches the API's `MAX_URL_LENGTH`       |
| Malformed                               | Refuse                                           |

The web app still validates the target when it creates the scan, so a URL that passes the popup can
still be rejected by the API (for example, a private address).

## Handoff contract

**Scan this page** opens:

```text
<web app>/?target=<percent-encoded URL>&autostart=1
```

**Open dashboard** opens the web app root with no query.

The web app reads the query in `HomePage`, passes the target to `ScanForm`, and:

1. prefills the website field with `target`;
2. when `autostart=1` is present, submits that target exactly once;
3. removes `autostart` from the URL before navigating to `/scans/:id`, so browser Back returns to a
   prefilled form rather than starting the scan again.

A `setTimeout(0)` plus a `useRef` guard makes the one-shot behaviour hold under React StrictMode, whose
double-invoked effect would otherwise submit twice. If the scan request fails, the form stays populated
and shows the API's error.

## Configuration

The build reads one environment variable:

| Variable           | Default                 | Purpose                                         |
| ------------------ | ----------------------- | ----------------------------------------------- |
| `VITE_WEB_APP_URL` | `http://localhost:5173` | Origin of the StackScan web app the popup opens |

Vite inlines `VITE_*` values at build time, so **rebuild after changing it**. Invalid or non-HTTP(S)
values fall back to the default. The popup footer shows the resolved host so the destination is never a
surprise.

## Build and load

```powershell
# From the repository root
npm run build --workspace @stackscan/extension
```

Then in Chrome:

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Choose **Load unpacked** and select `apps/extension/dist`.
4. Pin StackScan, open any `http(s)` page, and press the toolbar icon.

For iterative work, rebuild on change:

```powershell
npm run dev:extension        # root script, aliases the workspace watch build
# or
npm run dev --workspace @stackscan/extension
```

After a rebuild, press the reload icon on the extension card in `chrome://extensions`. There is no
extension dev server; the browser loads the built `dist` directory.

The web app must be running (`npm run dev:web`, or the full `npm run dev`) and reachable at
`VITE_WEB_APP_URL`. A production build should set the deployed origin before building.

## Files

```text
apps/extension
  public/manifest.json      MV3 manifest, activeTab only
  public/icons/             16/32/48/128 PNG, generated from the StackMark motif
  src/Popup.tsx             popup states: loading, error, unsupported, scannable
  src/target.ts             active-tab URL eligibility and compact label
  src/urls.ts               scan and dashboard handoff URLs
  src/config.ts             VITE_WEB_APP_URL resolution and display host
  src/chrome.ts             the only Chrome API access (query active tab, create tab)
  src/styles.css            popup tokens, duplicated from the web design system
  test/                     target, URL, manifest/permission and popup tests
```

The popup reuses the web palette and fonts, but the `@theme` block is duplicated rather than imported
across workspaces so the extension builds independently. `apps/web/src/styles/globals.css` is the
canonical token list; the two must stay in sync.

## Tests

The extension is a third Vitest project (jsdom), so `npm test` runs API, web and extension together:

```powershell
npm test                                # all three projects
npx vitest run --project extension      # extension only
```

Covered:

- URL eligibility: accepted pages, normalized labels, non-web schemes, credentials, missing/malformed
  and oversized URLs;
- handoff URLs: percent-encoding of targets containing paths and query strings, dashboard root;
- manifest: MV3, popup entry, exactly `activeTab`, no host permissions/content scripts/background, and
  four PNG icons whose real dimensions match their manifest keys;
- popup: scannable page and **Scan this page**, **Open dashboard**, unsupported page without a scan
  action, retry after a failed tab read, and a tab with no URL.

The popup imports the Chrome API only through `src/chrome.ts`, so tests stub a small `chrome.tabs`
object instead of a browser.

What the suite cannot prove: that Chrome grants the URL with `activeTab`, real popup sizing, and the
transition into the running web app. These are browser behaviours and are checked manually.

## Limitations

- The popup only reads the active tab. There is no background worker, badge, context menu, keyboard
  shortcut, automatic scanning or reading of page content.
- Chrome internal pages, the Web Store, `file://` URLs and other non-HTTP(S) tabs cannot be scanned.
  This is a browser restriction, not a missing feature.
- The guest cookie still owns the scan. A scan started from the extension belongs to the browser that
  opened the web app; clearing cookies loses it until Phase 9 adds accounts.
- The web app must be reachable at the configured origin. The extension does not bundle the product.
- Only Chromium browsers that support Manifest V3 are targeted. Firefox and Safari are out of scope.
- During development the extension was verified by loading the built popup with a stubbed `chrome`
  API. Loading an unpacked build in a real Chrome profile remains a manual verification step.
