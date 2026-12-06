# Authentication and report export

Phase 9 adds optional Google accounts and a PDF export. Scanning, history and PDFs remain usable
without an account: authentication changes who owns history, not whether the product works.

See [`PROJECT_BLUEPRINT.md`](PROJECT_BLUEPRINT.md) §3 and §7 for the product requirements, and
[`DATABASE.md`](DATABASE.md) for the `Session` model.

---

## 1. Ownership model

Every scan has exactly one owner, enforced by the database:

```text
Scan.owner = registered user (userId) XOR guest (guestId)
```

Routes resolve ownership in this order:

1. `stackscan_session` cookie → a non-expired `Session` row → `userId`.
2. `stackscan_guest` cookie with a valid 64-character id → `guestId`.
3. For `POST /scans` only: issue a new guest id and cookie.

A signed-in browser therefore stops using its guest id for new scans. The old id is kept in the
cookie until it expires, but its scans have already moved to the account. Signing out returns the
browser to whatever the guest cookie still owns.

Access checks live in the database query (`where: { id, ...ownerFilter(owner) }`), so another
owner's scan is indistinguishable from a missing one. The report cache key includes the owner:
`stackscan:scan:user:<userId>:<scanId>` or `stackscan:scan:guest:<guestId>:<scanId>`.

---

## 2. Google OAuth setup

Sign-in is optional. All three variables must be present together, otherwise the API starts with
`googleOAuth: null` and `/api/v1/auth/google` returns `503 auth_unavailable`.

### Create the credentials

1. Open [Google Cloud Console](https://console.cloud.google.com/) and select or create a project.
2. Configure the **OAuth consent screen** (External is fine for development). Add your own Google
   account as a test user while the app is in testing.
3. Go to **Credentials → Create credentials → OAuth client ID**.
4. Choose **Web application**.
5. Add the authorised redirect URI exactly:
   `http://localhost:3000/api/v1/auth/google/callback`
6. Copy the client id and client secret.

No Google JavaScript library is loaded and no Google token reaches the browser. The API performs
the token exchange and the userinfo request.

### Configure the API

Add to `apps/api/.env` (never commit this file):

```dotenv
GOOGLE_CLIENT_ID="....apps.googleusercontent.com"
GOOGLE_CLIENT_SECRET="..."
GOOGLE_REDIRECT_URI="http://localhost:3000/api/v1/auth/google/callback"
WEB_APP_URL="http://localhost:5173"
SESSION_TTL_DAYS=30
```

`WEB_APP_URL` is where the callback sends the browser after success or failure. In production it must
be the deployed web origin; `GOOGLE_REDIRECT_URI` must use `https://` when `NODE_ENV=production`.

Restart the API after changing these values. The client calls `/auth/me` on load and hides the
sign-in action when `configured` is false.

---

## 3. Endpoints

| Method | Path                           | Behaviour                                                                |
| ------ | ------------------------------ | ------------------------------------------------------------------------ |
| `GET`  | `/api/v1/auth/google`          | Sets the state cookie and redirects to Google; `503` when unconfigured   |
| `GET`  | `/api/v1/auth/google/callback` | Verifies state, exchanges the code, merges guest scans, sets the session |
| `GET`  | `/api/v1/auth/me`              | `{ user, configured }`; clears a cookie whose session no longer resolves |
| `POST` | `/api/v1/auth/logout`          | Deletes the session row, clears the cookie, returns `204`                |
| `GET`  | `/api/v1/scans/:id/report.pdf` | Owner-checked PDF; `409` until the scan is `COMPLETED`                   |

The callback always redirects to the web app (`/account?auth=ok|denied|error`) except for an invalid
`state`, which is a `400`. Redirecting would hide a request that should not have been made.

Rate limits are separate from the global limit: sign-in start `10/min`, callback `20/min`, session
read `120/min`, logout `30/min`, PDF `20/min`.

---

## 4. Session security

| Property     | Value                                                             |
| ------------ | ----------------------------------------------------------------- |
| Token        | 32 random bytes, base64url; 256 bits of entropy                   |
| Stored value | SHA-256 hash only                                                 |
| Cookie       | `stackscan_session`, HttpOnly, SameSite=Lax, Secure in production |
| Lifetime     | `SESSION_TTL_DAYS`, default 30                                    |
| Sign-out     | Deletes the row immediately; the cookie alone is not authority    |

Hashing is unsalted because the token has full entropy; a salt would add a lookup problem without
adding resistance to guessing. `state` is also random and is compared in constant time.

An expired session resolves to `null` inside the query (`expiresAt > now()`), so an expired row is
not a session even before housekeeping deletes it. `deleteExpiredSessions` is available for cleanup.

### Guest merge

On a successful callback, if the browser has a valid guest cookie, all scans with that `guestId` are
moved in one statement:

```sql
UPDATE "Scan" SET "guestId" = NULL, "userId" = $1 WHERE "guestId" = $2;
```

Changing both columns in one `UPDATE` keeps the `Scan_owner_exactly_one` CHECK constraint valid for
the final row. If the Google email is already linked to a different Google identity, sign-in fails
with `409 account_conflict` and nothing is merged.

### What is stored

`User`: id, email, optional name, Google `sub` (as `googleId`), timestamps. No Google access token,
refresh token or profile photo is stored.

`Session`: id, `userId`, `tokenHash`, `expiresAt`, `createdAt`. Deleting a user cascades to sessions.

---

## 5. PDF report

`renderReportPdf` is a server-side renderer using `pdf-lib` and the standard Helvetica, Helvetica-Bold
and Courier fonts. It intentionally shares no CSS or React code with the web report.

Contents:

- target, scan type, status and requested/started/finished timestamps;
- scanner duration when metadata is available;
- detected technologies, versions (only when identified), confidence level and score;
- up to 10 evidence records per detection, with a count of the rest;
- up to 10 coverage warnings, with a count of the rest;
- a page footer with the target and `page n of m`.

Standard fonts use WinAnsi. Unsupported characters are replaced with `?` rather than failing the
download; the web report remains the lossless view. A PDF is only generated for a completed scan.

The route reuses the same owner filter as JSON reports. Guessing another owner's scan id returns 404,
and the content is never cached (`Cache-Control: no-store`).

---

## 6. Local verification

```powershell
# With Docker services running
npm run services:up
npm run db:migrate
npm run dev:api
npm run dev:web
```

Without Google credentials:

```powershell
Invoke-WebRequest http://localhost:3000/api/v1/auth/me -UseBasicParsing |
  Select-Object -ExpandProperty Content
# {"user":null,"configured":false}

Invoke-WebRequest http://localhost:3000/api/v1/auth/google -UseBasicParsing
# 503 auth_unavailable
```

With credentials, open <http://localhost:5173/account>, choose **Continue with Google**, and confirm
the callback returns to `/account?auth=ok`. Guest scans made before sign-in should appear in
`/history`; the same ids should fail from a different browser profile.

PDF download: complete a scan, open its report and use **Download PDF**. The route can also be called
directly while the session or guest cookie is present.

Automated coverage:

```powershell
npm test          # 483 unit/api/web/extension tests
npm run test:db   # 41 PostgreSQL integration tests
```

Relevant files:

- `apps/api/src/routes/auth.ts`
- `apps/api/src/services/auth.ts`
- `apps/api/src/services/google-oauth.ts`
- `apps/api/src/lib/auth.ts`
- `apps/api/src/lib/owner.ts`
- `apps/api/src/services/report-pdf.ts`
- `apps/web/src/features/auth/{AuthProvider,AccountPage}.tsx`
- `apps/web/src/components/layout/AccountAction.tsx`

---

## 7. Limitations

- Live Google sign-in has not been verified in this environment because no real client id/secret is
  configured. The authorization URL, token exchange, userinfo validation and route behaviour are
  covered with mocked HTTP responses.
- Only Google is supported. There is no password login, account deletion UI, data export, roles or
  organisation ownership.
- A user can have multiple concurrent sessions (one per browser). Signing out ends only the current
  session.
- Sessions are not rotated on sign-in; a new session row is created each time.
- There is no public or shareable report link. Reports and PDFs are owner-only by design.
- The PDF is functional rather than brand-designed: standard fonts, no embedded custom typeface.
- If the API is unreachable, the client treats the session as anonymous. Scanning then fails with
  the normal API error rather than pretending to be signed in.
