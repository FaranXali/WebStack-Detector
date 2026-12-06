# Database

PostgreSQL 17, accessed through Prisma 7. The schema lives in
[`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma); migrations are the authoritative
history in `apps/api/prisma/migrations`.

This document explains what the tables mean, which rules the database enforces itself, and how to
migrate, seed and test the database.

## Model map

```
User 1 ──── * Scan
               │
               └─ * Detection * ── 1 Technology
                        │                 │
                        └─ * Evidence     ├─ * Fingerprint
                             │            │
                             └─ 0..1 ─────┘
Technology * ── * Category   (via TechnologyCategory)
                    │
                    └─ * Subcategory
```

- A **Scan** is one request to analyse a website or a public repository. It belongs to exactly one
  owner: a registered user or a guest identifier.
- A **Detection** is one technology found in one scan. It is unique per `(scanId, technologyId)`;
  extra proof attaches as additional evidence rather than more detection rows.
- **Evidence** records why the engine believed a detection: the mechanism, the concrete source and
  the exact matched value.
- **Fingerprint** is a reusable detection rule owned by a technology, stored as JSONB and seeded from
  the validated catalogue (92 rules as of Phase 3).
- **Technology**, **Category**, **Subcategory** and **TechnologyCategory** form the global
  catalogue. Catalogue rows are never deleted by scan retention.

## Enums

| Enum                | Values                                                                                                                                | Used by                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| `ScanType`          | `WEBSITE`, `GITHUB`                                                                                                                   | `Scan.scanType`             |
| `ScanStatus`        | `PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`                                                                                        | `Scan.status`               |
| `ConfidenceLevel`   | `HIGH`, `MEDIUM`, `LOW`                                                                                                               | `Detection.confidenceLevel` |
| `FingerprintType`   | `HTTP_HEADER`, `HTML_PATTERN`, `JS_GLOBAL`, `SCRIPT_SOURCE`, `CSS_SOURCE`, `DEPENDENCY_MANIFEST`, `SOURCE_IMPORT`, `FRAMEWORK_CONFIG` | `Fingerprint.type`          |
| `FingerprintSource` | `WEBSITE`, `GITHUB`, `BOTH`                                                                                                           | `Fingerprint.source`        |
| `EvidenceType`      | same eight values as `FingerprintType`                                                                                                | `Evidence.evidenceType`     |

`EvidenceType` intentionally mirrors `FingerprintType`: a rule and the proof it produces speak the
same vocabulary, which is what lets one engine serve both scanners.

## Tables

### `User`

| Column      | Type      | Rules                                           |
| ----------- | --------- | ----------------------------------------------- |
| `id`        | text      | primary key, cuid                               |
| `email`     | text      | unique, required                                |
| `name`      | text      | nullable                                        |
| `googleId`  | text      | unique, nullable (PostgreSQL allows many NULLs) |
| `createdAt` | timestamp | default now                                     |
| `updatedAt` | timestamp | updated by Prisma                               |

Email uniqueness is case-sensitive at the database level. The Google client lower-cases the address
before the user upsert, so accounts created through sign-in are stored consistently; other writers
must do the same.

### `Scan`

| Column                      | Type      | Rules                                         |
| --------------------------- | --------- | --------------------------------------------- |
| `id`                        | text      | primary key                                   |
| `userId`                    | text      | nullable, FK → `User.id`, `ON DELETE CASCADE` |
| `guestId`                   | text      | nullable, opaque cookie value                 |
| `target`                    | text      | required (URL or repository identifier)       |
| `scanType`                  | enum      | required                                      |
| `status`                    | enum      | default `PENDING`                             |
| `startedAt` / `completedAt` | timestamp | nullable until the worker acts                |
| `errorCode`                 | text      | nullable; stable failure code when `FAILED`   |
| `error`                     | text      | nullable; bounded, client-safe message        |
| `metadata`                  | jsonb     | nullable; per-type coverage for a report      |
| `createdAt`                 | timestamp | default now                                   |

**Owner rule:** `CHECK (("userId" IS NULL) <> ("guestId" IS NULL))` — exactly one is set. This is a
database constraint, not only an application check, so seeds, scripts and workers cannot create an
ownerless scan.

`errorCode` and `error` are written together by a failure transition and cleared when a scan is
claimed for a retry; a completed scan keeps both `NULL`. `metadata` is typed JSONB discriminated by
`kind` (`WEBSITE` or `GITHUB`) and validation lives in
[`services/scan-records.ts`](../apps/api/src/services/scan-records.ts), not in the database, because
the two scan types have different coverage shapes. An unrecognised shape is returned as `null` rather
than breaking a report.

Deleting a user deletes their scans (and, by cascade, detections and evidence). Guest scans have no
user row.

### `Session`

| Column      | Type      | Rules                               |
| ----------- | --------- | ----------------------------------- |
| `id`        | text      | primary key, cuid                   |
| `userId`    | text      | FK → `User.id`, `ON DELETE CASCADE` |
| `tokenHash` | text      | unique; SHA-256 of the cookie token |
| `expiresAt` | timestamp | required, indexed                   |
| `createdAt` | timestamp | default now                         |

`tokenHash` is the only credential material stored. The raw token exists only in the HttpOnly
`stackscan_session` cookie; a leaked table row cannot be replayed as a login. Expiry is checked in the
query (`expiresAt > now()`), so an expired row stops being a session before housekeeping removes it.
Deleting a user cascades to all their sessions.

### `Technology`

| Column                   | Type      | Rules                                            |
| ------------------------ | --------- | ------------------------------------------------ |
| `id`                     | text      | primary key                                      |
| `name`                   | text      | required, indexed                                |
| `slug`                   | text      | unique; stable identifier used by seeds and URLs |
| `description`, `website` | text      | nullable                                         |
| `createdAt`              | timestamp | default now                                      |

### `Category` and `Subcategory`

- `Category.name` is unique.
- `Subcategory` is unique per `(categoryId, name)` and cascades when its category is deleted.
- Categories and subcategories organise the catalogue; they carry no detection logic.

### `TechnologyCategory`

Connects a technology to one category, optionally to a subcategory.

- Unique `(technologyId, categoryId)` — one classification per category, so a technology cannot be
  listed twice in the same category.
- Deleting a technology or category removes the classification.
- Deleting a subcategory sets `subcategoryId` to `NULL`; the technology stays in the category.

The subcategory is not database-enforced to belong to the same category as the row; the seed data and
future admin writes must respect that. Adding a composite foreign key would make Prisma migration
diffing fight the schema, which is not worth it at this size.

### `Fingerprint`

| Column                    | Type      | Rules                                     |
| ------------------------- | --------- | ----------------------------------------- |
| `id`                      | text      | primary key                               |
| `technologyId`            | text      | FK → `Technology.id`, `ON DELETE CASCADE` |
| `name`                    | text      | unique per technology                     |
| `type`                    | enum      | one of the eight mechanisms               |
| `source`                  | enum      | which scanner the rule applies to         |
| `configuration`           | jsonb     | mechanism-specific rule shape             |
| `enabled`                 | boolean   | default `true`                            |
| `createdAt` / `updatedAt` | timestamp | audit                                     |

`configuration` is JSONB because eight mechanisms do not share a structure. Validation belongs to the
engine (`apps/api/src/fingerprint/rule-schema.ts`), which checks rules both when they are seeded and
when they are loaded; see [`FINGERPRINTS.md`](FINGERPRINTS.md).

### `Detection`

| Column            | Type      | Rules                                      |
| ----------------- | --------- | ------------------------------------------ |
| `id`              | text      | primary key                                |
| `scanId`          | text      | FK → `Scan.id`, `ON DELETE CASCADE`        |
| `technologyId`    | text      | FK → `Technology.id`, `ON DELETE RESTRICT` |
| `detectedVersion` | text      | nullable — unknown is a valid answer       |
| `confidenceScore` | integer   | `CHECK BETWEEN 0 AND 100`                  |
| `confidenceLevel` | enum      | `HIGH`, `MEDIUM`, `LOW`                    |
| `createdAt`       | timestamp | default now                                |

- Unique `(scanId, technologyId)`.
- `RESTRICT` on technology protects history: a technology referenced by a detection cannot be
  deleted, which matches “preserve global technology records”.
- The score is a heuristic weight, not a probability. The level and the score are stored separately
  so the UI can show both without recomputing thresholds.

### `Evidence`

| Column          | Type      | Rules                                                  |
| --------------- | --------- | ------------------------------------------------------ |
| `id`            | text      | primary key                                            |
| `detectionId`   | text      | FK → `Detection.id`, `ON DELETE CASCADE`               |
| `fingerprintId` | text      | nullable, FK → `Fingerprint.id`, `ON DELETE SET NULL`  |
| `evidenceType`  | enum      | mechanism that produced the proof                      |
| `source`        | text      | concrete origin, e.g. `headers.server`, `package.json` |
| `description`   | text      | human-readable explanation                             |
| `matchedValue`  | text      | the exact matched text                                 |
| `createdAt`     | timestamp | default now                                            |

Deleting a fingerprint keeps its historical evidence and nulls the link, so reports never break when
rules are retired.

## Indexes and why they exist

| Index                                                                                            | Purpose                                        |
| ------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| `Scan(userId, createdAt)`                                                                        | “my scans, newest first”                       |
| `Scan(guestId, createdAt)`                                                                       | guest history, newest first and cursor pages   |
| `Scan(status)`                                                                                   | polling for in-progress scans                  |
| `Scan(createdAt)`                                                                                | 30-day retention sweep                         |
| `Technology(name)`                                                                               | catalogue search                               |
| `Subcategory(categoryId)`, `TechnologyCategory(categoryId)`, `TechnologyCategory(subcategoryId)` | category listings                              |
| `Fingerprint(technologyId)`, `Fingerprint(type)`, `Fingerprint(source)`, `Fingerprint(enabled)`  | rule selection during a scan                   |
| `Detection(scanId)`, `Detection(technologyId)`, `Detection(confidenceLevel)`                     | report assembly and filtering                  |
| `Evidence(detectionId)`, `Evidence(fingerprintId)`                                               | evidence panels and rule impact analysis       |
| `Session(tokenHash)` (unique), `Session(userId)`, `Session(expiresAt)`                           | session lookup, per-user cleanup, expiry sweep |

## Retention

The blueprint requires scans and their evidence to be deleted after 30 days while global technology
and fingerprint records are preserved. This is implemented in Phase 6:

- `Scan.createdAt` is indexed for the sweep.
- `Scan → Detection → Evidence` cascade, so deleting a scan removes exactly the per-scan data.
- `Detection.technologyId` uses `RESTRICT`, so catalogue rows cannot be removed accidentally.
- The worker registers a BullMQ job scheduler (`daily-retention`, `0 3 * * *`, server local time) that
  calls `deleteScansOlderThan(now − 30 days)`. Registering the same scheduler id on every start is
  idempotent.
- The cutoff logic lives in `worker/retention.ts`; the query is a single `deleteMany`.

Because the scheduler runs inside the worker, retention stops if no worker is running. That is a
deliberate trade-off for Phase 6: it avoids a second scheduler process without pretending that
housekeeping can run without a process to host it. See
[`BACKGROUND.md`](BACKGROUND.md#retention).

## Migrations

```powershell
npm run db:migrate      # prisma migrate dev: create + apply during development
npm run db:generate     # regenerate the client after schema changes
```

The initial migration is `prisma/migrations/<timestamp>_init`. It was created with `--create-only` so
the two constraints Prisma cannot express could be appended as SQL:

```sql
ALTER TABLE "Scan" ADD CONSTRAINT "Scan_owner_exactly_one"
  CHECK (("userId" IS NULL) <> ("guestId" IS NULL));

ALTER TABLE "Detection" ADD CONSTRAINT "Detection_confidence_score_range"
  CHECK ("confidenceScore" BETWEEN 0 AND 100);
```

The Phase 6 migration is `20261129160133_scan_lifecycle`. It is additive and nullable, so it applies
to an existing database without a backfill:

```sql
ALTER TABLE "Scan" ADD COLUMN "error" TEXT,
ADD COLUMN "errorCode" TEXT,
ADD COLUMN "metadata" JSONB;
```

The Phase 7 migration is `20261201141950_scan_history_index`. It replaces the single-column guest
index with the composite one the history query actually uses:

```sql
DROP INDEX "Scan_guestId_idx";
CREATE INDEX "Scan_guestId_createdAt_idx" ON "Scan"("guestId", "createdAt");
```

The leading `guestId` keeps every existing guest lookup covered, so no separate single-column index
is needed.

The Phase 9 migration is `20261202030011_auth_sessions`. It adds the session table and its lookup
indexes; the `User` table already existed from the initial schema:

```sql
CREATE TABLE "Session" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");
CREATE INDEX "Session_userId_idx" ON "Session"("userId");
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

The guest-to-user merge is a single `UPDATE` that changes both owner columns, so the owner-XOR CHECK
constraint is satisfied on the final row:

`prisma migrate dev` uses a shadow database to diff the schema. The local PostgreSQL user is a
superuser, so it can create that database. In an environment with a restricted user, provide
`shadowDatabaseUrl` in `prisma.config.ts`.

Never edit an applied migration. Add a new one.

## Seeding

```powershell
npm run db:seed
```

The seed (`apps/api/prisma/seed.ts`):

- inserts the 26 technologies from blueprint §6, 9 categories, 11 subcategories and one
  classification per technology;
- inserts the 92 validated fingerprint rules from the engine catalogue, keyed per technology and name;
- performs upserts only, so it can run on every environment and repeatedly;
- never re-enables a rule an operator disabled;
- contains no scans or detections — fabricated scan data would end up in a report.

The command is registered in `prisma.config.ts` (`migrations.seed`) and runs through `npx tsx`, so it
does not depend on a globally installed tsx.

## Testing the database

```powershell
npm run test:db
```

This is separate from `npm test` because it needs PostgreSQL:

1. `test/db/prepare.ts` creates `stackscan_test` if it does not exist (from `TEST_DATABASE_URL`, or
   the default `postgresql://stackscan:stackscan@localhost:5432/stackscan_test`).
2. It applies migrations with `prisma migrate deploy` — the same SQL production uses.
3. `vitest.db.config.ts` runs `test/db/*.test.ts` sequentially against that database.
4. Each test truncates all tables first, so tests are independent.

Covered rules:

- owner XOR (neither and both rejected, guest and user accepted);
- one detection per technology per scan;
- confidence range including both boundaries;
- scan deletion cascades to detections and evidence while preserving the catalogue;
- fingerprint deletion nulls evidence instead of deleting it;
- a referenced technology cannot be deleted;
- seeding twice produces the same counts and correct classification;
- scan creation, owner-filtered reads and claim transitions (including refusing a failed scan);
- idempotent completion replacing detections and evidence instead of duplicating them;
- metadata persistence and a late failure not overwriting a completed report;
- guest history ordering, cursor pagination across timestamp ties, cross-guest cursor isolation,
  detection counts and failure codes;
- retention deleting only scans older than the cutoff and cascading their results;
- Google user upsert, re-login, email linking and a conflicting Google identity;
- session hashing/lookup, expiry, per-session sign-out, housekeeping and cascade on user deletion;
- guest scan merge, owner-scoped reads after the merge and cross-owner cursor isolation.

The tests never touch the development database.
