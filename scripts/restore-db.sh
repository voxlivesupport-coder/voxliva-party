#!/bin/sh
# Restores a pg_dump custom-format backup. DESTRUCTIVE: replaces objects in the target database.
# Usage: sh scripts/restore-db.sh <file.dump> --yes [uploads.tar.gz]
set -eu
cd "$(dirname "$0")/.."
[ -f .env ] && set -a && . ./.env && set +a
FILE="${1:-}"; CONFIRM="${2:-}"; UPARCH="${3:-}"
[ -n "$FILE" ] && [ -f "$FILE" ] || { echo "Usage: sh scripts/restore-db.sh <file.dump> --yes [uploads.tar.gz]" >&2; exit 64; }
[ "$CONFIRM" = "--yes" ] || { echo "Refusing to restore without --yes (this overwrites data in DATABASE_URL)." >&2; exit 64; }
: "${DATABASE_URL:?DATABASE_URL is not set}"
command -v pg_restore >/dev/null 2>&1 || { echo "pg_restore not found. Install PostgreSQL client tools." >&2; exit 2; }
pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction --dbname="$DATABASE_URL" "$FILE"
if [ -n "$UPARCH" ]; then
  [ -f "$UPARCH" ] || { echo "Uploads archive not found: $UPARCH" >&2; exit 64; }
  UP="${UPLOAD_DIR:-./storage/uploads}"; mkdir -p "$UP"; tar -xzf "$UPARCH" -C "$UP"
fi
echo "Restore complete. Run: npm run migrate   (applies any newer migrations)"
exit 0
