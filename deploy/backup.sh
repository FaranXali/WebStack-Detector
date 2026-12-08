#!/usr/bin/env bash
#
# Logical PostgreSQL backup for the production Compose stack.
#
#   bash deploy/backup.sh
#   ENV_FILE=deploy/production.env OUT_DIR=/var/backups/stackscan RETENTION_DAYS=30 bash deploy/backup.sh
#
# The dump is a compressed pg_dump archive. Copy it off the host: a backup on
# the same disk does not survive disk loss. Restore commands live in
# docs/DEPLOYMENT.md.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT_DIR"

ENV_FILE="${ENV_FILE:-deploy/production.env}"
COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yaml}"
OUT_DIR="${OUT_DIR:-backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Missing $ENV_FILE. Copy deploy/production.env.example and edit it." >&2
  exit 1
fi

if ! [[ "$RETENTION_DAYS" =~ ^[0-9]+$ ]]; then
  echo "RETENTION_DAYS must be a whole number." >&2
  exit 1
fi

compose() {
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

if ! compose exec -T postgres pg_isready -U stackscan -d stackscan >/dev/null 2>&1; then
  echo "PostgreSQL is not running. Start the production stack first." >&2
  exit 1
fi

mkdir -p "$OUT_DIR"
umask 077

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="$OUT_DIR/stackscan-$timestamp.dump"

echo "Writing $file ..."
compose exec -T postgres pg_dump -U stackscan -d stackscan -Fc > "$file"

if [[ ! -s "$file" ]]; then
  echo "Backup is empty; removing $file." >&2
  rm -f "$file"
  exit 1
fi

echo "Backup size: $(du -h "$file" | cut -f1)"

if [[ "$RETENTION_DAYS" -gt 0 ]]; then
  find "$OUT_DIR" -maxdepth 1 -type f -name 'stackscan-*.dump' -mtime +"$RETENTION_DAYS" -print -delete
fi

echo "Done. Copy $file off this host and test a restore."
