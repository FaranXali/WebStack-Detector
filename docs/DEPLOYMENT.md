# Deployment guide

StackScan ships as a small Docker Compose stack: Caddy at the edge, one API process, one worker
process, PostgreSQL and Redis. This guide covers a local production rehearsal, a real single-host
deployment, the free-tier path, and the operations that keep it running.

The stack was built and rehearsed locally in Phase 11. A public deployment with a real domain and a
cloud account was **not** performed here, so ACME certificate issuance, DNS and cloud firewall rules
remain manual steps. The verification section states exactly what was and was not proven.

## Topology

```text
Browser
  │ HTTPS (443)
  ▼
Caddy  ── /            → static Vite build (SPA fallback to index.html)
  │    ── /api/*       → api:3000
  │    ── /health*     → api:3000
  │
  ├──────────────▶ api:3000 ──▶ postgres:5432
  │                    │
  │                    └────▶ redis:6379 (enqueue)
  │
  └──────────────▶ worker ───▶ postgres + redis (consume)
```

Only Caddy publishes host ports. PostgreSQL, Redis, the API and the worker are reachable only on the
private Compose network. Caddy is the only component that terminates TLS, which keeps the browser
same-origin: the web client calls `/api/v1/*` on its own origin, so the `SameSite=Lax` guest cookie and
the `Secure` session cookie work without cross-site exceptions.

## Files

| Path                            | Purpose                                                                |
| ------------------------------- | ---------------------------------------------------------------------- |
| `compose.prod.yaml`             | Production services, healthchecks, ordering, log rotation, volumes     |
| `deploy/Dockerfile`             | API/worker image; `tools` target for migrations, `runtime` for serving |
| `deploy/web.Dockerfile`         | Vite build plus Caddy static server                                    |
| `deploy/Caddyfile`              | HTTPS, SPA fallback, `/api` proxy, edge security headers, access log   |
| `deploy/production.env.example` | Every production variable, with comments                               |
| `deploy/production.env`         | Your real values. Gitignored; never commit it                          |

## Requirements

| Tool                  | Version         | Notes                                                    |
| --------------------- | --------------- | -------------------------------------------------------- |
| Docker Engine         | 24+             | Docker Desktop is fine for the rehearsal                 |
| Docker Compose plugin | v2              | `docker compose`, not the old `docker-compose`           |
| Domain name           | —               | For public HTTPS. A local rehearsal uses `localhost`     |
| Host                  | 2 GB RAM, 2 CPU | Comfortable for PostgreSQL, Redis, Caddy, API and worker |

The images build on `node:24-bookworm-slim` and run TypeScript through `tsx`. Prisma 7 generates
TypeScript into the source tree and the codebase uses extensionless ESM imports, so a `tsc` emit would
require broad import rewriting for little benefit. `tsx` is therefore a runtime dependency; the
Prisma CLI stays in the separate `tools` image used only by `migrate` and `seed`. The trade-off is a
larger image and JIT compilation at boot; correctness and reproducibility win for this project.

## Environment

```powershell
Copy-Item deploy/production.env.example deploy/production.env
# edit deploy/production.env
```

`deploy/production.env` is read twice: Compose uses it for `${...}` substitution, and the API/worker
containers receive it through `env_file`. Compose overrides the service-internal values
(`DATABASE_URL`, `REDIS_URL`, `CORS_ORIGINS`, `WEB_APP_URL`) so a hostname like `postgres` never has to
appear in your file.

| Variable                                    | Required | Example                                                     | Notes                                                                      |
| ------------------------------------------- | -------- | ----------------------------------------------------------- | -------------------------------------------------------------------------- |
| `SITE_ADDRESS`                              | yes      | `stackscan.example.com`                                     | Hostname only. Caddy issues the certificate for it. `localhost` locally    |
| `PUBLIC_ORIGIN`                             | yes      | `https://stackscan.example.com`                             | Exact browser origin; drives CORS, OAuth redirects and web links           |
| `HTTP_PORT` / `HTTPS_PORT`                  | no       | `80` / `443`                                                | Host ports published by Caddy. Use `8080`/`8443` only for a rehearsal      |
| `POSTGRES_PASSWORD`                         | yes      | long random value                                           | Embedded in `DATABASE_URL`, so keep it URL-safe: letters, digits, `-`, `_` |
| `LOG_LEVEL`                                 | no       | `info`                                                      | `fatal` … `trace`; JSON logs in production                                 |
| `RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_MAX`   | no       | `60000` / `120`                                             | Per client IP, all routes                                                  |
| `WORKER_CONCURRENCY`                        | no       | `1`                                                         | 1–10. Keep low without a GitHub token                                      |
| `SESSION_TTL_DAYS`                          | no       | `30`                                                        | 1–365                                                                      |
| `GITHUB_TOKEN`                              | no       | —                                                           | Public read-only token; raises 60 to 5,000 requests/hour                   |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | no       | —                                                           | Optional Google sign-in; both required together with the redirect URI      |
| `GOOGLE_REDIRECT_URI`                       | no       | `https://stackscan.example.com/api/v1/auth/google/callback` | Must match Google Cloud Console exactly                                    |

Google sign-in is all-or-nothing: if only some `GOOGLE_*` values are present, the API refuses to start
with a list of every problem. Without them, guest scanning and history still work.

Never put secrets in `compose.prod.yaml`, a Dockerfile, a Git remote or a shell history you do not
control. The only secret file is the gitignored `deploy/production.env`; restrict its permissions on
the server (`chmod 600`).

## Local production rehearsal

This runs the exact production images and Compose ordering on non-privileged ports. Caddy uses its
internal certificate authority for `localhost`, so browsers warn and `curl` needs `-k`. That warning
is expected; it is not the public path.

`deploy/production.env` for the rehearsal:

```dotenv
SITE_ADDRESS=localhost
PUBLIC_ORIGIN=https://localhost:8443
HTTP_PORT=8080
HTTPS_PORT=8443
POSTGRES_PASSWORD=stackscan-local-rehearsal-password
LOG_LEVEL=info
RATE_LIMIT_WINDOW_MS=60000
RATE_LIMIT_MAX=120
WORKER_CONCURRENCY=1
SESSION_TTL_DAYS=30
GITHUB_TOKEN=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=
```

Validate and start:

```powershell
npm run docker:prod:config
npm run docker:prod:up
docker compose --env-file deploy/production.env -f compose.prod.yaml ps
```

`up` builds both images. `migrate` waits for PostgreSQL, applies the four migrations and exits.
`seed` waits for `migrate`, upserts the catalogue and exits. Only then do `api` and `worker` start, and
`web` starts after the API reports healthy. `migrate` and `seed` are intentionally absent from `ps`
once they succeed.

Check the edge and a real scan:

```powershell
curl.exe -k -sS https://localhost:8443/health
curl.exe -k -sS https://localhost:8443/api/v1/system

$jar = Join-Path $env:TEMP 'stackscan-cookies.txt'
curl.exe -k -sS -c $jar -b $jar -X POST https://localhost:8443/api/v1/scans `
  -H "Content-Type: application/json" `
  -d '{\"type\":\"WEBSITE\",\"target\":\"https://example.com\"}'

# Poll the id returned above with the same cookie jar
curl.exe -k -sS -b $jar https://localhost:8443/api/v1/scans/<id>
```

The HTTP listener returns `308` to HTTPS. With non-default ports the redirect points at the default
HTTPS port (`https://localhost/`), because Caddy does not know the external mapping. Use the HTTPS URL
directly during a rehearsal; with ports 80/443 the redirect is correct.

Stop without deleting data:

```powershell
npm run docker:prod:down
```

Named volumes (`postgres-data`, `redis-data`, `caddy-data`, `caddy-config`) survive `down`. Only
`docker compose ... down -v` deletes them, which is a clean-install operation, not a routine stop.

## Public deployment on Oracle Cloud Always Free

Oracle Cloud's Always Free tier is the recommended path because it is a real VM: the API and worker
stay separate processes, PostgreSQL and Redis keep their data on disk, and nothing sleeps after
inactivity. At the time of writing the Always Free allowance includes Ampere A1 (up to 4 OCPU / 24 GB
total) and small AMD instances; confirm the current allowance and terms before relying on it.

### 1. Create the instance

1. Create a compartment and a VCN with a public subnet.
2. Add ingress rules for TCP 80 and 443 from `0.0.0.0/0`. Restrict SSH (22) to your own address.
3. Create an Ubuntu 24.04 instance (Ampere A1 or an AMD micro shape). Attach a boot volume large
   enough for images, PostgreSQL and logs (50 GB is a reasonable minimum).
4. Reserve the public IP so a reboot does not change your DNS record.

### 2. Open the OS firewall

Oracle's Ubuntu images keep their own firewall in front of the cloud security list. Both must allow
80/443:

```bash
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

On images that use `ufw` instead: `sudo ufw allow 80/tcp && sudo ufw allow 443/tcp`. Oracle Linux uses
`firewall-cmd --permanent --add-service=http --add-service=https && firewall-cmd --reload`.

### 3. Install Docker

Use Docker's official repository or convenience script for your distribution, then verify the Compose
plugin:

```bash
docker --version
docker compose version
sudo usermod -aG docker "$USER"   # log out and back in
```

### 4. DNS

Create an `A` record (and `AAAA` if you use IPv6) for `stackscan.example.com` pointing at the reserved
public IP. Wait for propagation before starting Caddy; ACME validation needs the name to resolve to
this host and port 80 (or 443 with TLS-ALPN) to be reachable.

### 5. Deploy

```bash
git clone https://github.com/FaranXali/WebStack-Detector.git
cd WebStack-Detector
cp deploy/production.env.example deploy/production.env
chmod 600 deploy/production.env
# edit: SITE_ADDRESS, PUBLIC_ORIGIN, POSTGRES_PASSWORD, optional tokens
docker compose --env-file deploy/production.env -f compose.prod.yaml up -d --build
docker compose --env-file deploy/production.env -f compose.prod.yaml ps
docker compose --env-file deploy/production.env -f compose.prod.yaml logs -f web
```

Caddy obtains and renews the certificate automatically. Watch `web` logs for `certificate obtained
successfully`; then:

```bash
curl -sS https://stackscan.example.com/health
curl -sS https://stackscan.example.com/health/ready
```

`/health` is liveness only. `/health/ready` performs real queries against PostgreSQL and Redis and
returns `503` with the failing dependency when either is down; point external monitoring at readiness.

### 6. Hardening checklist

- [ ] `deploy/production.env` is `chmod 600` and not in Git.
- [ ] `POSTGRES_PASSWORD` is long, random and URL-safe.
- [ ] Cloud security list exposes only 22 (restricted), 80 and 443.
- [ ] `docker compose ps` shows no published port for `postgres`, `redis` or `api`.
- [ ] `docker compose exec api id` prints `uid=1000(node)`.
- [ ] `docker inspect` shows a read-only root filesystem and `CapDrop: ["ALL"]` for `api`, `worker`
      and `web`; `web` keeps only `NET_BIND_SERVICE`.
- [ ] Every service has `no-new-privileges:true`.
- [ ] `node deploy/smoke-test.mjs https://<SITE_ADDRESS>` passes.
- [ ] HTTPS serves the app, `/api/v1/system` and `/health/ready`.
- [ ] A scan created over HTTPS completes and its report can be read back.
- [ ] `bash deploy/backup.sh` writes a non-empty dump; a restore has been tested.
- [ ] A cron job or systemd timer runs the backup off the host.
- [ ] Host packages are patched and unattended upgrades are enabled.

## Migrations and seed

`migrate` runs `prisma migrate deploy` from the `tools` image; it is not `migrate dev`, so it never
creates a shadow database or edits the schema. `seed` runs the same idempotent catalogue load as local
development: upserts only, no scans, and it never re-enables a rule an operator disabled.

Ordering is enforced with Compose conditions:

```text
postgres healthy ─┐
redis healthy ────┼─▶ migrate (exit 0) ─▶ seed (exit 0) ─▶ api healthy ─▶ web
                  └─────────────────────────────────────▶ worker
```

If a migration fails, `seed`, `api`, `worker` and `web` do not start. Read the failure with:

```powershell
docker compose --env-file deploy/production.env -f compose.prod.yaml logs migrate
```

Do not edit an applied migration. Add a new one locally (`npm run db:migrate`), commit the SQL, then
deploy. `prisma migrate deploy` applies only pending migrations and records them in
`_prisma_migrations`.

Seeding is safe to rerun. In the Phase 11 rehearsal, two full migrate/seed cycles left the catalogue at
26 technologies, 9 categories and 92 fingerprints.

## HTTPS and edge behaviour

Caddy's automatic HTTPS handles issuance and renewal for `SITE_ADDRESS`. It needs:

- DNS for the name pointing at the host;
- inbound 80 and 443 (HTTP-01 or TLS-ALPN-01);
- the `caddy-data` volume preserved across restarts (certificates and ACME account).

For `localhost`, Caddy uses its internal CA and stores it in the same volume. Browsers warn unless the
root is trusted; `curl -k` skips verification for the rehearsal. This is not used in production.

The Caddyfile:

- serves the static build from `/srv`, with `try_files {path} /index.html` so `/scans/:id` deep links
  work without a separate rewrite rule;
- compresses with zstd and gzip;
- proxies `/api/*`, `/health` and `/health/*` to `api:3000` and leaves everything else static;
- adds HSTS, `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`,
  `Permissions-Policy` and a conservative CSP at the edge. The API keeps its own Helmet headers on
  proxied responses;
- writes JSON access logs to stdout. Caddy redacts cookie values in access logs.

The API's own `CORS_ORIGINS` is set to `PUBLIC_ORIGIN`, and cookies are `Secure` in production because
the browser reaches the app over HTTPS. If you terminate TLS somewhere else and proxy plain HTTP to
Caddy, set `PUBLIC_ORIGIN` to the real external origin and ensure forwarded headers are preserved.

## Container hardening

The production Compose file reduces what each process can do if it is compromised:

| Service           | Filesystem           | Capabilities                          | Other                                          |
| ----------------- | -------------------- | ------------------------------------- | ---------------------------------------------- |
| `api`, `worker`   | read-only root       | all dropped                           | `no-new-privileges`, `/tmp` tmpfs, `HOME=/tmp` |
| `migrate`, `seed` | read-only root       | all dropped                           | `no-new-privileges`, `/tmp` tmpfs, `HOME=/tmp` |
| `web` (Caddy)     | read-only root       | all dropped except `NET_BIND_SERVICE` | `no-new-privileges`, `/tmp` tmpfs              |
| `postgres`        | writable data volume | default                               | `no-new-privileges`                            |
| `redis`           | writable data volume | default                               | `no-new-privileges`                            |

Why the differences:

- **The application processes do not need to write to their image.** Node, `tsx` and Prisma only need
  a temporary directory, so `/tmp` is a tmpfs and `HOME` points there. A read-only root stops a
  compromised process from modifying code or dropping a payload into the image.
- **Dropping all capabilities** removes `CHOWN`, `SETUID`, `NET_RAW` and the rest. The API and worker
  never bind a privileged port, so they need none.
- **Caddy binds 80/443**, so it keeps only `NET_BIND_SERVICE`. It still runs as root inside the
  container because the official `caddy:2-alpine` image has no unprivileged user. The container has a
  read-only root, one capability and no way to gain more. Running Caddy as a custom non-root user would
  require building that user, chowning the certificate volumes and remapping ports; it is not included.
- **PostgreSQL and Redis keep their default capabilities** because their entrypoints drop privileges and
  manage data-directory ownership. They still get `no-new-privileges`; giving them an incomplete
  capability set risks breaking startup for little benefit.

The API is not published, and Fastify sets `trustProxy` in production, so Caddy's forwarded client IP
is used for rate limiting while a direct client cannot spoof it. The Caddy admin API stays on
`127.0.0.1:2019` inside the web container.

## Smoke test

After a deploy, `deploy/smoke-test.mjs` checks the whole path rather than a single endpoint:

```bash
node deploy/smoke-test.mjs https://stackscan.example.com
```

It verifies `/health`, `/health/ready`, creates one persisted website scan, keeps the guest cookie and
polls until the worker reports `COMPLETED`. It uses only Node's built-in `fetch`, so it needs no
dependency on the server.

For the local rehearsal, Caddy uses its internal CA:

```bash
node deploy/smoke-test.mjs https://localhost:8443 --insecure
```

`--insecure` disables TLS verification and is only for `localhost`; never use it against a real
domain. Other options: `--target=<url>` changes the scan target (default `https://example.com`) and
`--timeout=<seconds>` changes the terminal-state timeout (default 90). Exit codes are `0` for success,
`1` for a failed check and `2` for a bad invocation. The same command is available as
`npm run smoke:prod -- https://stackscan.example.com`.

## Logging

Both Node processes use Pino. In production `NODE_ENV=production` selects structured JSON with no
pretty-printing, so the API and worker logs are one JSON object per line. Caddy writes JSON access
logs. Docker's `json-file` driver is configured per service with `max-size: 10m` and `max-file: 3`, so
logs rotate on the host instead of filling the disk.

```powershell
npm run docker:prod:logs
docker compose --env-file deploy/production.env -f compose.prod.yaml logs --tail 100 api
docker compose --env-file deploy/production.env -f compose.prod.yaml logs --tail 100 worker
docker compose --env-file deploy/production.env -f compose.prod.yaml logs --tail 100 web
```

Docker logs are local. For retention beyond the rotated files, ship stdout to a collector or run a log
agent on the host; this project does not include one. Never log secrets: the GitHub token and Google
client secret are not logged, `.env` values from repositories are redacted before becoming evidence,
and Caddy redacts cookies.

## Health checks

| Service    | Check                                                | Meaning                                     |
| ---------- | ---------------------------------------------------- | ------------------------------------------- |
| `postgres` | `pg_isready -U stackscan -d stackscan`               | Server accepts connections                  |
| `redis`    | `redis-cli ping`                                     | Redis answers `PONG`                        |
| `api`      | Node `fetch('http://127.0.0.1:3000/health')`         | HTTP process answers; no dependency I/O     |
| `web`      | `wget -q -O /dev/null http://127.0.0.1:2019/config/` | Caddy process is alive and config is loaded |
| `worker`   | none                                                 | It has no HTTP port; see below              |

The web healthcheck uses Caddy's loopback admin endpoint on purpose. Checking the public HTTPS
listener from inside the container would require SNI for `SITE_ADDRESS`, which is not reliable for a
public domain and fails for `127.0.0.1` with the internal CA. The admin endpoint proves the Caddy
process is running and its configuration loaded. External monitoring should use
`https://<SITE_ADDRESS>/health/ready`, which proves the full path through Caddy to the API and its
dependencies.

The worker has no HTTP server. Its liveness is the process itself: Compose restarts it with
`restart: unless-stopped`, the worker logs connection and job events, and a stopped worker is visible
as scans stuck in `PENDING`. There is no queue-depth alert in this project; add one before treating
the deployment as production-grade.

## Backups and restore

PostgreSQL is the only state that cannot be recreated. Redis holds the queue and a short report cache;
losing it loses queued jobs, not completed reports. Caddy certificates are reissuable.

The repository includes `deploy/backup.sh`. It writes a compressed `pg_dump` archive, refuses to leave
an empty file, sets a restrictive umask and prunes old dumps:

```bash
bash deploy/backup.sh
OUT_DIR=/var/backups/stackscan RETENTION_DAYS=30 bash deploy/backup.sh
```

`backups/` is gitignored. Schedule it on the host, for example:

```cron
0 3 * * * cd /opt/StackScan && OUT_DIR=/var/backups/stackscan RETENTION_DAYS=30 bash deploy/backup.sh >> /var/log/stackscan-backup.log 2>&1
```

The equivalent manual command is:

```bash
docker compose --env-file deploy/production.env -f compose.prod.yaml exec -T postgres \
  pg_dump -U stackscan -d stackscan -Fc > stackscan-$(date +%F).dump
```

Restore into a running stack (stop the API and worker first so nothing writes during the restore):

```bash
docker compose --env-file deploy/production.env -f compose.prod.yaml stop api worker
cat stackscan-2026-12-08.dump | docker compose --env-file deploy/production.env \
  -f compose.prod.yaml exec -T postgres pg_restore -U stackscan -d stackscan --clean --if-exists
docker compose --env-file deploy/production.env -f compose.prod.yaml start api worker
```

Store backups off the host and test a restore. A backup that has never been restored is a hope, not a
backup. Also store `deploy/production.env` in a password manager or secret store: losing
`POSTGRES_PASSWORD` makes the existing database volume unreadable.

## Upgrades and rollback

```bash
git pull
docker compose --env-file deploy/production.env -f compose.prod.yaml build
docker compose --env-file deploy/production.env -f compose.prod.yaml up -d
```

`up` recreates changed services, runs pending migrations and the idempotent seed, then restarts the
API and worker. There is a short restart window; this is not a zero-downtime deployment. The worker
has a two-minute stop grace period so an active scan can finish, and the API has 30 seconds.

Rollback is a code rollback, not a schema rollback:

```bash
git checkout <previous-commit>
docker compose --env-file deploy/production.env -f compose.prod.yaml build
docker compose --env-file deploy/production.env -f compose.prod.yaml up -d
```

Migrations are forward-only. If a release contains a destructive migration, restore the backup taken
before the upgrade. Take a backup before every upgrade that changes the schema.

## Managed-platform caveats

Managed free tiers were considered and are not the primary recommendation, because StackScan needs
four long-lived things at once: a web service, a background worker, PostgreSQL and Redis. Free tiers
usually break one of them:

- free web services often sleep after inactivity, which makes the first request slow and can stop
  polling;
- free PostgreSQL instances are commonly time-limited or size-limited, and some delete the database
  at the end of the trial;
- background workers are frequently a paid feature, so the API and worker would have to share one
  process, losing the isolation the architecture depends on;
- managed Redis is often a separate paid add-on;
- serverless request limits do not fit a scan that can run for tens of seconds;
- same-origin cookies and OAuth redirects need a custom domain and correct `PUBLIC_ORIGIN`.

A single always-free VM running this Compose stack avoids all of those constraints. The cost is that
you own patching, backups, monitoring and TLS storage. Platform terms change; verify current limits
before choosing a provider. If a platform is used anyway, keep the API and worker as separate
processes, use a managed PostgreSQL with backups, set `PUBLIC_ORIGIN` to the real HTTPS origin, and
confirm that the worker actually consumes jobs.

## Verification status

What was actually run in the Phase 11 rehearsal and the post-phase hardening pass, on Docker Desktop
with `SITE_ADDRESS=localhost`, ports 8080/8443:

| Check                                                         | Result                                               |
| ------------------------------------------------------------- | ---------------------------------------------------- |
| `docker compose ... config` validates                         | Passed                                               |
| Both images build                                             | Passed                                               |
| `migrate` applies all four migrations                         | Passed                                               |
| `seed` loads 26 technologies, 9 categories, 92 fingerprints   | Passed                                               |
| Rerunning migrate/seed leaves counts unchanged                | Passed (26/9/92)                                     |
| HTTPS `/health` and `/api/v1/system` return 200               | Passed                                               |
| Web app and static assets return 200 through Caddy            | Passed                                               |
| Deep link `/reports/example` returns the SPA                  | Passed                                               |
| HTTP returns `308` to HTTPS                                   | Passed                                               |
| Security headers present on static and API responses          | Passed                                               |
| `api` and `worker` run as `uid=1000(node)`                    | Passed                                               |
| API 3000, PostgreSQL 5432 and Redis 6379 are not published    | Passed                                               |
| Only Caddy publishes 8080/8443                                | Passed                                               |
| A scan completes through Caddy → API → Redis → worker         | Passed                                               |
| API, worker and Caddy logs are JSON                           | Passed                                               |
| Log rotation is `10m` × `3` files                             | Passed                                               |
| Four healthchecked services report healthy; worker is running | Passed                                               |
| Read-only root and dropped capabilities on app/web containers | Passed                                               |
| `no-new-privileges` on every service                          | Passed                                               |
| Smoke test: health, readiness and a completed scan            | Passed                                               |
| `deploy/backup.sh` writes a non-empty dump                    | Passed (36 KB)                                       |
| Dump restores into a scratch database                         | Passed (26 technologies, 2 scans)                    |
| Scheduled backup (cron/systemd)                               | **Not configured**                                   |
| Non-root Caddy                                                | **Not implemented** (root + `NET_BIND_SERVICE` only) |
| Public ACME issuance for a real domain                        | **Not verified** (no domain/cloud account)           |
| Oracle Cloud instance, DNS and firewall rules                 | **Not verified** (manual steps above)                |
| Load/soak testing and queue-depth alerting                    | **Not performed**                                    |

## Known limitations

- No public deployment was performed from this environment; the cloud steps are a documented manual
  path, not an exercised one.
- Single host, single PostgreSQL and single Redis. There is no high availability, failover or
  horizontal scaling.
- The worker has no HTTP health endpoint and no queue-depth alert.
- Docker logs are local and rotate at 30 MB per service; there is no log shipper.
- `deploy/backup.sh` is included, but no cron job or systemd timer is installed; scheduling is a host
  responsibility.
- Caddy still runs as root inside its container. It has a read-only root, all capabilities dropped
  except `NET_BIND_SERVICE` and `no-new-privileges`, but it is not an unprivileged process.
- The smoke test depends on an external target (`example.com` by default). If outbound access is
  blocked, pass `--target=<reachable-url>` or expect a failed scan.
- The web image serves the client through Caddy. A separate CDN is not configured.
- Images are rebuilt from source on the host; there is no registry, image signing or pinned digest
  workflow.
- `tsx` runs TypeScript at boot, which costs memory and startup time compared with a compiled bundle.
- The rehearsal used Caddy's internal CA; browser trust and real ACME behaviour differ on a public
  domain.
- The stack was not load-tested. Performance budgets in the test suite are regression guards, not
  capacity numbers.
