# syntax=docker/dockerfile:1

# Shared API/worker image.
#
# The application runs TypeScript through tsx rather than a compiled bundle.
# Prisma 7 generates TypeScript into the source tree and the codebase uses
# extensionless ESM imports, so a tsc emit would need broad import rewrites for
# little runtime benefit. tsx is therefore a runtime dependency, while the
# Prisma CLI stays in the `tools` target used for migrations and seeding.

FROM node:24-bookworm-slim AS base

# Prisma needs OpenSSL for its engine binaries on Debian slim.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Workspace manifests first: this layer is cached until a dependency changes.
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/extension/package.json apps/extension/package.json
COPY packages/shared/package.json packages/shared/package.json

# Install every dependency here. The tools target needs Prisma and tsx; the
# runtime target prunes development dependencies afterwards.
RUN npm ci --include=dev

COPY tsconfig.base.json tsconfig.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api

# Generated Prisma code is gitignored, so every image build creates it.
RUN npm run db:generate

ENV NODE_ENV=production

# Migrations and seeding need the Prisma CLI, which is a development dependency.
FROM base AS tools
USER node

# The API and worker only need production dependencies. tsx is a runtime
# dependency; Prisma, ESLint and the test tooling are removed here.
FROM base AS runtime
RUN npm prune --omit=dev
USER node
