# StackScan — Development Plan

Phase tracker derived from [`docs/PROJECT_BLUEPRINT.md`](docs/PROJECT_BLUEPRINT.md) §7.
Statuses are only updated when acceptance criteria for the phase are actually met.

| Phase | Name                                        | Status                   |
| ----- | ------------------------------------------- | ------------------------ |
| 0     | Planning                                    | Complete (specification) |
| 1     | Project setup and environment configuration | **Complete**             |
| 2     | Database                                    | Next                     |
| 3     | Fingerprint engine                          | Not started              |
| 4     | Website scanner                             | Not started              |
| 5     | GitHub analyzer                             | Not started              |
| 6     | Background processing                       | Not started              |
| 7     | Frontend                                    | Not started              |
| 8     | Chrome extension                            | Not started              |
| 9     | Authentication and reports                  | Not started              |
| 10    | Testing and QA                              | Not started              |
| 11    | Deployment                                  | Not started              |

---

## Phase 1 — Project setup and environment configuration

**Objective:** a running, reproducible development environment — nothing about detection yet.

### Work items

- [x] Monorepo with npm workspaces (`apps/web`, `apps/api`, `packages/shared`)
- [x] Shared TypeScript configuration and quality gates (ESLint, Prettier, Vitest)
- [x] PostgreSQL and Redis via Docker Compose with healthchecks
- [x] Fastify application factory, typed environment contract, structured logging
- [x] Baseline HTTP hardening: security headers, CORS allowlist, rate limiting
- [x] `GET /health` liveness and `GET /health/ready` dependency readiness
- [x] Prisma 7 configured for PostgreSQL (schema models deferred to Phase 2)
- [x] Design-token layer, application shell and the System status screen
- [x] Tests covering health contracts and environment validation
- [x] Documentation: README, architecture, development guide

### Acceptance criteria

- [x] Clean `npm install` with no unmet peer dependencies.
- [x] `npm run typecheck` and `npm run lint` pass with zero errors.
- [x] `npm test` passes.
- [x] `docker compose ps` reports PostgreSQL and Redis as healthy.
- [x] `/health` returns 200; `/health/ready` returns 200 with both dependencies up.
- [x] Stopping Redis makes `/health/ready` return 503 while `/health` still returns 200.
- [x] `prisma validate` passes and the client generates; readiness performs a real query.
- [x] The web app renders live status from the API, is keyboard accessible and responsive.
- [x] No secrets committed; `.env.example` documents every required variable.

### Explicitly out of scope in Phase 1

Database models and migrations (Phase 2), fingerprint logic (Phase 3), scanners (Phases 4–5),
queues and workers (Phase 6), product pages and routing (Phase 7), authentication and PDF export
(Phase 9).
