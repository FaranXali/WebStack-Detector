# StackScan

StackScan identifies the technologies, frameworks, libraries, languages and tools behind a website
or a public GitHub repository — with evidence, version information where it can be reliably
determined, and a confidence level that reflects the strength of that evidence.

This repository is built incrementally against [`docs/PROJECT_BLUEPRINT.md`](docs/PROJECT_BLUEPRINT.md).
The blueprint is the source of truth for scope, architecture and design; implementation rules live in
[`AGENTS.md`](AGENTS.md).

## Status

**Phase 1 complete — project setup and environment configuration.** There is no scanning
functionality yet. Current capabilities:

- Monorepo (npm workspaces) with `apps/web`, `apps/api` and `packages/shared`.
- Fastify API with environment validation, security headers, CORS and rate limiting.
- `/health` (liveness) and `/health/ready` (PostgreSQL + Redis readiness) endpoints.
- Prisma configured for PostgreSQL (schema models arrive in Phase 2).
- Local PostgreSQL and Redis via Docker Compose.
- A design-token layer and one real screen: the System status page.

See [`PLAN.md`](PLAN.md) for phase progress.

## Requirements

| Tool           | Version     | Notes                         |
| -------------- | ----------- | ----------------------------- |
| Node.js        | 24 or newer | Developed on 26.x             |
| npm            | 11 or newer | Workspaces support required   |
| Docker Desktop | current     | Provides PostgreSQL and Redis |

## Quick start

```powershell
# 1. Install dependencies
npm install

# 2. Create your local environment file
Copy-Item .env.example apps/api/.env

# 3. Start PostgreSQL and Redis, and wait until both are healthy
npm run services:up

# 4. Generate the Prisma client, then run API + web together
npm run db:generate
npm run dev
```

- Web app: http://localhost:5173
- API: http://localhost:3000
- Health: http://localhost:3000/health · Readiness: http://localhost:3000/health/ready

## Scripts

| Command                                 | Purpose                          |
| --------------------------------------- | -------------------------------- |
| `npm run dev`                           | API and web dev servers together |
| `npm run dev:api` / `npm run dev:web`   | One server at a time             |
| `npm run typecheck`                     | TypeScript, all workspaces       |
| `npm run lint` / `npm run lint:fix`     | ESLint (type-aware)              |
| `npm run format`                        | Prettier write                   |
| `npm test`                              | Vitest (API + web projects)      |
| `npm run services:up` / `services:down` | Docker Compose lifecycle         |
| `npm run db:generate` / `db:validate`   | Prisma client and schema checks  |

## Repository layout

```
apps/api          Fastify HTTP API, Prisma, background integration points
apps/web          React + Vite front end (design system lives here)
packages/shared   Types and contracts shared across workspaces
docs              Blueprint, architecture, development notes
```

## Documentation

- [`docs/PROJECT_BLUEPRINT.md`](docs/PROJECT_BLUEPRINT.md) — product and system specification
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — module boundaries and dependency rules
- [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) — environment variables, commands, troubleshooting

## Scope

The MVP intentionally excludes private repositories, ZIP uploads, full-site crawling, machine
learning, public shareable reports and automatic browser surveillance. Features are added only when
they belong to the current phase.
