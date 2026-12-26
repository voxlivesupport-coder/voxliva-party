#!/bin/sh
# Backs up PostgreSQL (pg_dump, custom format) and uploaded files. Usage: sh scripts/backup-db.sh [output-dir]
# Requires: DATABASE_URL in the environment or .env, and pg_dump (Termux: pkg install postgresql).
set -eu
cd "$(dirname "$0")/.."
[ -f .env ] && set -a && . ./.env && set +a
: "${DATABASE_URL:?DATABASE_URL is not set}"
command -v pg_dump >/dev/null 2>&1 || { echo "pg_dump not found. Install PostgreSQL client tools." >&2; exit 2; }
OUT="${1:-backups}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$OUT"
umask 077
pg_dump --format=custom --no-owner --no-privileges --file="$OUT/voxliva-$STAMP.dump" "$DATABASE_URL"
UP="${UPLOAD_DIR:-./storage/uploads}"
if [ -d "$UP" ]; then tar -czf "$OUT/uploads-$STAMP.tar.gz" -C "$UP" . ; fi
echo "Backup written: $OUT/voxliva-$STAMP.dump"
[ -f "$OUT/uploads-$STAMP.tar.gz" ] && echo "Uploads archived: $OUT/uploads-$STAMP.tar.gz"
exit 0
