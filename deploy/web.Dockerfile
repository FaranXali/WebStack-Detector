# syntax=docker/dockerfile:1

# Static web client served by Caddy. Caddy also terminates TLS and proxies /api
# to the API container, which keeps the browser same-origin so the guest and
# session cookies behave exactly as they do in development.

FROM node:24-bookworm-slim AS build

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/extension/package.json apps/extension/package.json
COPY packages/shared/package.json packages/shared/package.json

RUN npm ci --include=dev

COPY tsconfig.base.json tsconfig.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web

RUN npm run build --workspace @stackscan/web

FROM caddy:2-alpine

COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /srv
