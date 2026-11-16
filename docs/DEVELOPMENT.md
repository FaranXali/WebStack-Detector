# Development guide

Everything needed to run StackScan locally, plus the failures you are most likely to hit and what
they actually mean.

## Prerequisites

| Tool           | Version     | Why                                                        |
| -------------- | ----------- | ---------------------------------------------------------- |
| Node.js        | 24 or newer | The API and tooling target modern Node; developed on 26.x  |
| npm            | 11 or newer | Workspaces and the install-script approval flow used below |
| Docker Desktop | current     | PostgreSQL 17 and Redis 7, defined in `compose.yaml`       |

Docker is optional in the sense that the API still boots without it — it will simply report its
dependencies as down. It is required for a working database, queue, and a green `/health/ready`.

## First-time setup

```powershell
# 1. Install dependencies (from the repository root)
npm install

# 2. Create the API environment file
Copy-Item .env.example apps/api/.env

# 3. Start PostgreSQL and Redis and wait for their healthchecks
npm run services:up

# 4. Generate the Prisma client (generated code is gitignored)
npm run db:generate

# 5. Run the API and web client together
npm run dev
```

| URL                                | What it is                               |
| ---------------------------------- | ---------------------------------------- |
| http://localhost:5173              | Web client (Vite dev server)             |
| http://localhost:3000              | API                                      |
| http://localhost:3000/health       | Liveness                                 |
| http://localhost:3000/health/ready | Readiness (queries PostgreSQL and Redis) |

The web client calls `/api/v1/*` on its own origin. Vite proxies `/api` to `127.0.0.1:3000`, so
there is no CORS dance in daily development and no base URL to configure in the client.

## Environment variables

The canonical file is **`apps/api/.env`**. npm runs workspace scripts from the workspace directory,
and both the API (`dotenv/config`) and the Prisma CLI (`prisma.config.ts`) load `.env` from the
current working directory. A `.env` at the repository root will not be picked up.

`.env.example` documents every variable. The important ones:

| Variable                                  | Required | Default                 | Notes                                       |
| ----------------------------------------- | -------- | ----------------------- | ------------------------------------------- |
| `DATABASE_URL`                            | yes      | —                       | Must be `postgresql://` or `postgres://`    |
| `REDIS_URL`                               | yes      | —                       | Must be `redis://` or `rediss://`           |
| `NODE_ENV`                                | no       | `development`           | `development`, `test` or `production`       |
| `API_HOST` / `API_PORT`                   | no       | `0.0.0.0` / `3000`      |                                             |
| `CORS_ORIGINS`                            | no       | `http://localhost:5173` | Comma-separated exact origins, no wildcards |
| `LOG_LEVEL`                               | no       | `info`                  | `fatal` … `trace`                           |
| `RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_MAX` | no       | `60000` / `120`         | Per client IP, all routes                   |

Validation happens once at boot. An invalid or missing value makes the process exit with a list of
every problem, rather than failing later inside a driver:

```
Invalid environment configuration:
  - DATABASE_URL: must be a postgresql:// connection string
  - REDIS_URL: must be a redis:// or rediss:// URL
```

Never commit `apps/api/.env`. `.gitignore` excludes `.env` and every `.env.*` except
`.env.example`.

## Commands

| Command                                        | Purpose                                              |
| ---------------------------------------------- | ---------------------------------------------------- |
| `npm run dev`                                  | API and web dev servers together                     |
| `npm run dev:api` / `npm run dev:web`          | One server at a time                                 |
| `npm run typecheck`                            | TypeScript, all workspaces                           |
| `npm run lint` / `npm run lint:fix`            | ESLint with type-aware rules                         |
| `npm run format` / `npm run format:check`      | Prettier                                             |
| `npm test` / `npm run test:watch`              | Vitest, API and web projects                         |
| `npm run build`                                | Production build of the web client                   |
| `npm run services:up`                          | `docker compose up -d --wait` (blocks until healthy) |
| `npm run services:status`                      | `docker compose ps`                                  |
| `npm run services:down`                        | Stop containers; named volumes keep data             |
| `npm run db:generate` / `npm run db:validate`  | Prisma client and schema                             |
| `npm run db:studio --workspace @stackscan/api` | Prisma Studio                                        |

## Database notes (Prisma 7)

Prisma 7 differs from older tutorials in ways that produce confusing errors:

- **No `url` in `schema.prisma`.** The datasource block only declares the provider. The CLI reads
  the connection string from `prisma.config.ts`; the runtime passes it through the `PrismaPg`
  driver adapter in `apps/api/src/services/database.ts`. Adding `url = env("DATABASE_URL")` back to
  the schema fails validation with `P1012`.
- **The client is generated into the source tree** (`apps/api/src/generated/prisma`) and is
  gitignored. Run `npm run db:generate` after a fresh clone and after every schema change.
- **No models yet.** Phase 1 configures the connection only; models and migrations belong to Phase 2.
  `prisma migrate` has nothing to apply until then.

## Install scripts and npm 11

npm 11 does not run package install scripts until they are explicitly approved. This project
approves exactly three package/version pairs in the root `package.json` under `allowScripts`:

- `prisma@7.10.1`
- `@prisma/engines@7.10.1`
- `esbuild@0.28.2`

If a future dependency needs a script, review it rather than disabling the protection:

```powershell
npm install-scripts ls
npm install-scripts approve <package>
```

The version pin matters: approving `prisma` does not automatically approve `prisma@8.x` later.

## Troubleshooting

### `/health/ready` returns 503

That is the endpoint working correctly. The response body names the failing dependency and the real
error, and the System screen shows the same text. Typical messages:

| Message                                                   | Meaning                                                         |
| --------------------------------------------------------- | --------------------------------------------------------------- |
| `Can't reach database server at localhost:5432/stackscan` | Nothing is listening. Start Docker: `npm run services:up`       |
| `password authentication failed`                          | `DATABASE_URL` does not match the credentials in `compose.yaml` |
| `Not connected to Redis at localhost:6379`                | Redis is not running, or `REDIS_URL` is wrong                   |

Check container health with `npm run services:status`. Both services should read `healthy`; the API
becomes ready within a few seconds of the healthchecks passing.

### Docker is not installed or the daemon is not running

`npm run services:up` fails with a message about the Docker CLI or the pipe. Install Docker Desktop,
start it, and wait for the engine to report running. `docker info` should succeed before retrying.
The API does not need Docker to start, so you can keep working on the front end while dependencies
report down.

### Port already in use

| Port | Owner                |
| ---- | -------------------- |
| 3000 | API                  |
| 5173 | Vite dev server      |
| 5432 | PostgreSQL container |
| 6379 | Redis container      |

On Windows PowerShell:

```powershell
Get-NetTCPConnection -LocalPort 3000 -State Listen |
  Select-Object -ExpandProperty OwningProcess -Unique |
  ForEach-Object { Stop-Process -Id $_ }
```

A second Vite instance fails loudly instead of silently moving to another port (`strictPort: true`),
because a moved port would break the CORS allowlist and the proxy expectation.

### `prisma.config.ts` cannot find `DATABASE_URL`

Both the API and the Prisma CLI read `apps/api/.env`. Run Prisma through the root scripts (which use
`--workspace`) or from `apps/api`; running `npx prisma` from the repository root will not see the file.

### The web app shows "API unreachable"

The API process is not answering. Start it with `npm run dev:api`. A 502 from the Vite proxy is the
dev-server equivalent of "the backend is down", which is why the UI reports it as a gateway failure
rather than an API error. If the API is running but the message persists, check its terminal for a
configuration error at boot.

## Tests

`npm test` runs two Vitest projects from one root config:

- **`api`** (Node): environment validation, health/readiness contracts, the error envelope, security
  headers, version drift, and database error translation. Route tests inject fake services through
  `buildServer({ config, services })` and use `fastify.inject()` — no ports, no real database.
- **`web`** (jsdom, Testing Library): the shell landmarks, live dependency rendering, the
  unreachable state, and gateway failures. `fetch` is stubbed per test.

Readiness is tested against stubbed probe results. Whether real PostgreSQL and Redis are reachable is
an environment fact, verified by running the stack, not by a unit test.

## Current limitations

- The API runs through `tsx`; there is no production bundling step yet (Phase 11).
- There are no database models or migrations (Phase 2).
- The web client has one screen and no router (Phase 7 adds product pages).
- Realtime updates are not implemented; the System screen refreshes on demand.
